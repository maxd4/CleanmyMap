import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildJscpdArguments,
  canonicalizeJscpdOccurrencePath,
  canonicalizeJscpdReports,
  classifyCloneRuntimeAttribution,
  compareDuplicationMetrics,
  computeDuplicationPolicyFingerprint,
  DUPLICATION_GRACE,
  DUPLICATION_MIN_LINES,
  DUPLICATION_MIN_TOKENS,
  DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
  DUPLICATION_POLICY_FINGERPRINT,
  DUPLICATION_POLICY_VERSION,
  DUPLICATION_SCOPES,
  DUPLICATION_TARGET_PERCENTAGE,
  DUPLICATION_TOOL,
  DUPLICATION_TOOL_VERSION,
  duplicationRuntimeForPath,
  evaluateDuplicationTarget,
  findDuplicationPathMatches,
  isPathAdmissibleForDuplicationScope,
  listGitCandidateFiles,
  nativeBaselineFingerprintCount,
  readJscpdFingerprints,
  readJscpdMetrics,
  readJscpdOccurrences,
  resolveDuplicationPath,
  summarizeDuplicationByRuntime,
  validateDuplicationJustificationsRegistry,
  validateDuplicationMetricsBaseline,
} from "./duplication-policy.mjs";
import { formatDuplicationReport, parseExecutedJscpdVersion, runDuplicationPolicy, runScope, verifyExecutedJscpdVersion } from "./check-duplication.mjs";

const BASELINE = {
  schemaVersion: 2,
  sourceCommit: "0edc4931d06764998018372b4df7a2b0ca2349ce",
  tool: DUPLICATION_TOOL,
  toolVersion: DUPLICATION_TOOL_VERSION,
  minLines: DUPLICATION_MIN_LINES,
  minTokens: DUPLICATION_MIN_TOKENS,
  policyFingerprint: DUPLICATION_POLICY_FINGERPRINT,
  scopes: {
    runtime: { files: 10, lines: 1000, tokens: 10000, clones: 2, fingerprints: 2, duplicatedLines: 20, duplicatedTokens: 200, percentage: 2, percentageTokens: 2 },
    tests: { files: 10, lines: 10000, tokens: 100000, clones: 3, fingerprints: 3, duplicatedLines: 300, duplicatedTokens: 3000, percentage: 3, percentageTokens: 3 },
    "fixtures/data": { files: 1, lines: 100, tokens: 1000, clones: 0, fingerprints: 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0 },
    "sql-tests": { files: 2, lines: 200, tokens: 2000, clones: 0, fingerprints: 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0 },
  },
};

const NATIVE_BASELINES = {
  runtime: { version: 1, fingerprints: { "a1b2c3d4e5f60718": 1 } },
  tests: { version: 1, fingerprints: { "b1c2d3e4f5061728": 1, "c1d2e3f405162738": 1 } },
  "fixtures/data": { version: 1, fingerprints: {} },
  "sql-tests": { version: 1, fingerprints: {} },
};
const CURRENT_JUSTIFICATIONS = JSON.parse(readFileSync(path.join(import.meta.dirname, "duplication-justifications.json"), "utf8"));

test("une projection de duplication scoped sépare le verdict applicatif du ratchet transverse", () => {
  const formatted = formatDuplicationReport({
    scope: "mobile",
    results: [{
      scopeName: "runtime",
      metrics: { clones: 1, duplicatedLines: 10, lines: 100, percentage: 10, duplicatedTokens: 20, tokens: 200, newClones: 0 },
      comparison: { status: "FAIL", deltas: {}, failures: ["global finding"] },
      applicationComparison: { status: "PASS", deltas: {}, failures: [], newFingerprints: [] },
    }],
    attributedResults: [{ scopeName: "runtime", occurrencePairs: 2 }],
  });
  assert.match(formatted, /mobile projection/);
  assert.match(formatted, /application status=PASS/);
  assert.match(formatted, /transverse status=FAIL/);
});

test("stable duplication baseline passes and a lower percentage is accepted", () => {
  validateDuplicationMetricsBaseline(BASELINE);
  assert.equal(
    compareDuplicationMetrics({ clones: 2, lines: 1000, tokens: 10000, duplicatedLines: 20, duplicatedTokens: 200 }, BASELINE.scopes.runtime).status,
    "PASS",
  );
});

test("the three percent target uses raw line and token fractions", () => {
  const exact = evaluateDuplicationTarget({ lines: 100, tokens: 200, duplicatedLines: 3, duplicatedTokens: 6 });
  assert.equal(exact.status, "TARGET_MET");
  assert.equal(exact.lineRatio, 0.03);
  assert.equal(exact.tokenRatio, 0.03);
  const above = evaluateDuplicationTarget({ lines: 100, tokens: 200, duplicatedLines: 4, duplicatedTokens: 6 });
  assert.equal(above.status, "NOT_READY_FOR_3_PERCENT_ENFORCEMENT");
  assert.equal(above.lineStatus, "NOT_READY_FOR_3_PERCENT_ENFORCEMENT");
  assert.equal(above.tokenStatus, "TARGET_MET");
  assert.equal(exact.targetPercentage, DUPLICATION_TARGET_PERCENTAGE * 100);
});

test("current policy fingerprint is persisted and accepted", () => {
  assert.equal(validateDuplicationMetricsBaseline({ ...BASELINE }).policyFingerprint, DUPLICATION_POLICY_FINGERPRINT);
});

test("policy fingerprint mismatch makes the metrics baseline stale", () => {
  assert.throws(() => validateDuplicationMetricsBaseline({ ...BASELINE, policyFingerprint: "0".repeat(64) }), /policy fingerprint/);
});

test("semantic policy changes produce a different fingerprint", () => {
  const descriptor = {
    version: DUPLICATION_POLICY_VERSION,
    tool: DUPLICATION_TOOL,
    toolVersion: DUPLICATION_TOOL_VERSION,
    minLines: DUPLICATION_MIN_LINES,
    minTokens: DUPLICATION_MIN_TOKENS,
    newCloneFingerprintsBlocking: DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
    scopes: DUPLICATION_SCOPES,
    grace: DUPLICATION_GRACE,
  };
  assert.notEqual(
    computeDuplicationPolicyFingerprint({ ...descriptor, minLines: descriptor.minLines + 1 }),
    DUPLICATION_POLICY_FINGERPRINT,
  );
  const changedRuntime = {
    ...DUPLICATION_SCOPES.runtime,
    ignores: [...DUPLICATION_SCOPES.runtime.ignores, "**/policy-test-exclusion/**"],
  };
  assert.notEqual(
    computeDuplicationPolicyFingerprint({ ...descriptor, scopes: { ...DUPLICATION_SCOPES, runtime: changedRuntime } }),
    DUPLICATION_POLICY_FINGERPRINT,
  );
});

test("missing or malformed policy fingerprints fail explicitly", () => {
  assert.throws(() => validateDuplicationMetricsBaseline({ ...BASELINE, policyFingerprint: undefined }), /policy fingerprint/);
  assert.throws(() => validateDuplicationMetricsBaseline({ ...BASELINE, policyFingerprint: "not-a-sha256" }), /policy fingerprint/);
});

test("new blocks and percentage increases fail the duplication ratchet", () => {
  const comparison = compareDuplicationMetrics(
    { clones: 3, lines: 1000, tokens: 10000, duplicatedLines: 101, duplicatedTokens: 1001 },
    { ...BASELINE.scopes.runtime, lines: 1000, tokens: 10000, duplicatedLines: 20, duplicatedTokens: 200 },
    "fixtures/data",
  );
  assert.equal(comparison.status, "FAIL");
  assert.ok(comparison.failures.some((failure) => failure.includes("duplicatedLines")));
  assert.ok(comparison.failures.some((failure) => failure.includes("duplicatedTokens")));
});

test("a new clone fingerprint fails the runtime and tests ratchets", () => {
  const comparison = compareDuplicationMetrics(
    { clones: 3, lines: 1000, tokens: 10000, duplicatedLines: 20, duplicatedTokens: 200, newClones: 1 },
    BASELINE.scopes.tests,
    "tests",
  );
  assert.equal(comparison.status, "FAIL");
  assert.ok(comparison.failures.some((failure) => failure.includes("new clone fingerprints")));
  assert.equal(
    compareDuplicationMetrics(
      { clones: 3, lines: 1000, tokens: 10000, duplicatedLines: 20, duplicatedTokens: 200, newClones: 1 },
      BASELINE.scopes.runtime,
      "runtime",
    ).status,
    "FAIL",
  );
});

test("a small runtime increase stays PASS_WITH_GRACE", () => {
  const baseline = { ...BASELINE.scopes.runtime, lines: 10000, tokens: 100000, duplicatedLines: 200, duplicatedTokens: 2000 };
  const comparison = compareDuplicationMetrics(
    { ...baseline, duplicatedLines: 201, duplicatedTokens: 2001 },
    baseline,
    "runtime",
  );
  assert.equal(comparison.status, "PASS_WITH_GRACE");
  assert.deepEqual(DUPLICATION_GRACE.runtime, {
    maxLinePercentagePointIncrease: 0.05,
    maxTokenPercentagePointIncrease: 0.05,
    maxDuplicatedLinesIncrease: 80,
    maxDuplicatedTokensIncrease: 800,
  });
});

