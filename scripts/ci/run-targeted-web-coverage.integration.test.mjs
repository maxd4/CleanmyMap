import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildCoverageDiagnostics, writeCoverageDiagnostics } from "./coverage-diagnostics.mjs";
import { createTestManifest, readCoverageInsights, runTargetedWebCoverage } from "./run-targeted-web-coverage.mjs";

const candidateSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const testPath = "apps/web/src/lib/sample.test.ts";

function temporaryRepository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-runner-"));
  const coverage = path.join(root, "apps/web/coverage");
  fs.mkdirSync(path.join(root, "apps/web/src/lib"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps/web/src/lib/sample.ts"), "export function doThing(value) { return value ? 1 : 0; }\n");
  fs.mkdirSync(coverage, { recursive: true });
  fs.writeFileSync(path.join(coverage, "coverage-summary.json"), JSON.stringify({
    "src/lib/sample.ts": {
      statements: { total: 4, covered: 2, skipped: 0, pct: 50 },
      branches: { total: 2, covered: 1, skipped: 0, pct: 50 },
      functions: { total: 1, covered: 0, skipped: 0, pct: 0 },
      lines: { total: 4, covered: 2, skipped: 0, pct: 50 },
    },
    total: {
      statements: { total: 4, covered: 2, skipped: 0, pct: 50 },
      branches: { total: 2, covered: 1, skipped: 0, pct: 50 },
      functions: { total: 1, covered: 0, skipped: 0, pct: 0 },
      lines: { total: 4, covered: 2, skipped: 0, pct: 50 },
    },
  }));
  fs.writeFileSync(path.join(coverage, "lcov.info"), [
    "TN:", "SF:src/lib/sample.ts", "FN:1,doThing", "FNDA:0,doThing", "FNF:1", "FNH:0",
    "DA:1,1", "DA:2,0", "DA:3,1", "DA:4,0", "BRDA:2,0,0,0", "BRDA:2,0,1,1",
    "LF:4", "LH:2", "end_of_record", "",
  ].join("\n"));
  return root;
}

function syntheticVitest(root, { failing = false } = {}) {
  const reportPath = path.join(root, "apps/web/coverage/coverage-related-results.json");
  fs.writeFileSync(reportPath, JSON.stringify({
    success: !failing, numTotalTests: 2, numPassedTests: failing ? 1 : 2, numFailedTests: failing ? 1 : 0,
    testResults: [{ name: path.join(root, testPath), status: failing ? "failed" : "passed", assertionResults: [] }],
  }));
  return { reportPath, startedAt: Date.now() - 1000, exitCode: failing ? 1 : 0, launchFailed: false, priorReportStats: new Map() };
}

function diagnosticWriter(root, seen) {
  return (context) => {
    seen.push(context);
    const diagnostic = buildCoverageDiagnostics({
      repositoryRoot: root, candidateSha: context.candidateSha, baseSha: context.baseSha,
      method: context.method, affectedFiles: context.files.map((file) => `apps/web/${file}`),
      testExecution: context.testExecution, testReport: context.testReport, testManifest: context.testManifest,
      coverageResult: context.coverageResult, insightScope: context.insightScope,
      proofStatus: context.proofStatus, gateStatus: context.gateStatus, failureCode: context.failureCode,
    });
    return writeCoverageDiagnostics({ repositoryRoot: root, publicationRoot: path.join(root, "diagnostics"), candidateSha, diagnostic });
  };
}

test("createTestManifest returns the same manifest it writes", () => {
  const root = temporaryRepository();
  try {
    const reportPath = path.join(root, "report.json");
    fs.writeFileSync(reportPath, JSON.stringify({ success: true, numPassedTests: 2, numTotalTests: 2, testResults: [{ name: path.join(root, testPath), status: "passed" }] }));
    const manifest = createTestManifest({ reportPath, candidateSha, baseSha, method: "vitest-related", repositoryRoot: root, blobHashFn: () => "f".repeat(64) });
    assert.equal(manifest.testCount, 2);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "apps/web/coverage/coverage-targeted-tests.json"), "utf8")), manifest);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("failed Vitest preserves LCOV details as explicitly unattested observations", () => {
  const root = temporaryRepository();
  try {
    const seen = [];
    runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      runVitest: () => syntheticVitest(root, { failing: true }),
      persistDiagnostic: diagnosticWriter(root, seen),
    } });
    const output = JSON.parse(fs.readFileSync(path.join(root, "diagnostics", candidateSha, "web/coverage-diagnostics.json"), "utf8"));
    assert.equal(output.outcome.tests, "FAIL");
    assert.equal(output.outcome.coverage, "UNVERIFIED");
    assert.equal(output.fileObservations[0].path, "apps/web/src/lib/sample.ts");
    assert.equal(output.fileObservations[0].status, "OBSERVED_UNATTESTED");
    assert.deepEqual(output.fileObservations[0].uncovered.lines, [2, 4]);
    assert.equal(output.fileObservations[0].uncovered.branches.length, 1);
    assert.equal(seen[0].candidateSha, candidateSha);
    assert.equal(seen[0].baseSha, baseSha);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("each proof creation exception still persists an invalid-proof diagnostic", async (t) => {
  for (const failedWriter of ["manifest", "evidence", "publication proof"]) {
    await t.test(failedWriter, () => {
      const root = temporaryRepository();
      try {
        const seen = [];
        const fail = () => { throw new Error(`${failedWriter} write failed`); };
        const dependencies = {
          gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
          resolveRuntimeFiles: () => ["src/lib/sample.ts"],
          runVitest: () => syntheticVitest(root),
          writeCoverageEvidence: () => {},
          runCoveragePublicationGate: () => {},
          readCoverageInsights: () => null,
          persistDiagnostic: diagnosticWriter(root, seen),
        };
        if (failedWriter === "manifest") dependencies.createTestManifest = fail;
        else {
          dependencies.createTestManifest = () => ({ success: true, testCount: 2, testFiles: [{ path: testPath }] });
          if (failedWriter === "evidence") dependencies.writeCoverageEvidence = fail;
          else dependencies.writeCoveragePublicationProof = fail;
        }
        runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies });
        assert.equal(seen.length, 1);
        assert.equal(seen[0].proofStatus, "INVALID");
        assert.ok(seen[0].failureCode);
        assert.equal(seen[0].candidateSha, candidateSha);
        assert.equal(seen[0].baseSha, baseSha);
      } finally { fs.rmSync(root, { recursive: true, force: true }); }
    });
  }
});

