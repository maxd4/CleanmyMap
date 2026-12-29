import {
  COVERAGE_ENFORCEMENT_SUSPENDED,
  COVERAGE_METRICS,
  COVERAGE_PER_FILE_TOLERANCE_PP,
  classifyCoverageFile,
  getApplicableCoverageMetrics,
} from "./coverage-policy.mjs";
import { coverageStatus, duplicationStatus, omittedCoverageFiles, profileRequirements } from "./reception-profile.mjs";
import { evaluateDuplicationEvidence } from "./reception-gate-duplication.mjs";
import {
  DUPLICATION_IMPROVEMENT_TARGETS,
  FULL_SHA_RE,
  evaluateMetricRecord,
  inferRuntimeScope,
  isInstrumentableRuntimeFile,
  resolveMinimumThresholds,
  toPosix,
  validateReceptionException,
} from "./reception-gate-shared.mjs";
export { DUPLICATION_IMPROVEMENT_TARGETS, getExpectedRuntimeFilesFromGit, getExpectedTestFilesFromGit, inferRuntimeScope, isInstrumentableRuntimeFile, validateReceptionException } from "./reception-gate-shared.mjs";
export { detectIdenticalNewTests, evaluateIdenticalNewTests, extractNormalizedTestBodies } from "./reception-gate-identical-tests.mjs";

function hasExecutionEvidence(record, { expectedCandidateSha = null, verifyArtifact = null } = {}) {
  if (!record || typeof record !== "object" || record.status !== "PASS" || record.exitCode !== 0) return false;
  if (!FULL_SHA_RE.test(String(expectedCandidateSha ?? "")) || !FULL_SHA_RE.test(String(record.proofSha ?? ""))
    || record.proofSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) return false;
  if (typeof record.command !== "string" || !record.command.trim() || typeof record.artifactPath !== "string"
    || !record.artifactPath.trim() || !/^[0-9a-f]{64}$/i.test(String(record.artifactSha256 ?? ""))) return false;
  return typeof verifyArtifact === "function" && Boolean(verifyArtifact(record, expectedCandidateSha));
}

function evaluatePerimeter({ verifyPerimeter, baseRef, candidateSha, expectedCandidateSha, expectedFiles }) {
  const perimeter = typeof verifyPerimeter === "function"
    ? verifyPerimeter({ baseRef, candidateSha, expectedCandidateSha }) : null;
  const validPerimeter = Boolean(perimeter?.verified === true
    && FULL_SHA_RE.test(String(baseRef ?? "")) && baseRef !== candidateSha
    && perimeter.baseSha === baseRef && perimeter.candidateSha === candidateSha
    && Array.isArray(perimeter.changedFiles) && perimeter.changedFiles.length > 0
    && Array.isArray(perimeter.expectedFiles));
  const attributedFiles = validPerimeter ? [...new Set(perimeter.expectedFiles.map(toPosix))] : [];
  const documentationOnly = validPerimeter && perimeter.changedFiles.every(
    (file) => /\.(?:md|mdx|rst)$/i.test(file) && !isInstrumentableRuntimeFile(file),
  );
  const failures = collectPerimeterFailures({ perimeter, validPerimeter, documentationOnly, attributedFiles, expectedFiles });
  return { validPerimeter, attributedFiles, failures };
}

function collectPerimeterFailures({ perimeter, validPerimeter, documentationOnly, attributedFiles, expectedFiles }) {
  const failures = [];
  if (!validPerimeter) failures.push("ATTRIBUTED_PERIMETER_UNVERIFIED");
  if (validPerimeter && perimeter.changedFiles.some((file) => (
    /\.(?:[cm]?[jt]sx?|py|sql|ps1|sh)$/i.test(file)
    && !/(?:\.(?:test|spec)\.|(?:^|\/)test_|_test\.py$|\.d\.ts$)/i.test(file)
    && !attributedFiles.includes(toPosix(file))
  ))) failures.push("RUNTIME_WITHOUT_VERIFIED_COVERAGE_SCOPE");
  if (validPerimeter && !documentationOnly && attributedFiles.length === 0) failures.push("NO_MEASURABLE_RUNTIME_PERIMETER");
  if (validPerimeter && Array.isArray(expectedFiles)
    && (expectedFiles.length !== attributedFiles.length || expectedFiles.some((file) => !attributedFiles.includes(toPosix(file))))) {
    failures.push("ATTRIBUTED_PERIMETER_MISMATCH");
  }
  return failures;
}

