import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { auditCandidate } from "./audit-contract.mjs";
import { describeAuditCatalog, resolveAuditCommand } from "./audit-family.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const family = "scripts/audits/audit-family.mjs";
const quality = "scripts/audits/run-quality-audit.mjs";
const run = (...args) => spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 60_000 });

test("discovery exposes the same plans, dependencies and capabilities as the catalog", () => {
  const result = run(quality, "--list", "--json");
  assert.equal(result.status, 0, result.stderr);
  const catalog = JSON.parse(result.stdout);
  assert.deepEqual(catalog, describeAuditCatalog());
  assert.equal(Object.keys(catalog.quality.profiles).length, 10);
  assert.ok(catalog.quality.producers.complexity.scopes.includes("node"));
  assert.deepEqual(catalog.quality.producers.cycles.dependencies, ["import-graph"]);
  assert.equal(catalog.families.vercel["api-routes"].completeness, "VERIFIED_LIST");
  assert.deepEqual(JSON.parse(run(family, "repository", "--list", "--json").stdout), catalog);
  assert.deepEqual(JSON.parse(run("scripts/audits/audit-gitnexus.mjs", "--list", "--json").stdout), catalog.gitnexus);
  assert.ok(auditCandidate(root).sha);
});

test("help and invalid selectors do not run engines", () => {
  for (const args of [[quality, "--help"], [family, "vercel", "api-routes", "--help"]]) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /--scope/);
  }
  for (const args of [[quality, "code", "--scope=bad"], [quality, "dead-code", "--typo"],
    [quality, "ui", "--measure"], [family, "vercel", "api-routes", "--files=apps/web/a.ts"],
    [family, "repository", "architecture", "--changed"]]) {
    const result = run(...args);
    assert.notEqual(result.status, 0, args.join(" "));
    assert.ok(result.stderr, args.join(" "));
  }
  assert.deepEqual(resolveAuditCommand("science", "plastic-origins").slice(1),
    ["--source-dir", "artifacts/plastic-origins-audit"]);
});

test("real surface CLI preserves findings, scope and strict exit in its envelope", () => {
  const result = run(family, "vercel", "api-routes", "--json", "--strict");
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.completeness, "COMPLETE");
  assert.equal(report.executionStatus, "PASS");
  assert.equal(report.policyStatus, "NOT_APPLICABLE");
  assert.equal(report.candidate.sha, auditCandidate(root).sha);
  assert.ok(report.command.args.includes("--json"));
  assert.ok(report.analyzedScope.roots.includes("apps/web/src/app"));
  assert.ok(report.findings.length > 0);
  assert.deepEqual(report.findings, JSON.parse(report.native.stdout).findings);
  assert.ok(report.durationMs > 0);
});

test("missing native inputs cannot become a complete or strict success", () => {
  const result = run(family, "science", "plastic-origins", "--source-dir=__missing_audit_fixture__", "--json", "--strict");
  assert.notEqual(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.notEqual(report.completeness, "COMPLETE");
  assert.ok(report.findings.some((finding) => finding.message.includes("fichier absent")));
  assert.ok(report.limits.length);
  assert.equal(report.native.exitCode, 0);
});

test("product surface preserves the committed SHA and invariant policy", () => {
  const result = run(family, "product", "surface", "--ref=HEAD", "--json", "--strict");
  const report = JSON.parse(result.stdout);
  const native = JSON.parse(report.native.stdout);
  assert.equal(report.completeness, "COMPLETE");
  assert.equal(report.provenance, "COMMITTED_SNAPSHOT");
  assert.equal(report.analyzedScope.sha, native.refInfo.resolved);
  assert.equal(report.policyStatus, native.invariantErrors.length ? "FAIL" : "PASS");
  assert.equal(result.status, native.invariantErrors.length ? 1 : 0);
});

test("route drift preserves the native strict policy and diagnostics", () => {
  const result = run(family, "repository", "route-drift", "--json", "--strict");
  const report = JSON.parse(result.stdout);
  const native = JSON.parse(report.native.stdout);
  assert.equal(report.completeness, "COMPLETE");
  assert.equal(report.policyStatus, native.driftDetected ? "FAIL" : "PASS");
  assert.equal(result.status, native.driftDetected ? 1 : 0);
  assert.equal(report.findings.length > 0, native.driftDetected);
  if (native.driftDetected) assert.deepEqual(report.findings[0].details, native.report);
});

test("quiz reports distinguish a policy verdict from execution", () => {
  for (const operation of ["quiz-quality", "quiz-sources"]) {
    const result = run(family, "science", operation, "--json", "--strict");
    const report = JSON.parse(result.stdout);
    const native = JSON.parse(report.native.stdout);
    const errors = native.totalErrors ?? native.blockingIssuesCount;
    assert.equal(report.executionStatus, "PASS");
    assert.equal(report.completeness, "COMPLETE");
    assert.equal(report.policyStatus, errors ? "FAIL" : "PASS");
    assert.equal(result.status, errors ? 1 : 0);
  }
});

test("missing quality selection remains incomplete in the strict CLI report", () => {
  const result = run(quality, "ui", "--files=__missing_audit_fixture__.tsx", "--json", "--strict");
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout).orchestration;
  assert.equal(report.completeness, "PARTIAL");
  assert.equal(report.policyStatus, "NOT_MEASURED");
  assert.equal(report.contract.candidate.sha, auditCandidate(root).sha);
  assert.equal(report.contract.requestedScope.profile, "ui");
  assert.ok(report.contract.command.args.includes("--strict"));
  assert.ok(report.contract.exclusions.some((entry) => entry.reason === "NOT_IN_AUDITED_TREE"));
  assert.deepEqual(report.contract.findings, report.findings);
});
