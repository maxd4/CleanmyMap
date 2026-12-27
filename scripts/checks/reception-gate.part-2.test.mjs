import * as support from "./reception-gate.test-support.mjs";
const { assert, createHash, execFileSync, initializeTemporaryRepository, writeTemporaryRepositoryFile, fs, os, path, test, runWithExecutionEvidence, prepareCommitAttributionIntent, finalizeCommitAttribution, fileURLToPath, COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_SUSPENDED, NODE_PYTHON_RISK_FAMILIES, classifyCoverageFile, evaluateCandidateFileCoverage, getApplicableCoverageMetrics, DUPLICATION_IMPROVEMENT_TARGETS, detectIdenticalNewTests, evaluateReception, extractNormalizedTestBodies, inferRuntimeScope, isInstrumentableRuntimeFile, validateReceptionException, provenEmptyMetrics, readSummaryMetricsByFile, readVerifiedScopedRunOccurrences, runReceptionCheck, DUPLICATION_TOOL_VERSION, repositoryRoot, SHA_A, SHA_B, initializeReceptionRepository, installReceptionCliFixture, metric, fullMetrics, PASS_SCENARIO, evaluateTrustedReception } = support;

test("reception refuses new clones, identical new tests, and unjustified modified-file duplication", () => {
  const baseInput = {
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{
      path: "apps/web/src/lib/auth/session.ts",
      before: fullMetrics(85, 100),
      after: fullMetrics(95, 100),
    }],
    scenarios: [PASS_SCENARIO("auth_session_valid"), PASS_SCENARIO("auth_session_rejected")],
    verifyExecutionArtifact: () => true,
    duplicationRequired: true,
  };

  const withNewClone = evaluateReception({
    ...baseInput,
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: ["abcdef1234567890"] },
  });
  assert.equal(withNewClone.verdict, "PARTIEL");
  assert.ok(withNewClone.blockingReasons.includes("NEW_CLONE_FINGERPRINTS"));

  const withIdenticalTests = evaluateReception({
    ...baseInput,
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 1 },
  });
  assert.equal(withIdenticalTests.verdict, "PARTIEL");
  assert.ok(withIdenticalTests.blockingReasons.includes("IDENTICAL_NEW_TESTS"));

  const withModifiedDup = evaluateReception({
    ...baseInput,
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: 0, unjustifiedModifiedFileClones: 2 },
  });
  assert.equal(withModifiedDup.verdict, "PARTIEL");
  assert.ok(withModifiedDup.blockingReasons.includes("UNJUSTIFIED_MODIFIED_FILE_DUPLICATION"));
});

test("reception refuses absent, stale, or manipulated duplication proofs and policy overrides", () => {
  const baseInput = {
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{
      path: "apps/web/src/lib/auth/session.ts",
      after: fullMetrics(95, 100),
    }],
    scenarios: ["auth_session_valid"],
    duplicationRequired: true,
  };

  const missing = evaluateReception(baseInput);
  assert.equal(missing.verdict, "PARTIEL");
  assert.ok(missing.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));

  const stale = evaluateReception({
    ...baseInput,
    duplication: { proofSha: SHA_B, proofStatus: "MEASURED", newCloneFingerprints: 0 },
  });
  assert.equal(stale.verdict, "PARTIEL");
  assert.ok(stale.staleProofs.some((p) => p.code === "DUPLICATION_PROOF_STALE"));

  const manipulatedMetrics = evaluateReception({
    ...baseInput,
    duplication: {
      proofSha: SHA_A,
      proofStatus: "MEASURED",
      scopes: { runtime: { lines: 100, duplicatedLines: 150, tokens: 500, duplicatedTokens: 100, newClones: 0 } },
    },
  });
  assert.equal(manipulatedMetrics.verdict, "PARTIEL");
  assert.ok(manipulatedMetrics.blockingReasons.includes("MANIPULATED_METRICS_OR_POLICY"));

  const withOverride = evaluateReception({
    ...baseInput,
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: 0 },
    policyOverrides: { threshold: 50 },
  });
  assert.equal(withOverride.verdict, "PARTIEL");
  assert.ok(withOverride.blockingReasons.includes("MANIPULATED_METRICS_OR_POLICY"));
});

test("reception accepts clean joint coverage and duplication while exposing improvement targets", () => {
  const clean = evaluateTrustedReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{
      path: "apps/web/src/lib/auth/session.ts",
      before: fullMetrics(80, 100),
      after: fullMetrics(95, 100),
    }],
    scenarios: [PASS_SCENARIO("auth_session_valid"), PASS_SCENARIO("auth_session_rejected")],
    integrationProofs: [PASS_SCENARIO("integration")],
    discriminatingProof: { ...PASS_SCENARIO("discriminating"), verified: true },
    verifyExecutionArtifact: () => true,
    duplicationRequired: true,
    duplication: {
      proofSha: SHA_A,
      proofStatus: "MEASURED",
      newCloneFingerprints: 0,
      identicalNewTests: 0,
      unjustifiedModifiedFileClones: 0,
      scopes: {
        runtime: { lines: 1000, duplicatedLines: 9, tokens: 10000, duplicatedTokens: 90, newClones: 0 },
      },
    },
  });
  assert.equal(clean.verdict, "TERMINÉ");
  assert.equal(clean.receptionStatus, "RECEPTIONNE");
  assert.equal(clean.duplication.status, "PASS");
  assert.equal(clean.duplication.historicalOutOfScopeIgnored, true);
  assert.deepEqual(clean.duplication.improvementTargets, DUPLICATION_IMPROVEMENT_TARGETS);
  assert.equal(DUPLICATION_IMPROVEMENT_TARGETS.runtime.maxPercentage, 1.0);
  assert.equal(DUPLICATION_IMPROVEMENT_TARGETS.tests.maxPercentage, 3.0);
  assert.equal(DUPLICATION_IMPROVEMENT_TARGETS["fixtures/data"].maxNewClones, 0);
});