function evaluateScenarioEvidence({
  scenarios, criticalScenariosPending, hasRuntimeFiles, criticalByOwner, isCriticalFix,
  expectedCandidateSha, candidateSha, verifyExecutionArtifact, verifyDiscriminatingArtifact,
  discriminatingProof, integrationProofs, verifyIntegrationArtifact, verifyBehavioralScope, baseRef,
}) {
  const pending = [...(criticalScenariosPending ?? [])];
  const evidenceOpts = { expectedCandidateSha: expectedCandidateSha ?? candidateSha, verifyArtifact: verifyExecutionArtifact };
  const scenarioList = Array.isArray(scenarios) ? scenarios : [];
  pending.push(...getExecutionScenarioFailures(scenarioList, evidenceOpts, hasRuntimeFiles));
  pending.push(...getProofScenarioFailures({
    criticalByOwner, isCriticalFix, evidenceOpts, discriminatingProof, verifyDiscriminatingArtifact,
    baseRef, candidateSha, integrationProofs, verifyIntegrationArtifact, expectedCandidateSha, hasRuntimeFiles,
    verifyBehavioralScope,
  }));
  return pending;
}

function getExecutionScenarioFailures(scenarios, evidenceOpts, hasRuntimeFiles) {
  const executed = scenarios.filter((scenario) => hasExecutionEvidence(scenario, evidenceOpts));
  const failures = scenarios.filter((scenario) => !hasExecutionEvidence(scenario, evidenceOpts)).map(formatUnexecutedScenario);
  if (hasRuntimeFiles && executed.length === 0) failures.push("NO_BEHAVIORAL_SCENARIOS_EXECUTED");
  return failures;
}

function getProofScenarioFailures({
  criticalByOwner, isCriticalFix, evidenceOpts, discriminatingProof, verifyDiscriminatingArtifact,
  baseRef, candidateSha, integrationProofs, verifyIntegrationArtifact, expectedCandidateSha,
  hasRuntimeFiles, verifyBehavioralScope,
}) {
  const failures = getIntegrationProofFailures({ integrationProofs, evidenceOpts, verifyIntegrationArtifact, expectedCandidateSha });
  const discriminatingValid = hasValidDiscriminatingEvidence({
    proof: discriminatingProof, evidenceOpts, verifyDiscriminatingArtifact, baseRef, candidateSha,
  });
  if (criticalByOwner && (!Array.isArray(integrationProofs) || integrationProofs.length === 0)) failures.push("MISSING_REQUIRED_INTEGRATION_PROOF");
  if ((isCriticalFix || criticalByOwner) && !discriminatingValid) failures.push("MISSING_DISCRIMINATING_PROOF");
  if (hasRuntimeFiles && (typeof verifyBehavioralScope !== "function" || !verifyBehavioralScope())) failures.push("BEHAVIORAL_SCOPE_UNVERIFIED");
  return failures;
}

function formatUnexecutedScenario(scenario) {
  const label = typeof scenario === "string" ? scenario : (scenario?.id ?? scenario?.name ?? "unknown");
  const status = typeof scenario === "object" && scenario?.status ? scenario.status : "UNVERIFIED_EXECUTION_PROOF";
  return `SCENARIO_NOT_EXECUTED:${label}:${status}`;
}

function hasValidDiscriminatingEvidence({ proof, evidenceOpts, verifyDiscriminatingArtifact, baseRef, candidateSha }) {
  return Boolean(proof?.verified === true && hasExecutionEvidence(proof, evidenceOpts)
    && typeof verifyDiscriminatingArtifact === "function"
    && verifyDiscriminatingArtifact(proof, baseRef, candidateSha) === true);
}

