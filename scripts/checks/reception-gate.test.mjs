import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_SUSPENDED,
  NODE_PYTHON_RISK_FAMILIES,
  classifyCoverageFile,
  evaluateCandidateFileCoverage,
  getApplicableCoverageMetrics,
} from "./coverage-policy.mjs";
import { DUPLICATION_IMPROVEMENT_TARGETS, evaluateReception, inferRuntimeScope, isInstrumentableRuntimeFile } from "./reception-gate.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);

function metric(covered, total) {
  return { covered, total };
}

function fullMetrics(covered, total = 100) {
  return {
    statements: metric(covered, total),
    lines: metric(covered, total),
    functions: metric(covered, total),
    branches: metric(covered, total),
  };
}

test("Node and Python risk classification assigns the expected families and thresholds", () => {
  assert.equal(classifyCoverageFile("scripts/checks/coverage-policy.mjs", { scope: "node" }).domain, "security-authz-integrity");
  assert.equal(classifyCoverageFile("scripts/ci/publish-main.mjs", { scope: "node" }).domain, "security-authz-integrity");
  assert.equal(classifyCoverageFile("scripts/ci/select-e2e-sql-plan.mjs", { scope: "node" }).domain, "ci-migrations-publication");
  assert.equal(classifyCoverageFile("scripts/reports/generate-coverage-reference.mjs", { scope: "node" }).domain, "business-api-persistence");
  assert.equal(classifyCoverageFile("scripts/design/generate-design-system-board.mjs", { scope: "node" }).domain, "ui-presentational");

  assert.equal(classifyCoverageFile("src/security_utils.py", { scope: "python" }).domain, "security-authz-integrity");
  assert.equal(classifyCoverageFile("scripts/run_cleanup.py", { scope: "python" }).domain, "ci-migrations-publication");
  assert.equal(classifyCoverageFile("src/database.py", { scope: "python" }).domain, "business-api-persistence");
  assert.equal(classifyCoverageFile("src/utils.py", { scope: "python" }).domain, "other-node-python");

  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["security-authz-integrity"].minimum, { statements: 90, lines: 90, branches: 80, functions: 90 });
  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["ci-migrations-publication"].minimum, { statements: 90, lines: 90, branches: 80, functions: 90 });
  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["business-api-persistence"].minimum, { statements: 80, lines: 80, branches: 70, functions: 80 });
  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["other-node-python"].minimum, { statements: 80, lines: 80, branches: 75, functions: 80 });
  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["ui-presentational"].minimum, { statements: 70, lines: 70, branches: 70, functions: 70 });

  assert.deepEqual(getApplicableCoverageMetrics("python"), ["lines", "branches"]);
  assert.deepEqual(getApplicableCoverageMetrics("node"), ["statements", "branches", "functions", "lines"]);
});

test("evaluateCandidateFileCoverage supports Python Cobertura metrics without failing on unpublished statements/functions", () => {
  const result = evaluateCandidateFileCoverage({
    "maintenance/python/src/utils.py": {
      lines: { covered: 80, total: 100, pct: 80 },
      branches: { covered: 75, total: 100, pct: 75 },
    },
  }, ["src/utils.py"], { scope: "python" });
  assert.equal(result.status, "PASS");
  assert.equal(result.assessments[0].metrics.statements.status, "NOT_MEASURED");
  assert.equal(result.assessments[0].metrics.functions.status, "NOT_MEASURED");
  assert.equal(result.assessments[0].metrics.lines.pct, 80);
  assert.equal(result.assessments[0].metrics.branches.pct, 75);
});

test("reception refuses insufficient coverage despite progression", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{
      path: "apps/web/src/lib/auth/session.ts",
      before: fullMetrics(40, 100),
      after: fullMetrics(70, 100), // +30pp progression, still below 90% (floor 85%) / 80% (floor 75%)
    }],
    scenarios: ["auth_session_valid", "auth_session_rejected"],
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.equal(result.receptionStatus, "PARTIEL");
  assert.ok(result.blockingReasons.includes("FILES_UNDER_TARGET"));
  assert.equal(result.filesUnderTarget.length, 4);
  assert.equal(result.filesUnderTarget[0].progressed, true);
});

