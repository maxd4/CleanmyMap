import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { computeCoverageEnvironmentFingerprint } from "../checks/coverage-evidence.mjs";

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
      coverageMode: context.coverageMode, diffStats: context.diffStats,
      coverageExemption: context.coverageExemption, incrementalCoverage: context.incrementalCoverage,
    });
    return writeCoverageDiagnostics({ repositoryRoot: root, publicationRoot: path.join(root, "diagnostics"), candidateSha, diagnostic });
  };
}

test("createTestManifest returns the same manifest it writes", async () => {
  const root = temporaryRepository();
  try {
    const reportPath = path.join(root, "report.json");
    fs.writeFileSync(reportPath, JSON.stringify({ success: true, numPassedTests: 2, numTotalTests: 2, testResults: [{ name: path.join(root, testPath), status: "passed" }] }));
    const manifest = createTestManifest({
      reportPath, candidateSha, baseSha, method: "vitest-related", repositoryRoot: root, blobHashFn: () => "f".repeat(64),
      execution: {
        status: "PASS", exitCode: 0, elapsedMs: 25, command: "node",
        args: ["node_modules/vitest/vitest.mjs", "related", "src/lib/sample.ts", "--run"],
        cwd: "apps/web", candidateTreeSha: "c".repeat(40),
        selectedRuntimeFiles: ["apps/web/src/lib/sample.ts"],
        environmentFingerprint: computeCoverageEnvironmentFingerprint({ environment: { ...process.env, CI: "true" } }),
      },
    });
    assert.equal(manifest.testCount, 2);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "apps/web/coverage/coverage-targeted-tests.json"), "utf8")), manifest);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("failed Vitest preserves LCOV details as explicitly unattested observations", async () => {
  const root = temporaryRepository();
  try {
    const seen = [];
    let behavioralProofWrites = 0;
    await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      runVitest: () => syntheticVitest(root, { failing: true }),
      writeBehavioralValidationProof: () => { behavioralProofWrites += 1; },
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
    assert.equal(behavioralProofWrites, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a stale Vitest report cannot produce a behavioral proof", async () => {
  const root = temporaryRepository();
  let behavioralProofWrites = 0;
  const seen = [];
  try {
    const vitest = syntheticVitest(root);
    const reportStat = fs.statSync(vitest.reportPath);
    vitest.priorReportStats = new Map([[vitest.reportPath, reportStat]]);
    vitest.startedAt = Date.now() + 60_000;
    const result = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      runVitest: () => vitest,
      writeBehavioralValidationProof: () => { behavioralProofWrites += 1; },
      persistDiagnostic: diagnosticWriter(root, seen),
    } });
    assert.equal(result.testExecution.status, "RUNNER_FAILURE");
    assert.equal(result.failureCode, "VITEST_EXECUTION_FAILED");
    assert.equal(result.testReport, null);
    assert.equal(behavioralProofWrites, 0);
    assert.equal(seen.length, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("suspended runner keeps behavioral tests and does not require V8 evidence", async () => {
  const root = temporaryRepository();
  try {
    const seen = [];
    let evidenceWrites = 0;
    let proofWrites = 0;
    const dependencies = {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      runVitest: () => syntheticVitest(root),
      writeCoverageEvidence: () => { evidenceWrites += 1; },
      writeCoveragePublicationProof: () => { proofWrites += 1; },
      runCoveragePublicationGate: () => ({ status: "OBSERVE" }),
      readCoverageInsights: () => null,
      persistDiagnostic: diagnosticWriter(root, seen),
    };
    const result = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies });
    assert.equal(result.testExecution.status, "PASS");
    assert.equal(result.gateStatus, "PASS");
    assert.equal(result.proofStatus, "SUSPENDED");
    assert.equal(evidenceWrites, 0);
    assert.equal(proofWrites, 0);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].candidateSha, candidateSha);
    assert.equal(seen[0].baseSha, baseSha);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("suspended full suite can measure fresh V8 reports without activating the coverage gate", async () => {
  const root = temporaryRepository();
  try {
    const seen = [];
    let coverageEnabled = false;
    let evidenceWrites = 0;
    let publicationProofWrites = 0;
    let gateCalls = 0;
    const result = await runTargetedWebCoverage({ root, argv: [
      `--base-ref=${baseSha}`, "--full-suite", "--measure",
    ], env: {}, dependencies: {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      runVitest: (options) => {
        coverageEnabled = options.coverageEnabled;
        for (const [file, contents] of [["coverage-summary.json", "{}"], ["lcov.info", "TN:\\n"], ["coverage-final.json", "{}"]]) {
          fs.writeFileSync(path.join(root, "apps/web/coverage", file), contents);
        }
        return { ...syntheticVitest(root), coverageGenerated: true };
      },
      writeCoverageEvidence: () => { evidenceWrites += 1; },
      writeCoveragePublicationProof: () => { publicationProofWrites += 1; },
      runCoveragePublicationGate: () => { gateCalls += 1; return { status: "OBSERVE" }; },
      readCoverageInsights: () => null,
      persistDiagnostic: diagnosticWriter(root, seen),
    } });
    assert.equal(coverageEnabled, true);
    assert.equal(result.testExecution.status, "PASS");
    assert.equal(result.measurementStatus, "OBSERVED");
    assert.equal(result.proofStatus, "SUSPENDED");
    assert.equal(evidenceWrites, 1);
    assert.equal(publicationProofWrites, 1);
    assert.equal(gateCalls, 1);
    assert.equal(seen.length, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("voluntary zone measurement stays separate from FULL publication policy", async () => {
  const root = temporaryRepository();
  const coverageRoot = path.join(root, "apps/web/coverage");
  const canonicalRoot = path.join(root, "canonical");
  fs.mkdirSync(canonicalRoot, { recursive: true });
  let gateCalls = 0;
  let publicationProofWrites = 0;
  try {
    const result = await runTargetedWebCoverage({ root, argv: [
      `--base-ref=${baseSha}`, "--measure-only", "--zone-files=src/lib/sample.ts", "--full-suite",
    ], env: { CMM_CANONICAL_REPO_ROOT: canonicalRoot }, dependencies: {
      coveragePolicy: { suspension: { active: false } },
      gitText: (args) => args[0] === "status" ? "" : args[0] === "rev-parse" && args[1] === "--verify" ? baseSha : candidateSha,
      blobHash: () => "a".repeat(64),
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      getCandidateDiffFiles: () => ["apps/web/src/lib/sample.ts"],
      getCumulativeGitDiffStats: () => ({ added: 1, deleted: 0, total: 1, binaryFiles: 0, generatedOrLockfiles: 0 }),
      runVitest: (options) => {
        assert.equal(options.fullSuite, false);
        assert.equal(options.coverageEnabled, true);
        for (const [file, contents] of [["coverage-summary.json", "{}"], ["lcov.info", "TN:\n"], ["coverage-final.json", "{}"]]) {
          fs.writeFileSync(path.join(coverageRoot, file), contents);
        }
        return { ...syntheticVitest(root), coverageGenerated: true };
      },
      createTestManifest: () => ({ schemaVersion: 1, candidateSha, baseSha, method: "vitest-zone-observation", success: true,
        testCount: 2, testFiles: [{ path: testPath, sha256: "b".repeat(64) }] }),
      writeBehavioralValidationProof: () => {},
      writeCoverageEvidence: () => {},
      writeCoveragePublicationProof: () => { publicationProofWrites += 1; },
      runCoveragePublicationGate: () => { gateCalls += 1; return { status: "PASS" }; },
      readCoverageInsights: () => null,
      persistDiagnostic: () => null,
    } });
    assert.equal(result.method, "vitest-zone-observation");
    assert.equal(result.coverageMode, "VOLUNTARY_OBSERVATION");
    assert.equal(result.measurementStatus, "OBSERVED");
    assert.equal(result.gateStatus, "NOT_APPLICABLE");
    assert.equal(gateCalls, 0);
    assert.equal(publicationProofWrites, 0);
    assert.ok(result.observationPath.startsWith(path.join(canonicalRoot, "artifacts", "coverage-publication")));
    const observation = JSON.parse(fs.readFileSync(result.observationPath, "utf8"));
    assert.equal(observation.candidateSha, candidateSha);
    assert.equal(observation.baseSha, baseSha);
    assert.equal(observation.status, "OBSERVED");
    assert.equal(observation.gateStatus, "NOT_APPLICABLE");
    assert.equal(observation.enforcement, "SUSPENDED");
    assert.ok(observation.artifacts.some((artifact) => artifact.file === "coverage-final.json"));
    assert.ok(observation.artifacts.some((artifact) => artifact.file === "coverage-targeted-tests.json"));
    assert.equal(fs.existsSync(path.join(root, "apps/web/coverage/coverage-publication-proof.json")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a voluntary zone with no executable consumer tests fails with an explicit diagnostic", async () => {
  const root = temporaryRepository();
  const seen = [];
  try {
    const coveragePath = path.join(root, "apps/web/coverage/coverage-related-results.json");
    const result = await runTargetedWebCoverage({ root, argv: [
      `--base-ref=${baseSha}`, "--measure-only", "--zone-files=src/lib/sample.ts",
    ], env: {}, dependencies: {
      coveragePolicy: { suspension: { active: true } },
      gitText: (args) => args[0] === "status" ? "" : candidateSha,
      blobHash: () => "a".repeat(64),
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      runVitest: () => {
        fs.writeFileSync(coveragePath, JSON.stringify({ success: false, numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, testResults: [] }));
        return { reportPath: coveragePath, startedAt: Date.now() - 1000, exitCode: 1, launchFailed: false, status: "FAIL", priorReportStats: new Map(), elapsedMs: 1 };
      },
      persistDiagnostic: diagnosticWriter(root, seen),
    } });
    assert.equal(result.failureCode, "VOLUNTARY_ZONE_HAS_NO_CONSUMER_TESTS");
    assert.equal(result.testExecution.status, "RUNNER_FAILURE");
    assert.equal(seen.at(-1).failureCode, "VOLUNTARY_ZONE_HAS_NO_CONSUMER_TESTS");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("active mode skips V8 for a 99-line lot while preserving the behavioral test run and exemption diagnostics", async () => {
  const root = temporaryRepository();
  let coverageEnabled = null;
  const seen = [];
  try {
    const context = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      coveragePolicy: { suspension: { active: false } },
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      getCandidateDiffFiles: () => ["apps/web/src/lib/sample.ts"],
      getCumulativeGitDiffStats: () => ({ added: 50, deleted: 49, total: 99, binaryFiles: 0, generatedOrLockfiles: 0 }),
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      runVitest: (options) => { coverageEnabled = options.coverageEnabled; return syntheticVitest(root); },
      runCoveragePublicationGate: () => ({ status: "EXEMPT_SMALL_DIFF" }),
      readCoverageInsights: () => null,
      persistDiagnostic: diagnosticWriter(root, seen),
    } });
    const output = JSON.parse(fs.readFileSync(path.join(root, "diagnostics", candidateSha, "web/coverage-diagnostics.json"), "utf8"));
    assert.equal(coverageEnabled, false);
    assert.equal(context.testExecution.status, "PASS");
    assert.equal(context.gateStatus, "EXEMPT_SMALL_DIFF");
    assert.equal(context.proofStatus, "EXEMPT_SMALL_DIFF");
    assert.equal(output.outcome.coverage, "EXEMPT_SMALL_DIFF");
    assert.equal(output.diffStats.total, 99);
    assert.equal(output.coverageExemption.reason, "CUMULATIVE_DIFF_BELOW_100_ADDED_AND_DELETED_LINES");
    assert.deepEqual(seen.map((entry) => entry.candidateSha), [candidateSha]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("active mode includes V8 at 100 cumulative lines", async () => {
  const root = temporaryRepository();
  let coverageEnabled = null;
  let evidenceWrites = 0;
  try {
    const context = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      coveragePolicy: { suspension: { active: false } },
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      getCandidateDiffFiles: () => ["apps/web/src/lib/sample.ts"],
      getCumulativeGitDiffStats: () => ({ added: 100, deleted: 0, total: 100, binaryFiles: 0, generatedOrLockfiles: 0 }),
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      findReusableWebCoverageProof: () => null,
      runVitest: (options) => { coverageEnabled = options.coverageEnabled; return syntheticVitest(root); },
      createTestManifest: () => ({ schemaVersion: 1, method: "vitest-related", candidateSha, baseSha, success: true, testCount: 2, testFileCount: 1, testFiles: [{ path: testPath, sha256: "c".repeat(64) }] }),
      writeCoverageEvidence: () => { evidenceWrites += 1; },
      writeCoveragePublicationProof: () => {},
      runCoveragePublicationGate: () => ({ status: "PASS" }),
      readCoverageInsights: () => null,
      persistDiagnostic: () => null,
    } });
    assert.equal(coverageEnabled, true);
    assert.equal(context.coverageMode, "INCREMENTAL");
    assert.equal(context.gateStatus, "PASS");
    assert.equal(evidenceWrites, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("active V8 iteration retains a conforming file and reruns only the deficit", async () => {
  const root = temporaryRepository();
  const calls = [];
  let gateCalls = 0;
  const writeReports = ({ first = 80, second = 30 } = {}) => {
    const coverage = path.join(root, "apps/web/coverage");
    const makeRow = (covered) => ({
      statements: { covered, total: 100, skipped: 0, pct: covered },
      branches: { covered, total: 100, skipped: 0, pct: covered },
      functions: { covered, total: 100, skipped: 0, pct: covered },
      lines: { covered, total: 100, skipped: 0, pct: covered },
    });
    fs.writeFileSync(path.join(coverage, "coverage-summary.json"), JSON.stringify({
      "src/lib/sample.ts": makeRow(first), "src/lib/other.ts": makeRow(second), total: makeRow(first + second),
    }));
    fs.writeFileSync(path.join(coverage, "lcov.info"), ["src/lib/sample.ts", "src/lib/other.ts"].map((file) =>
      `TN:\nSF:${file}\nDA:1,1\nLF:1\nLH:1\nend_of_record\n`).join(""));
  };
  try {
    const context = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      coveragePolicy: { suspension: { active: false } },
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      getCandidateDiffFiles: () => ["apps/web/src/lib/sample.ts", "apps/web/src/lib/other.ts"],
      getCumulativeGitDiffStats: () => ({ added: 100, deleted: 0, total: 100, binaryFiles: 0, generatedOrLockfiles: 0 }),
      resolveRuntimeFiles: () => ["src/lib/sample.ts", "src/lib/other.ts"],
      findReusableWebCoverageProof: () => null,
      runVitest: (options) => {
        calls.push({ files: [...options.files], coverageEnabled: options.coverageEnabled });
        writeReports(calls.length === 1 ? { first: 80, second: 30 } : { first: 1, second: 80 });
        return { ...syntheticVitest(root), coverageGenerated: true };
      },
      blobHash: () => "d".repeat(64),
      computeConfigurationFingerprint: () => "e".repeat(64),
      createTestManifest: () => ({ schemaVersion: 1, method: "vitest-related", candidateSha, baseSha, success: true, testCount: 2, testFileCount: 1, testFiles: [{ path: testPath, sha256: "c".repeat(64) }] }),
      writeCoverageEvidence: () => {},
      writeCoveragePublicationProof: () => {},
      runCoveragePublicationGate: (input) => {
        gateCalls += 1;
        const deficient = gateCalls === 1;
        input.onCoverageResult({ result: { candidateFileCoverage: { assessments: [
          { file: "src/lib/sample.ts", status: "PASS", failures: [] },
          { file: "src/lib/other.ts", status: deficient ? "FAIL" : "PASS", failures: deficient ? [{ metric: "lines" }] : [] },
        ] } } });
        return deficient ? null : { status: "PASS" };
      },
      readCoverageInsights: () => null,
      persistDiagnostic: () => null,
    } });
    assert.deepEqual(calls.map((entry) => entry.files), [["src/lib/sample.ts", "src/lib/other.ts"], ["src/lib/other.ts"]]);
    assert.equal(calls.every((entry) => entry.coverageEnabled), true);
    assert.equal(gateCalls, 2);
    assert.deepEqual(context.incrementalCoverage.compliantFilesRetained, ["src/lib/sample.ts"]);
    assert.deepEqual(context.incrementalCoverage.deficientFiles, []);
    assert.equal(context.incrementalCoverage.measurementsAvoided, 1);
    assert.equal(context.gateStatus, "PASS");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("an exact-tree reusable proof still reruns behavioral tests without V8", async () => {
  const root = temporaryRepository();
  let coverageEnabled = null;
  let gateCalls = 0;
  try {
    const context = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      coveragePolicy: { suspension: { active: false } },
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      getCandidateDiffFiles: () => ["apps/web/src/lib/sample.ts"],
      getCumulativeGitDiffStats: () => ({ added: 100, deleted: 0, total: 100, binaryFiles: 0, generatedOrLockfiles: 0 }),
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      findReusableWebCoverageProof: () => ({ proof: {}, root: path.join(root, "previous-proof"), attestedCandidateSha: "c".repeat(40) }),
      runVitest: (options) => { coverageEnabled = options.coverageEnabled; return syntheticVitest(root); },
      createTestManifest: () => ({ schemaVersion: 1, method: "vitest-related", candidateSha, baseSha, success: true, testCount: 2, testFileCount: 1, testFiles: [{ path: testPath, sha256: "c".repeat(64) }] }),
      runCoveragePublicationGate: () => { gateCalls += 1; return { status: "PASS" }; },
      readCoverageInsights: () => null,
      persistDiagnostic: () => null,
    } });
    assert.equal(coverageEnabled, false);
    assert.equal(gateCalls, 1);
    assert.equal(context.testExecution.status, "PASS");
    assert.equal(context.gateStatus, "PASS");
    assert.equal(context.proofStatus, "VALID");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("coverage insights use the real evidence validator", async () => {
  const root = temporaryRepository();
  try {
    const scope = readCoverageInsights(root, candidateSha, root);
    assert.equal(scope.state, "EVIDENCE_UNVERIFIED");
    assert.ok(scope.diagnostics.some((entry) => entry.code === "COVERAGE_EVIDENCE_UNVERIFIED"));
    assert.equal(scope.files[0].path, "apps/web/src/lib/sample.ts");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("an existing V8 proof does not suppress behavior tests during suspension", async () => {
  const root = temporaryRepository();
  const proof = path.join(root, "artifacts/coverage-publication", candidateSha, "web/coverage-publication-proof.json");
  fs.mkdirSync(path.dirname(proof), { recursive: true });
  fs.writeFileSync(proof, "{}\n");
  let gateInput;
  let testRuns = 0;
  try {
    const context = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      runCoveragePublicationGate: (input) => { gateInput = input; return { status: "OBSERVE" }; },
      runVitest: () => { testRuns += 1; return syntheticVitest(root); },
      readCoverageInsights: () => null,
      persistDiagnostic: diagnosticWriter(root, []),
    } });
    assert.equal(context.testExecution.status, "PASS");
    assert.equal(context.proofStatus, "SUSPENDED");
    assert.equal(testRuns, 1);
    assert.equal(gateInput.candidateSha, candidateSha);
    assert.equal(gateInput.baseRef, baseSha);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("an exact behavioral proof plus the applicable coverage gate avoids duplicate tests", async () => {
  const root = temporaryRepository();
  let testRuns = 0;
  try {
    const context = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
      gitText: ([, ref]) => ref === "HEAD" ? candidateSha : baseSha,
      resolveRuntimeFiles: () => ["src/lib/sample.ts"],
      verifyBehavioralValidationProof: () => ({ verified: true, proof: { testCount: 2, testFiles: [{ path: testPath, sha256: "f".repeat(64) }] } }),
      runCoveragePublicationGate: () => ({ status: "OBSERVE" }),
      runVitest: () => { testRuns += 1; throw new Error("exact behavior proof should be reused"); },
      readCoverageInsights: () => null,
      persistDiagnostic: () => null,
    } });
    assert.equal(context.testExecution.status, "PASS");
    assert.equal(context.testExecution.reused, true);
    assert.equal(context.proofStatus, "SUSPENDED");
    assert.equal(testRuns, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("an empty instrumentable scope skips Vitest but still executes the publication gate", async () => {
  const root = temporaryRepository();
  let gateCalls = 0;
  let vitestCalls = 0;
  try {
    const context = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies: {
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
