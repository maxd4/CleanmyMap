import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readSummaryMetricsByFile, runReceptionCheck } from "./check-reception.mjs";
import { evaluateReception } from "./reception-gate.mjs";

test("reception rejects incomplete execution records even with a permissive artifact verifier", () => {
  const sha = "a".repeat(40);
  const good = { name: "scenario", status: "PASS", exitCode: 0, proofSha: sha,
    command: "node --test", artifactPath: "artifacts/run.json", artifactSha256: "b".repeat(64) };
  const evaluate = (scenario, expectedCandidateSha = sha, verifyExecutionArtifact = () => true) =>
    evaluateReception({ candidateSha: sha, expectedCandidateSha, scenarios: [scenario],
      duplicationRequired: false, verifyExecutionArtifact });
  assert.ok(!evaluate(good).blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
  for (const change of [
    { status: "FAIL" }, { exitCode: 1 }, { proofSha: null }, { proofSha: "c".repeat(40) },
    { command: "" }, { artifactPath: "" }, { artifactSha256: "invalid" },
  ]) {
    assert.ok(evaluate({ ...good, ...change }).blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
  }
  assert.ok(evaluate(good, "invalid").blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
  assert.ok(evaluate(good, sha, () => false).blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
});

test("reception refuses missing, invalid and nonzero duplication counters", () => {
  const sha = "a".repeat(40);
  const clean = { proofSha: sha, proofStatus: "MEASURED", newCloneFingerprints: 0,
    identicalNewTests: 0, unjustifiedModifiedFileClones: 0 };
  for (const [field, value, reason] of [
    ["identicalNewTests", null, "DUPLICATION_NOT_MEASURED"],
    ["identicalNewTests", -1, "MANIPULATED_METRICS_OR_POLICY"],
    ["identicalNewTests", ["duplicate"], "IDENTICAL_NEW_TESTS"],
    ["unjustifiedModifiedFileClones", null, "DUPLICATION_NOT_MEASURED"],
    ["unjustifiedModifiedFileClones", -1, "MANIPULATED_METRICS_OR_POLICY"],
    ["unjustifiedModifiedFileClones", ["clone"], "UNJUSTIFIED_MODIFIED_FILE_DUPLICATION"],
  ]) {
    const result = evaluateReception({ candidateSha: sha, expectedCandidateSha: sha,
      duplicationRequired: true, duplication: { ...clean, [field]: value } });
    assert.ok(result.blockingReasons.includes(reason), `${field}: ${value}`);
  }
});

test("reception compares declared coverage with the actual per-scope summaries", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reception-summaries-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file, content) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  try {
    git("init");
    git("config", "user.name", "fixture");
    git("config", "user.email", "fixture@example.invalid");
    write("base.txt", "base");
    git("add", ".");
    git("commit", "-m", "base");
    const base = git("rev-parse", "HEAD");
    const files = [
      ["apps/web/src/lib/example.ts", "web"],
      ["apps/mobile/src/example.ts", "mobile"],
      ["scripts/example.mjs", "node"],
      ["maintenance/python/src/example.py", "python"],
    ];
    for (const [file, scope] of files) write(file, scope === "python" ? "def value():\n    return 1\n" : "export function value() { return 1; }\n");
    git("add", ".");
    git("commit", "-m", "candidate");
    const sha = git("rev-parse", "HEAD");
    const metric = { covered: 9, total: 10 };
    const coverage = { state: "MEASURED", statements: metric, lines: metric, functions: metric, branches: metric };
    for (const [file, scope] of files) {
      if (scope === "python") {
        write("maintenance/python/coverage.xml", '<coverage><class filename="src/example.py"><lines><line number="1" hits="1" condition-coverage="90% (9/10)"/><line number="2" hits="1"/></lines></class></coverage>');
      } else {
        const summary = scope === "node" ? "scripts/coverage/coverage-summary.json" : `apps/${scope}/coverage/coverage-summary.json`;
        write(summary, JSON.stringify({ total: {}, [file]: { statements: metric, lines: metric, functions: metric, branches: metric } }));
      }
    }
    const declared = files.map(([file, runtime]) => ({ path: file, runtime, instrumentable: true, coverage: structuredClone(coverage) }));
    declared[3].coverage = { state: "MEASURED", lines: { covered: 2, total: 2 }, branches: metric };
    const verifiedScopes = new Set();
    const check = (verified = true) => {
      write("report.json", JSON.stringify({ auditedSha: sha, measurementStatus: "MEASURED", files: declared }));
      return runReceptionCheck({
        repositoryRoot: root, argv: [`--base-ref=${base}`, "--coverage-duplication-report=report.json"],
        // Stub the publication verifier at its boundary; read the actual fixture summaries
        // independently of the declarations being checked.
        validateCovProof: ({ scope, candidateSha }) => {
          verifiedScopes.add(scope);
          return verified && candidateSha === sha
            ? { status: "PASS", root, metricsByFile: readSummaryMetricsByFile(root, scope) }
            : { status: "UNVERIFIED", root };
        },
      }).result;
    };
    const valid = check();
    assert.deepEqual([...verifiedScopes].sort(), ["mobile", "node", "python", "web"]);
    assert.ok(!valid.blockingReasons.includes("COVERAGE_METRICS_TAMPERED"));
    assert.ok(!valid.blockingReasons.includes("COVERAGE_EVIDENCE_UNVERIFIED"));
    assert.ok(check(false).blockingReasons.includes("COVERAGE_EVIDENCE_UNVERIFIED"));
    declared[2].coverage.lines.covered = 10;
    const tampered = check();
    assert.ok(tampered.blockingReasons.includes("COVERAGE_METRICS_TAMPERED"));
    assert.ok(!tampered.blockingReasons.includes("COVERAGE_EVIDENCE_UNVERIFIED"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