function getIntegrationProofFailures({ integrationProofs, evidenceOpts, verifyIntegrationArtifact, expectedCandidateSha }) {
  const proofs = Array.isArray(integrationProofs) ? integrationProofs : [];
  return proofs.filter((proof) => !hasExecutionEvidence(proof, evidenceOpts)
    || typeof verifyIntegrationArtifact !== "function"
    || !verifyIntegrationArtifact(proof, expectedCandidateSha))
    .map(() => "INTEGRATION_PROOF_UNVERIFIED");
}

function evaluateReceptionMetrics({ entry, normalizedPath, scope, verifiedCoverage, applicableMetrics, minimum, classification, authorizedExceptions, filesUnderTarget, missingMetrics }) {
  const metricsReport = {};
  const fileFailures = [];
  const fileTolerated = [];
  const fileExceptions = [];
  for (const metric of COVERAGE_METRICS) {
    const result = evaluateReceptionMetric({
      metric, entry, normalizedPath, scope, verifiedCoverage, applicableMetrics, minimum, classification,
      authorizedExceptions, filesUnderTarget, missingMetrics,
    });
    metricsReport[metric] = result.report;
    fileFailures.push(...result.failures);
    fileTolerated.push(...result.tolerated);
    fileExceptions.push(...result.exceptions);
  }
  return { metricsReport, fileFailures, fileTolerated, fileExceptions };
}

function evaluateReceptionMetric({ metric, entry, normalizedPath, scope, verifiedCoverage, applicableMetrics, minimum, classification, authorizedExceptions, filesUnderTarget, missingMetrics }) {
  if (!applicableMetrics.includes(metric)) return { report: notApplicableMetricReport(scope), failures: [], tolerated: [], exceptions: [] };
  const hasPositiveLines = Number.isInteger(entry.after?.lines?.total) && entry.after.lines.total > 0;
  const allowZeroDenominator = ["branches", "functions"].includes(metric) && hasPositiveLines
    && verifiedCoverage?.notApplicableMetrics?.includes(metric) === true;
  const afterEval = evaluateMetricRecord(entry.after?.[metric], { allowZeroDenominator });
  const beforeEval = entry.before?.[metric] ? evaluateMetricRecord(entry.before[metric], { allowZeroDenominator }) : null;
  const nominalTarget = minimum[metric];
  const critical = ["security", "security-authz-integrity", "ci-migrations-publication"].includes(classification.domain);
  const acceptedFloor = critical ? nominalTarget : Math.max(0, nominalTarget - COVERAGE_PER_FILE_TOLERANCE_PP);
  if (!afterEval.valid) return notMeasuredMetric({ afterEval, beforeEval, normalizedPath, metric, nominalTarget, acceptedFloor, missingMetrics });
  if (afterEval.total === 0) return { report: { after: { covered: 0, total: 0, pct: null }, status: "NOT_APPLICABLE", nominalTarget }, failures: [], tolerated: [], exceptions: [] };
  return measuredMetricResult({
    afterEval, beforeEval, normalizedPath, scope, metric, nominalTarget, acceptedFloor,
    classification, authorizedExceptions, filesUnderTarget,
  });
}

function notApplicableMetricReport(scope) {
  const reason = scope === "python" ? "COBERTURA_METRIC_NOT_PUBLISHED" : "METRIC_NOT_APPLICABLE";
  return {
    before: { status: "NOT_MEASURED", reason }, after: { status: "NOT_MEASURED", reason }, status: "NOT_APPLICABLE",
  };
}

function notMeasuredMetric({ afterEval, beforeEval, normalizedPath, metric, nominalTarget, acceptedFloor, missingMetrics }) {
  missingMetrics.push({ file: normalizedPath, metric, code: afterEval.code, reason: afterEval.reason });
  return {
    report: {
      before: beforeEval?.valid ? { covered: beforeEval.covered, total: beforeEval.total, pct: beforeEval.pct } : { status: "NOT_MEASURED" },
      after: { status: "NOT_MEASURED", reason: afterEval.reason }, nominalTarget, acceptedFloor, status: "NOT_MEASURED",
    },
    failures: [{ metric, code: afterEval.code }], tolerated: [], exceptions: [],
  };
}

