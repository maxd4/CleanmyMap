import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { QUALITY_CATALOG, QUALITY_PROFILES, executeQualityPlan, planQualityAudit } from "./quality-audit-catalog.mjs";
import { consolidateQualityResults, createQualityProducers, exactQualityEvidence, matchesQualityTargets, parseQualitySelectors, readQualitySources, runSelectedQualityAnalysis, selectQualityFiles } from "./quality-audit-producers.mjs";
import { projectSharedImportGraph } from "../reports/architecture-audit.mjs";
import { runQualityProfile } from "./run-quality-audit.mjs";

const expected = {
  architecture: ["architecture-boundary", "public-facades", "scope-integrity", "file-naming", "path-integrity", "cycles", "structure", "modularity", "top-heavy"],
  code: ["file-naming", "cycles", "top-heavy", "dead-code", "duplication", "complexity", "maintainability", "type-safety", "workspace-lint"],
  testing: ["duplication", "coverage", "module-test-metrics", "identical-tests", "mutation", "testability", "coverage-duplication"],
  debt: ["modularity", "hotspots", "testability", "documentation-maintainability", "debt-prioritization"],
  integrity: ["architecture-boundary", "public-facades", "root-hygiene", "stack-doc-drift", "scope-integrity", "file-naming", "path-integrity", "documentation-governance", "reference-drift", "route-drift", "quality-integrity"],
  documentation: ["documentation-maintainability", "documentation-governance", "stack-doc-drift", "reference-drift", "route-drift"],
  ui: ["complexity", "maintainability", "ui-density"],
};

test("all --measure reuses coverage and duplication without starting a full coverage campaign", async () => {
  const options = parseQualitySelectors(["--measure"], "all");
  const coverage = { measurementStatus: "MIXED", scopes: [] };
  const duplication = { results: [{ scopeName: "runtime" }] };
  const results = new Map([["coverage", coverage], ["duplication", duplication]]);
  let calls = 0;
  const execute = createQualityProducers({
    root: process.cwd(), auditedSha: "a".repeat(40), options,
    repositoryViewFactory: () => ({ listFiles: () => ["apps/web/src/example.ts"] }),
    legacy: () => { throw new Error("Unbounded legacy measurement must not run"); },
    coverageDuplicationRunner: (settings) => {
      calls++;
      assert.equal(settings.measure, false);
      assert.equal(settings.coverageRunner(), coverage);
      assert.equal(settings.duplicationRunner(), duplication);
      return { status: "PARTIAL", measurementStatus: "MIXED" };
    },
  });
  const result = await execute("coverage-duplication", { results });
  assert.equal(calls, 1);
  assert.equal(result.measurementStatus, "PARTIAL");
  results.set("duplication", { results: [] });
  assert.equal((await execute("coverage-duplication", { results })).measurementStatus, "NOT_MEASURED");
  assert.equal(calls, 1);
});

test("aggregate measurement preserves evidence status and delegates bounded Web selection", async () => {
  const options = parseQualitySelectors(["--measure"], "all");
  const results = new Map([
    ["coverage", { measurementStatus: "MEASURED" }],
    ["duplication", { results: [{ scopeName: "runtime" }] }],
  ]);
  let response;
  const execute = createQualityProducers({
    root: process.cwd(), auditedSha: "a".repeat(40), options,
    repositoryViewFactory: () => ({ listFiles: () => ["scripts/example.mjs"] }),
    legacy: () => { throw new Error("Unexpected legacy call"); },
    coverageDuplicationRunner: () => response,
  });
  for (const [status, expected, execution] of [
    ["MEASURED_NOT_RATCHETED", "MEASURED", "PASS"],
    ["MEASUREMENT_FAILED", "NOT_MEASURED", "FAIL"],
  ]) {
    response = { measurementStatus: status, ...(execution === "FAIL" ? { error: "measurement failed" } : {}) };
    const result = await execute("coverage-duplication", { results });
    assert.equal(result.measurementStatus, expected);
    assert.equal(result.executionStatus, execution);
  }

  const file = "apps/web/src/lib/environmental-impact-estimator/cleanmymap-request-usage.ts";
  const webOptions = parseQualitySelectors(["--measure", "--files=" + file], "coverage-duplication");
  const delegated = createQualityProducers({
    root: process.cwd(), auditedSha: "a".repeat(40), options: webOptions,
    legacy: (id) => ({ id, bounded: true }),
    coverageDuplicationRunner: () => { throw new Error("Bounded Web measurement must use its dedicated path"); },
  });
  assert.deepEqual(await delegated("coverage-duplication", { results }), { id: "coverage-duplication", bounded: true });
});