test("a runtime increase beyond grace fails", () => {
  const baseline = { ...BASELINE.scopes.runtime, lines: 10000, tokens: 100000, duplicatedLines: 200, duplicatedTokens: 2000 };
  const comparison = compareDuplicationMetrics(
    { ...baseline, duplicatedLines: 281, duplicatedTokens: 2801 },
    baseline,
    "runtime",
  );
  assert.equal(comparison.status, "FAIL");
});

test("a small tests increase stays PASS_WITH_GRACE", () => {
  const baseline = BASELINE.scopes.tests;
  const comparison = compareDuplicationMetrics(
    { ...baseline, duplicatedLines: baseline.duplicatedLines + 1, duplicatedTokens: baseline.duplicatedTokens + 1 },
    baseline,
    "tests",
  );
  assert.equal(comparison.status, "PASS_WITH_GRACE");
});

test("a tests increase beyond grace fails", () => {
  const baseline = BASELINE.scopes.tests;
  const comparison = compareDuplicationMetrics(
    { ...baseline, duplicatedLines: baseline.duplicatedLines + 151, duplicatedTokens: baseline.duplicatedTokens + 1501 },
    baseline,
    "tests",
  );
  assert.equal(comparison.status, "FAIL");
});

test("fixtures/data remains strict against its zero baseline", () => {
  const comparison = compareDuplicationMetrics(
    { ...BASELINE.scopes["fixtures/data"], duplicatedLines: 1, duplicatedTokens: 1, newClones: 1 },
    BASELINE.scopes["fixtures/data"],
    "fixtures/data",
  );
  assert.equal(comparison.status, "FAIL");
  assert.ok(comparison.failures.some((failure) => failure.includes("new clone fingerprints")));
});

test("jscpd execution failures survive qualification when reports remain usable", () => {
  const runScenario = (scenario) => runDuplicationPolicy({
    runScopeFn: (scopeName, baseline) => {
      const scopeBaseline = baseline.scopes[scopeName];
      const metrics = {
        ...scopeBaseline,
        newClones: 0,
      };
      if (scenario.mode === "grace" && scopeName === "runtime") {
        metrics.duplicatedLines += 1;
        metrics.duplicatedTokens += 1;
      }
      if (scenario.mode === "ratchet-fail" && scopeName === "runtime") {
        metrics.duplicatedLines += 81;
        metrics.duplicatedTokens += 801;
      }
      return {
        scopeName,
        metrics,
        fingerprints: new Set(CURRENT_JUSTIFICATIONS.justifications.filter((justification) => justification.scope === scopeName).map((justification) => justification.fingerprint)),
        occurrences: null,
        executionFailures: scenario.executionFailuresByScope?.[scopeName] ?? [],
        comparison: { status: "PASS", failures: [] },
      };
    },
  }).results.find((result) => result.scopeName === "runtime").comparison;

  assert.equal(
    runScenario({ executionFailuresByScope: { runtime: ["jscpd execution failed (exit 1)"] } }).status,
    "FAIL",
  );
  assert.equal(runScenario({}).status, "PASS");
  assert.equal(
    runScenario({ mode: "grace" }).status,
    "PASS_WITH_GRACE",
  );
  assert.equal(
    runScenario({ mode: "ratchet-fail" }).status,
    "FAIL",
  );
});

test("a scoped jscpd execution failure cannot produce an application PASS", () => {
  const report = runDuplicationPolicy({
    scope: "mobile",
    runScopeFn: (scopeName, baseline) => ({
      scopeName,
      metrics: { ...baseline.scopes[scopeName], newClones: 0 },
      fingerprints: new Set(),
      occurrences: [],
      execution: { status: "FAIL", exitCode: 1, signal: null },
      executionFailures: ["jscpd execution failed (exit 1)"],
      comparison: { status: "PASS", failures: [] },
    }),
  });
  const runtime = report.results.find((result) => result.scopeName === "runtime");
  assert.equal(runtime.comparison.status, "FAIL");
  assert.equal(runtime.applicationComparison.status, "FAIL");
  assert.equal(runtime.applicationComparison.measurementStatus, "FAIL");
  assert.equal(runtime.applicationComparison.measurementValid, false);
  assert.match(runtime.applicationComparison.diagnostics.join("\n"), /jscpd execution failed/);
});

test("a valid scoped measurement keeps a transverse ratchet failure non-blocking for the application", () => {
  const report = runDuplicationPolicy({
    scope: "web",
    runScopeFn: (scopeName, baseline) => {
      const metrics = { ...baseline.scopes[scopeName], newClones: 0 };
      if (scopeName === "runtime") {
        metrics.duplicatedLines += 81;
        metrics.duplicatedTokens += 801;
      }
      return {
        scopeName,
        metrics,
        fingerprints: new Set(),
        occurrences: [],
        execution: { status: "PASS", exitCode: 0, signal: null },
        executionFailures: [],
        comparison: { status: "PASS", failures: [] },
      };
    },
  });
  const runtime = report.results.find((result) => result.scopeName === "runtime");
  assert.equal(runtime.comparison.status, "FAIL");
  assert.equal(runtime.applicationComparison.status, "PASS");
  assert.equal(runtime.applicationComparison.measurementStatus, "PASS");
  assert.equal(runtime.applicationComparison.measurementValid, true);
});

test("duplication reporting exposes status, fingerprints, and deltas by scope", () => {
  const output = formatDuplicationReport({
    results: [{
      scopeName: "runtime",
      metrics: {
        clones: 2,
        duplicatedLines: 21,
        lines: 1000,
        percentage: 2.1,
        duplicatedTokens: 201,
        tokens: 10000,
        newClones: 1,
      },
      comparison: {
        status: "PASS_WITH_GRACE",
        failures: [],
        deltas: {
          duplicatedLines: 1,
          duplicatedTokens: 1,
          linePercentagePoints: 0.1,
          tokenPercentagePoints: 0.01,
        },
      },
    }],
  });
  assert.match(output, /runtime:/);
  assert.match(output, /DUPLICATION_STATUS: PASS_WITH_GRACE/);
  assert.match(output, /NEW_CLONE_FINGERPRINTS: 1/);
  assert.match(output, /DUPLICATED_LINES_DELTA: 1/);
  assert.match(output, /TOKEN_PERCENTAGE_POINT_DELTA: 0\.010000/);
});

test("the executed jscpd version is accepted only when it matches the canonical version", () => {
  assert.deepEqual(
    verifyExecutedJscpdVersion({
      runnerPath: "C:/repo/node_modules/jscpd/run-jscpd.js",
      fileExists: () => true,
      execute: () => "jscpd 5.4.3\n",
    }),
    { expected: "5.4.3", actual: "5.4.3", runnerPath: "C:/repo/node_modules/jscpd/run-jscpd.js" },
  );
  assert.throws(() => verifyExecutedJscpdVersion({ fileExists: () => true, execute: () => "jscpd 5.4.2\n" }), /DUPLICATION_TOOL_VERSION_MISMATCH.*expected jscpd 5\.4\.3.*executed 5\.4\.2/);
});

test("version diagnostics distinguish an absent executable and an invalid version report", () => {
  assert.throws(() => verifyExecutedJscpdVersion({ runnerPath: "C:/missing/jscpd.js", fileExists: () => false }), /HOST_ENVIRONMENT: jscpd executable missing/);
  assert.throws(() => parseExecutedJscpdVersion("jscpd unknown\n"), /DUPLICATION_TOOL_VERSION_INVALID/);
});

test("malformed or stale duplication baselines fail explicitly", () => {
  assert.throws(() => validateDuplicationMetricsBaseline({ ...BASELINE, toolVersion: "5.2.0" }), /tool version/);
  assert.throws(() => validateDuplicationMetricsBaseline({ ...BASELINE, scopes: { runtime: BASELINE.scopes.runtime } }), /missing tests/);
});

test("jscpd report metrics are read from the canonical total", () => {
  assert.deepEqual(readJscpdMetrics({ statistics: { total: { sources: 2, lines: 100, tokens: 200, clones: 1, duplicatedLines: 5, duplicatedTokens: 10, percentage: 5, percentageTokens: 5, newClones: 0 } } }), {
    files: 2, lines: 100, tokens: 200, clones: 1, duplicatedLines: 5, duplicatedTokens: 10, percentage: 5, percentageTokens: 5, newClones: 0,
  });
});

test("malformed jscpd reports fail before any ratchet comparison", () => {
  assert.throws(() => readJscpdMetrics({ statistics: {} }), /jscpd report malformed/);
  assert.throws(() => readJscpdFingerprints({ runs: [{}] }), /jscpd SARIF report malformed/);
});