function measuredMetricResult({ afterEval, beforeEval, normalizedPath, scope, metric, nominalTarget, acceptedFloor, classification, authorizedExceptions, filesUnderTarget }) {
  const progressed = beforeEval?.valid ? afterEval.pct > beforeEval.pct : null;
  const result = { status: "PASS", failures: [], tolerated: [], exceptions: [] };
  if (afterEval.covered * 100 < acceptedFloor * afterEval.total) {
    recordMetricDeficit({ result, afterEval, beforeEval, normalizedPath, scope, metric, nominalTarget, acceptedFloor, progressed, classification, authorizedExceptions, filesUnderTarget });
  } else if (afterEval.covered * 100 < nominalTarget * afterEval.total) {
    result.status = "PASS_WITH_TOLERANCE";
    result.tolerated.push({ metric, pct: afterEval.pct, nominalTarget, acceptedFloor });
  }
  result.report = {
    before: beforeEval?.valid ? { covered: beforeEval.covered, total: beforeEval.total, pct: beforeEval.pct } : { status: "NOT_MEASURED" },
    after: { covered: afterEval.covered, total: afterEval.total, pct: afterEval.pct },
    nominalTarget, acceptedFloor, progressed, status: result.status,
  };
  return result;
}

function recordMetricDeficit({ result, afterEval, normalizedPath, scope, metric, nominalTarget, acceptedFloor, progressed, classification, authorizedExceptions, filesUnderTarget }) {
  const authorized = authorizedExceptions.find((exception) => exception.file === normalizedPath
    && (exception.metric === null || exception.metric === metric));
  if (authorized) {
    result.status = "AUTHORIZED_EXCEPTION";
    result.exceptions.push({ metric, ...authorized });
    return;
  }
  const deficit = {
    file: normalizedPath, scope, domain: classification.domain, metric,
    covered: afterEval.covered, total: afterEval.total, pct: afterEval.pct,
    nominalTarget, acceptedFloor, progressed, code: "UNDER_TARGET",
  };
  filesUnderTarget.push(deficit);
  result.status = "UNDER_TARGET";
  result.failures.push(deficit);
}

function evaluateReceptionFiles({ files, expectedCandidateSha, candidateSha, attributedFiles, authorizedExceptions, verifyCoverageArtifact, staleProofs }) {
  const fileMap = new Map();
  const fileResults = [];
  const filesUnderTarget = [];
  const missingMetrics = [];

  for (const entry of files ?? []) {
    processReceptionFile({
      entry, expectedCandidateSha, candidateSha, attributedFiles, authorizedExceptions,
      verifyCoverageArtifact, staleProofs, fileMap, fileResults, filesUnderTarget, missingMetrics,
    });
  }

  return { fileMap, fileResults, filesUnderTarget, missingMetrics, staleProofs };
}

function processReceptionFile({
  entry, expectedCandidateSha, candidateSha, attributedFiles, authorizedExceptions,
  verifyCoverageArtifact, staleProofs, fileMap, fileResults, filesUnderTarget, missingMetrics,
}) {
  const normalizedPath = toPosix(entry?.path);
  if (!normalizedPath) return;
  recordFileProofStatus(entry, normalizedPath, expectedCandidateSha, staleProofs, fileMap);
  const scope = inferRuntimeScope(normalizedPath);
  const verifiedCoverage = verifyFileCoverageProof({
    entry, normalizedPath, scope, candidateSha, attributedFiles, verifyCoverageArtifact, staleProofs,
  });
  if (!scope) return;
  const classification = scope === "mobile"
    ? { scope: "mobile", domain: "mobile-global", normalizedPath }
    : classifyCoverageFile(normalizedPath, { scope });
  const result = evaluateReceptionMetrics({
    entry, normalizedPath, scope, verifiedCoverage, applicableMetrics: getApplicableCoverageMetrics(scope),
    minimum: resolveMinimumThresholds(scope, classification.domain), classification,
    authorizedExceptions, filesUnderTarget, missingMetrics,
  });
  fileResults.push({
    path: normalizedPath, scope, domain: classification.domain, status: getReceptionFileStatus(result),
    metrics: result.metricsReport, toleratedMetrics: result.fileTolerated,
    authorizedExceptions: result.fileExceptions, failures: result.fileFailures,
  });
}