test("targeted type safety excludes non-TypeScript files", async () => {
  const result = await runSelectedQualityAnalysis("type-safety", {
    root: process.cwd(), files: ["scripts/example.mjs", "documentation/example.md"],
  });
  assert.equal(result.measurementStatus, "EXCLUDED_JUSTIFIED");
  assert.equal(result.reason, "NO_APPLICABLE_SOURCE_FILES");
});

test("targeted type safety retains the selected source and its workspace", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-type-selection-"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const git = (...args) => execFileSync("git", args, { cwd: root, env, stdio: "pipe" });
  try {
    git("init");
    const file = "apps/web/src/example.ts";
    fs.mkdirSync(path.join(root, "apps/web/src"), { recursive: true });
    fs.writeFileSync(path.join(root, file), "export const example = 1;\n");
    git("add", file);
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "fixture");
    const result = await runSelectedQualityAnalysis("type-safety", { root, files: [file, "scripts/ignored.mjs"] });
    assert.equal(result.summary.filesInScope, 1);
    assert.deepEqual(result.coverage[0].scopedFilePaths, [file]);
    assert.equal(result.coverage[0].workspace, "web");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("all derives from every general public producer, including future registrations", () => {
  const all = planQualityAudit("all");
  assert.deepEqual(new Set(all.requested), new Set(Object.values(QUALITY_CATALOG).filter((entry) => entry.general && !entry.internal).map((entry) => entry.id)));
  const catalog = { ...QUALITY_CATALOG, future: { id: "future", general: true, internal: false, profiles: ["code"], dependencies: ["complexity"], scopes: ["web"] } };
  assert.ok(planQualityAudit("all", { catalog }).requested.includes("future"));
  assert.ok(planQualityAudit("code", { catalog }).requested.includes("future"));
  assert.ok(!planQualityAudit("testing", { catalog }).requested.includes("future"));
});

test("the thematic profiles have the declared composition", () => {
  assert.deepEqual(QUALITY_PROFILES, ["all", "architecture", "code", "testing", "debt", "integrity", "documentation", "ui", "changed"]);
  for (const [profile, members] of Object.entries(expected)) assert.deepEqual(new Set(planQualityAudit(profile).requested), new Set(members), profile);
  assert.deepEqual(planQualityAudit("changed").requested, planQualityAudit("all").requested);
});

test("dependencies run once before consumers and failures stop dependent producers", async () => {
  const plan = planQualityAudit("testing");
  const calls = [];
  const results = await executeQualityPlan(plan, async (id, context) => {
    calls.push(id);
    for (const dependency of context.producer.dependencies) assert.ok(context.results.has(dependency));
    if (id === "coverage") throw new Error("coverage failed");
    return { measurementStatus: "MEASURED" };
  });
  assert.equal(new Set(calls).size, calls.length);
  assert.ok(!calls.includes("coverage-duplication"));
  assert.equal(results.get("coverage").executionStatus, "FAIL");
  assert.match(results.get("coverage-duplication").error, /coverage/);
  assert.equal(results.get("mutation").executionStatus, "PASS");
  assert.equal(consolidateQualityResults(results, plan.requested).executionStatus, "FAIL");
});

test("cycles and missing dependencies are rejected before execution", () => {
  const entry = { id: "one", general: true, internal: false, profiles: [], scopes: ["web"], dependencies: ["two"] };
  assert.throws(() => planQualityAudit("all", { catalog: { one: entry } }), /Unknown.*two/);
  assert.throws(() => planQualityAudit("all", { catalog: { one: entry, two: { ...entry, id: "two", dependencies: ["one"] } } }), /dependency cycle/);
});

test("runtime and explicit file selection are intersected and empty remains empty", () => {
  const view = { listFiles: () => ["apps/web/src/a.ts", "apps/mobile/a.ts", "scripts/a.mjs", "maintenance/python/a.py", "apps/web/supabase/a.sql"] };
  const options = parseQualitySelectors(["--scope=web", "--files=apps/web/src/a.ts,apps/mobile/a.ts"], "code");
  assert.deepEqual(selectQualityFiles({ root: process.cwd(), view, options }).files, ["apps/web/src/a.ts"]);
  assert.deepEqual(selectQualityFiles({ root: process.cwd(), view, options: parseQualitySelectors(["--files="], "code") }).files, []);
  assert.deepEqual(selectQualityFiles({ root: process.cwd(), view, options: parseQualitySelectors(["--scope=sql"], "code") }).files, ["apps/web/supabase/a.sql"]);
  assert.throws(() => parseQualitySelectors(["--files=../secret"], "code"), /Invalid repository path/);
  assert.throws(() => parseQualitySelectors(["--scope=unknown"], "code"), /Unsupported/);
  assert.throws(() => parseQualitySelectors(["--typo"], "code"), /Unknown/);
});

test("stale and unattributed evidence never become measured", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-evidence-test-"));
  try {
    const file = "report.json";
    const sha = "a".repeat(40);
    assert.equal(exactQualityEvidence(root, file, sha).measurementStatus, "NOT_MEASURED");
    fs.writeFileSync(path.join(root, file), JSON.stringify({ sourceSha: "b".repeat(40), schemaVersion: 1, domains: {} }));
    assert.equal(exactQualityEvidence(root, file, sha).measurementStatus, "STALE");
    fs.writeFileSync(path.join(root, file), JSON.stringify({ sourceSha: sha, candidateSha: sha, provenance: "WORKTREE_LIVE_NOT_ATTRIBUTABLE" }));
    assert.equal(exactQualityEvidence(root, file, sha, { mutation: true }).measurementStatus, "NOT_MEASURED");
    fs.writeFileSync(path.join(root, file), JSON.stringify({ sourceSha: sha, schemaVersion: 1, domains: {} }));
    assert.equal(exactQualityEvidence(root, file, sha).measurementStatus, "NOT_MEASURED");
    fs.writeFileSync(path.join(root, file), JSON.stringify({ sourceSha: sha, schemaVersion: 1, domains: { example: { runtimeFiles: 1, testFiles: 1, runtimeFilesWithDirectTest: 1, runtimeFilesWithoutDirectTest: 0 } } }));
    assert.equal(exactQualityEvidence(root, file, sha).measurementStatus, "MEASURED");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scope exclusions, missing reports and deduplication retain provenance", async () => {
  const plan = planQualityAudit("ui", { scope: "python" });
  const results = await executeQualityPlan(plan, async () => ({ measurementStatus: "MEASURED" }));
  assert.equal(results.get("ui-density").measurementStatus, "EXCLUDED_JUSTIFIED");
  const report = consolidateQualityResults(new Map([
    ["a", { findings: [{ file: "a.ts", rule: "R", line: 1 }] }],
    ["b", { findings: [{ file: "a.ts", rule: "R", line: 1 }] }],
  ]), ["a", "b", "missing"]);
  assert.equal(report.completeness, "PARTIAL");
  assert.equal(report.policyStatus, "NOT_MEASURED");
  assert.deepEqual(report.findings[0].sources, ["a", "b"]);
});

test("an empty targeted profile never calls a legacy scan", async () => {
  const result = await runQualityProfile("changed", {
    snapshot: () => ({ auditedHead: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() }),
    options: parseQualitySelectors(["--files=missing.ts", "--changed"], "changed"),
    root: process.cwd(),
    engine: () => { throw new Error("Unexpected scan"); },
    persist: false,
  });
  assert.equal(result.executionStatus, "PASS");
  assert.ok(result.producers.filter((entry) => entry.id !== "inventory").every((entry) => entry.measurementStatus === "EXCLUDED_JUSTIFIED"));
});

test("targeted source analyzers exclude unsupported files without a repository scan", async () => {
  for (const id of ["maintainability", "type-safety"]) {
    const result = await runSelectedQualityAnalysis(id, { root: process.cwd(), files: ["documentation/README.md"] });
    assert.equal(result.measurementStatus, "EXCLUDED_JUSTIFIED");
  }
  assert.equal(await runSelectedQualityAnalysis("cycles", { root: process.cwd(), files: [] }), null);
});

test("structure projects only a verified complete graph for the exact SHA", () => {
  const rows = [{ file: "apps/web/src/a.ts" }, { file: "apps/web/src/b.ts" }];
  const graph = {
    gitSha: "a".repeat(40), provenance: { verified: true },
    nodes: rows.map(({ file }) => ({ path: file })),
    edges: [{ from: rows[0].file, to: rows[1].file }, { from: rows[0].file, to: rows[1].file }],
    findings: { unresolvedInternal: [], outOfScopeImports: [] },
  };
  assert.equal(projectSharedImportGraph({}, rows, graph, "b".repeat(40)), null);
  assert.equal(projectSharedImportGraph({}, [...rows, { file: "apps/web/src/c.ts" }], graph, graph.gitSha), null);
  const projected = projectSharedImportGraph({}, rows, graph, graph.gitSha);
  assert.equal(projected.edges.length, 1);
  assert.equal(projected.modules[0].importsOut, 1);
  assert.equal(projected.modules[1].importsIn, 1);
});

test("shared producer inputs drive documentation, modularity, debt and integrity projections", async () => {
  const view = {
    listFiles: () => ["scripts/example.mjs"],
    exists: () => true,
    readText: () => JSON.stringify({ exceptions: [] }),
  };
  let views = 0;
  const execute = createQualityProducers({
    root: process.cwd(), auditedSha: "a".repeat(40), runId: "test",
    options: parseQualitySelectors([], "all"),
    repositoryViewFactory: () => { views++; return view; },
    documentationRunner: ({ repositoryViewFactory }) => {
      assert.equal(repositoryViewFactory(), view);
      return { documents: [{ path: "documentation/a.md", internalLinks: { invalid: ["missing.md"] } }] };
    },
    legacy: (id) => ({ id }),
  });
  const results = new Map();
  for (const id of ["inventory", "file-naming", "documentation-maintainability", "reference-drift"]) {
    results.set(id, await execute(id, { results }));
  }
  assert.equal(views, 1);
  assert.equal(results.get("reference-drift").findings[0].link, "missing.md");
  assert.equal(results.get("file-naming").status, "PASS");
  results.set("top-heavy", { rows: [] });
  results.set("structure", { foldersRequiringReview: ["folder"] });
  for (const id of ["cycles", "dead-code", "duplication", "complexity"]) results.set(id, { measurementStatus: "NOT_MEASURED" });
  const modularity = await execute("modularity", { results });
  assert.equal(modularity.measurementStatus, "PARTIAL");
  assert.deepEqual(modularity.foldersRequiringReview, ["folder"]);
  results.set("hotspots", { findings: [{ file: "a.ts", rule: "R" }] });
  results.set("maintainability", { findings: [] });
  results.set("testability", { findings: [] });
  assert.equal((await execute("debt-prioritization", { results })).findings[0].source, "hotspots");
  results.set("scope-integrity", { status: "FAIL" });
  results.set("documentation-governance", { status: "PASS" });
  assert.equal((await execute("quality-integrity", { results })).status, "FAIL");
  assert.deepEqual(await execute("unknown", { results }), { id: "unknown" });
});

test("profile execution propagates a legacy failure and preserves measured scope", async () => {
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  let calls = 0;
  const result = await runQualityProfile("complexity", {
    snapshot: () => ({ auditedHead: sha }),
    options: parseQualitySelectors(["--files=apps/web/src/lib/documentation/public-documentation-registry.ts"], "complexity"),
    engine: async () => { calls++; throw new Error("engine failed"); },
    persist: false,
  });
  assert.equal(calls, 1);
  assert.equal(result.executionStatus, "FAIL");
  assert.equal(result.completeness, "PARTIAL");
  assert.equal(result.producers.find((entry) => entry.id === "complexity").error, "engine failed");
});

test("testability consumes the already validated module and mutation reports", async () => {
  const sha = "a".repeat(40);
  const execute = createQualityProducers({
    root: process.cwd(), auditedSha: sha, options: parseQualitySelectors([], "testing"), legacy: () => ({}),
  });
  const results = new Map([
    ["module-test-metrics", { measurementStatus: "MEASURED", report: { schemaVersion: 4, sourceSha: sha, domains: {} } }],
    ["mutation", { measurementStatus: "STALE", reason: "EVIDENCE_SHA_MISMATCH" }],
  ]);
  const report = await execute("testability", { results });
  assert.equal(report.measurementStatus, "MEASURED");
  assert.equal(report.sources.moduleTestMetrics.state, "PRESENT");
  assert.equal(report.sources.mutation.reason, "EVIDENCE_SHA_MISMATCH");
});

test("complexity measures only explicitly selected TypeScript sources", async () => {
  const file = "apps/web/src/lib/documentation/public-documentation-registry.ts";
  const result = await runQualityProfile("complexity", {
    options: parseQualitySelectors([`--files=${file}`], "complexity"), persist: false,
  });
  assert.equal(result.executionStatus, "PASS");
  assert.deepEqual(result.selection.files, [file]);
  assert.equal(result.producers.find((entry) => entry.id === "complexity").measurementStatus, "MEASURED");
});

test("a persisted targeted profile writes a SHA-scoped report with separate policy and execution results", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-profile-report-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    git("init");
    const file = "apps/web/src/example.ts";
    fs.mkdirSync(path.join(root, "apps/web/src"), { recursive: true });
    fs.writeFileSync(path.join(root, file), "export const example = 1;\n");
    git("add", file);
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "fixture");
    const sha = git("rev-parse", "HEAD");
    const result = await runQualityProfile("complexity", {
      root, snapshot: () => ({ auditedHead: sha }), runId: "fixture-run",
      options: parseQualitySelectors([`--files=${file}`], "complexity"),
      engine: async () => ({ status: "FAIL", measurementStatus: "MEASURED", result: { failures: [] } }),
    });
    assert.equal(result.orchestration.executionStatus, "PASS");
    assert.equal(result.orchestration.policyStatus, "FAIL");
    assert.equal(result.orchestration.completeness, "COMPLETE");
    const report = JSON.parse(fs.readFileSync(result.paths.report, "utf8"));
    assert.equal(report.auditedSha, sha);
    assert.equal(report.profile, "complexity");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("target classification distinguishes code, tests, UI, documentation and configuration", () => {
  for (const [file, target] of [
    ["scripts/example.mjs", "code"], ["apps/web/src/a.test.ts", "test"],
    ["apps/web/src/a.tsx", "ui"], ["apps/mobile/a.ts", "typescript"],
    ["documentation/a.md", "documentation"], ["package.json", "configuration"],
    [".gitignore", "any"],
  ]) assert.equal(matchesQualityTargets(file, [target]), true, target);
  assert.equal(matchesQualityTargets("scripts/a.mjs", ["ui", "test", "unknown"]), false);
  assert.throws(() => parseQualitySelectors(["--base-ref="], "changed"), /Empty base/);
  assert.equal(parseQualitySelectors(["--base-ref=HEAD"], "code").changed, true);
});

test("a real Git selection includes modified and untracked files and reads their live content", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-selection-test-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    git("init");
    fs.mkdirSync(path.join(root, "scripts"));
    fs.writeFileSync(path.join(root, "scripts/a.mjs"), "export const a = 1;\n");
    git("add", "scripts/a.mjs");
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "fixture");
    fs.writeFileSync(path.join(root, "scripts/a.mjs"), "export const a = 2;\n");
    fs.writeFileSync(path.join(root, "scripts/b.mjs"), "export const b = 3;\n");
    const execute = createQualityProducers({
      root, auditedSha: git("rev-parse", "HEAD"), options: parseQualitySelectors(["--changed"], "changed"),
      repositoryViewFactory: () => ({ listFiles: () => ["scripts/a.mjs"] }), legacy: () => ({}),
    });
    const inventory = await execute("inventory", { results: new Map() });
    assert.deepEqual(inventory.selection.files, ["scripts/a.mjs", "scripts/b.mjs"]);
    assert.match(readQualitySources(root, ["scripts/a.mjs"])[0].source, /a = 2/);
    const measured = await runSelectedQualityAnalysis("maintainability", { root, files: ["scripts/a.mjs"] });
    assert.equal(measured.measurementStatus, "MEASURED_NOT_RATCHETED");
    assert.ok(measured.metrics.length >= 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
