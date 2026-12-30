import { test } from "node:test";
import {
  BASELINE, CURRENT_JUSTIFICATIONS,
  DUPLICATION_GRACE, DUPLICATION_MIN_LINES,
  DUPLICATION_MIN_TOKENS, DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
  DUPLICATION_POLICY_FINGERPRINT, DUPLICATION_POLICY_VERSION,
  DUPLICATION_SCOPES, DUPLICATION_TARGET_PERCENTAGE,
  DUPLICATION_TOOL, DUPLICATION_TOOL_VERSION,
  NATIVE_BASELINES, assert,
  buildJscpdArguments, classifyCloneRuntimeAttribution,
  compareDuplicationMetrics, computeDuplicationPolicyFingerprint,
  duplicationRuntimeForPath, evaluateDuplicationTarget,
  execFileSync, formatDuplicationReport,
  isPathAdmissibleForDuplicationScope, mkdirSync,
  listGitUntrackedFilesForScope,
  mkdtempSync, os,
  parseExecutedJscpdVersion, path,
  readFileSync, readJscpdFingerprints,
  readJscpdMetrics, readJscpdOccurrences,
  rmSync, runDuplicationPolicy,
  summarizeDuplicationByRuntime, validateDuplicationJustificationsRegistry,
  validateDuplicationMetricsBaseline, verifyExecutedJscpdVersion,
  writeFileSync,
} from "./duplication-policy.test-support.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";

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

test("duplication reporting preserves invalid justification diagnostics with the complete ratchet report", () => {
  const output = formatDuplicationReport({
    results: [{
      scopeName: "runtime",
      metrics: { clones: 1, duplicatedLines: 5, lines: 100, percentage: 5, duplicatedTokens: 50, tokens: 1000, newClones: 1 },
      comparison: { status: "FAIL", failures: ["new clone fingerprints detected (1)"], deltas: {} },
    }],
    justificationReport: {
      validationFailures: ["entry 21 evidence does not cover the CURRENT occurrence pair."],
      keepIntentional: 0,
      noActionNoise: 0,
      staleKeepIntentional: [],
      staleNoActionNoise: [],
    },
  });
  assert.match(output, /runtime: 1 clones/);
  assert.match(output, /FAIL_REASON: new clone fingerprints detected/);
  assert.match(output, /JUSTIFICATION_VALIDATION_FAILURE: entry 21 evidence does not cover the CURRENT occurrence pair/);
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

test("jscpd excludes untracked source clones and still detects tracked clones", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cmm-jscpd-untracked-test-"));
  try {
    for (const prefix of DUPLICATION_SCOPES.runtime.paths) {
      if (/\.(?:ts|tsx)$/i.test(prefix)) continue;
      mkdirSync(path.join(root, prefix), { recursive: true });
    }
    for (const file of ["apps/web/instrumentation.ts", "apps/web/instrumentation-client.ts"]) {
      const destination = path.join(root, file);
      mkdirSync(path.dirname(destination), { recursive: true });
      writeFileSync(destination, `export const ${path.basename(file, ".ts").replaceAll("-", "_")} = true;`, "utf8");
    }
    const trackedSource = "apps/web/src/duplication-source.ts";
    const trackedClone = "apps/web/src/duplication-source-copy.ts";
    const trackedTestSupport = "apps/web/src/duplication.test-support.ts";
    const untrackedClone = "apps/web/src/untracked-duplication.ts";
    const body = Array.from({ length: 24 }, (_, index) => `export const trackedValue${index} = ${index + 10};`).join("\n");
    for (const file of [trackedSource, trackedClone, trackedTestSupport, untrackedClone]) {
      const destination = path.join(root, file);
      mkdirSync(path.dirname(destination), { recursive: true });
      writeFileSync(destination, body, "utf8");
    }
    execFileSync(gitExecutable(), ["init", "--quiet"], { cwd: root, stdio: "ignore" });
    execFileSync(gitExecutable(), ["config", "user.name", "Duplication Test"], { cwd: root, stdio: "ignore" });
    execFileSync(gitExecutable(), ["config", "user.email", "duplication-test@example.invalid"], { cwd: root, stdio: "ignore" });
    execFileSync(gitExecutable(), ["add", trackedSource, trackedClone, trackedTestSupport, "apps/web/instrumentation.ts", "apps/web/instrumentation-client.ts"], { cwd: root, stdio: "ignore" });
    execFileSync(gitExecutable(), ["commit", "--quiet", "-m", "tracked duplication fixtures"], { cwd: root, stdio: "ignore" });

    const excludedUntrackedFiles = listGitUntrackedFilesForScope(root, "runtime");
    assert.deepEqual(excludedUntrackedFiles, [untrackedClone]);
    const baseline = path.join(root, "baseline.json");
    const output = path.join(root, "report");
    writeFileSync(baseline, JSON.stringify({ version: 1, fingerprints: {} }), "utf8");
    const runner = path.resolve(import.meta.dirname, "../..", "node_modules/jscpd/run-jscpd.js");
    execFileSync(process.execPath, [runner, ...buildJscpdArguments("runtime", baseline, output, "json", root, excludedUntrackedFiles)], {
      cwd: root,
      stdio: "pipe",
    });
    const report = JSON.parse(readFileSync(path.join(output, "jscpd-report.json"), "utf8"));
    assert.equal(report.statistics.total.sources, 2);
    assert.ok(report.duplicates.some((clone) => {
      const files = [clone.firstFile.name, clone.secondFile.name].map((file) => file.replaceAll("\\", "/"));
      return files.some((file) => file.endsWith("duplication-source.ts"))
        && files.some((file) => file.endsWith("duplication-source-copy.ts"));
    }));
    assert.ok(report.duplicates.every((clone) =>
      !clone.firstFile.name.includes("untracked-duplication") && !clone.secondFile.name.includes("untracked-duplication")));
  } finally {
    rmSync(root, { recursive: true, force: true });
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
