import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildCoverageDiagnostics, writeCoverageDiagnostics } from "./coverage-diagnostics.mjs";

const candidateSha = "a".repeat(40);
const baseSha = "b".repeat(40);

test("prioritizes per-file deficits, additional test counts, and uncovered LCOV elements", () => {
  const repositoryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-diagnostics-"));
  try {
    const diagnostic = buildCoverageDiagnostics({
      repositoryRoot,
      candidateSha,
      baseSha,
      method: "vitest-related",
      affectedFiles: ["apps/web/src/lib/session.ts"],
      testExecution: { status: "PASS", exitCode: 0 },
      testReport: {
        numTotalTests: 3,
        numPassedTests: 2,
        numFailedTests: 1,
        testResults: [{ name: path.join(repositoryRoot, "apps/web/src/lib/session.test.ts"), status: "failed" }],
      },
      coverageResult: {
        enforcementStatus: "FAIL",
        candidateFileCoverage: {
          assessments: [{
            file: "src/lib/session.ts",
            domain: "security",
            status: "FAIL",
            metrics: { branches: { covered: 9, total: 20, nominalTarget: 80, acceptedFloor: 75 } },
            failures: [{ metric: "branches", covered: 9, total: 20, target: 80, acceptedFloor: 75, code: "TOLERANCE_EXCEEDED" }],
          }],
        },
        policy: { failures: [{ domain: "business", metric: "lines", covered: 10, total: 20, target: 80, code: "ENFORCE_THRESHOLD_NOT_MET" }] },
      },
      insightScope: {
        state: "MEASURED",
        files: [{
          path: "apps/web/src/lib/session.ts",
          uncoveredLines: [11],
          uncoveredFunctions: ["loadSession"],
          decisionPoints: [
            { line: 11, block: "0", branch: "1", covered: false },
            { line: 12, block: "0", branch: "0", covered: true },
          ],
        }],
      },
      proofStatus: "VALID",
      gateStatus: "FAIL",
      failureCode: "COVERAGE_GATE_FAILED",
    });

    assert.deepEqual(diagnostic.candidate, { sha: candidateSha, baseSha });
    assert.deepEqual(diagnostic.outcome, { tests: "PASS", coverage: "DEFICIT", proof: "VALID", gate: "FAIL", failureCode: "COVERAGE_GATE_FAILED" });
    assert.equal(diagnostic.fileBlockers[0].path, "apps/web/src/lib/session.ts");
    assert.equal(diagnostic.fileBlockers[0].riskFamily, "security");
    assert.deepEqual(diagnostic.fileBlockers[0].blockers[0], {
      metric: "branches", covered: 9, total: 20, threshold: 80, acceptedFloor: 75,
      additionalToPass: 6, additionalToNominal: 7, reason: "TOLERANCE_EXCEEDED",
    });
    assert.deepEqual(diagnostic.fileBlockers[0].uncovered, {
      lines: [11], functions: ["loadSession"], branches: [{ line: 11, block: "0", branch: "1" }],
    });
    assert.deepEqual(diagnostic.familyBlockers, [{
      riskFamily: "business", metric: "lines", covered: 10, total: 20, threshold: 80, additionalToPass: 6, affectedFiles: [],
    }]);
    assert.deepEqual(diagnostic.tests.suites, [{
      path: "apps/web/src/lib/session.test.ts", status: "FAILED", passed: null, failed: null, durationMs: null,
    }]);
  } finally {
    fs.rmSync(repositoryRoot, { recursive: true, force: true });
  }
});

test("keeps invalid proof distinct from measured coverage deficits", () => {
  const repositoryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-proof-diagnostic-"));
  try {
    const diagnostic = buildCoverageDiagnostics({
      repositoryRoot,
      candidateSha,
      baseSha,
      method: "vitest-related",
      testExecution: { status: "PASS", exitCode: 0 },
      insightScope: { state: "EVIDENCE_UNVERIFIED", files: [] },
      proofStatus: "INVALID",
      gateStatus: "FAIL",
      failureCode: "COVERAGE_PROOF_INVALID",
    });
    assert.deepEqual(diagnostic.outcome, { tests: "PASS", coverage: "UNVERIFIED", proof: "INVALID", gate: "FAIL", failureCode: "COVERAGE_PROOF_INVALID" });
    assert.deepEqual(diagnostic.fileBlockers, []);
  } finally {
    fs.rmSync(repositoryRoot, { recursive: true, force: true });
  }
});