function recordFileProofStatus(entry, normalizedPath, expectedCandidateSha, staleProofs, fileMap) {
  if (fileMap.has(normalizedPath)) staleProofs.push({ code: "DUPLICATE_FILE_PROOF", file: normalizedPath });
  fileMap.set(normalizedPath, entry);
  if (entry.proofSha && expectedCandidateSha && entry.proofSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    staleProofs.push({ code: "FILE_PROOF_STALE", file: normalizedPath, proofSha: entry.proofSha, expectedCandidateSha });
  }
  if (entry.proofStatus === "STALE") staleProofs.push({ code: "FILE_PROOF_MARKED_STALE", file: normalizedPath });
}

function verifyFileCoverageProof({ entry, normalizedPath, scope, candidateSha, attributedFiles, verifyCoverageArtifact, staleProofs }) {
  if (!attributedFiles.includes(normalizedPath) || (entry.scope && entry.scope !== scope)) {
    staleProofs.push({ code: "FILE_SCOPE_OR_PERIMETER_MISMATCH", file: normalizedPath });
  }
  const verifiedCoverage = typeof verifyCoverageArtifact === "function"
    ? verifyCoverageArtifact(normalizedPath, scope, candidateSha) : null;
  const metricsMismatch = verifiedCoverage && COVERAGE_METRICS.some((metric) => {
    const actual = entry.after?.[metric] ?? null;
    const trusted = verifiedCoverage.metrics?.[metric] ?? null;
    return actual?.covered !== trusted?.covered || actual?.total !== trusted?.total;
  });
  if (!verifiedCoverage || entry.proofSha !== candidateSha || entry.proofStatus !== "MEASURED" || metricsMismatch) {
    staleProofs.push({ code: "COVERAGE_ARTIFACT_UNVERIFIED", file: normalizedPath });
  }
  return verifiedCoverage;
}

function getReceptionFileStatus({ fileFailures, fileExceptions, fileTolerated }) {
  if (fileFailures.length > 0) return "FAIL";
  if (fileExceptions.length > 0) return "AUTHORIZED_EXCEPTION";
  if (fileTolerated.length > 0) return "PASS_WITH_TOLERANCE";
  return "PASS";
}

function collectCandidateStaleProofs(candidateSha, expectedCandidateSha) {
  if (!candidateSha || !FULL_SHA_RE.test(candidateSha) || !FULL_SHA_RE.test(String(expectedCandidateSha ?? ""))) {
    return [{ code: "CANDIDATE_SHA_MISSING_OR_INVALID", candidateSha: candidateSha ?? null, expectedCandidateSha: expectedCandidateSha ?? null }];
  }
  if (expectedCandidateSha && candidateSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    return [{ code: "CANDIDATE_SHA_MISMATCH", candidateSha, expectedCandidateSha }];
  }
  return [];
}

function validateReceptionExceptions(exceptions, candidateSha, approvedRegistry, verifyOwnerApproval) {
  const authorized = [];
  const unauthorized = [];
  for (const exception of exceptions ?? []) {
    const approved = typeof verifyOwnerApproval === "function" && verifyOwnerApproval(exception, candidateSha) === true;
    const validation = approved
      ? validateReceptionException(exception, { approvedRegistry })
      : { valid: false, error: "EXCEPTION_OWNER_AUTHORIZATION_UNVERIFIED" };
    if (validation.valid) authorized.push(validation.normalized);
    else unauthorized.push({ exception, error: validation.error });
  }
  return { authorized, unauthorized };
}