test("SARIF fingerprints use the native jscpd partial fingerprint", () => {
  assert.deepEqual(
    readJscpdFingerprints({
      runs: [{ results: [
        { partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" } },
        { partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" } },
      ] }],
    }),
    new Set(["a1b2c3d4e5f60718"]),
  );
});

test("jscpd JSON and SARIF project CURRENT clone occurrences with scope and fingerprint", () => {
  assert.deepEqual(
    readJscpdOccurrences({
      duplicates: [{
        firstFile: { name: "apps\\web\\src\\first.ts", start: 10, end: 14 },
        secondFile: { name: "apps/web/src/second.ts", start: 31, end: 35 },
      }],
    }, {
      runs: [{ results: [{
        locations: [{ physicalLocation: { artifactLocation: { uri: "apps\\web\\src\\first.ts" }, region: { startLine: 10, endLine: 14 } } }],
        relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps\\web\\src\\second.ts" }, region: { startLine: 31, endLine: 35 } } }],
        partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
      }] }],
    }, "runtime"),
    [{
      scope: "runtime",
      fingerprint: "a1b2c3d4e5f60718",
      occurrenceA: { path: "apps/web/src/first.ts", startLine: 10, endLine: 14 },
      occurrenceB: { path: "apps/web/src/second.ts", startLine: 31, endLine: 35 },
    }],
  );
});

test("jscpd SARIF may carry only the primary location when JSON carries both occurrences", () => {
  assert.deepEqual(
    readJscpdOccurrences({
      duplicates: [{
        firstFile: { name: "apps/first.ts", start: 10, end: 14 },
        secondFile: { name: "apps/second.ts", start: 31, end: 35 },
      }],
    }, {
      runs: [{ results: [{
        locations: [{ physicalLocation: { artifactLocation: { uri: "apps/first.ts" }, region: { startLine: 10, endLine: 14 } } }],
        partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
      }] }],
    }, "runtime"),
    [{
      scope: "runtime",
      fingerprint: "a1b2c3d4e5f60718",
      occurrenceA: { path: "apps/first.ts", startLine: 10, endLine: 14 },
      occurrenceB: { path: "apps/second.ts", startLine: 31, endLine: 35 },
    }],
  );
});

test("jscpd occurrence projection rejects an invalid related SARIF location", () => {
  assert.throws(() => readJscpdOccurrences({
    duplicates: [{
      firstFile: { name: "apps/first.ts", start: 10, end: 14 },
      secondFile: { name: "apps/second.ts", start: 31, end: 35 },
    }],
  }, {
    runs: [{ results: [{
      locations: [{ physicalLocation: { artifactLocation: { uri: "apps/first.ts" }, region: { startLine: 10, endLine: 14 } } }],
      relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/second.ts" }, region: { startLine: 35, endLine: 31 } } }],
      partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
    }] }],
  }, "runtime"), /invalid SARIF source location/);
});

test("jscpd occurrence projection rejects contradictory primary SARIF and JSON locations", () => {
  assert.throws(() => readJscpdOccurrences({
    duplicates: [{
      firstFile: { name: "apps/first.ts", start: 10, end: 14 },
      secondFile: { name: "apps/second.ts", start: 31, end: 35 },
    }],
  }, {
    runs: [{ results: [{
      locations: [{ physicalLocation: { artifactLocation: { uri: "apps/other.ts" }, region: { startLine: 10, endLine: 14 } } }],
      partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
    }] }],
  }, "runtime"), /first source location differs/);
});

test("occurrence projection rejects JSON/SARIF clone count drift", () => {
  assert.throws(() => readJscpdOccurrences({ duplicates: [] }, { runs: [{ results: [{ partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" } }] }] }, "runtime"), /occurrence projection mismatch/);
});

test("a valid KEEP_INTENTIONAL registry entry targets a current native fingerprint", () => {
  const result = validateDuplicationJustificationsRegistry({
    schemaVersion: 1,
    justifications: [{
      scope: "tests",
      fingerprint: "b1c2d3e4f5061728",
      classification: "KEEP_INTENTIONAL",
      reason: "Independent security boundary suites.",
      evidence: "app/server-boundary.test.ts and lib/client-boundary.test.ts",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    }],
  }, {
    nativeBaselines: NATIVE_BASELINES,
    currentFingerprintsByScope: { tests: new Set(["b1c2d3e4f5061728"]) },
  });
  assert.deepEqual(result.counts, { runtime: 0, tests: 1, "fixtures/data": 0, "sql-tests": 0 });
  assert.equal(result.keepIntentional, 1);
  assert.equal(result.noActionNoise, 0);
});

test("a valid NO_ACTION_NOISE registry entry is durable and classified separately", () => {
  const result = validateDuplicationJustificationsRegistry({
    schemaVersion: 1,
    justifications: [{
      scope: "runtime",
      fingerprint: "a1b2c3d4e5f60718",
      classification: "NO_ACTION_NOISE",
      reason: "The detector matches a short textual pattern without a shared architectural invariant.",
      evidence: "apps/web/src/first.ts:10-14 and apps/web/src/second.ts:31-35",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    }],
  }, {
    nativeBaselines: NATIVE_BASELINES,
    currentFingerprintsByScope: { runtime: new Set(["a1b2c3d4e5f60718"]) },
    currentOccurrencesByScope: { runtime: [{
      fingerprint: "a1b2c3d4e5f60718",
      occurrenceA: { path: "apps/web/src/first.ts", startLine: 10, endLine: 14 },
      occurrenceB: { path: "apps/web/src/second.ts", startLine: 31, endLine: 35 },
    }] },
  });
  assert.equal(result.keepIntentional, 0);
  assert.equal(result.noActionNoise, 1);
  assert.deepEqual(result.stale, []);
});

test("a current new fingerprint may be qualified with verifiable occurrence evidence", () => {
  const fingerprint = "d1e2f30415263748";
  const result = validateDuplicationJustificationsRegistry({
    schemaVersion: 1,
    justifications: [{
      scope: "tests",
      fingerprint,
      classification: "NO_ACTION_NOISE",
      reason: "Static mocks are required by two independent API boundary suites.",
      evidence: "apps/web/src/first.test.ts:10-14 and apps/web/src/second.test.ts:31-35",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    }],
  }, {
    nativeBaselines: NATIVE_BASELINES,
    currentFingerprintsByScope: { tests: new Set([fingerprint]) },
    currentOccurrencesByScope: { tests: [{
      fingerprint,
      occurrenceA: { path: "apps/web/src/first.test.ts", startLine: 10, endLine: 14 },
      occurrenceB: { path: "apps/web/src/second.test.ts", startLine: 31, endLine: 35 },
    }] },
  });
  assert.equal(result.noActionNoise, 1);
  assert.deepEqual(result.stale, []);
});

test("reviewedRef provenance must resolve to a commit and be ancestral to the audited SHA", () => {
  const reviewedRef = "21c83ff399cb812c1dba18b1f19411b5fc7833e4";
  const auditedSha = "fedcba98765432100123456789abcdef01234567";
  const registry = {
    schemaVersion: 1,
    justifications: [{
      scope: "tests",
      fingerprint: "b1c2d3e4f5061728",
      classification: "KEEP_INTENTIONAL",
      reason: "Independent security boundary suites.",
      evidence: "app/server-boundary.test.ts and lib/client-boundary.test.ts",
      reviewedRef,
    }],
  };
  const validGitRunner = (args) => {
    if (args[0] === "cat-file") {
      assert.deepEqual(args, ["cat-file", "-e", `${reviewedRef}^{commit}`]);
      return;
    }
    assert.deepEqual(args, ["merge-base", "--is-ancestor", reviewedRef, auditedSha]);
  };

  assert.doesNotThrow(() => validateDuplicationJustificationsRegistry(registry, {
    nativeBaselines: NATIVE_BASELINES,
    reviewedRefValidation: { auditedSha, gitRunner: validGitRunner },
  }));

  assert.throws(() => validateDuplicationJustificationsRegistry(registry, {
    nativeBaselines: NATIVE_BASELINES,
    reviewedRefValidation: {
      auditedSha,
      gitRunner(args) {
        if (args[0] === "cat-file") throw new Error("missing commit");
      },
    },
  }), /does not resolve to a Git commit/);

  assert.throws(() => validateDuplicationJustificationsRegistry(registry, {
    nativeBaselines: NATIVE_BASELINES,
    reviewedRefValidation: {
      auditedSha,
      gitRunner(args) {
        if (args[0] === "merge-base") throw new Error("not ancestral");
      },
    },
  }), /is not an ancestor of audited SHA/);
});

test("an unknown native fingerprint cannot be justified", () => {
  assert.throws(() => validateDuplicationJustificationsRegistry({
    schemaVersion: 1,
    justifications: [{
      scope: "runtime",
      fingerprint: "d1e2f30415263748",
      classification: "KEEP_INTENTIONAL",
      reason: "Not a real native clone.",
      evidence: "synthetic test",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    }],
  }, { nativeBaselines: NATIVE_BASELINES }), /unknown native fingerprint or CURRENT fingerprint/);
});

test("malformed justification fields fail explicitly", () => {
  assert.throws(() => validateDuplicationJustificationsRegistry({
    schemaVersion: 1,
    justifications: [{
      scope: "tests",
      fingerprint: "b1c2d3e4f5061728",
      classification: "DEFER_DIFFERENT_SEMANTICS",
      reason: "",
      evidence: "",
      reviewedRef: "short",
    }],
  }, { nativeBaselines: NATIVE_BASELINES }), /must use KEEP_INTENTIONAL or NO_ACTION_NOISE/);
});

test("a disappeared justified clone is reported as STALE_KEEP_INTENTIONAL", () => {
  const result = validateDuplicationJustificationsRegistry({
    schemaVersion: 1,
    justifications: [{
      scope: "tests",
      fingerprint: "c1d2e3f405162738",
      classification: "KEEP_INTENTIONAL",
      reason: "Independent boundary suite.",
      evidence: "two current test suites",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    }],
  }, {
    nativeBaselines: NATIVE_BASELINES,
    currentFingerprintsByScope: { tests: new Set() },
  });
  assert.deepEqual(result.staleKeepIntentional, ["tests:c1d2e3f405162738"]);
  assert.deepEqual(result.staleNoActionNoise, []);
  assert.deepEqual(result.stale, ["tests:c1d2e3f405162738"]);
});

test("current occurrence evidence is required to be verifiable", () => {
  assert.throws(() => validateDuplicationJustificationsRegistry({
    schemaVersion: 1,
    justifications: [{
      scope: "runtime",
      fingerprint: "a1b2c3d4e5f60718",
      classification: "KEEP_INTENTIONAL",
      reason: "Independent proof.",
      evidence: "apps/web/src/other.ts:10-13 and apps/web/src/second.ts:31-35",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    }],
  }, {
    nativeBaselines: NATIVE_BASELINES,
    currentFingerprintsByScope: { runtime: new Set(["a1b2c3d4e5f60718"]) },
    currentOccurrencesByScope: { runtime: [{
      fingerprint: "a1b2c3d4e5f60718",
      occurrenceA: { path: "apps/web/src/first.ts", startLine: 10, endLine: 14 },
      occurrenceB: { path: "apps/web/src/second.ts", startLine: 31, endLine: 35 },
    }] },
  }), /CURRENT occurrence pair/);
});

test("a new fingerprint remains blocking independently of the KEEP registry", () => {
  const comparison = compareDuplicationMetrics(
    { clones: 3, lines: 1000, tokens: 10000, duplicatedLines: 20, duplicatedTokens: 200, newClones: 1 },
    BASELINE.scopes.runtime,
    "runtime",
  );
  assert.equal(comparison.status, "FAIL");
  assert.ok(comparison.failures.some((failure) => failure.includes("new clone fingerprints")));
});

test("runtime attribution separates Web, Mobile, Node (including apps/web/scripts), Python, SQL and transversal clones", () => {
  assert.equal(duplicationRuntimeForPath("apps/web/src/lib/foo.ts"), "web");
  assert.equal(duplicationRuntimeForPath("apps/web/data/quiz.ts"), "web");
  assert.equal(duplicationRuntimeForPath("apps/web/scripts/reconcile.mjs"), "node");
  assert.equal(duplicationRuntimeForPath("scripts/checks/duplication-policy.mjs"), "node");
  assert.equal(duplicationRuntimeForPath("apps/mobile/app.tsx"), "mobile");
  assert.equal(duplicationRuntimeForPath("maintenance/python/src/analytics.py"), "python");
  assert.equal(duplicationRuntimeForPath("apps/web/supabase/tests/rls.pgtap.sql"), "sql");

  const cross = classifyCloneRuntimeAttribution(
    { path: "apps/mobile/shared/id.ts", startLine: 1, endLine: 10 },
    { path: "apps/web/src/lib/id.ts", startLine: 5, endLine: 14 },
  );
  assert.equal(cross.isCrossRuntime, true);
  assert.equal(cross.attribution, "transversal");
  assert.equal(cross.pairKey, "mobile+web");

  const summary = summarizeDuplicationByRuntime([
    {
      fingerprint: "1111111111111111",
      occurrenceA: { path: "apps/web/scripts/a.mjs", startLine: 1, endLine: 10 },
      occurrenceB: { path: "scripts/b.mjs", startLine: 1, endLine: 10 },
    },
    {
      fingerprint: "2222222222222222",
      occurrenceA: { path: "apps/mobile/a.ts", startLine: 1, endLine: 8 },
      occurrenceB: { path: "apps/web/src/b.ts", startLine: 1, endLine: 8 },
    },
  ]);
  assert.equal(summary.byRuntime.node.intraRuntimeClones, 1);
  assert.equal(summary.byRuntime.mobile.crossRuntimeClones, 1);
  assert.equal(summary.byRuntime.web.crossRuntimeClones, 1);
  assert.equal(summary.transversalPairs["mobile+web"].clonePairs, 1);
});

test("canonical metrics baseline is valid and preserves historicalReference", () => {
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const baseline = JSON.parse(readFileSync(path.join(repoRoot, "scripts/checks/duplication-metrics-baseline.json"), "utf8"));
  validateDuplicationMetricsBaseline(baseline);
  assert.equal(baseline.historicalReference?.sourceCommit, "b480d91d12e847fe43af4ee1627e3aa9b7f5c3a2");
  assert.ok(baseline.historicalReference?.scopes?.runtime);
  assert.ok(baseline.scopes["sql-tests"]);
});

test("jscpd measures each scope below an artifacts parent while excluding internal artifacts", () => {
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const temporary = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-parent-"));
  const root = path.join(temporary, "artifacts", "dynamic-candidate");
  const files = {
    runtime: ["apps/web/src/source.ts", "apps/web/src/artifacts/ignored.ts"],
    tests: ["apps/web/src/source.test.ts", "apps/web/src/artifacts/ignored.test.ts"],
    "fixtures/data": ["apps/web/src/fixtures/source.ts", "apps/web/src/data/content/ignored.ts"],
    "sql-tests": ["apps/web/supabase/tests/source.sql", "apps/web/supabase/tests/artifacts/ignored.sql"],
  };
  try {
    for (const dir of new Set(Object.values(DUPLICATION_SCOPES).flatMap((scope) => scope.paths))) {
      if (/\.(?:ts|tsx)$/i.test(dir)) continue;
      mkdirSync(path.join(root, dir), { recursive: true });
    }
    for (const [source, ignored] of Object.values(files)) {
      for (const file of [source, source.replace("source", "source-copy"), ignored, "artifacts/ignored.ts"]) {
        const destination = path.join(root, file);
        mkdirSync(path.dirname(destination), { recursive: true });
        const lines = Array.from({ length: 20 }, (_, i) => file.endsWith(".sql")
          ? `SELECT ${i} AS value${i};` : `export const value${i} = ${i};`);
        writeFileSync(destination, lines.join("\n"));
      }
    }
    const runtimeBody = readFileSync(path.join(root, "apps/web/src/source.ts"), "utf8");
    mkdirSync(path.join(root, "apps/web/data"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/data/executable.ts"), runtimeBody);
    writeFileSync(path.join(root, "apps/web/data/executable-copy.ts"), runtimeBody);
    writeFileSync(path.join(root, "apps/web/instrumentation.ts"), runtimeBody);
    writeFileSync(path.join(root, "apps/web/instrumentation-client.ts"), runtimeBody);
    mkdirSync(path.join(root, "scripts/data"), { recursive: true });
    writeFileSync(path.join(root, "scripts/data/executable.mjs"), runtimeBody);
    writeFileSync(path.join(root, "scripts/data/executable-copy.mjs"), runtimeBody);
    mkdirSync(path.join(root, "apps/web/supabase/migration-contracts"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/supabase/migration-contracts/contract.test.ts"), runtimeBody);
    const baseline = path.join(temporary, "baseline.json");
    writeFileSync(baseline, JSON.stringify({ version: 1, fingerprints: {} }));
    for (const [scope, [source, ignored]] of Object.entries(files)) {
      const output = path.join(temporary, `report-${scope.replace("/", "-")}`);
      const args = buildJscpdArguments(scope, baseline, output, "json", root);
      execFileSync(process.execPath, [path.join(repoRoot, "node_modules/jscpd/run-jscpd.js"), ...args], { cwd: root, stdio: "pipe" });
      const report = JSON.parse(readFileSync(path.join(output, "jscpd-report.json"), "utf8"));
      assert.equal(report.statistics.total.sources, scope === "runtime" ? 9 : scope === "tests" ? 3 : 2, scope);
      const locations = (report.duplicates ?? []).flatMap((clone) => [clone.firstFile.name, clone.secondFile.name]);
      assert.ok(locations.some((file) => path.basename(file) === path.basename(source)), scope);
      if (scope === "runtime") {
        assert.ok(locations.some((file) => path.basename(file) === "instrumentation.ts"), "Web server instrumentation is scanned");
        assert.ok(locations.some((file) => path.basename(file) === "instrumentation-client.ts"), "Web client instrumentation is scanned");
        assert.ok(locations.some((file) => path.basename(file) === "executable.mjs"), "executable scripts/data source is scanned");
        assert.ok(locations.some((file) => path.basename(file) === "executable.ts"), "Web data executable is scanned");
      }
      assert.ok(locations.every((file) => !file.includes("ignored")
        || (scope === "runtime" && file.replaceAll("\\", "/").includes("/apps/web/src/data/content/ignored.ts"))), `${scope}: ${locations.filter((file) => file.includes("ignored")).join(", ")}`);
      assert.equal(isPathAdmissibleForDuplicationScope(ignored, scope), false);
      assert.equal(isPathAdmissibleForDuplicationScope(path.join(root, source), scope), false);
    }
  } finally { rmSync(temporary, { recursive: true, force: true }); }
});

test("jscpd arguments reject roots that cannot be represented safely in its ignore list", () => {
  for (const root of ["candidate,other", "candidate[1]", "candidate*"]) {
    assert.throws(() => buildJscpdArguments("runtime", "baseline.json", "reports", "json", root), /glob or list delimiters/);
  }
});

test("jscpd detects duplications in .mjs, .cjs, .mts, .cts, .py, .sql and .test.mjs while respecting scope separation and exclusions", () => {
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const jscpdRunner = path.join(repoRoot, "node_modules", "jscpd", "run-jscpd.js");
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-ext-test-"));
  const baselinePath = path.join(root, "baseline.json");
  writeFileSync(baselinePath, JSON.stringify({ version: 1, fingerprints: {} }), "utf8");

  const jsBody = (fn) => [
    `export function ${fn}(alpha, beta, gamma) {`,
    "  const stepOne = alpha + beta + 10;",
    "  const stepTwo = stepOne * gamma + 20;",
    "  const stepThree = stepTwo - alpha + beta + 30;",
    "  const stepFour = stepThree * 2 + alpha - gamma;",
    "  return [stepOne, stepTwo, stepThree, stepFour, alpha, beta, gamma].join(':');",
    "}",
  ].join("\n");
  const pyBody = (fn) => [
    `def ${fn}(alpha, beta, gamma, delta):`,
    "    step_one = (alpha + beta + 10) * (gamma + 1)",
    "    step_two = (step_one * gamma + 20) - (delta + 2)",
    "    step_three = (step_two - alpha + beta + 30) + delta",
    "    step_four = (step_three * 2 + alpha - gamma) * (beta + 3)",
    "    return f'{step_one}:{step_two}:{step_three}:{step_four}:{alpha}:{beta}:{gamma}:{delta}'",
  ].join("\n");
  const sqlBody = (fn) => [
    `CREATE OR REPLACE FUNCTION public.${fn}(alpha integer, beta integer, gamma integer)`,
    "RETURNS integer LANGUAGE plpgsql AS $$",
    "DECLARE step_one integer; step_two integer; step_three integer;",
    "BEGIN",
    "  step_one := alpha + beta + 10;",
    "  step_two := step_one * gamma + 20;",
    "  step_three := step_two - alpha + beta + 30;",
    "  RETURN step_three * 2 + alpha - gamma;",
    "END $$;",
  ].join("\n");

  try {
    const runtimeDir = path.join(root, "runtime");
    const testsDir = path.join(root, "tests");
    const sqlDir = path.join(root, "sql");
    const ignoredVenv = path.join(runtimeDir, ".venv", "lib");
    const ignoredCandidates = path.join(runtimeDir, "CANDIDATS_LOT_99");
    mkdirSync(runtimeDir, { recursive: true });
    mkdirSync(testsDir, { recursive: true });
    mkdirSync(sqlDir, { recursive: true });
    mkdirSync(ignoredVenv, { recursive: true });
    mkdirSync(ignoredCandidates, { recursive: true });

    for (const ext of ["mjs", "cjs", "mts", "cts"]) {
      writeFileSync(path.join(runtimeDir, `sample.${ext}`), `${jsBody("dupA")}\n${jsBody("dupB")}\n`, "utf8");
    }
    writeFileSync(path.join(runtimeDir, "sample.py"), `${pyBody("dup_a")}\n${pyBody("dup_b")}\n`, "utf8");
    writeFileSync(path.join(ignoredVenv, "ignored.py"), `${pyBody("ign_a")}\n${pyBody("ign_b")}\n`, "utf8");
    writeFileSync(path.join(ignoredCandidates, "ignored.ts"), `${jsBody("candA")}\n${jsBody("candB")}\n`, "utf8");

    writeFileSync(path.join(testsDir, "sample.test.mjs"), `${jsBody("testDupA")}\n${jsBody("testDupB")}\n`, "utf8");
    writeFileSync(path.join(testsDir, "test_sample.py"), `${pyBody("test_dup_a")}\n${pyBody("test_dup_b")}\n`, "utf8");

    writeFileSync(path.join(sqlDir, "sample.pgtap.sql"), `${sqlBody("sql_dup_a")}\n${sqlBody("sql_dup_b")}\n`, "utf8");

    const runJscpd = (targetDir, scopeName) => {
      const outDir = mkdtempSync(path.join(root, "out-"));
      const args = buildJscpdArguments(scopeName, baselinePath, outDir, "json");
      const patternIdx = args.indexOf("--pattern");
      const rest = args.slice(patternIdx);
      execFileSync(process.execPath, [jscpdRunner, targetDir, ...rest], { cwd: repoRoot, stdio: "pipe" });
      return JSON.parse(readFileSync(path.join(outDir, "jscpd-report.json"), "utf8"));
    };

    const runtimeReport = runJscpd(runtimeDir, "runtime");
    assert.equal(runtimeReport.statistics.total.sources, 5);
    assert.ok(runtimeReport.statistics.total.clones >= 4);
    const runtimeFilesWithClones = new Set(
      (runtimeReport.duplicates ?? []).flatMap((dup) => [path.basename(dup.firstFile.name), path.basename(dup.secondFile.name)]),
    );
    for (const expectedFile of ["sample.mjs", "sample.cjs", "sample.mts", "sample.cts", "sample.py"]) {
      assert.ok(runtimeFilesWithClones.has(expectedFile), `expected clone detection in ${expectedFile}`);
    }

    const runtimeOnTests = runJscpd(testsDir, "runtime");
    assert.equal(runtimeOnTests.statistics.total.sources, 0);

    const testsReport = runJscpd(testsDir, "tests");
    assert.equal(testsReport.statistics.total.sources, 2);
    assert.equal(testsReport.statistics.total.clones, 2);

    const sqlReport = runJscpd(sqlDir, "sql-tests");
    assert.equal(sqlReport.statistics.total.sources, 1);
    assert.equal(sqlReport.statistics.total.clones, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fixtures/data includes apps/web/src/__tests__/support and apps/mobile/tests/support while e2e is covered across runtime, tests, and sql-tests", () => {
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const jscpdRunner = path.join(repoRoot, "node_modules", "jscpd", "run-jscpd.js");
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-support-e2e-"));
  const baselinePath = path.join(root, "baseline.json");
  writeFileSync(baselinePath, JSON.stringify({ version: 1, fingerprints: {} }), "utf8");

  try {
    // 1. Verify support directories in fixtures/data are NOT excluded by TEST_FILE_IGNORES
    const outSupport = path.join(root, "out-support");
    mkdirSync(outSupport, { recursive: true });
    const args = buildJscpdArguments("fixtures/data", baselinePath, outSupport, "json", repoRoot);
    args.splice(0, DUPLICATION_SCOPES["fixtures/data"].paths.length,
      "apps/web/src/__tests__/support",
      "apps/mobile/tests/support",
    );
    execFileSync(process.execPath, [jscpdRunner, ...args], { cwd: repoRoot, stdio: "pipe" });
    const supportReport = JSON.parse(readFileSync(path.join(outSupport, "jscpd-report.json"), "utf8"));
    assert.ok(supportReport.statistics.total.sources >= 4);

    // 2. Verify e2e paths are in runtime, tests, and sql-tests
    assert.ok(DUPLICATION_SCOPES.runtime.paths.includes("e2e"));
    assert.ok(DUPLICATION_SCOPES.tests.paths.includes("e2e"));
    assert.ok(DUPLICATION_SCOPES["sql-tests"].paths.includes("e2e"));
    assert.equal(duplicationRuntimeForPath("e2e/action-buddy-concurrency.mjs"), "node");
    assert.equal(duplicationRuntimeForPath("e2e/action-finalization.test.ts"), "node");
    assert.equal(duplicationRuntimeForPath("e2e/profile-security.sql"), "sql");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resolveDuplicationPath and duplicationRuntimeForPath handle cross-runtime path collisions unambiguously", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-path-collision-"));
  try {
    mkdirSync(path.join(root, "apps/web/src/utils"), { recursive: true });
    mkdirSync(path.join(root, "apps/mobile/utils"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/src/utils/shared.ts"), "export const x = 1;\n", "utf8");
    writeFileSync(path.join(root, "apps/mobile/utils/shared.ts"), "export const x = 2;\n", "utf8");

    // Stripped relative path collides across web and mobile -> must be flagged ambiguous, not silently attributed to web
    const matches = findDuplicationPathMatches("utils/shared.ts", root);
    assert.deepEqual(matches, ["apps/web/src/utils/shared.ts", "apps/mobile/utils/shared.ts"]);
    assert.equal(duplicationRuntimeForPath("utils/shared.ts", root), "ambiguous");
    assert.equal(resolveDuplicationPath("utils/shared.ts", root), "utils/shared.ts");

    // Absolute paths from jscpd --absolute resolve unambiguously to exact runtime
    const absWeb = path.join(root, "apps/web/src/utils/shared.ts");
    const absMobile = path.join(root, "apps/mobile/utils/shared.ts");
    assert.equal(resolveDuplicationPath(absWeb, root), "apps/web/src/utils/shared.ts");
    assert.equal(resolveDuplicationPath(absMobile, root), "apps/mobile/utils/shared.ts");
    assert.equal(duplicationRuntimeForPath(absWeb, root), "web");
    assert.equal(duplicationRuntimeForPath(absMobile, root), "mobile");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("readJscpdOccurrences and canonicalizeJscpdReports are portable across producer and consumer checkouts", () => {
  const posixProducerReport = {
    duplicates: [{
      firstFile: { name: "/producer/repo/apps/web/src/lib/authz.ts", start: 10, end: 20 },
      secondFile: { name: "/producer/repo/apps/web/src/lib/other.ts", start: 30, end: 40 },
    }],
  };
  const posixProducerSarif = {
    runs: [{
      artifacts: [
        { location: { uri: "file:///producer/repo/apps/web/src/lib/authz.ts" } },
        { location: { uri: "/producer/repo/apps/web/src/lib/other.ts" } },
      ],
      results: [{
        message: { text: "Duplicated at [/producer/repo/apps/web/src/lib/other.ts:30](0)" },
        locations: [{ physicalLocation: { artifactLocation: { uri: "file:///producer/repo/apps/web/src/lib/authz.ts" }, region: { startLine: 10, endLine: 20 } } }],
        relatedLocations: [{
          message: { text: "Duplicated at /producer/repo/apps/web/src/lib/other.ts:30" },
          physicalLocation: { artifactLocation: { uri: "/producer/repo/apps/web/src/lib/other.ts" }, region: { startLine: 30, endLine: 40 } },
        }],
        partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
      }],
    }],
  };

  // Producer canonicalizes from its known producerRoot before persistence
  const canonicalizedPosix = canonicalizeJscpdReports(posixProducerReport, posixProducerSarif, "/producer/repo");
  assert.equal(canonicalizedPosix.report.duplicates[0].firstFile.name, "apps/web/src/lib/authz.ts");
  assert.equal(canonicalizedPosix.report.duplicates[0].secondFile.name, "apps/web/src/lib/other.ts");
  assert.equal(canonicalizedPosix.sarifReport.runs[0].artifacts[0].location.uri, "apps/web/src/lib/authz.ts");
  assert.equal(canonicalizedPosix.sarifReport.runs[0].results[0].partialFingerprints["jscpdCloneHash/v1"], "a1b2c3d4e5f60718");
  assert.equal(canonicalizedPosix.sarifReport.runs[0].results[0].relatedLocations[0].message.text, "Duplicated at apps/web/src/lib/other.ts:30");

  // Consumer validates the canonicalized portable report from a completely different checkout root
  const candidateFiles = new Set(["apps/web/src/lib/authz.ts", "apps/web/src/lib/other.ts"]);
  const occurrences = readJscpdOccurrences(canonicalizedPosix.report, canonicalizedPosix.sarifReport, "runtime", {
    repositoryRoot: "/consumer/repo",
    candidateFiles,
  });
  assert.deepEqual(occurrences, [{
    scope: "runtime",
    fingerprint: "a1b2c3d4e5f60718",
    occurrenceA: { path: "apps/web/src/lib/authz.ts", startLine: 10, endLine: 20 },
    occurrenceB: { path: "apps/web/src/lib/other.ts", startLine: 30, endLine: 40 },
  }]);

  // Windows producer -> POSIX consumer portability
  const winProducerReport = {
    duplicates: [{
      firstFile: { name: "\\\\?\\C:\\producer\\repo\\apps\\web\\src\\lib\\authz.ts", start: 10, end: 20 },
      secondFile: { name: "file:///C:/producer/repo/apps/web/src/lib/other.ts", start: 30, end: 40 },
    }],
  };
  const winProducerSarif = {
    runs: [{
      results: [{
        locations: [{ physicalLocation: { artifactLocation: { uri: "c:\\Producer\\Repo\\apps\\web\\src\\lib\\authz.ts" }, region: { startLine: 10, endLine: 20 } } }],
        relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "\\\\?\\C:\\producer\\repo\\apps\\web\\src\\lib\\other.ts" }, region: { startLine: 30, endLine: 40 } } }],
        partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
      }],
    }],
  };
  const canonicalizedWin = canonicalizeJscpdReports(winProducerReport, winProducerSarif, "C:\\producer\\repo");
  assert.deepEqual(
    readJscpdOccurrences(canonicalizedWin.report, canonicalizedWin.sarifReport, "runtime", {
      repositoryRoot: "/consumer/repo",
      candidateFiles,
    }),
    occurrences,
  );
});

test("real jscpd --absolute report produced under one root validates under a different consumer root", () => {
  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const jscpdRunner = path.join(repoRoot, "node_modules", "jscpd", "run-jscpd.js");
  const producerRoot = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-producer-"));
  const consumerRoot = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-consumer-"));
  const baselinePath = path.join(producerRoot, "baseline.json");
  const outDir = path.join(producerRoot, "out");
  try {
    mkdirSync(path.join(producerRoot, "apps/web/src/lib"), { recursive: true });
    mkdirSync(path.join(consumerRoot, "apps/web/src/lib"), { recursive: true });
    mkdirSync(outDir, { recursive: true });
    writeFileSync(baselinePath, JSON.stringify({ version: 1, fingerprints: {} }), "utf8");
    const block = [
      "export function portableClone(alpha: number, beta: number, gamma: number) {",
      "  const stepOne = alpha + beta + 10;",
      "  const stepTwo = stepOne * gamma + 20;",
      "  const stepThree = stepTwo - alpha + beta + 30;",
      "  const stepFour = stepThree * 2 + alpha - gamma;",
      "  return [stepOne, stepTwo, stepThree, stepFour, alpha, beta, gamma].join(':');",
      "}",
    ].join("\n");
    writeFileSync(path.join(producerRoot, "apps/web/src/lib/a.ts"), `${block}\n`, "utf8");
    writeFileSync(path.join(producerRoot, "apps/web/src/lib/b.ts"), `${block}\n`, "utf8");
    writeFileSync(path.join(consumerRoot, "apps/web/src/lib/a.ts"), `${block}\n`, "utf8");
    writeFileSync(path.join(consumerRoot, "apps/web/src/lib/b.ts"), `${block}\n`, "utf8");

    execFileSync(process.execPath, [
      jscpdRunner,
      "apps/web/src",
      "--pattern", DUPLICATION_SCOPES.runtime.pattern,
      "--ignore", DUPLICATION_SCOPES.runtime.ignores.join(","),
      "--baseline", baselinePath,
      "--min-lines", String(DUPLICATION_MIN_LINES),
      "--min-tokens", String(DUPLICATION_MIN_TOKENS),
      "--reporters", "json,sarif",
      "--output", outDir,
      "--absolute",
      "--silent",
    ], { cwd: producerRoot, stdio: "pipe" });

    const rawJson = JSON.parse(readFileSync(path.join(outDir, "jscpd-report.json"), "utf8"));
    const rawSarif = JSON.parse(readFileSync(path.join(outDir, "jscpd-report.sarif"), "utf8"));
    // Raw uncanonicalized report from producerRoot MUST NOT be accepted under a different consumerRoot
    assert.throws(
      () => readJscpdOccurrences(rawJson, rawSarif, "runtime", { repositoryRoot: consumerRoot }),
      /invalid JSON source location/,
    );

    // Canonicalizing at producerRoot yields a portable report accepted under consumerRoot
    const { report: canonicalJson, sarifReport: canonicalSarif } = canonicalizeJscpdReports(rawJson, rawSarif, producerRoot);
    const occurrencesFromCanonical = readJscpdOccurrences(canonicalJson, canonicalSarif, "runtime", {
      repositoryRoot: consumerRoot,
      candidateFiles: new Set(["apps/web/src/lib/a.ts", "apps/web/src/lib/b.ts"]),
    });
    assert.equal(occurrencesFromCanonical.length, 1);
    const pathsCanonical = [occurrencesFromCanonical[0].occurrenceA.path, occurrencesFromCanonical[0].occurrenceB.path].sort();
    assert.deepEqual(pathsCanonical, ["apps/web/src/lib/a.ts", "apps/web/src/lib/b.ts"]);
  } finally {
    rmSync(producerRoot, { recursive: true, force: true });
    rmSync(consumerRoot, { recursive: true, force: true });
  }
});

test("runtime projection retains scanned standalone e2e support occurrences", () => {
  const first = "e2e/action-buddy-concurrency.mjs";
  const second = "e2e/community-helper-skills-concurrency.mjs";
  const candidateFiles = new Set([first, second, "e2e/example.test.mjs", "e2e/fixtures/example.mjs"]);
  const root = process.cwd();
  const report = { duplicates: [{
    firstFile: { name: first, start: 159, end: 167 },
    secondFile: { name: second, start: 94, end: 102 },
  }] };
  const sarif = { runs: [{ results: [{
    locations: [{ physicalLocation: { artifactLocation: { uri: first }, region: { startLine: 159, endLine: 167 } } }],
    relatedLocations: [{ physicalLocation: { artifactLocation: { uri: second }, region: { startLine: 94, endLine: 102 } } }],
    partialFingerprints: { "jscpdCloneHash/v1": "fixture-498" },
  }] }] };
  const occurrences = readJscpdOccurrences(report, sarif, "runtime", { repositoryRoot: root, candidateFiles });
  assert.equal(occurrences[0].occurrenceB.path, second);
  assert.equal(occurrences[0].fingerprint, "fixture-498");
  assert.equal(isPathAdmissibleForDuplicationScope(second, "tests"), false);
  assert.equal(isPathAdmissibleForDuplicationScope("e2e/example.test.mjs", "runtime"), false);
  assert.equal(isPathAdmissibleForDuplicationScope("e2e/fixtures/example.mjs", "runtime"), false);
  assert.throws(() => readJscpdOccurrences(report, sarif, "runtime", {
    repositoryRoot: root, candidateFiles: new Set([first]),
  }), /invalid JSON source location/);
  assert.throws(() => readJscpdOccurrences(report, sarif, "tests", { repositoryRoot: root, candidateFiles }), /invalid JSON source location/);
});

test("runtime duplication retains executable data modules and Web instrumentation while keeping tests and static data scoped", () => {
  for (const file of [
    "apps/web/data/environmental-quiz-bank.ts",
    "apps/web/data/environmental-quiz-bank/ai-impact-r4.ts",
    "apps/web/src/lib/data/local-store.ts",
    "apps/web/instrumentation.ts",
    "apps/web/instrumentation-client.ts",
  ]) {
    assert.equal(isPathAdmissibleForDuplicationScope(file, "runtime"), true, file);
  }
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/data/catalog.json", "runtime"), false);
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/data/catalog.json", "fixtures/data"), false);
  for (const file of ["apps/web/src/data/content/giec-reports.ts", "apps/web/src/data/content/sustainable-goals.ts"]) {
    assert.equal(isPathAdmissibleForDuplicationScope(file, "runtime"), true, file);
    assert.equal(isPathAdmissibleForDuplicationScope(file, "fixtures/data"), false, file);
  }
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/fixtures/example.ts", "fixtures/data"), true);
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/fixtures/example.ts", "runtime"), false);
  for (const file of ["apps/web/src/lib/data/local-store.ts", "scripts/data/summarize-jsonl.mjs"]) {
    assert.equal(isPathAdmissibleForDuplicationScope(file, "runtime"), true, file);
    assert.equal(isPathAdmissibleForDuplicationScope(file, "fixtures/data"), false, file);
  }
  assert.equal(isPathAdmissibleForDuplicationScope("apps/mobile/data/catalog.ts", "fixtures/data"), false);
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/supabase/migration-contracts/community-subscriptions-migration.test.ts", "tests"), true);
});

test("canonicalizeJscpdOccurrencePath and readJscpdOccurrences reject external, nonexistent, malformed, cross-root, and ambiguous paths", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-path-reject-"));
  try {
    mkdirSync(path.join(root, "apps/web/src/utils"), { recursive: true });
    mkdirSync(path.join(root, "apps/mobile/utils"), { recursive: true });
    mkdirSync(path.join(root, "apps/mobile/scripts"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/src/utils/shared.ts"), "export const x = 1;\n", "utf8");
    writeFileSync(path.join(root, "apps/mobile/utils/shared.ts"), "export const x = 2;\n", "utf8");
    writeFileSync(path.join(root, "apps/mobile/scripts/preflight.mjs"), "export const y = 1;\n", "utf8");

    const candidateFiles = new Set([
      "apps/web/src/utils/shared.ts",
      "apps/mobile/utils/shared.ts",
      "apps/mobile/scripts/preflight.mjs",
      "apps/web/src/lib/authz.ts",
    ]);

    // Legitimate path under repositoryRoot passes
    assert.equal(
      canonicalizeJscpdOccurrencePath(path.join(root, "apps/mobile/scripts/preflight.mjs"), root, { candidateFiles, scopeName: "runtime" }),
      "apps/mobile/scripts/preflight.mjs",
    );

    // Specific counter-examples from QUAL-DUP-001 residual defect: MUST ALL BE REJECTED
    assert.equal(canonicalizeJscpdOccurrencePath("/outside/apps/web/src/lib/nonexistent.ts", root, { candidateFiles }), null);
    assert.equal(canonicalizeJscpdOccurrencePath("/consumer/repo-backup/apps/web/src/lib/nonexistent.ts", "/consumer/repo", { candidateFiles }), null);
    assert.equal(canonicalizeJscpdOccurrencePath("apps/web/src/lib/nonexistent.ts", root, { candidateFiles }), null);
    assert.equal(canonicalizeJscpdOccurrencePath("C:relative.ts", root), null);
    assert.equal(canonicalizeJscpdOccurrencePath("https://host/foo.ts", root), null);
    assert.equal(canonicalizeJscpdOccurrencePath("/outside/apps/web/src/lib/authz.ts", "/consumer/repo"), null);
    assert.equal(canonicalizeJscpdOccurrencePath("/etc/passwd", "/consumer/repo"), null);
    assert.equal(canonicalizeJscpdOccurrencePath("C:/Windows/System32/drivers/etc/hosts", "/consumer/repo"), null);
    assert.equal(canonicalizeJscpdOccurrencePath("../outside.ts", root), null);
    assert.equal(canonicalizeJscpdOccurrencePath("/consumer/repo/apps/web/src/../../outside.ts", "/consumer/repo"), null);
    assert.equal(canonicalizeJscpdOccurrencePath("utils/shared.ts", root), null);

    // Scope admissibility checks
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/lib/authz.ts", "runtime"), true);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/lib/authz.ts", "tests"), false);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/lib/authz.test.ts", "tests"), true);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/lib/authz.test.ts", "runtime"), false);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/__tests__/support/helper.ts", "fixtures/data"), true);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/supabase/tests/rls.sql", "sql-tests"), true);
    assert.equal(isPathAdmissibleForDuplicationScope("apps/web/src/node_modules/pkg/index.ts", "runtime"), false);

    const makeSarif = (uriA, uriB) => ({
      runs: [{
        results: [{
          locations: [{ physicalLocation: { artifactLocation: { uri: uriA }, region: { startLine: 1, endLine: 5 } } }],
          relatedLocations: [{ physicalLocation: { artifactLocation: { uri: uriB }, region: { startLine: 1, endLine: 5 } } }],
          partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
        }],
      }],
    });
    const makeJson = (nameA, nameB) => ({
      duplicates: [{
        firstFile: { name: nameA, start: 1, end: 5 },
        secondFile: { name: nameB, start: 1, end: 5 },
      }],
    });

    // Cross-root mismatch between JSON and SARIF MUST be rejected
    assert.throws(
      () => readJscpdOccurrences(
        makeJson("/producerA/apps/web/src/lib/authz.ts", "/producerA/apps/web/src/utils/shared.ts"),
        makeSarif("/producerB/apps/web/src/lib/authz.ts", "/producerB/apps/web/src/utils/shared.ts"),
        "runtime",
        { repositoryRoot: "/producerA" },
      ),
      /invalid SARIF source location/,
    );
    assert.throws(
      () => readJscpdOccurrences(
        makeJson("apps/web/src/lib/nonexistent.ts", "apps/web/src/lib/authz.ts"),
        makeSarif("apps/web/src/lib/nonexistent.ts", "apps/web/src/lib/authz.ts"),
        "runtime",
        { repositoryRoot: root, candidateFiles },
      ),
      /invalid JSON source location/,
    );
    assert.throws(
      () => canonicalizeJscpdReports(makeJson("/outside/apps/web/src/a.ts", "apps/web/src/b.ts"), makeSarif("apps/web/src/a.ts", "apps/web/src/b.ts"), root),
      /external or ambiguous path/,
    );
    assert.throws(
      () => canonicalizeJscpdReports(makeJson("apps/web/src/a.ts", "apps/web/src/b.ts"), makeSarif("https://host/foo.ts", "apps/web/src/b.ts"), root),
      /external or ambiguous path/,
    );

    // listGitCandidateFiles on real repo HEAD
    const realRepoRoot = path.resolve(import.meta.dirname, "../..");
    const headSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: realRepoRoot, encoding: "utf8" }).trim();
    const realFiles = listGitCandidateFiles(realRepoRoot, headSha);
    assert.ok(realFiles.has("scripts/checks/duplication-policy.mjs"));
    assert.throws(() => listGitCandidateFiles(realRepoRoot, "short"), /full candidateSha/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("check-duplication runScope produces portable canonical reports and formatDuplicationReport renders breakdown and justifications", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-check-dup-runscope-"));
  const reportOut = path.join(root, "persisted");
  try {
    mkdirSync(path.join(root, "scripts/checks"), { recursive: true });
    for (const scopeDir of DUPLICATION_SCOPES.runtime.paths) {
      mkdirSync(path.join(root, scopeDir), { recursive: true });
    }
    mkdirSync(path.join(root, "apps/web/src/lib"), { recursive: true });
    writeFileSync(path.join(root, "scripts/checks/duplication-runtime-baseline.json"), JSON.stringify({ version: 1, fingerprints: {} }), "utf8");
    const block = [
      "export function dupRunScope(alpha: number, beta: number, gamma: number) {",
      "  const stepOne = alpha + beta + 10;",
      "  const stepTwo = stepOne * gamma + 20;",
      "  const stepThree = stepTwo - alpha + beta + 30;",
      "  const stepFour = stepThree * 2 + alpha - gamma;",
      "  return [stepOne, stepTwo, stepThree, stepFour, alpha, beta, gamma].join(':');",
      "}",
    ].join("\n");
    writeFileSync(path.join(root, "apps/web/src/lib/one.ts"), `${block}\n`, "utf8");
    writeFileSync(path.join(root, "apps/web/src/lib/two.ts"), `${block}\n`, "utf8");

    const baseline = {
      scopes: {
        runtime: { files: 2, lines: 20, tokens: 200, clones: 1, fingerprints: 1, duplicatedLines: 7, duplicatedTokens: 71, percentage: 35, percentageTokens: 35.5 },
      },
    };
    const scopeResult = runScope("runtime", baseline, {
      reportDirectory: reportOut,
      rootDir: root,
      candidateFiles: new Set(["apps/web/src/lib/one.ts", "apps/web/src/lib/two.ts"]),
    });
    assert.equal(scopeResult.occurrences.length, 1);
    const persisted = JSON.parse(readFileSync(scopeResult.reportArtifacts.jsonPath, "utf8"));
    assert.deepEqual(
      [persisted.duplicates[0].firstFile.name, persisted.duplicates[0].secondFile.name].sort(),
      ["apps/web/src/lib/one.ts", "apps/web/src/lib/two.ts"],
    );

    const formatted = formatDuplicationReport({
      results: [scopeResult],
      toolVersion: { actual: DUPLICATION_TOOL_VERSION, expected: DUPLICATION_TOOL_VERSION },
      justificationReport: {
        keepIntentional: 1,
        noActionNoise: 0,
        staleKeepIntentional: ["runtime:aaaa1111bbbb2222"],
        staleNoActionNoise: [],
      },
      scope: "all",
    });
    assert.match(formatted, /RUNTIME_BREAKDOWN:/);
    assert.match(formatted, /STALE_KEEP_INTENTIONAL: runtime:aaaa1111bbbb2222/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("duplication-policy error and edge branches fail closed or classify deterministically", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-policy-branches-"));
  try {
    mkdirSync(path.join(root, "apps/web/src/dup"), { recursive: true });
    mkdirSync(path.join(root, "apps/web/data/dup"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/src/dup/item.ts"), "export const a = 1;\n", "utf8");
    writeFileSync(path.join(root, "apps/web/data/dup/item.ts"), "export const b = 2;\n", "utf8");
    writeFileSync(path.join(root, "root-level.ts"), "export const c = 3;\n", "utf8");

    assert.deepEqual(findDuplicationPathMatches("", root), []);
    assert.deepEqual(findDuplicationPathMatches("apps/web/src/dup/item.ts", root), ["apps/web/src/dup/item.ts"]);
    assert.deepEqual(findDuplicationPathMatches("root-level.ts", root), ["root-level.ts"]);
    assert.equal(duplicationRuntimeForPath("dup/item.ts", root), "web");
    assert.equal(duplicationRuntimeForPath("root-level.ts", root), "unknown");
    assert.equal(duplicationRuntimeForPath("helper.py", root), "python");
    assert.equal(duplicationRuntimeForPath("query.sql", root), "sql");
    assert.equal(duplicationRuntimeForPath("", root), "unknown");

    assert.throws(() => buildJscpdArguments("runtime", "b.json", "out", ""), /non-empty string/);
    assert.throws(() => validateDuplicationMetricsBaseline({ schemaVersion: 1 }), /schemaVersion 2/);
    assert.throws(() => validateDuplicationMetricsBaseline({ schemaVersion: 2, sourceCommit: "bad" }), /full sourceCommit/);
    assert.throws(() => validateDuplicationMetricsBaseline({
      ...BASELINE,
      minLines: 99,
    }), /detector thresholds mismatch/);
    assert.throws(() => validateDuplicationMetricsBaseline({
      ...BASELINE,
      scopes: { ...BASELINE.scopes, runtime: { ...BASELINE.scopes.runtime, clones: -1 } },
    }), /invalid runtime\.clones/);

    assert.throws(() => evaluateDuplicationTarget({ lines: -1, tokens: 10, duplicatedLines: 0, duplicatedTokens: 0 }), /non-negative integer/);
    assert.throws(() => evaluateDuplicationTarget({ lines: 0, tokens: 10, duplicatedLines: 0, duplicatedTokens: 0 }), /positive totals/);
    assert.throws(() => nativeBaselineFingerprintCount({ version: 2 }), /version 1/);
    assert.throws(() => readJscpdFingerprints({ runs: [{ results: [{}] }] }), /jscpdCloneHash\/v1/);

    assert.throws(() => readJscpdOccurrences({ duplicates: [] }, { runs: [{ results: [] }] }, ""), /scope name/);
    assert.throws(() => readJscpdOccurrences({}, { runs: [{ results: [] }] }, "runtime"), /duplicates is required/);
    assert.throws(() => readJscpdOccurrences({ duplicates: [] }, {}, "runtime"), /runs\[0\]\.results/);
    assert.throws(() => readJscpdOccurrences({ duplicates: [{}] }, { runs: [{ results: [{}] }] }, "runtime"), /jscpdCloneHash\/v1/);
    assert.throws(() => readJscpdOccurrences({
      duplicates: [{
        firstFile: { name: "apps/web/src/a.ts", start: 1, end: 5 },
        secondFile: { name: "apps/web/src/b.ts", start: 1, end: 5 },
      }],
    }, {
      runs: [{
        results: [{
          locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
          relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/other.ts" }, region: { startLine: 1, endLine: 5 } } }],
          partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
        }],
      }],
    }, "runtime"), /second source location differs/);
    assert.throws(() => readJscpdOccurrences({
      duplicates: [{ firstFile: { name: "apps/web/src/a.ts", start: 1, end: 5 } }],
    }, {
      runs: [{
        results: [{
          locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
          partialFingerprints: { "jscpdCloneHash/v1": "a1b2c3d4e5f60718" },
        }],
      }],
    }, "runtime"), /two source locations are required/);

    const baseReg = (justifications) => ({ schemaVersion: 1, justifications });
    const validEntry = {
      scope: "runtime",
      fingerprint: "a1b2c3d4e5f60718",
      classification: "KEEP_INTENTIONAL",
      reason: "Valid reason.",
      evidence: "apps/web/src/a.ts:1-5 et apps/web/src/b.ts:1-5",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    };
    const opts = { nativeBaselines: { runtime: { version: 1, fingerprints: { a1b2c3d4e5f60718: {} } } } };
    assert.throws(() => validateDuplicationJustificationsRegistry({ schemaVersion: 2 }, opts), /schemaVersion 1/);
    assert.throws(() => validateDuplicationJustificationsRegistry({ schemaVersion: 1, justifications: null }, opts), /justifications array/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([null]), opts), /must be an object/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, scope: "nope" }]), opts), /unknown scope/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, fingerprint: "bad" }]), opts), /invalid fingerprint/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([validEntry, validEntry]), opts), /duplicate entry/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, reason: "  " }]), opts), /non-empty reason/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, evidence: "" }]), opts), /non-empty evidence/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([{ ...validEntry, reviewedRef: "short" }]), opts), /full reviewedRef SHA/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([validEntry]), {
      ...opts,
      reviewedRefValidation: { auditedSha: "short", gitRunner: () => {} },
    }), /full audited SHA/);
    assert.throws(() => validateDuplicationJustificationsRegistry(baseReg([validEntry]), {
      ...opts,
      reviewedRefValidation: { auditedSha: "21c83ff399cb812c1dba18b1f19411b5fc7833e4", gitRunner: null },
    }), /Git runner/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("current occurrence evidence accepts paths relative to their scope and rejects different files", () => {
  const registry = {
    schemaVersion: 1,
    justifications: [{
      scope: "tests",
      fingerprint: "a1b2c3d4e5f60718",
      classification: "KEEP_INTENTIONAL",
      reason: "Independent boundaries.",
      evidence: "app/server-translation-boundary.test.ts:9-25 et components/client-boundary.test.ts:8-24",
      reviewedRef: "21c83ff399cb812c1dba18b1f19411b5fc7833e4",
    }],
  };
  const options = {
    nativeBaselines: NATIVE_BASELINES,
    currentFingerprintsByScope: { tests: new Set(["a1b2c3d4e5f60718"]) },
    currentOccurrencesByScope: { tests: [{
      fingerprint: "a1b2c3d4e5f60718",
      occurrenceA: { path: "apps/web/src/app/server-translation-boundary.test.ts", startLine: 9, endLine: 25 },
      occurrenceB: { path: "apps/web/src/components/client-boundary.test.ts", startLine: 8, endLine: 24 },
    }] },
  };
  assert.equal(validateDuplicationJustificationsRegistry(registry, options).keepIntentional, 1);
  const entry = registry.justifications[0];
  for (const evidence of [
    "(app/server-translation-boundary.test.ts:9-25), et `components/client-boundary.test.ts:8-24`",
    "[app/server-translation-boundary.test.ts], {components/client-boundary.test.ts}.",
    "(app\\server-translation-boundary.test.ts:9-25), et components/client-boundary.test.ts:8-24,",
  ]) {
    entry.evidence = evidence;
    assert.equal(validateDuplicationJustificationsRegistry(registry, options).keepIntentional, 1);
  }
  const occurrence = options.currentOccurrencesByScope.tests[0].occurrenceA;
  for (const wrongPath of [
    "apps/web/src/other/server-translation-boundary.test.ts",
    "apps/web/src/app/server-translation-boundary.test.tsx",
    "apps/web/src/app/server-translation-boundary.test.ts-extra",
  ]) {
    const original = occurrence.path;
    occurrence.path = wrongPath;
    assert.throws(() => validateDuplicationJustificationsRegistry(registry, options), /CURRENT occurrence pair/);
    occurrence.path = original;
  }
  options.currentOccurrencesByScope.tests[0].occurrenceB.path = "apps/web/src/other/client-boundary.test.ts";
  assert.throws(() => validateDuplicationJustificationsRegistry(registry, options), /CURRENT occurrence pair/);
});

test("duplication selection respects native language and corpus boundaries", () => {
  for (const [file, scope, expected] of [
    ["apps/web/instrumentation.ts", "runtime", true],
    ["apps/web/instrumentation-client.ts", "runtime", true],
    ["apps/web/supabase/migration-contracts/example.test.ts", "tests", true],
    ["e2e/example.sql", "runtime", false],
    ["e2e/example.sql", "sql-tests", true],
    ["e2e/example.test.ts", "sql-tests", false],
    ["scripts/data/example.mjs", "runtime", true],
    ["scripts/data/example.mjs", "fixtures/data", false],
  ]) assert.equal(isPathAdmissibleForDuplicationScope(file, scope), expected, `${file}: ${scope}`);
});