test("records failed tests without promoting any previous report to proof", () => {
  const repositoryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-test-failure-"));
  try {
    const diagnostic = buildCoverageDiagnostics({
      repositoryRoot,
      candidateSha,
      baseSha,
      method: "vitest-related",
      testExecution: { status: "FAIL", exitCode: 1 },
      proofStatus: "NOT_CREATED",
      gateStatus: "NOT_RUN",
      failureCode: "VITEST_TESTS_FAILED",
    });
    assert.deepEqual(diagnostic.outcome, { tests: "FAIL", coverage: "NOT_MEASURED", proof: "NOT_CREATED", gate: "NOT_RUN", failureCode: "VITEST_TESTS_FAILED" });
  } finally {
    fs.rmSync(repositoryRoot, { recursive: true, force: true });
  }
});

test("records incremental file classifications and per-iteration durations", () => {
  const repositoryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-incremental-diagnostic-"));
  try {
    const diagnostic = buildCoverageDiagnostics({
      repositoryRoot, candidateSha, baseSha,
      affectedFiles: ["apps/web/src/lib/ready.ts", "apps/web/src/lib/missing.ts"],
      coverageMode: "INCREMENTAL",
      incrementalCoverage: {
        totalFiles: 2,
        compliantFilesRetained: ["src/lib/ready.ts"],
        toleratedFiles: [],
        deficientFiles: ["src/lib/missing.ts"],
        invalidatedProofs: [{ path: "src/lib/missing.ts", reason: "SOURCE_CHANGED" }],
        newlyMeasuredFiles: ["src/lib/ready.ts", "src/lib/missing.ts"],
        measurementsAvoided: 1,
        iterations: [{ iteration: 1, files: ["src/lib/ready.ts", "src/lib/missing.ts"], deficientFiles: ["src/lib/missing.ts"], durationSeconds: 2.5 }],
        durationSeconds: 2.5,
      },
    });
    assert.equal(diagnostic.incremental.totalFiles, 2);
    assert.deepEqual(diagnostic.incremental.compliantFilesRetained, ["src/lib/ready.ts"]);
    assert.deepEqual(diagnostic.incremental.invalidatedProofs, [{ path: "src/lib/missing.ts", reason: "SOURCE_CHANGED" }]);
    assert.equal(diagnostic.incremental.measurementsAvoided, 1);
    assert.equal(diagnostic.incremental.iterations[0].durationSeconds, 2.5);
    assert.equal(diagnostic.incremental.durationSeconds, 2.5);
  } finally { fs.rmSync(repositoryRoot, { recursive: true, force: true }); }
});

test("writes one compact diagnostic beneath the exact candidate publication directory", () => {
  const repositoryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-diagnostic-write-"));
  const publicationRoot = path.join(repositoryRoot, "artifacts", "coverage-publication");
  try {
    const diagnostic = buildCoverageDiagnostics({ repositoryRoot, candidateSha, baseSha, testExecution: { status: "FAIL", exitCode: 1 } });
    const relative = writeCoverageDiagnostics({ repositoryRoot, publicationRoot, candidateSha, diagnostic });
    assert.equal(relative, `artifacts/coverage-publication/${candidateSha}/web/coverage-diagnostics.json`);
    const reportRoot = path.join(publicationRoot, candidateSha, "web");
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(reportRoot, "coverage-diagnostics.json"), "utf8")), diagnostic);
    assert.throws(() => writeCoverageDiagnostics({ repositoryRoot, publicationRoot, candidateSha: "../invalid", diagnostic }), /exact candidate SHA/);
  } finally {
    fs.rmSync(repositoryRoot, { recursive: true, force: true });
  }
});