function evaluateReceptionScope({ profile, validPerimeter, attributedFiles, files, expectedCandidateSha, candidateSha, authorizedExceptions, verifyCoverageArtifact, staleProofs, scenarioOptions }) {
  const evaluatedFiles = evaluateReceptionFiles({
    files, expectedCandidateSha, candidateSha, attributedFiles, authorizedExceptions, verifyCoverageArtifact, staleProofs,
  });
  const omittedFiles = omittedCoverageFiles(profile, validPerimeter, attributedFiles, evaluatedFiles.fileMap, isInstrumentableRuntimeFile);
  const requirements = profileRequirements(profile, validPerimeter, attributedFiles, evaluatedFiles.fileResults,
    isInstrumentableRuntimeFile, inferRuntimeScope, classifyCoverageFile);
  const unvalidatedCriticalScenarios = evaluateScenarioEvidence({ ...scenarioOptions, ...requirements });
  return { ...evaluatedFiles, omittedFiles, ...requirements, unvalidatedCriticalScenarios };
}

function buildReceptionResult({
  profile, candidateSha, expectedCandidateSha, baseRef, blockingReasons, fileResults, filesUnderTarget,
  omittedFiles, missingMetrics, staleProofs, unvalidatedCriticalScenarios, authorizedExceptions,
  unauthorizedExceptions, coverageEvidenceStatus, duplicationEvidenceStatus, hasDuplicationPayload,
  effectiveDuplicationRequired, duplicationFindings, scenarios, discriminatingProof, integrationProofs,
}) {
  const uniqueBlockingReasons = [...new Set(blockingReasons)];
  const isReceived = uniqueBlockingReasons.length === 0;
  return {
    receptionProfile: profile,
    verdict: isReceived ? "TERMINÉ" : "PARTIEL",
    receptionStatus: isReceived ? "RECEPTIONNE" : "PARTIEL",
    candidateSha: candidateSha ?? null,
    expectedCandidateSha: expectedCandidateSha ?? null,
    baseRef: baseRef ?? null,
    blockingReasons: uniqueBlockingReasons,
    files: fileResults,
    filesUnderTarget,
    omittedFiles,
    missingMetrics,
    staleProofs,
    unvalidatedCriticalScenarios,
    authorizedExceptions,
    unauthorizedExceptions,
    coverageStatus: coverageStatus(profile, coverageEvidenceStatus, staleProofs, fileResults, missingMetrics, omittedFiles),
    duplication: {
      status: duplicationStatus(profile, duplicationEvidenceStatus, hasDuplicationPayload, effectiveDuplicationRequired, duplicationFindings),
      findings: duplicationFindings,
      improvementTargets: DUPLICATION_IMPROVEMENT_TARGETS,
      historicalOutOfScopeIgnored: true,
    },
    scenariosExecuted: Array.isArray(scenarios) ? scenarios : [],
    discriminatingProof: discriminatingProof ?? null,
    integrationProofs: Array.isArray(integrationProofs) ? integrationProofs : [],
    publicationPolicy: {
      coverageEnforcementSuspended: COVERAGE_ENFORCEMENT_SUSPENDED,
      gitPublicationBlockedByCoverage: false,
      note: "Coverage never blocks Git publication; reception requires applicable proofs.",
    },
  };
}