test("reception fails closed on empty duplication, missing proofSha, missing counters, 0/0 metrics, non-executed scenarios, and invented approvals", () => {
  const base = {
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{ path: "apps/web/src/lib/auth/session.ts", after: fullMetrics(95, 100) }],
    scenarios: ["auth_session_valid"],
  };

  // 1. Empty duplication {}
  assert.equal(evaluateReception({ ...base, duplication: {} }).verdict, "PARTIEL");
  // 2. Missing duplication altogether (mandatory by default)
  assert.equal(evaluateReception({ ...base }).verdict, "PARTIEL");
  // 3. Missing proofSha
  const missingSha = evaluateReception({
    ...base,
    duplication: { proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
  });
  assert.equal(missingSha.verdict, "PARTIEL");
  assert.ok(missingSha.staleProofs.some((p) => p.code === "DUPLICATION_PROOF_MISSING_SHA"));

  // 4. Missing counters (must not default to 0)
  const missingCounters = evaluateReception({
    ...base,
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED" },
  });
  assert.equal(missingCounters.verdict, "PARTIEL");
  assert.ok(missingCounters.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));

  // 5. 0/0 coverage metrics on lines/statements
  const zeroDenom = evaluateReception({
    ...base,
    files: [{ path: "apps/web/src/lib/auth/session.ts", after: fullMetrics(0, 0) }],
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
  });
  assert.equal(zeroDenom.verdict, "PARTIEL");
  assert.ok(zeroDenom.blockingReasons.includes("MISSING_METRICS"));

  // 6. Scenario declared but NOT_RUN
  const nonExecutedScenario = evaluateReception({
    ...base,
    scenarios: [{ id: "auth_session_valid", status: "NOT_RUN" }],
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
  });
  assert.equal(nonExecutedScenario.verdict, "PARTIEL");
  assert.ok(nonExecutedScenario.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

  // 7. Invented owner approval (self-approver or invalid ref or not in registry)
  const inventedApproval = evaluateReception({
    ...base,
    files: [{ path: "apps/web/src/lib/auth/session.ts", after: fullMetrics(50, 100) }],
    exceptions: [{
      file: "apps/web/src/lib/auth/session.ts",
      reason: "Waived",
      ownerApprovedBy: "agent",
      approvalRef: "invented-ref",
    }],
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
  });
  assert.equal(inventedApproval.verdict, "PARTIEL");
  assert.ok(inventedApproval.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));

  const notInRegistry = evaluateReception({
    ...base,
    files: [{ path: "apps/web/src/lib/auth/session.ts", after: fullMetrics(50, 100) }],
    exceptions: [{
      file: "apps/web/src/lib/auth/session.ts",
      reason: "Waived",
      ownerApprovedBy: "Maxence",
      approvalRef: "PR-999",
    }],
    approvedRegistry: [{ file: "apps/web/src/lib/other.ts", ownerApprovedBy: "Maxence", approvalRef: "PR-1" }],
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
  });
  assert.equal(notInRegistry.verdict, "PARTIEL");
  assert.ok(notInRegistry.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));
});

test("detectIdenticalNewTests catches strictly identical test bodies below jscpd thresholds", () => {
  const duplicates = detectIdenticalNewTests({
    testFiles: ["scripts/checks/a.test.mjs", "scripts/checks/b.test.mjs", "maintenance/python/tests/test_a.py"],
    readFile: (rel) => {
      if (rel.endsWith("a.test.mjs")) return 'test("first", () => { assert.equal(1 + 1, 2); });\n';
      if (rel.endsWith("b.test.mjs")) return 'test("second", () => { assert.equal(1 + 1, 2); });\n';
      return 'def test_one():\n    assert 1 == 1\ndef test_two():\n    assert 1 == 1\n';
    },
  });
  assert.equal(duplicates.length, 2);
  assert.equal(duplicates[0].fileA, "scripts/checks/a.test.mjs");
  assert.equal(duplicates[0].fileB, "scripts/checks/b.test.mjs");
  assert.equal(duplicates[1].titleA, "test_one");
  assert.equal(duplicates[1].titleB, "test_two");
});

test("quality can retain historical identical tests without changing reception policy", () => {
  const contents = {
    "scripts/a.test.mjs": 'test("a", () => { assert.equal(2, 2); });',
    "scripts/b.test.mjs": 'test("b", () => { assert.equal(2, 2); });',
    "scripts/c.test.mjs": 'test("c", () => { assert.equal(3, 3); }); test("d", () => { assert.equal(3, 3); });',
  };
  const options = { testFiles: Object.keys(contents), baseRef: "base", readFile: (file) => contents[file],
    readBaseFile: (file) => file.endsWith("c.test.mjs") ? null : contents[file] };
  assert.equal(detectIdenticalNewTests(options).length, 1);
  const findings = detectIdenticalNewTests({ ...options, includeHistorical: true });
  assert.deepEqual(findings.map((entry) => entry.baselineStatus), ["HISTORICAL", "NEW"]);
  assert.equal(detectIdenticalNewTests({ ...options, baseRef: null, readBaseFile: null, includeHistorical: true })[0].baselineStatus, "UNKNOWN");
});