test("reception refuses omitted instrumentable files", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: [
      "scripts/ci/publish-main.mjs",
      "scripts/ci/coverage-publication.mjs",
    ],
    files: [{
      path: "scripts/ci/publish-main.mjs",
      before: fullMetrics(85, 100),
      after: fullMetrics(92, 100),
    }],
    scenarios: ["publish_main_happy_path"],
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.blockingReasons.includes("OMITTED_FILES"));
  assert.deepEqual(result.omittedFiles, ["scripts/ci/coverage-publication.mjs"]);
});

test("reception refuses stale proofs (candidate SHA mismatch or file proof mismatch)", () => {
  const result = evaluateReception({
    candidateSha: SHA_B,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["scripts/reports/generate-coverage-reference.mjs"],
    files: [{
      path: "scripts/reports/generate-coverage-reference.mjs",
      proofSha: SHA_B,
      before: fullMetrics(75, 100),
      after: fullMetrics(85, 100),
    }],
    scenarios: ["coverage_reference_report"],
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.blockingReasons.includes("STALE_PROOF"));
  assert.ok(result.staleProofs.some((entry) => entry.code === "CANDIDATE_SHA_MISMATCH"));
  assert.ok(result.staleProofs.some((entry) => entry.code === "FILE_PROOF_STALE"));
});

test("reception refuses missing metrics (NOT_MEASURED is never PASS)", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["scripts/reports/generate-coverage-reference.mjs"],
    files: [{
      path: "scripts/reports/generate-coverage-reference.mjs",
      before: fullMetrics(70, 100),
      after: {
        statements: metric(85, 100),
        lines: metric(85, 100),
        functions: metric(85, 100),
        // branches missing
      },
    }],
    scenarios: ["coverage_reference_report"],
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.blockingReasons.includes("MISSING_METRICS"));
  assert.equal(result.missingMetrics.length, 1);
  assert.equal(result.missingMetrics[0].metric, "branches");
});

test("reception refuses unauthorized exceptions and accepts owner-approved exceptions", () => {
  const unauthorized = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["scripts/reports/generate-coverage-reference.mjs"],
    files: [{
      path: "scripts/reports/generate-coverage-reference.mjs",
      before: fullMetrics(50, 100),
      after: fullMetrics(50, 100),
    }],
    scenarios: ["coverage_reference_report"],
    exceptions: [{
      file: "scripts/reports/generate-coverage-reference.mjs",
      reason: "Too hard to test",
      // missing ownerApprovedBy and approvalRef
    }],
  });

  assert.equal(unauthorized.verdict, "PARTIEL");
  assert.ok(unauthorized.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));
  assert.equal(unauthorized.unauthorizedExceptions.length, 1);

  const authorized = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["scripts/reports/generate-coverage-reference.mjs"],
    files: [{
      path: "scripts/reports/generate-coverage-reference.mjs",
      before: fullMetrics(50, 100),
      after: fullMetrics(50, 100),
    }],
    scenarios: ["coverage_reference_report"],
    exceptions: [{
      file: "scripts/reports/generate-coverage-reference.mjs",
      reason: "Legacy branch unreachable without hardware fixture",
      ownerApprovedBy: "Maxence",
      approvalRef: "OWNER-ARB-2026-12-17",
    }],
  });

  assert.equal(authorized.verdict, "TERMINÉ");
  assert.equal(authorized.authorizedExceptions.length, 1);
});