test("coverage insights use the real evidence validator", () => {
  const root = temporaryRepository();
  try {
    const scope = readCoverageInsights(root, candidateSha, root);
    assert.equal(scope.state, "EVIDENCE_UNVERIFIED");
    assert.ok(scope.diagnostics.some((entry) => entry.code === "COVERAGE_EVIDENCE_UNVERIFIED"));
    assert.equal(scope.files[0].path, "apps/web/src/lib/sample.ts");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("an existing proof is reused only after the canonical gate accepts candidate and base", () => {
  const root = temporaryRepository();
  const proof = path.join(root, "artifacts/coverage-publication", candidateSha, "web/coverage-publication-proof.json");
  fs.mkdirSync(path.dirname(proof), { recursive: true });
  fs.writeFileSync(proof, "{}\n");
  let gateInput;
  try {
    const context = runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => { throw new Error("proof reuse must precede Vitest scope work"); },
      runCoveragePublicationGate: (input) => { gateInput = input; return { status: "PASS" }; },
      runVitest: () => { throw new Error("a conforming exact proof must prevent a redundant campaign"); },
      readCoverageInsights: () => null,
      persistDiagnostic: () => null,
    } });
    assert.equal(context.testExecution.status, "REUSED_PROOF");
    assert.equal(context.proofStatus, "VALID");
    assert.equal(gateInput.candidateSha, candidateSha);
    assert.equal(gateInput.baseRef, baseSha);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("an empty instrumentable scope skips Vitest but still executes the publication gate", () => {
  const root = temporaryRepository();
  let gateCalls = 0;
  let vitestCalls = 0;
  try {
    const context = runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => [],
      runCoveragePublicationGate: () => { gateCalls += 1; return { status: "NOT_REQUIRED" }; },
      runVitest: () => { vitestCalls += 1; throw new Error("empty scope must not start Vitest"); },
      readCoverageInsights: () => null,
      persistDiagnostic: () => null,
    } });
    assert.equal(context.testExecution.status, "NOT_RUN");
    assert.equal(context.gateStatus, "PASS");
    assert.equal(context.proofStatus, "NOT_REQUIRED");
    assert.equal(gateCalls, 1);
    assert.equal(vitestCalls, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
