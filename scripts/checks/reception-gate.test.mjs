import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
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
import {
  DUPLICATION_IMPROVEMENT_TARGETS,
  detectIdenticalNewTests,
  evaluateReception,
  extractNormalizedTestBodies,
  inferRuntimeScope,
  isInstrumentableRuntimeFile,
} from "./reception-gate.mjs";
import { runReceptionCheck } from "./check-reception.mjs";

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
    scenarios: [PASS_SCENARIO("auth_session_valid"), PASS_SCENARIO("auth_session_rejected")],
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

const PASS_SCENARIO = (name, proofSha = SHA_A) => ({
  name,
  status: "PASS",
  command: `node --test ${name}.test.mjs`,
  exitCode: 0,
  proofSha,
  artifactPath: `artifacts/${name}.json`,
  artifactSha256: "a".repeat(64),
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
    scenarios: [PASS_SCENARIO("coverage_reference_report")],
    verifyExecutionArtifact: () => true,
    exceptions: [{
      file: "scripts/reports/generate-coverage-reference.mjs",
      reason: "Legacy branch unreachable without hardware fixture",
      ownerApprovedBy: "Maxence",
      approvalRef: "PR-2026",
    }],
    approvedRegistry: [{
      file: "scripts/reports/generate-coverage-reference.mjs",
      ownerApprovedBy: "Maxence",
      approvalRef: "PR-2026",
    }],
    duplication: {
      proofSha: SHA_A,
      proofStatus: "MEASURED",
      newCloneFingerprints: 0,
      identicalNewTests: 0,
      unjustifiedModifiedFileClones: 0,
    },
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
    scenarios: [
      PASS_SCENARIO("action_create_positive"),
      PASS_SCENARIO("action_create_authz_denied"),
      PASS_SCENARIO("python_utils_edge"),
    ],
    isCriticalFix: true,
    discriminatingProof: {
      verified: true,
      status: "PASS",
      method: "before-after-characterization",
      command: "node --test apps/web/src/lib/actions/action-a.test.ts",
      exitCode: 0,
      proofSha: SHA_A,
      artifactPath: "artifacts/discriminating.json",
      artifactSha256: "a".repeat(64),
    },
    verifyExecutionArtifact: () => true,
    duplication: {
      proofSha: SHA_A,
      proofStatus: "MEASURED",
      newCloneFingerprints: 0,
      identicalNewTests: 0,
      unjustifiedModifiedFileClones: 0,
    },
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
  const clean = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{
      path: "apps/web/src/lib/auth/session.ts",
      before: fullMetrics(80, 100),
      after: fullMetrics(95, 100),
    }],
    scenarios: [PASS_SCENARIO("auth_session_valid"), PASS_SCENARIO("auth_session_rejected")],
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

test("CLI runReceptionCheck enforces Git diff, rejects fabricated/incomplete/unattested reports, and accepts authentic complete reports", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-check-reception-cli-"));
  try {
    const git = (args) => execFileSync("git", args, { cwd: tmpRepo, encoding: "utf8" }).trim();
    git(["init"]);
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);

    fs.mkdirSync(path.join(tmpRepo, "apps/web/src/lib/actions"), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, "scripts/checks"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/a.ts"), "export const a = 1;\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/duplication-justifications.json"), JSON.stringify({
      schemaVersion: 1,
      justifications: [{ scope: "runtime", fingerprint: "aaaaaaaaaaaaaaaa", classification: "KEEP_INTENTIONAL", reason: "ok", evidence: "x", reviewedRef: SHA_A }],
    }));
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/duplication-runtime-baseline.json"), JSON.stringify({
      version: 1,
      fingerprints: { "bbbbbbbbbbbbbbbb": 1 },
    }));
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    // Second commit modifies a.ts and b.ts, plus adds identical tests
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/a.ts"), "export const a = 2;\n");
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/b.ts"), "export const b = 2;\n");
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/a.test.ts"), 'it("t1", () => { expect(1).toBe(1); });\nit("t2", () => { expect(1).toBe(1); });\n');
    git(["add", "."]);
    git(["commit", "-m", "feat"]);
    const headSha = git(["rev-parse", "HEAD"]);

    // 1. Artificially reduced expectedFiles + omitted b.ts -> PARTIEL
    const reducedReportPath = path.join(tmpRepo, "reduced.json");
    fs.writeFileSync(reducedReportPath, JSON.stringify({
      expectedFiles: ["apps/web/src/lib/actions/a.ts"],
      scenarios: ["s1"],
    }));
    const reduced = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reducedReportPath}`],
    });
    assert.equal(reduced.result.verdict, "PARTIEL");
    assert.ok(reduced.result.blockingReasons.includes("ARTIFICIALLY_REDUCED_PERIMETER"));
    assert.ok(reduced.result.blockingReasons.includes("OMITTED_FILES"));

    // 2. Unattested covDup report (PUBLICATION_PROOF fails validation) + identical tests -> PARTIEL
    const covDupPath = path.join(tmpRepo, "covdup.json");
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: headSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [
        {
          path: "apps/web/src/lib/actions/a.ts",
          runtime: "web",
          instrumentable: true,
          coverage: {
            state: "MEASURED",
            statements: { covered: 90, total: 100 },
            lines: { covered: 90, total: 100 },
            functions: { covered: 9, total: 10 },
            branches: { covered: 18, total: 20 },
          },
          duplication: { fingerprints: ["bbbbbbbbbbbbbbbb"] }, // historical baseline fp
        },
        {
          path: "apps/web/src/lib/actions/b.ts",
          runtime: "web",
          instrumentable: true,
          coverage: { state: "NOT_MEASURED" },
          duplication: { fingerprints: [] },
        },
      ],
    }));
    const reportScenariosPath = path.join(tmpRepo, "scenarios.json");
    fs.writeFileSync(reportScenariosPath, JSON.stringify({
      scenarios: [{ name: "s1", status: "PASS", command: "node --test apps/web/src/lib/actions/a.test.ts", exitCode: 0, proofSha: headSha }],
    }));
    const unattested = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportScenariosPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateDupProof: () => { throw new Error("invalid proof"); },
    });
    assert.equal(unattested.result.verdict, "PARTIEL");
    assert.ok(unattested.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));
    assert.ok(unattested.result.blockingReasons.includes("OMITTED_FILES")); // b.ts wasn't MEASURED
    assert.ok(unattested.result.blockingReasons.includes("IDENTICAL_NEW_TESTS"));

    // 3. Fix identical test, mark b.ts MEASURED, pass valid PUBLICATION_PROOF, historical clone bbbbbbbbbbbbbbbb allowed -> TERMINÉ
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/a.test.ts"), 'it("t1", () => { expect(1).toBe(1); });\nit("t2", () => { expect(2).toBe(2); });\n');
    git(["add", "apps/web/src/lib/actions/a.test.ts"]);
    git(["commit", "-m", "fix test"]);
    const finalSha = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: finalSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [
        {
          path: "apps/web/src/lib/actions/a.ts",
          runtime: "web",
          instrumentable: true,
          coverage: {
            state: "MEASURED",
            statements: { covered: 90, total: 100 },
            lines: { covered: 90, total: 100 },
            functions: { covered: 9, total: 10 },
            branches: { covered: 18, total: 20 },
          },
          duplication: { fingerprints: ["bbbbbbbbbbbbbbbb"] },
        },
        {
          path: "apps/web/src/lib/actions/b.ts",
          runtime: "web",
          instrumentable: true,
          coverage: {
            state: "MEASURED",
            statements: { covered: 90, total: 100 },
            lines: { covered: 90, total: 100 },
            functions: { covered: 9, total: 10 },
            branches: { covered: 18, total: 20 },
          },
          duplication: { fingerprints: [] },
        },
      ],
    }));
    const scenarioArtifactPath = path.join(tmpRepo, "scenario-pass.json");
    fs.writeFileSync(scenarioArtifactPath, JSON.stringify({ candidateSha: finalSha, status: "PASS", exitCode: 0 }));
    fs.writeFileSync(reportScenariosPath, JSON.stringify({
      scenarios: [{
        name: "s1",
        status: "PASS",
        command: "node --test apps/web/src/lib/actions/a.test.ts",
        exitCode: 0,
        proofSha: finalSha,
        artifactPath: "scenario-pass.json",
        artifactSha256: createHash("sha256").update(fs.readFileSync(scenarioArtifactPath)).digest("hex"),
      }],
    }));
    const valid = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportScenariosPath}`, `--coverage-duplication-report=${covDupPath}`, "--strict"],
      validateCovProof: () => ({
        status: "PASS",
        root: tmpRepo,
        metricsByFile: new Map([
          ["apps/web/src/lib/actions/a.ts", { statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } }],
          ["apps/web/src/lib/actions/b.ts", { statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } }],
        ]),
      }),
      validateDupProof: () => {
        const proofDir = path.join(tmpRepo, "artifacts/duplication-publication", finalSha, "run-valid");
        fs.mkdirSync(path.join(proofDir, "runtime"), { recursive: true });
        fs.mkdirSync(path.join(proofDir, "tests"), { recursive: true });
        fs.mkdirSync(path.join(proofDir, "fixtures/data"), { recursive: true });
        fs.mkdirSync(path.join(proofDir, "sql-tests"), { recursive: true });
        const emptyJson = (clones = 0) => JSON.stringify({
          statistics: { total: { sources: 1, lines: 10, tokens: 10, clones, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0, newClones: 0 } },
          duplicates: clones ? [{ firstFile: { name: "apps/web/src/lib/actions/a.ts", start: 1, end: 5 }, secondFile: { name: "apps/web/src/lib/actions/b.ts", start: 1, end: 5 } }] : [],
        });
        const emptySarif = (fp = null) => JSON.stringify({
          runs: [{
            results: fp ? [{
              partialFingerprints: { "jscpdCloneHash/v1": fp },
              locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/actions/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
              relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/actions/b.ts" }, region: { startLine: 1, endLine: 5 } } }],
            }] : [],
          }],
        });
        fs.writeFileSync(path.join(proofDir, "runtime/jscpd-report.json"), emptyJson(1));
        fs.writeFileSync(path.join(proofDir, "runtime/jscpd-report.sarif"), emptySarif("bbbbbbbbbbbbbbbb"));
        for (const s of ["tests", "fixtures/data", "sql-tests"]) {
          fs.writeFileSync(path.join(proofDir, s, "jscpd-report.json"), emptyJson(0));
          fs.writeFileSync(path.join(proofDir, s, "jscpd-report.sarif"), emptySarif(null));
        }
        const proofFile = path.join(proofDir, "duplication-publication-proof.json");
        const proof = {
          scopes: ["runtime", "tests", "fixtures/data", "sql-tests"].map((name) => ({
            name,
            report: { jsonPath: `${name}/jscpd-report.json`, sarifPath: `${name}/jscpd-report.sarif` },
          })),
        };
        fs.writeFileSync(proofFile, JSON.stringify(proof));
        return { status: "PASS", proof, proofFile };
      },
    });
    assert.equal(valid.result.verdict, "TERMINÉ");
    assert.equal(valid.result.receptionStatus, "RECEPTIONNE");
    assert.deepEqual(valid.result.blockingReasons, []);

    // 4. Unattested JSCPD_SCOPED_RUN (no reportArtifacts) -> DUPLICATION_NOT_MEASURED; with verified reportArtifacts & new fp -> NEW_CLONE_FINGERPRINTS
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: finalSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "JSCPD_SCOPED_RUN" } },
      files: [
        {
          path: "apps/web/src/lib/actions/a.ts",
          runtime: "web",
          instrumentable: true,
          coverage: {
            state: "MEASURED",
            statements: { covered: 90, total: 100 },
            lines: { covered: 90, total: 100 },
            functions: { covered: 9, total: 10 },
            branches: { covered: 18, total: 20 },
          },
          duplication: { fingerprints: [] },
        },
        {
          path: "apps/web/src/lib/actions/b.ts",
          runtime: "web",
          instrumentable: true,
          coverage: {
            state: "MEASURED",
            statements: { covered: 90, total: 100 },
            lines: { covered: 90, total: 100 },
            functions: { covered: 9, total: 10 },
            branches: { covered: 18, total: 20 },
          },
          duplication: { fingerprints: [] },
        },
      ],
    }));
    const unattestedScoped = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportScenariosPath}`, `--coverage-duplication-report=${covDupPath}`, "--json"],
      validateCovProof: () => ({ status: "PASS" }),
    });
    assert.equal(unattestedScoped.result.verdict, "PARTIEL");
    assert.ok(unattestedScoped.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));

    // 4a. Verified JSCPD_SCOPED_RUN with reportArtifacts containing a new non-baseline fingerprint -> NEW_CLONE_FINGERPRINTS
    const scopedJsonRel = "scoped-runtime.json";
    const scopedSarifRel = "scoped-runtime.sarif";
    const scopedJsonBuf = JSON.stringify({
      statistics: { total: { sources: 1, lines: 10, tokens: 10, clones: 1, duplicatedLines: 5, duplicatedTokens: 50, percentage: 50, percentageTokens: 50, newClones: 1 } },
      duplicates: [{ firstFile: { name: "apps/web/src/lib/actions/a.ts", start: 1, end: 5 }, secondFile: { name: "apps/web/src/lib/actions/b.ts", start: 1, end: 5 } }],
    });
    const scopedSarifBuf = JSON.stringify({
      runs: [{
        results: [{
          partialFingerprints: { "jscpdCloneHash/v1": "cccccccccccccccc" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/actions/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
          relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/actions/b.ts" }, region: { startLine: 1, endLine: 5 } } }],
        }],
      }],
    });
    fs.writeFileSync(path.join(tmpRepo, scopedJsonRel), scopedJsonBuf);
    fs.writeFileSync(path.join(tmpRepo, scopedSarifRel), scopedSarifBuf);
    const scopedTestsJsonRel = "scoped-tests.json";
    const scopedTestsSarifRel = "scoped-tests.sarif";
    fs.writeFileSync(path.join(tmpRepo, scopedTestsJsonRel), JSON.stringify({
      statistics: { total: { sources: 1, lines: 10, tokens: 10, clones: 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0, newClones: 0 } },
      duplicates: [],
    }));
    fs.writeFileSync(path.join(tmpRepo, scopedTestsSarifRel), JSON.stringify({ runs: [{ results: [] }] }));
    const sha256 = (p) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: finalSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: {
        duplication: {
          source: "JSCPD_SCOPED_RUN",
          candidateSha: finalSha,
          candidateTreeSha: git(["rev-parse", `${finalSha}^{tree}`]),
          candidateTreeVerified: true,
          toolVersion: { actual: "5.4.3" },
          reportArtifacts: [
            {
              scope: "runtime",
              jsonPath: scopedJsonRel,
              sarifPath: scopedSarifRel,
              jsonSha256: sha256(path.join(tmpRepo, scopedJsonRel)),
              sarifSha256: sha256(path.join(tmpRepo, scopedSarifRel)),
              execution: { status: "PASS", exitCode: 0, signal: null },
            },
            {
              scope: "tests",
              jsonPath: scopedTestsJsonRel,
              sarifPath: scopedTestsSarifRel,
              jsonSha256: sha256(path.join(tmpRepo, scopedTestsJsonRel)),
              sarifSha256: sha256(path.join(tmpRepo, scopedTestsSarifRel)),
              execution: { status: "PASS", exitCode: 0, signal: null },
            },
          ],
        },
      },
      files: JSON.parse(fs.readFileSync(covDupPath, "utf8")).files,
    }));
    const newFpRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportScenariosPath}`, `--coverage-duplication-report=${covDupPath}`, "--json"],
      validateCovProof: () => ({
        status: "PASS",
        root: tmpRepo,
        metricsByFile: new Map([
          ["apps/web/src/lib/actions/a.ts", { statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } }],
          ["apps/web/src/lib/actions/b.ts", { statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } }],
        ]),
      }),
    });
    assert.equal(newFpRes.result.verdict, "PARTIEL");
    assert.ok(newFpRes.result.blockingReasons.includes("NEW_CLONE_FINGERPRINTS"));
    assert.ok(newFpRes.result.blockingReasons.includes("UNJUSTIFIED_MODIFIED_FILE_DUPLICATION"));

    // 4b. --report with duplication object (without --coverage-duplication-report) still checks identical new tests from Git
    const reportOnlyDupPath = path.join(tmpRepo, "report-only-dup.json");
    fs.writeFileSync(reportOnlyDupPath, JSON.stringify({
      coverage: {},
      duplication: {
        proofSha: headSha,
        proofStatus: "PASS",
        newCloneFingerprints: [],
        identicalNewTests: [],
        unjustifiedModifiedFileClones: [],
      },
    }));
    const reportOnlyDupRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportOnlyDupPath}`],
    });
    assert.equal(reportOnlyDupRes.result.verdict, "PARTIEL");

    // 5. Subprocess CLI invocation of check-reception.mjs (--strict exits non-zero when PARTIEL, --json prints valid JSON)
    const realBaseSha = execFileSync("git", ["rev-parse", "HEAD~1"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
    const cliOut = execFileSync(process.execPath, [
      path.join(repositoryRoot, "scripts/checks/check-reception.mjs"),
      `--base-ref=${realBaseSha}`,
      "--json",
    ], { cwd: repositoryRoot, encoding: "utf8" });
    const parsedCli = JSON.parse(cliOut);
    assert.ok(["PARTIEL", "TERMINE"].includes(parsedCli.verdict));

    const cliText = execFileSync(process.execPath, [
      path.join(repositoryRoot, "scripts/checks/check-reception.mjs"),
      `--base-ref=${realBaseSha}`,
    ], { cwd: repositoryRoot, encoding: "utf8" });
    assert.match(cliText, /RECEPTION_VERDICT:/);
    assert.match(cliText, /DUPLICATION_STATUS:/);

    assert.throws(
      () => execFileSync(process.execPath, [
        path.join(repositoryRoot, "scripts/checks/check-reception.mjs"),
        `--base-ref=${realBaseSha}`,
        `--report=${reportOnlyDupPath}`,
        "--strict",
      ], { cwd: repositoryRoot, encoding: "utf8" }),
      (error) => error.status === 1
    );

    // 6. Invalid --report path exits 1 via main() catch; JSCPD_SCOPED_RUN source + missing baseline/justification files fail safely
    assert.throws(
      () => execFileSync(process.execPath, [
        path.join(repositoryRoot, "scripts/checks/check-reception.mjs"),
        `--base-ref=${realBaseSha}`,
        `--report=${path.join(tmpRepo, "missing-report.json")}`,
      ], { cwd: repositoryRoot, encoding: "utf8" }),
      (error) => error.status === 1
    );

    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/duplication-justifications.json"), "{invalid");
    fs.rmSync(path.join(tmpRepo, "scripts/checks/duplication-runtime-baseline.json"), { force: true });
    const scopedCovDupPath = path.join(tmpRepo, "cov-dup-scoped.json");
    const scopedCovDup = JSON.parse(fs.readFileSync(covDupPath, "utf8"));
    scopedCovDup.provenance = { duplication: { source: "JSCPD_SCOPED_RUN", status: "PASS", measurementStatus: "MEASURED" } };
    scopedCovDup.files[0].duplication.fingerprints = [];
    fs.writeFileSync(scopedCovDupPath, JSON.stringify(scopedCovDup));
    const scopedRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, "--current-ref=HEAD", `--report=${reportScenariosPath}`, `--coverage-duplication-report=${scopedCovDupPath}`],
      validateCovProof: () => ({ status: "PASS" }),
    });
    assert.equal(scopedRes.result.duplication.status, "FAIL");
    assert.ok(scopedRes.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("adversarial CLI bypasses fail closed (missing/equal baseRef, declarative report, invented approvals, unverified coverage)", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reception-adversarial-"));
  try {
    const git = (args) => execFileSync("git", args, { cwd: tmpRepo, encoding: "utf8" }).trim();
    git(["init"]);
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);
    fs.mkdirSync(path.join(tmpRepo, "apps/web/src/lib"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/x.ts"), "export const x = 1;\n");
    git(["add", "."]);
    git(["commit", "-m", "init"]);
    const baseSha = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/x.ts"), "export const x = 2;\n");
    git(["add", "."]);
    git(["commit", "-m", "update"]);
    const headSha = git(["rev-parse", "HEAD"]);

    // 1. Declarative-only bypass without baseRef -> PARTIEL (never TERMINÉ)
    const declarativePath = path.join(tmpRepo, "declarative-bypass.json");
    fs.writeFileSync(declarativePath, JSON.stringify({
      duplication: {
        proofSha: headSha,
        proofStatus: "MEASURED",
        newCloneFingerprints: 0,
        identicalNewTests: 0,
        unjustifiedModifiedFileClones: 0,
      },
      approvedRegistry: [{ file: "apps/web/src/lib/x.ts", ownerApprovedBy: "Max", approvalRef: "https://example.com/fake" }],
      exceptions: [{ file: "apps/web/src/lib/x.ts", reason: "bypass", ownerApprovedBy: "Max", approvalRef: "https://example.com/fake" }],
    }));
    const noBase = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--report=${declarativePath}`, "--strict"],
    });
    assert.equal(noBase.result.verdict, "PARTIEL");
    assert.ok(noBase.result.blockingReasons.includes("BASE_REF_REQUIRED"));
    assert.ok(noBase.result.blockingReasons.includes("UNATTESTED_DECLARATIVE_REPORT"));
    assert.ok(noBase.result.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));

    // 2. baseRef === HEAD -> INVALID_BASE_REF -> PARTIEL
    const equalBase = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${headSha}`, `--report=${declarativePath}`],
    });
    assert.equal(equalBase.result.verdict, "PARTIEL");
    assert.ok(equalBase.result.blockingReasons.includes("INVALID_BASE_REF"));

    // 3. Unresolvable baseRef -> INVALID_BASE_REF -> PARTIEL
    const badBase = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: ["--base-ref=nonexistent-ref", `--report=${declarativePath}`],
    });
    assert.equal(badBase.result.verdict, "PARTIEL");
    assert.ok(badBase.result.blockingReasons.includes("INVALID_BASE_REF"));

    // 4. Real subprocess CLI with declarative-only report & --strict exits 1
    assert.throws(() => execFileSync(process.execPath, [
      path.join(repositoryRoot, "scripts/checks/check-reception.mjs"),
      `--report=${declarativePath}`,
      "--strict",
    ], { cwd: tmpRepo, encoding: "utf8" }), (error) => error.status === 1);

    // 5. covDup without real canonical coverage evidence -> COVERAGE_EVIDENCE_UNVERIFIED
    const covDupPath = path.join(tmpRepo, "covdup-unverified.json");
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: headSha,
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [{
        path: "apps/web/src/lib/x.ts",
        runtime: "web",
        instrumentable: true,
        coverage: { state: "MEASURED", statements: { covered: 95, total: 100 }, lines: { covered: 95, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } },
      }],
    }));
    const unverifiedCov = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--coverage-duplication-report=${covDupPath}`],
    });
    assert.equal(unverifiedCov.result.verdict, "PARTIEL");
    assert.ok(unverifiedCov.result.blockingReasons.includes("COVERAGE_EVIDENCE_UNVERIFIED"));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("AST test-body detection preserves string literals, execution context, historical duplicates, and Git candidate isolation", () => {
  // 1. "a  b" vs "a b" must NOT collide
  const diffLiterals = extractNormalizedTestBodies(
    'it("t1", () => { expect(fn("a  b")).toBe("a  b"); });\nit("t2", () => { expect(fn("a b")).toBe("a b"); });',
    "sample.test.ts",
  );
  assert.equal(diffLiterals.length, 2);
  assert.notEqual(diffLiterals[0].hash, diffLiterals[1].hash);

  // 2. Execution context (describe) & async/parameters preserved
  const diffContext = extractNormalizedTestBodies(
    'describe("A", () => { it("t1", () => { expect(1).toBe(1); }); });\ndescribe("B", () => { it("t2", () => { expect(1).toBe(1); }); });',
    "ctx.test.ts",
  );
  assert.notEqual(diffContext[0].hash, diffContext[1].hash);

  // 3. Historical duplicate detection vs pre-existing duplicate exclusion
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-hist-tests-"));
  try {
    const git = (args) => execFileSync("git", args, { cwd: tmpRepo, encoding: "utf8" }).trim();
    git(["init"]);
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);
    fs.mkdirSync(path.join(tmpRepo, "scripts/checks"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/hist.test.mjs"), 'test("hist", () => { expect(42).toBe(42); });\n');
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/preexisting.test.mjs"), 'test("p1", () => { expect(99).toBe(99); });\ntest("p2", () => { expect(99).toBe(99); });\n');
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    // Add a new test in preexisting.test.mjs that duplicates hist.test.mjs, while keeping p1/p2 pre-existing
    fs.writeFileSync(
      path.join(tmpRepo, "scripts/checks/preexisting.test.mjs"),
      'test("p1", () => { expect(99).toBe(99); });\ntest("p2", () => { expect(99).toBe(99); });\ntest("dup_hist", () => { expect(42).toBe(42); });\n',
    );
    git(["add", "."]);
    git(["commit", "-m", "add dup of historical"]);
    const headSha = git(["rev-parse", "HEAD"]);

    // Dirty worktree change by another writer must be ignored when reading Git candidate
    fs.writeFileSync(
      path.join(tmpRepo, "scripts/checks/preexisting.test.mjs"),
      'test("dirty_worktree", () => { expect(777).toBe(777); });\n',
    );

    const dups = detectIdenticalNewTests({
      repositoryRoot: tmpRepo,
      candidateRef: headSha,
      baseRef: baseSha,
      testFiles: ["scripts/checks/preexisting.test.mjs"],
    });
    assert.equal(dups.length, 1);
    assert.equal(dups[0].fileA, "scripts/checks/hist.test.mjs");
    assert.equal(dups[0].titleB, "dup_hist");
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("reception refuses textual scenarios and bare discriminatingProof.verified=true", () => {
  const res = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{ path: "apps/web/src/lib/auth/session.ts", after: fullMetrics(95, 100) }],
    scenarios: ["textual_scenario_only"],
    isCriticalFix: true,
    discriminatingProof: { verified: true },
    duplication: {
      proofSha: SHA_A,
      proofStatus: "MEASURED",
      newCloneFingerprints: 0,
      identicalNewTests: 0,
      unjustifiedModifiedFileClones: 0,
    },
  });
  assert.equal(res.verdict, "PARTIEL");
  assert.ok(res.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
  assert.ok(res.unvalidatedCriticalScenarios.includes("NO_BEHAVIORAL_SCENARIOS_EXECUTED"));
  assert.ok(res.unvalidatedCriticalScenarios.includes("MISSING_DISCRIMINATING_PROOF"));
});

test("check-reception verifies external reception-exceptions.json, tampered PUBLICATION_PROOF vs covDup, and JSCPD_SCOPED_RUN integrity failures", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reception-integrity-"));
  try {
    const git = (args) => execFileSync("git", args, { cwd: tmpRepo, encoding: "utf8" }).trim();
    git(["init"]);
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);
    fs.mkdirSync(path.join(tmpRepo, "scripts/checks"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/mod.mjs"), "export const v = 1;\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/other.mjs"), "export const o = 1;\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/duplication-runtime-baseline.json"), "{malformed");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/reception-exceptions.json"), JSON.stringify({
      exceptions: [{ file: "scripts/checks/mod.mjs", ownerApprovedBy: "Maxence", approvalRef: "PR-404" }],
    }));
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/mod.mjs"), "export const v = 2;\n");
    git(["add", "."]);
    git(["commit", "-m", "change"]);
    const headSha = git(["rev-parse", "HEAD"]);

    // 1. Tampered covDup (empty fingerprints) vs real PUBLICATION_PROOF containing a new clone -> NEW_CLONE_FINGERPRINTS
    const proofDir = path.join(tmpRepo, "artifacts/duplication-publication", headSha, "run-1");
    for (const s of ["runtime", "tests", "fixtures/data", "sql-tests"]) {
      fs.mkdirSync(path.join(proofDir, s), { recursive: true });
      const hasClone = s === "runtime";
      fs.writeFileSync(path.join(proofDir, s, "jscpd-report.json"), JSON.stringify({
        statistics: { total: { sources: 1, lines: 10, tokens: 10, clones: hasClone ? 1 : 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0, newClones: 0 } },
        duplicates: hasClone ? [{ firstFile: { name: "scripts/checks/mod.mjs", start: 1, end: 5 }, secondFile: { name: "scripts/checks/other.mjs", start: 1, end: 5 } }] : [],
      }));
      fs.writeFileSync(path.join(proofDir, s, "jscpd-report.sarif"), JSON.stringify({
        runs: [{
          results: hasClone ? [{
            partialFingerprints: { "jscpdCloneHash/v1": "dddddddddddddddd" },
            locations: [{ physicalLocation: { artifactLocation: { uri: "scripts/checks/mod.mjs" }, region: { startLine: 1, endLine: 5 } } }],
            relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "scripts/checks/other.mjs" }, region: { startLine: 1, endLine: 5 } } }],
          }] : [],
        }],
      }));
    }
    const proofFile = path.join(proofDir, "duplication-publication-proof.json");
    const proof = {
      scopes: ["runtime", "tests", "fixtures/data", "sql-tests"].map((name) => ({
        name,
        report: { jsonPath: `${name}/jscpd-report.json`, sarifPath: `${name}/jscpd-report.sarif` },
      })),
    };
    fs.writeFileSync(proofFile, JSON.stringify(proof));

    const reportPath = path.join(tmpRepo, "report.json");
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{ name: "s1", status: "PASS", command: "node --test", exitCode: 0 }],
    }));
    const covDupPath = path.join(tmpRepo, "covdup.json");
    const baseCovDup = {
      auditedSha: headSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [{
        path: "scripts/checks/mod.mjs",
        runtime: "node",
        instrumentable: true,
        coverage: { state: "MEASURED", statements: { covered: 95, total: 100 }, lines: { covered: 95, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } },
        duplication: { fingerprints: [] }, // tampered!
      }],
    };
    fs.writeFileSync(covDupPath, JSON.stringify(baseCovDup));

    const tamperedRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateDupProof: () => ({ status: "PASS", proof, proofFile }),
      validateCovProof: () => ({
        status: "PASS",
        root: tmpRepo,
        metricsByFile: new Map([
          ["scripts/checks/mod.mjs", { statements: { covered: 95, total: 100 }, lines: { covered: 95, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } }],
        ]),
      }),
    });
    assert.equal(tamperedRes.result.verdict, "PARTIEL");
    assert.ok(tamperedRes.result.blockingReasons.includes("NEW_CLONE_FINGERPRINTS"));

    // 2. JSCPD_SCOPED_RUN integrity failures (bad auditedSha, FAIL status, incomplete artifact, hash mismatch)
    for (const mutated of [
      { ...baseCovDup, auditedSha: baseSha, provenance: { duplication: { source: "JSCPD_SCOPED_RUN" } } },
      { ...baseCovDup, status: "FAIL", provenance: { duplication: { source: "JSCPD_SCOPED_RUN" } } },
      { ...baseCovDup, provenance: { duplication: { source: "JSCPD_SCOPED_RUN", reportArtifacts: [{ scope: "runtime" }] } } },
      {
        ...baseCovDup,
        provenance: {
          duplication: {
            source: "JSCPD_SCOPED_RUN",
            reportArtifacts: [{
              scope: "runtime",
              jsonPath: `artifacts/duplication-publication/${headSha}/run-1/runtime/jscpd-report.json`,
              sarifPath: `artifacts/duplication-publication/${headSha}/run-1/runtime/jscpd-report.sarif`,
              jsonSha256: "0".repeat(64),
              sarifSha256: "0".repeat(64),
            }],
          },
        },
      },
    ]) {
      fs.writeFileSync(covDupPath, JSON.stringify(mutated));
      const res = runReceptionCheck({
        repositoryRoot: tmpRepo,
        argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
        validateCovProof: () => ({ status: "PASS" }),
      });
      assert.equal(res.result.verdict, "PARTIEL");
      assert.ok(res.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED") || res.result.blockingReasons.includes("STALE_PROOF"));
    }

    // 3. Real defaultValidateCoverageProof path for node scope fails closed when proof is absent
    fs.writeFileSync(covDupPath, JSON.stringify(baseCovDup));
    const realCovFail = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
    });
    assert.ok(realCovFail.result.blockingReasons.includes("COVERAGE_EVIDENCE_UNVERIFIED"));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("check-reception rejects tampered coverage metrics, incomplete JSCPD_SCOPED_RUN, worktree exceptions, metric-scope escalation, declarative scenarios, and Python AST failures", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reception-residual-"));
  try {
    const git = (args) => execFileSync("git", args, { cwd: tmpRepo, encoding: "utf8" }).trim();
    git(["init"]);
    git(["config", "user.email", "test@example.com"]);
    git(["config", "user.name", "Test"]);
    fs.mkdirSync(path.join(tmpRepo, "scripts/checks"), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, "maintenance/python/tests"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/target.mjs"), "export const t = 1;\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/reception-exceptions.json"), JSON.stringify({
      exceptions: [{ file: "scripts/checks/target.mjs", metric: "branches", ownerApprovedBy: "Maxence", approvalRef: "PR-500" }],
    }));
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/target.mjs"), "export const t = 2;\n");
    git(["add", "."]);
    git(["commit", "-m", "candidate"]);
    const headSha = git(["rev-parse", "HEAD"]);

    const sha256 = (p) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    const artifactRel = "exec-proof.json";
    fs.writeFileSync(path.join(tmpRepo, artifactRel), JSON.stringify({ candidateSha: headSha, status: "PASS" }));
    const validScenario = {
      name: "verified-artifact",
      status: "PASS",
      proofSha: headSha,
      artifactPath: artifactRel,
      artifactSha256: sha256(path.join(tmpRepo, artifactRel)),
    };

    // 1. Declarative test counts / unverified artifactPath / wrong proofSha rejected
    const badScenarios = evaluateReception({
      candidateSha: headSha,
      expectedCandidateSha: headSha,
      expectedFiles: ["scripts/checks/target.mjs"],
      files: [{ path: "scripts/checks/target.mjs", after: fullMetrics(95, 100) }],
      scenarios: [
        { name: "counts-only", status: "PASS", passed: 5, failed: 0, proofSha: headSha },
        { name: "unverified-artifact", status: "PASS", artifactPath: "missing.json", proofSha: headSha },
        { name: "wrong-sha", status: "PASS", command: "node --test", exitCode: 0, proofSha: baseSha },
      ],
      duplication: { proofSha: headSha, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
    });
    assert.equal(badScenarios.verdict, "PARTIEL");
    assert.ok(badScenarios.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

    // 2. Metric-scoped exception cannot be escalated to lines or null
    const escalated = evaluateReception({
      candidateSha: headSha,
      expectedCandidateSha: headSha,
      expectedFiles: ["scripts/checks/target.mjs"],
      files: [{ path: "scripts/checks/target.mjs", after: { statements: metric(95, 100), lines: metric(50, 100), functions: metric(95, 100), branches: metric(50, 100) } }],
      scenarios: [validScenario],
      verifyExecutionArtifact: (rec) => rec.artifactPath === artifactRel,
      exceptions: [{ file: "scripts/checks/target.mjs", metric: null, reason: "escalate", ownerApprovedBy: "Maxence", approvalRef: "PR-500" }],
      approvedRegistry: [{ file: "scripts/checks/target.mjs", metric: "branches", ownerApprovedBy: "Maxence", approvalRef: "PR-500" }],
      duplication: { proofSha: headSha, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
    });
    assert.equal(escalated.verdict, "PARTIEL");
    assert.ok(escalated.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));

    // 3. Worktree-only reception-exceptions.json is ignored by check-reception
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/reception-exceptions.json"), JSON.stringify({
      exceptions: [{ file: "scripts/checks/target.mjs", metric: "lines", ownerApprovedBy: "Maxence", approvalRef: "PR-999" }],
    }));
    const reportPath = path.join(tmpRepo, "rep.json");
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [validScenario],
      exceptions: [{ file: "scripts/checks/target.mjs", metric: "lines", reason: "dirty worktree", ownerApprovedBy: "Maxence", approvalRef: "PR-999" }],
    }));
    const worktreeExc = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`],
    });
    assert.ok(worktreeExc.result.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));

    // 4. Tampered covDup.files metrics vs verified coverage summary -> COVERAGE_METRICS_TAMPERED
    const covDupPath = path.join(tmpRepo, "covdup.json");
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: headSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [{
        path: "scripts/checks/target.mjs",
        runtime: "node",
        instrumentable: true,
        coverage: { state: "MEASURED", statements: { covered: 99, total: 100 }, lines: { covered: 99, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } },
      }],
    }));
    const covTampered = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({
        status: "PASS",
        root: tmpRepo,
        metricsByFile: new Map([
          ["scripts/checks/target.mjs", { statements: { covered: 40, total: 100 }, lines: { covered: 40, total: 100 }, functions: { covered: 4, total: 10 }, branches: { covered: 8, total: 20 } }],
        ]),
      }),
    });
    assert.equal(covTampered.result.verdict, "PARTIEL");
    assert.ok(covTampered.result.blockingReasons.includes("COVERAGE_METRICS_TAMPERED"));

    // 5. JSCPD_SCOPED_RUN rejects duplicate/unknown/omitted scopes and failed execution
    const jscpdJsonPath = path.join(tmpRepo, "jscpd.json");
    const jscpdSarifPath = path.join(tmpRepo, "jscpd.sarif");
    fs.writeFileSync(jscpdJsonPath, JSON.stringify({ statistics: { total: { sources: 1, lines: 10, tokens: 10, clones: 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0, newClones: 0 } }, duplicates: [] }));
    fs.writeFileSync(jscpdSarifPath, JSON.stringify({ runs: [{ results: [] }] }));
    const artBase = {
      scope: "runtime",
      jsonPath: "jscpd.json",
      sarifPath: "jscpd.sarif",
      jsonSha256: sha256(jscpdJsonPath),
      sarifSha256: sha256(jscpdSarifPath),
      execution: { status: "PASS", exitCode: 0, signal: null },
    };
    for (const badArtifacts of [
      [artBase, artBase], // duplicate scope
      [{ ...artBase, scope: "unknown-scope" }], // unknown scope
      [{ ...artBase, scope: "tests" }], // missing required runtime scope
      [{ ...artBase, execution: { status: "FAIL", exitCode: 1, signal: null } }], // failed execution
    ]) {
      fs.writeFileSync(covDupPath, JSON.stringify({
        auditedSha: headSha,
        status: "PASS",
        measurementStatus: "MEASURED",
        provenance: {
          duplication: {
            source: "JSCPD_SCOPED_RUN",
            candidateSha: headSha,
            toolVersion: { actual: "5.4.3" },
            reportArtifacts: badArtifacts,
          },
        },
        files: [],
      }));
      const badDup = runReceptionCheck({
        repositoryRoot: tmpRepo,
        argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
        validateCovProof: () => ({
          status: "PASS",
          root: tmpRepo,
          metricsByFile: new Map([
            ["scripts/checks/target.mjs", { statements: { covered: 95, total: 100 }, lines: { covered: 95, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } }],
          ]),
        }),
      });
      assert.equal(badDup.result.verdict, "PARTIEL");
      assert.ok(badDup.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));
    }

    // 6. Python AST parse failure in modified test file -> IDENTICAL_TESTS_NOT_MEASURED (never empty list)
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/tests/test_broken.py"), "def test_bad(:\n  pass\n");
    git(["add", "maintenance/python/tests/test_broken.py"]);
    git(["commit", "-m", "broken python test"]);
    const brokenPyRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${headSha}`, `--report=${reportPath}`],
    });
    assert.equal(brokenPyRes.result.verdict, "PARTIEL");
    assert.ok(brokenPyRes.result.blockingReasons.includes("IDENTICAL_TESTS_NOT_MEASURED"));

    // 7. Real coverage-summary.json + coverage.xml derivation & createArtifactVerifier mismatch checks
    fs.mkdirSync(path.join(tmpRepo, "scripts/coverage"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "scripts/coverage/coverage-summary.json"), JSON.stringify({
      total: { lines: { covered: 95, total: 100 } },
      "scripts/checks/target.mjs": {
        statements: { covered: 95, total: 100 },
        lines: { covered: 95, total: 100 },
        functions: { covered: 10, total: 10 },
        branches: { covered: 20, total: 20 },
      },
    }));
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/coverage.xml"), [
      "<coverage><packages><package><classes>",
      '<class filename="src/app.py"><lines><line number="1" hits="1" condition-coverage="100% (2/2)"/><line number="2" hits="0"/></lines></class>',
      "</classes></package></packages></coverage>",
    ].join("\n"));
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/tests/test_broken.py"), "def test_ok():\n  assert 1 == 1\n");
    git(["add", "maintenance/python/tests/test_broken.py"]);
    git(["commit", "-m", "fix python test"]);
    const fixedSha = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(tmpRepo, artifactRel), JSON.stringify({ candidateSha: fixedSha, status: "PASS" }));
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{
        name: "verified-artifact",
        status: "PASS",
        proofSha: fixedSha,
        artifactPath: artifactRel,
        artifactSha256: sha256(path.join(tmpRepo, artifactRel)),
      }],
    }));
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: fixedSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: {
        duplication: {
          source: "JSCPD_SCOPED_RUN",
          candidateSha: fixedSha,
          candidateTreeSha: git(["rev-parse", `${fixedSha}^{tree}`]),
          candidateTreeVerified: true,
          toolVersion: { actual: "5.4.3" },
          reportArtifacts: [{
            scope: "tests",
            jsonPath: "jscpd.json",
            sarifPath: "jscpd.sarif",
            jsonSha256: sha256(jscpdJsonPath),
            sarifSha256: sha256(jscpdSarifPath),
            execution: { status: "PASS", exitCode: 0, signal: null },
          }],
        },
      },
      files: [],
    }));
    const realArtifactRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${headSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: ({ scope }) => ({ status: "PASS", root: tmpRepo, scope }),
    });
    assert.equal(realArtifactRes.result.verdict, "TERMINÉ");

    // 8. Exercise Python Cobertura derivation + JSCPD_SCOPED_RUN candidateSha/toolVersion mismatch
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/app_mod.py"), "def f():\n  return 1\n");
    git(["add", "maintenance/python/app_mod.py"]);
    git(["commit", "-m", "py mod"]);
    const pySha = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/coverage.xml"), [
      "<coverage><packages><package><classes>",
      '<class filename="app_mod.py"><lines><line number="1" hits="1" condition-coverage="100% (2/2)"/><line number="2" hits="1"/></lines></class>',
      "</classes></package></packages></coverage>",
    ].join("\n"));
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: pySha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: {
        duplication: {
          source: "JSCPD_SCOPED_RUN",
          candidateSha: fixedSha, // mismatch!
          toolVersion: { actual: "0.0.0" },
          reportArtifacts: [],
        },
      },
      files: [],
    }));
    const pyRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: ({ scope }) => ({ status: "PASS", root: tmpRepo, scope }),
    });
    assert.equal(pyRes.result.verdict, "PARTIEL");
    assert.ok(pyRes.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));

    // 9. QUAL-RECEPTION-003 adversarial checks:
    // 9a. Bare command declaration without artifactPath is rejected
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{ name: "bare-cmd", status: "PASS", command: "node --test", exitCode: 0, proofSha: pySha }],
    }));
    const bareCmdRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({ status: "PASS", root: tmpRepo }),
    });
    assert.equal(bareCmdRes.result.verdict, "PARTIEL");
    assert.ok(bareCmdRes.result.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

    // 9b. Artifact JSON with status: FAIL and exitCode: 1 is rejected even with matching candidateSha and sha256
    const failArtPath = path.join(tmpRepo, "fail-artifact.json");
    fs.writeFileSync(failArtPath, JSON.stringify({ candidateSha: pySha, status: "FAIL", exitCode: 1 }));
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{ name: "fail-art", status: "PASS", proofSha: pySha, artifactPath: "fail-artifact.json", artifactSha256: sha256(failArtPath) }],
    }));
    const failArtRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({ status: "PASS", root: tmpRepo }),
    });
    assert.equal(failArtRes.result.verdict, "PARTIEL");
    assert.ok(failArtRes.result.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

    // 9c. Artifact JSON with missing candidateSha is rejected even with status: PASS
    const noShaArtPath = path.join(tmpRepo, "nosha-artifact.json");
    fs.writeFileSync(noShaArtPath, JSON.stringify({ status: "PASS", exitCode: 0 }));
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{ name: "nosha-art", status: "PASS", proofSha: pySha, artifactPath: "nosha-artifact.json", artifactSha256: sha256(noShaArtPath) }],
    }));
    const noShaArtRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({ status: "PASS", root: tmpRepo }),
    });
    assert.equal(noShaArtRes.result.verdict, "PARTIEL");
    assert.ok(noShaArtRes.result.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

    // 9d. JSCPD_SCOPED_RUN with candidateTreeVerified: false (dirty worktree) is rejected
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: pySha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: {
        duplication: {
          source: "JSCPD_SCOPED_RUN",
          candidateSha: pySha,
          candidateTreeSha: git(["rev-parse", `${pySha}^{tree}`]),
          candidateTreeVerified: false,
          toolVersion: { actual: "5.4.3" },
          reportArtifacts: [{
            scope: "runtime",
            jsonPath: "jscpd.json",
            sarifPath: "jscpd.sarif",
            jsonSha256: sha256(jscpdJsonPath),
            sarifSha256: sha256(jscpdSarifPath),
            execution: { status: "PASS", exitCode: 0, signal: null },
          }],
        },
      },
      files: [],
    }));
    const dirtyTreeDupRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({ status: "PASS", root: tmpRepo }),
    });
    assert.equal(dirtyTreeDupRes.result.verdict, "PARTIEL");
    assert.ok(dirtyTreeDupRes.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