export function evaluateReception({
  profile = "full",
  coverageEvidenceStatus = null,
  duplicationEvidenceStatus = null,
  candidateSha = null,
  expectedCandidateSha = null,
  baseRef = null,
  expectedFiles = null,
  files = [],
  scenarios = [],
  criticalScenariosPending = [],
  isCriticalFix = false,
  discriminatingProof = null,
  integrationProofs = [],
  exceptions = [],
  approvedRegistry = null,
  duplication = undefined,
  duplicationRequired = undefined,
  policyOverrides = null,
  verifyExecutionArtifact = null,
  verifyBehavioralScope = null,
  verifyIntegrationArtifact = null,
  verifyDiscriminatingArtifact = null,
  verifyPerimeter = null,
  verifyCoverageArtifact = null,
  verifyDuplicationArtifact = null,
  verifyOwnerApproval = null,
} = {}) {
  const { validPerimeter, attributedFiles, failures: perimeterFailures } = evaluatePerimeter({
    verifyPerimeter, baseRef, candidateSha, expectedCandidateSha, expectedFiles,
  });
  const staleProofs = collectCandidateStaleProofs(candidateSha, expectedCandidateSha);
  const { authorized: authorizedExceptions, unauthorized: unauthorizedExceptions } = validateReceptionExceptions(
    exceptions, candidateSha, approvedRegistry, verifyOwnerApproval,
  );
  const requireFullMetrics = profile === "full";
  const scope = evaluateReceptionScope({
    profile, validPerimeter, attributedFiles, files, expectedCandidateSha, candidateSha,
    authorizedExceptions, verifyCoverageArtifact, staleProofs,
    scenarioOptions: {
      scenarios, criticalScenariosPending, isCriticalFix,
      expectedCandidateSha, candidateSha, verifyExecutionArtifact, verifyDiscriminatingArtifact,
      discriminatingProof, integrationProofs, verifyIntegrationArtifact, verifyBehavioralScope, baseRef,
    },
  });
  const effectiveDuplicationRequired = duplicationRequired !== undefined ? Boolean(duplicationRequired) : scope.hasRuntimeFiles;
  const duplicationEvidence = evaluateDuplicationEvidence({
    duplication, expectedCandidateSha, required: requireFullMetrics && effectiveDuplicationRequired, policyOverrides,
  });
  const blockingReasons = collectReceptionBlockingReasons({
    perimeterFailures, requireFullMetrics, hasRuntimeFiles: scope.hasRuntimeFiles,
    verifyDuplicationArtifact, duplication, candidateSha, staleProofs, omittedFiles: scope.omittedFiles,
    filesUnderTarget: scope.filesUnderTarget, missingMetrics: scope.missingMetrics,
    unvalidatedCriticalScenarios: scope.unvalidatedCriticalScenarios, unauthorizedExceptions,
    duplicationBlockingReasons: duplicationEvidence.blockingReasons,
  });
  staleProofs.push(...duplicationEvidence.staleProofs);
  const responseReasons = staleProofs.length > 0 && !blockingReasons.includes("STALE_PROOF")
    ? [...blockingReasons, "STALE_PROOF"] : blockingReasons;
  return buildReceptionResult({
    profile, candidateSha, expectedCandidateSha, baseRef, blockingReasons: responseReasons,
    fileResults: scope.fileResults, filesUnderTarget: scope.filesUnderTarget,
    omittedFiles: scope.omittedFiles, missingMetrics: scope.missingMetrics, staleProofs,
    unvalidatedCriticalScenarios: scope.unvalidatedCriticalScenarios, authorizedExceptions, unauthorizedExceptions,
    coverageEvidenceStatus, duplicationEvidenceStatus, hasDuplicationPayload: duplicationEvidence.hasPayload,
    effectiveDuplicationRequired, duplicationFindings: duplicationEvidence.findings,
    scenarios, discriminatingProof, integrationProofs,
  });
}

function collectReceptionBlockingReasons({
  perimeterFailures, requireFullMetrics, hasRuntimeFiles, verifyDuplicationArtifact, duplication, candidateSha,
  staleProofs, omittedFiles, filesUnderTarget, missingMetrics, unvalidatedCriticalScenarios,
  unauthorizedExceptions, duplicationBlockingReasons,
}) {
  const reasons = [...perimeterFailures, ...duplicationBlockingReasons];
  if (requireFullMetrics && hasRuntimeFiles
    && (typeof verifyDuplicationArtifact !== "function" || !verifyDuplicationArtifact(duplication, candidateSha))) {
    reasons.push("DUPLICATION_ARTIFACT_UNVERIFIED");
  }
  if (staleProofs.length > 0) reasons.push("STALE_PROOF");
  if (omittedFiles.length > 0) reasons.push("OMITTED_FILES");
  if (filesUnderTarget.length > 0) reasons.push("FILES_UNDER_TARGET");
  if (missingMetrics.length > 0) reasons.push("MISSING_METRICS");
  if (unvalidatedCriticalScenarios.length > 0) reasons.push("UNVALIDATED_CRITICAL_SCENARIOS");
  if (unauthorizedExceptions.length > 0) reasons.push("UNAUTHORIZED_EXCEPTIONS");
  return reasons;
}