test("reception refuses global average compensation and unvalidated critical scenarios / discriminating proofs", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: [
      "apps/web/src/lib/actions/action-a.ts",
      "apps/web/src/lib/actions/action-b.ts",
    ],
    files: [
      { path: "apps/web/src/lib/actions/action-a.ts", before: fullMetrics(90, 100), after: fullMetrics(100, 100) },
      { path: "apps/web/src/lib/actions/action-b.ts", before: fullMetrics(40, 100), after: fullMetrics(60, 100) },
    ],
    scenarios: ["action_a_create"],
    criticalScenariosPending: ["action_b_authz_denial"],
    isCriticalFix: true,
    discriminatingProof: { verified: false },
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.blockingReasons.includes("FILES_UNDER_TARGET"));
  assert.ok(result.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
  assert.ok(result.unvalidatedCriticalScenarios.includes("action_b_authz_denial"));
  assert.ok(result.unvalidatedCriticalScenarios.includes("MISSING_DISCRIMINATING_PROOF"));
});

test("reception passes cleanly when all targets, scenarios, and proofs are satisfied", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: [
      "apps/web/src/lib/actions/action-a.ts",
      "maintenance/python/src/utils.py",
    ],
    files: [
      { path: "apps/web/src/lib/actions/action-a.ts", before: fullMetrics(60, 100), after: { statements: metric(82, 100), lines: metric(82, 100), functions: metric(80, 100), branches: metric(72, 100) } },
      { path: "maintenance/python/src/utils.py", before: { lines: metric(70, 100), branches: metric(60, 100) }, after: { lines: metric(82, 100), branches: metric(76, 100) } },
    ],
    scenarios: ["action_create_positive", "action_create_authz_denied", "python_utils_edge"],
    isCriticalFix: true,
    discriminatingProof: { verified: true, method: "before-after-characterization" },
  });

  assert.equal(result.verdict, "TERMINÉ");
  assert.equal(result.receptionStatus, "RECEPTIONNE");
  assert.deepEqual(result.blockingReasons, []);
  assert.equal(result.publicationPolicy.coverageEnforcementSuspended, true);
  assert.equal(result.publicationPolicy.gitPublicationBlockedByCoverage, false);
});

test("global coverage suspension and unblocked Git publication are preserved", () => {
  assert.equal(COVERAGE_ENFORCEMENT_SUSPENDED, true);
  assert.equal(COVERAGE_ENFORCEMENT_POLICY.suspension.active, true);
  assert.equal(COVERAGE_ENFORCEMENT_POLICY.scopes.web.candidateFiles.state, "OBSERVE");
  assert.equal(COVERAGE_ENFORCEMENT_POLICY.scopes.mobile.state, "OBSERVE");

  const prePushHook = fs.readFileSync(path.join(repositoryRoot, ".githooks", "pre-push"), "utf8");
  const prePushGuard = fs.readFileSync(path.join(repositoryRoot, "scripts", "ci", "pre_push_guard.ps1"), "utf8");
  assert.doesNotMatch(prePushHook, /check:reception|reception-gate|check-reception/);
  assert.doesNotMatch(prePushGuard, /check:reception|reception-gate|check-reception/);
});

test("inferRuntimeScope and isInstrumentableRuntimeFile distinguish runtime vs non-runtime files", () => {
  assert.equal(inferRuntimeScope("apps/web/src/lib/auth/session.ts"), "web");
  assert.equal(inferRuntimeScope("apps/mobile/features/account/account.tsx"), "mobile");
  assert.equal(inferRuntimeScope("scripts/checks/reception-gate.mjs"), "node");
  assert.equal(inferRuntimeScope("maintenance/python/src/utils.py"), "python");
  assert.equal(inferRuntimeScope("documentation/development/TESTING.md"), null);

  assert.equal(isInstrumentableRuntimeFile("scripts/checks/reception-gate.mjs"), true);
  assert.equal(isInstrumentableRuntimeFile("scripts/checks/reception-gate.test.mjs"), false);
  assert.equal(isInstrumentableRuntimeFile("documentation/development/TESTING.md"), false);
});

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
    scenarios: ["auth_session_valid", "auth_session_rejected"],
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
  const clean = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{
      path: "apps/web/src/lib/auth/session.ts",
      before: fullMetrics(80, 100),
      after: fullMetrics(95, 100),
    }],
    scenarios: ["auth_session_valid", "auth_session_rejected"],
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
