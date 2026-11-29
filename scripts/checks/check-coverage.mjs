#!/usr/bin/env node

import path from "node:path";
import process from "node:process";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateCoverageEvidence } from "./coverage-evidence.mjs";
import {
  COVERAGE_ENFORCEMENT_POLICY,
  aggregateCoverage,
  assertBaselineFresh,
  compareCoverage,
  evaluateCoveragePolicy,
  evaluateCandidateFileCoverage,
  getChangedInstrumentableCoverageFiles,
  formatCoverageGrace,
  getDefaultCoveragePaths,
  loadCoverageBaseline,
  loadCoverageSummary,
  measureChangedLineCoverage,
  validateCoverageEnforcementPolicy,
} from "./coverage-policy.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";

function hasEnforceScope(policy, scope) {
  if (scope !== "web") return policy?.scopes?.[scope]?.state === "ENFORCE";
  return Object.values(policy?.scopes?.web?.domains ?? {}).some((entry) => entry.state === "ENFORCE");
}

function hasEnforceChangedLines(policy, scope) {
  return scope === "web" && policy?.scopes?.web?.changedLines?.state === "ENFORCE";
}

function expectedCandidateSha({ repositoryRoot, currentCommit, currentRef }) {
  if (currentCommit) return currentCommit;
  if (!currentRef || currentRef === "HEAD") return null;
  try {
    return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${currentRef}^{commit}`], {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    throw new Error(`Coverage candidate ref cannot be resolved: ${currentRef}.`);
  }
}

function printMetrics(current) {
  console.log(
    `Coverage observed: statements ${current.metrics.statements.pct}%, branches ${current.metrics.branches.pct}%, functions ${current.metrics.functions.pct}%, lines ${current.metrics.lines.pct}%.`,
  );
}

export function runCoverageCheck({
  scope = "web",
  repositoryRoot = process.cwd(),
  paths = getDefaultCoveragePaths(repositoryRoot, scope),
  fromExistingSummary = false,
  validateEvidence = validateCoverageEvidence,
  validateScopeEvidence = null,
  evaluatePolicy = evaluateCoveragePolicy,
  currentCommit = null,
  enforcementPolicy = COVERAGE_ENFORCEMENT_POLICY,
  baseRef = null,
  currentRef = "HEAD",
  candidateFiles = null,
  candidateFilesRequired = false,
  setProcessExitCode = false,
} = {}) {
  validateCoverageEnforcementPolicy(enforcementPolicy);
  const enforceScope = hasEnforceScope(enforcementPolicy, scope);
  const enforceChangedLines = hasEnforceChangedLines(enforcementPolicy, scope);
  if (enforceScope || enforceChangedLines) {
    const candidateSha = expectedCandidateSha({ repositoryRoot, currentCommit, currentRef });
    if (scope === "web") {
      validateEvidence({ repositoryRoot, expectedCandidateSha: candidateSha });
    } else if (enforceScope) {
      if (typeof validateScopeEvidence === "function") {
        validateScopeEvidence({ repositoryRoot, scope, expectedCandidateSha: candidateSha });
      } else if (scope === "mobile") {
        validateCoverageEvidence({ repositoryRoot, scope, expectedCandidateSha: candidateSha });
      } else {
        throw new Error(`Coverage provenance validation is not implemented for ENFORCE scope: ${scope}.`);
      }
    }
    console.log(`ALREADY_PROVEN: ${scope} coverage summary`);
    console.log(`REUSED_EVIDENCE_SOURCE: ${scope === "mobile" ? "apps/mobile/coverage" : "apps/web/coverage/coverage-evidence.json"}`);
  }

  let rawSummary;
  try {
    if (fromExistingSummary && !enforceScope && !enforceChangedLines && !existsSync(paths.summary)) {
      console.log(`COVERAGE_ENFORCEMENT_STATUS: OBSERVE`);
      console.log(`COVERAGE_REPORT_STATUS: NOT_MEASURED (${paths.summary})`);
      return {
        status: "NOT_MEASURED",
        historicalStatus: "NOT_MEASURED",
        enforcementStatus: "OBSERVE",
        policyStatus: "OBSERVE",
        candidateFileCoverage: { status: "OBSERVE", scope, files: [], assessments: [], failures: [] },
        changedLineCoverage: { status: "NOT_MEASURED", reason: "REPORT_MISSING", files: [], lines: null },
        current: null,
      };
    }
    rawSummary = loadCoverageSummary(paths.summary);
  } catch (error) {
    if (fromExistingSummary && !enforceScope && !enforceChangedLines) {
      console.log(`COVERAGE_ENFORCEMENT_STATUS: OBSERVE`);
      console.log(`COVERAGE_REPORT_STATUS: INVALID (${error instanceof Error ? error.message : String(error)})`);
      return {
        status: "NOT_MEASURED",
        historicalStatus: "NOT_MEASURED",
        enforcementStatus: "OBSERVE",
        policyStatus: "OBSERVE",
        candidateFileCoverage: { status: "OBSERVE", scope, files: [], assessments: [], failures: [] },
        changedLineCoverage: { status: "NOT_MEASURED", reason: "REPORT_INVALID", files: [], lines: null },
        current: null,
      };
    }
    throw error;
  }
  const current = aggregateCoverage(rawSummary, { scope });
  console.log(`COVERAGE_SCOPE: ${scope}`);

  const policy = evaluatePolicy(current, { scope, policy: enforcementPolicy });
  console.log(`COVERAGE_POLICY_STATUS: ${policy.status}`);
  for (const observation of policy.observations) {
    console.log(
      `COVERAGE_POLICY_OBSERVATION: ${observation.domain ?? observation.scope ?? scope}.${observation.metric} `
      + `current=${observation.current.toFixed(2)}% target=${observation.target.toFixed(2)}% `
      + `gap=${observation.gapPp.toFixed(2)}pp state=${observation.state}`,
    );
  }
  for (const failure of policy.failures) {
    console.warn(`COVERAGE_POLICY_FAILURE: ${failure.code} ${failure.domain ?? scope}.${failure.metric ?? "scope"}`);
  }
  const policyEnforcementFailure = enforceScope && policy.status !== "PASS";
  if (policyEnforcementFailure) console.warn(`COVERAGE_ENFORCEMENT_FAILURE: ${policy.status}`);

  const changedLineCoverage = scope === "web"
    ? measureChangedLineCoverage({
      repositoryRoot,
      baseRef,
      currentRef,
      lcovPath: paths.lcov,
      scope,
      policyEntry: enforcementPolicy.scopes.web.changedLines,
    })
    : { status: "NOT_MEASURED", reason: "SCOPE_NOT_WEB", files: [], lines: null, provenance: { baseRef: null, currentRef: null } };
  console.log(`COVERAGE_CHANGED_LINES_STATUS: ${changedLineCoverage.status}`);
  if (changedLineCoverage.reason) console.log(`COVERAGE_CHANGED_LINES_REASON: ${changedLineCoverage.reason}`);
  if (changedLineCoverage.lines?.pct !== null && changedLineCoverage.lines?.pct !== undefined) {
    console.log(
      `COVERAGE_CHANGED_LINES_MEASURED: ${changedLineCoverage.lines.covered}/${changedLineCoverage.lines.total} `
      + `(${changedLineCoverage.lines.pct.toFixed(2)}%)`,
    );
  }
  const changedLineEnforcementFailure = enforceChangedLines && changedLineCoverage.status !== "PASS";
  if (changedLineEnforcementFailure) {
    console.warn(`COVERAGE_CHANGED_LINES_FAILURE: ${changedLineCoverage.status} ${changedLineCoverage.reason ?? "THRESHOLD_NOT_MET"}`);
  }
  const candidateFilePolicyActive = scope === "web" && enforcementPolicy.scopes.web.candidateFiles?.state === "ENFORCE";
  const resolvedCandidateFiles = candidateFiles ?? (candidateFilesRequired && baseRef
    ? getChangedInstrumentableCoverageFiles({ repositoryRoot, baseRef, currentRef, scope })
    : null);
  const candidateFileCoverage = candidateFilePolicyActive
    ? resolvedCandidateFiles === null
      ? { status: "NOT_MEASURED", scope, files: [], assessments: [], failures: [{ code: "CANDIDATE_DIFF_REQUIRED" }] }
      : evaluateCandidateFileCoverage(rawSummary, resolvedCandidateFiles, { scope })
    : { status: "OBSERVE", scope, files: [], assessments: [], failures: [] };
  console.log(`COVERAGE_CANDIDATE_FILES_STATUS: ${candidateFileCoverage.status}`);
  for (const assessment of candidateFileCoverage.assessments) {
    console.log(`COVERAGE_CANDIDATE_FILE: ${assessment.file} ${assessment.domain} ${assessment.status}`);
    for (const tolerated of assessment.toleratedMetrics ?? []) {
      console.warn(`COVERAGE_CANDIDATE_FILE_TOLERATED: ${assessment.file} ${tolerated.metric} ${tolerated.current.toFixed(2)}% nominal=${tolerated.target}% floor=${tolerated.acceptedFloor}%`);
    }
    for (const failure of assessment.failures ?? []) {
      console.warn(`COVERAGE_CANDIDATE_FILE_FAILURE: ${assessment.file} ${failure.metric ?? failure.reason ?? failure.code} ${failure.current ?? "NOT_MEASURED"}/${failure.target ?? "-"}`);
    }
  }
  const candidateFileEnforcementFailure = candidateFilePolicyActive
    && candidateFilesRequired
    && (resolvedCandidateFiles === null || !["PASS", "PASS_WITH_TOLERANCE"].includes(candidateFileCoverage.status));
  const enforcementStatus = policyEnforcementFailure || changedLineEnforcementFailure || candidateFileEnforcementFailure
    ? "FAIL"
    : enforceScope || enforceChangedLines || (candidateFilePolicyActive && candidateFilesRequired)
      ? "PASS"
      : "OBSERVE";
  console.log(`COVERAGE_ENFORCEMENT_STATUS: ${enforcementStatus}`);

  let baseline;
  try {
    baseline = loadCoverageBaseline(paths.baseline);
    assertBaselineFresh(baseline, { currentCommit, scope });
  } catch (error) {
    console.warn("COVERAGE_COMPARISON_STATUS: UNAVAILABLE");
    console.warn(`COVERAGE_COMPARISON_REASON: ${error instanceof Error ? error.message : String(error)}`);
    const unavailableEnforcementStatus = enforceScope || enforceChangedLines ? "FAIL" : enforcementStatus;
    if (unavailableEnforcementStatus === "FAIL" && enforcementStatus !== "FAIL") {
      console.warn("COVERAGE_ENFORCEMENT_FAILURE: UNAVAILABLE");
    }
    printMetrics(current);
    if (setProcessExitCode && unavailableEnforcementStatus === "FAIL") process.exitCode = 1;
    return {
      status: "UNAVAILABLE",
      historicalStatus: "UNAVAILABLE",
      policyStatus: policy.status,
      enforcementStatus: unavailableEnforcementStatus,
      policy,
      candidateFileCoverage,
      changedLineCoverage,
      current,
      failures: [],
      grace: [],
    };
  }

  const comparison = compareCoverage(current, baseline);
  console.log(`COVERAGE_STATUS: ${comparison.status}`);
  for (const grace of comparison.grace) console.log(formatCoverageGrace(grace));

  if (comparison.failures.length > 0) {
    console.warn("Coverage regression (informational):");
    for (const failure of comparison.failures) {
      console.warn(
        `- ${failure.scope}.${failure.metric} decreased from ${failure.baseline.toFixed(2)}% to ${failure.current.toFixed(2)}% (drop ${failure.drop.toFixed(2)}pp > allowed ${failure.allowed.toFixed(2)}pp).`,
      );
    }
  }

  printMetrics(current);
  if (setProcessExitCode && enforcementStatus === "FAIL") process.exitCode = 1;
  return {
    ...comparison,
    historicalStatus: comparison.status,
    policyStatus: policy.status,
    enforcementStatus,
    policy,
    candidateFileCoverage,
    changedLineCoverage,
    current,
    baseline,
  };
}

const isMainModule = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const scope = process.argv.find((argument) => argument.startsWith("--scope="))?.slice("--scope=".length) ?? "web";
  const fromExistingSummary = process.argv.includes("--from-existing-summary");
  const baseRef = process.argv.find((argument) => argument.startsWith("--base-ref="))?.slice("--base-ref=".length) ?? null;
  const currentRef = process.argv.find((argument) => argument.startsWith("--current-ref="))?.slice("--current-ref=".length) ?? "HEAD";

  try {
    runCoverageCheck({ scope, fromExistingSummary, baseRef, currentRef, candidateFilesRequired: true, setProcessExitCode: true });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
