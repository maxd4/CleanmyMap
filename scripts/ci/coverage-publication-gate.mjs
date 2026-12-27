import fs from "node:fs";
import { performance } from "node:perf_hooks";

function timed(label, action) {
  const startedAt = performance.now();
  try { return action(); }
  finally { console.log(`${label}: ${((performance.now() - startedAt) / 1000).toFixed(3)}`); }
}
import { COVERAGE_ENFORCEMENT_POLICY, getDefaultCoveragePaths, validateCoverageEnforcementPolicy } from "../checks/coverage-policy.mjs";
import { runCoverageCheck } from "../checks/check-coverage.mjs";
import { validateCoverageEvidence } from "../checks/coverage-evidence.mjs";
import { getCumulativeGitDiffStats, hasPriorCoverageDeficit } from "./incremental-web-coverage.mjs";
import { getCandidateDiffFiles, getCandidateInstrumentableWebFiles, getCoveragePublicationRequirements, buildTargetedWebScope, isDocumentationFile, normalizePath, gitSha } from "./coverage-publication-scope.mjs";
import { validateCoveragePublicationProof, reportPath } from "./coverage-publication-proof.mjs";

function runCoveragePublicationGateImpl({
  repositoryRoot = process.cwd(),
  candidateSha,
  baseRef = null,
  currentRef = candidateSha,
  policy = COVERAGE_ENFORCEMENT_POLICY,
  coverageCheck = runCoverageCheck,
  candidateDiffResolver = getCandidateDiffFiles,
  onCoverageResult = null,
  diffStatsResolver = getCumulativeGitDiffStats,
  priorDeficitResolver = hasPriorCoverageDeficit,
  forceFullWeb = false,
} = {}) {
  validateCoverageEnforcementPolicy(policy);
  const exactCandidateSha = gitSha(repositoryRoot, candidateSha);
  if (exactCandidateSha.toLowerCase() !== String(candidateSha).toLowerCase()) {
    throw new Error(`Coverage candidate identity mismatch: expected ${candidateSha}, resolved ${exactCandidateSha}.`);
  }
  const exactChangedFiles = candidateDiffResolver({ repositoryRoot, baseRef, candidateSha: exactCandidateSha });
  const exactBaseSha = baseRef ? gitSha(repositoryRoot, baseRef) : null;
  if (policy.suspension?.active === true) {
    const selection = getCoveragePublicationRequirements({ changedFiles: exactChangedFiles, policy });
    console.log("COVERAGE_PUBLICATION_GATE: OBSERVE (enforcement suspended)");
    if (selection.sqlRequiresPostgresProof) console.log("COVERAGE_SQL_STATUS: DEFERRED_TO_POSTGRESQL_PROOF");
    return { status: "OBSERVE", selection, results: [] };
  }
  const diffStats = exactBaseSha ? diffStatsResolver({ repositoryRoot, baseRef: exactBaseSha, candidateSha }) : null;
  const existingDeficit = exactBaseSha ? priorDeficitResolver({ repositoryRoot, baseSha: exactBaseSha, candidateSha }) : false;
  const candidateFiles = getCandidateInstrumentableWebFiles({ repositoryRoot, baseRef, candidateSha, changedFiles: exactChangedFiles })
    .map((file) => `apps/web/${file}`);
  const selection = getCoveragePublicationRequirements({ changedFiles: exactChangedFiles, policy, diffStats, existingDeficit, forceFullWeb });
  if (selection.reason === "EXEMPT_SMALL_DIFF") {
    console.log(`COVERAGE_STATUS: EXEMPT_SMALL_DIFF`);
    console.log(`DIFF_ADDED_LINES: ${selection.exemption.diffAddedLines}`);
    console.log(`DIFF_DELETED_LINES: ${selection.exemption.diffDeletedLines}`);
    console.log(`DIFF_TOTAL_LINES: ${selection.exemption.diffTotalLines}`);
    console.log(`EXEMPTION_REASON: ${selection.exemption.reason}`);
    if (selection.sqlRequiresPostgresProof) console.log("COVERAGE_SQL_STATUS: DEFERRED_TO_POSTGRESQL_PROOF");
    return { status: "EXEMPT_SMALL_DIFF", selection, results: [] };
  }
  if (selection.requirements.length === 0) {
    const status = selection.files.length === 0 || selection.files.every(isDocumentationFile) ? "NOT_REQUIRED" : "OBSERVE";
    console.log(`COVERAGE_PUBLICATION_GATE: ${status}`);
    if (selection.sqlRequiresPostgresProof) console.log("COVERAGE_SQL_STATUS: DEFERRED_TO_POSTGRESQL_PROOF");
    return { status, selection, results: [] };
  }

  const results = [];
  for (const requirement of selection.requirements) {
    const proof = validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope: requirement.scope });
    if (requirement.scope === "web") {
      const expectedBaseSha = gitSha(repositoryRoot, baseRef);
      const expectedFiles = candidateFiles.map((file) => normalizePath(file).replace(/^apps\/web\//, "")).sort((left, right) => left.localeCompare(right, "en"));
      const attestedCandidateSha = proof.proof.candidateSha;
      const expectedScope = buildTargetedWebScope({
        repositoryRoot,
        reportRoot: proof.root,
        candidateSha: attestedCandidateSha,
        baseSha: expectedBaseSha,
        exactChangedFiles,
        summary: JSON.parse(fs.readFileSync(reportPath(proof.proof, proof.root, "apps/web/coverage/coverage-summary.json"), "utf8")),
      });
      const proofFiles = proof.proof.targetedScope.instrumentedFiles.map((entry) => entry.path.replace(/^apps\/web\//, ""));
      if (proof.proof.targetedScope.baseSha !== expectedBaseSha
        || JSON.stringify(proofFiles) !== JSON.stringify(expectedFiles)
        || proof.proof.targetedScope.fingerprint !== expectedScope.fingerprint) {
        throw new Error(`Targeted Web coverage proof does not match the exact candidate diff for ${candidateSha}.`);
      }
      const summary = reportPath(proof.proof, proof.root, "apps/web/coverage/coverage-summary.json");
      const lcov = reportPath(proof.proof, proof.root, "apps/web/coverage/lcov.info");
      const result = coverageCheck({
        scope: "web",
        repositoryRoot,
        paths: { ...getDefaultCoveragePaths(repositoryRoot, "web"), summary, lcov },
        currentCommit: candidateSha,
        baseRef,
        currentRef,
        candidateFiles,
        candidateFilesRequired: true,
        enforcementPolicy: policy,
        validateEvidence: ({ repositoryRoot: evidenceRepositoryRoot, expectedCandidateSha }) => validateCoverageEvidence({
          repositoryRoot: evidenceRepositoryRoot,
          expectedCandidateSha,
          reportRoot: proof.root,
          candidateRef: candidateSha,
          validateCandidateFingerprint: false,
        }),
        setProcessExitCode: false,
      });
      if (typeof onCoverageResult === "function") onCoverageResult({ scope: "web", result });
      const enforcementStatus = result.enforcementStatus ?? result.policyStatus;
      if (enforcementStatus !== "PASS") throw new Error(`Coverage ENFORCE failed for web/${candidateSha}: ${enforcementStatus ?? "NOT_MEASURED"}.`);
      results.push({ scope: "web", status: enforcementStatus });
    } else {
      if (requirement.scope === "mobile") {
        const summary = reportPath(proof.proof, proof.root, "apps/mobile/coverage/coverage-summary.json");
        const result = coverageCheck({
          scope: "mobile",
          repositoryRoot,
          paths: { ...getDefaultCoveragePaths(repositoryRoot, "mobile"), summary },
          currentCommit: candidateSha,
          enforcementPolicy: policy,
          validateScopeEvidence: ({ repositoryRoot: evidenceRepositoryRoot, expectedCandidateSha }) => validateCoverageEvidence({
            repositoryRoot: evidenceRepositoryRoot,
            scope: "mobile",
            expectedCandidateSha,
            reportRoot: proof.root,
            candidateRef: candidateSha,
            validateCandidateFingerprint: false,
          }),
          setProcessExitCode: false,
        });
        if (typeof onCoverageResult === "function") onCoverageResult({ scope: "mobile", result });
        if (result.enforcementStatus !== "PASS") throw new Error(`Coverage ENFORCE failed for mobile/${candidateSha}: ${result.enforcementStatus}.`);
        results.push({ scope: "mobile", status: result.enforcementStatus, proof: proof.proof });
      } else {
        throw new Error(`Coverage ENFORCE is not implemented for ${requirement.scope}; activation was rejected before publication.`);
      }
    }
  }
  console.log(`COVERAGE_PUBLICATION_GATE: PASS (${results.map((result) => result.scope).join(", ")})`);
  return { status: "PASS", selection, results };
}

export function runCoveragePublicationGate(options) {
  return timed("COVERAGE_GATE_TOTAL_SECONDS", () => runCoveragePublicationGateImpl(options));
}
