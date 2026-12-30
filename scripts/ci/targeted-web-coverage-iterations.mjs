import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  archiveVoluntaryZoneObservation,
  createExecutionTestManifest,
  isFreshReport,
  measureCoverageIteration,
  writeIncrementalCoverageProof,
} from "./targeted-web-coverage-evidence.mjs";

function pruneSupersededMeasurements(measurements, iterationFiles) {
  const deficient = new Set(iterationFiles);
  for (let index = measurements.length - 1; index >= 0; index -= 1) {
    measurements[index].files = measurements[index].files.filter((entry) => !deficient.has(entry.path.replace(/^apps\/web\//, "")));
    if (measurements[index].files.length === 0) measurements.splice(index, 1);
  }
}

async function prepareIterationRetry({ iteration, iterationFiles, context, root, candidateSha, baseSha, method, argv, runVitest, captureExecution, createTestManifest, blobHash, measurements, persistDiagnostic }) {
  if (iteration === 1) return true;
  const retry = await runVitest({ fullSuite: false, files: iterationFiles, candidateSha, coverageEnabled: true, argv });
  if (!captureExecution(context, retry, { root, persist: persistDiagnostic })) return false;
  createExecutionTestManifest(context, retry, {
    createTestManifestFn: createTestManifest,
    candidateSha,
    baseSha,
    method,
    repositoryRoot: root,
    blobHashFn: blobHash,
  });
  pruneSupersededMeasurements(measurements, iterationFiles);
  return true;
}

function retainInitiallyCompliantFiles(assessments, retainedFiles) {
  for (const assessment of assessments) {
    if (["PASS", "PASS_WITH_TOLERANCE"].includes(assessment.status)) {
      retainedFiles.add(assessment.file.replace(/^apps\/web\//, ""));
    }
  }
}

function summarizeIncrementalCoverage({ context, iterationDiagnostics, retainedFiles, initiallyCompliantFiles }) {
  const assessments = context.coverageResult?.candidateFileCoverage?.assessments ?? [];
  context.incrementalCoverage = {
    totalFiles: context.files.length,
    compliantFilesRetained: [...initiallyCompliantFiles].filter((file) => {
      const assessment = assessments.find((entry) => entry.file.endsWith(file));
      return assessment && ["PASS", "PASS_WITH_TOLERANCE"].includes(assessment.status);
    }).sort(),
    toleratedFiles: assessments.filter((entry) => entry.status === "PASS_WITH_TOLERANCE" || (entry.toleratedMetrics?.length ?? 0) > 0)
      .map((entry) => entry.file).sort(),
    deficientFiles: assessments.filter((entry) => entry.status === "FAIL").map((entry) => entry.file),
    newlyMeasuredFiles: [...retainedFiles].sort(),
    measurementsAvoided: Math.max(0, retainedFiles.size - iterationDiagnostics.slice(1).reduce((count, entry) => count + entry.files.length, 0)),
    iterations: iterationDiagnostics,
    durationSeconds: iterationDiagnostics.reduce((sum, entry) => sum + entry.durationSeconds, 0),
  };
}

async function runIncrementalCoverageIterations({
  context,
  root,
  initialCoverageGenerated,
  persistDiagnostic,
  candidateSha,
  baseSha,
  method,
  argv,
  runVitest,
  captureExecution,
  createTestManifest,
  blobHash,
  computeConfigurationFingerprint,
  writeCoverageEvidence,
  writeCoveragePublicationProof,
  runGate,
}) {
  const evidenceStartedAt = performance.now();
  const initialSummaryPath = path.join(root, "apps/web/coverage/coverage-summary.json");
  const initialLcovPath = path.join(root, "apps/web/coverage/lcov.info");
  const hasV8Reports = initialCoverageGenerated === true && fs.existsSync(initialSummaryPath) && fs.existsSync(initialLcovPath);
  if (!hasV8Reports) {
    writeCoverageEvidence({ repositoryRoot: root, scope: "web" });
    writeCoveragePublicationProof({ repositoryRoot: root, scope: "web" });
    runGate();
    console.log(`COVERAGE_EVIDENCE_GENERATION_SECONDS: ${((performance.now() - evidenceStartedAt) / 1000).toFixed(3)}`);
  }
  const measurementDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-v8-iterations-"));
  const measurements = [];
  const retainedFiles = new Set();
  const initiallyCompliantFiles = new Set();
  const iterationDiagnostics = [];
  let iterationFiles = hasV8Reports ? [...context.files] : [];
  let iteration = 1;
  try {
    while (iterationFiles.length > 0) {
      const iterationStartedAt = performance.now();
      const canContinue = await prepareIterationRetry({
        iteration, iterationFiles, context, root, candidateSha, baseSha, method, argv,
        runVitest, captureExecution, createTestManifest, blobHash, measurements, persistDiagnostic,
      });
      if (!canContinue) return false;
      const measured = measureCoverageIteration({
        root, measurementDirectory, iteration, iterationFiles, candidateSha, baseSha,
        context, blobHashFn: blobHash, computeConfigurationFingerprint, measurements,
      });
      for (const file of iterationFiles) retainedFiles.add(file);
      const proofStartedAt = performance.now();
      const { gateResult, assessments, deficientFiles } = writeIncrementalCoverageProof({
        root, context, candidateSha, baseSha, method,
        summaryPath: measured.summaryPath, lcovPath: measured.lcovPath, measurements,
        writeCoverageEvidence, writeCoveragePublicationProof, runGate,
      });
      if (iteration === 1) retainInitiallyCompliantFiles(assessments, initiallyCompliantFiles);
      iterationDiagnostics.push({ iteration, files: [...iterationFiles], deficientFiles, durationSeconds: (performance.now() - iterationStartedAt) / 1000 });
      if (gateResult && deficientFiles.length === 0) break;
      if (deficientFiles.length === 0 || deficientFiles.every((file) => iterationFiles.includes(file) && iteration > 1)) break;
      iterationFiles = deficientFiles.filter((file) => context.files.includes(file));
      iteration += 1;
      if (iteration > context.files.length + 1) throw new Error("Incremental V8 iteration did not converge.");
      console.log(`COVERAGE_INCREMENTAL_ITERATION_SECONDS: ${(performance.now() - proofStartedAt) / 1000} files=${iterationFiles.length}`);
    }
    summarizeIncrementalCoverage({ context, iterationDiagnostics, retainedFiles, initiallyCompliantFiles });
    return true;
  } finally {
    fs.rmSync(measurementDirectory, { recursive: true, force: true });
  }
}

function hasFreshCoverageReports(root, vitest, reportNames) {
  return reportNames.every((name) => isFreshReport(path.join(root, "apps/web/coverage", name), vitest));
}

function failCoverageMode(context, failureCode, message, persistDiagnostic) {
  context.gateStatus = "FAIL";
  context.proofStatus = "INVALID";
  context.failureCode = failureCode;
  context.error = new Error(message);
  persistDiagnostic(context);
  return context;
}

function completeVoluntaryCoverage({ context, root, candidateSha, vitest, writeCoverageEvidence, readCoverageInsights, archiveObservation, persistDiagnostic }) {
  if (!context.testManifest || !Number.isInteger(context.testManifest.testCount) || context.testManifest.testCount < 1) {
    return failCoverageMode(context, "VOLUNTARY_ZONE_HAS_NO_CONSUMER_TESTS", "Voluntary zone measurement found no executable consumer tests for the selected runtime files.", persistDiagnostic);
  }
  if (vitest.coverageGenerated !== true || !fs.existsSync(path.join(root, "apps/web/coverage/coverage-final.json"))) {
    return failCoverageMode(context, "VOLUNTARY_COVERAGE_REPORT_MISSING", "Voluntary zone observation did not produce a fresh coverage-final.json.", persistDiagnostic);
  }
  writeCoverageEvidence({ repositoryRoot: root, scope: "web" });
  context.insightScope = readCoverageInsights(root, candidateSha, root);
  context.observationPath = archiveObservation(context, root);
  context.measurementStatus = "OBSERVED";
  context.gateStatus = "NOT_APPLICABLE";
  context.proofStatus = "VOLUNTARY_OBSERVATION";
  console.log(`TARGETED_WEB_ZONE_MEASUREMENT: PASS candidate=${candidateSha} files=${context.files.length} gate=NOT_APPLICABLE enforcement=SUSPENDED observation=${context.observationPath}`);
  return context;
}

function completeSuspendedCoverage({ context, root, candidateSha, vitest, measureFullSuite, writeCoverageEvidence, writeCoveragePublicationProof, runGate, persistResult, persistDiagnostic }) {
  if (measureFullSuite) {
    const reportNames = ["coverage-summary.json", "lcov.info", "coverage-final.json"];
    if (vitest.coverageGenerated !== true || !hasFreshCoverageReports(root, vitest, reportNames)) {
      return failCoverageMode(context, "FULL_GLOBAL_COVERAGE_REPORT_MISSING_OR_STALE", "Informative full-suite measurement requires fresh global V8 summary, LCOV, and coverage-final reports from its own successful Vitest execution.", persistDiagnostic);
    }
    writeCoverageEvidence({ repositoryRoot: root, scope: "web" });
    writeCoveragePublicationProof({ repositoryRoot: root, scope: "web" });
    context.measurementStatus = "OBSERVED";
  }
  runGate();
  context.proofStatus = "SUSPENDED";
  persistResult();
  console.log(measureFullSuite
    ? `FULL_GLOBAL_WEB_COVERAGE: OBSERVED candidate=${candidateSha} files=${context.files.length} enforcement=SUSPENDED`
    : `TARGETED_WEB_TESTS: PASS candidate=${candidateSha} files=${context.files.length} coverage=SUSPENDED`);
  return context;
}

function completeFullSuiteCoverage({ context, root, env, candidateSha, vitest, baseSha, writeCoverageEvidence, writeCoveragePublicationProof, runGate, persistResult, persistDiagnostic }) {
  if (vitest.coverageGenerated !== true || !hasFreshCoverageReports(root, vitest, ["coverage-summary.json", "lcov.info", "coverage-final.json"])) {
    return failCoverageMode(context, "FULL_GLOBAL_COVERAGE_REPORT_MISSING_OR_STALE", "FULL requires fresh global V8 summary, LCOV, and coverage-final reports from its own successful Vitest execution.", persistDiagnostic);
  }
  const evidenceStartedAt = performance.now();
  env.CMM_COVERAGE_BASE_SHA = baseSha;
  writeCoverageEvidence({ repositoryRoot: root, scope: "web" });
  writeCoveragePublicationProof({ repositoryRoot: root, scope: "web" });
  const gateResult = runGate();
  console.log(`FULL_GLOBAL_COVERAGE_EVIDENCE_SECONDS: ${((performance.now() - evidenceStartedAt) / 1000).toFixed(3)}`);
  if (!gateResult) {
    persistResult();
    return context;
  }
  context.proofStatus = "VALID_GLOBAL";
  persistResult();
  console.log(`FULL_GLOBAL_WEB_COVERAGE: PASS candidate=${candidateSha} composition=NONE`);
  return context;
}

function completeSmallDiffCoverage({ context, candidateSha, runGate, persistResult }) {
  const gateResult = runGate();
  context.proofStatus = "EXEMPT_SMALL_DIFF";
  context.coverageResult = null;
  persistResult();
  console.log(`TARGETED_WEB_TESTS: PASS candidate=${candidateSha} files=${context.files.length} coverage=EXEMPT_SMALL_DIFF diff=${context.diffStats.added}+${context.diffStats.deleted}`);
  if (gateResult?.status !== "EXEMPT_SMALL_DIFF") throw new Error("Small-diff exemption did not match the publication gate decision.");
  return context;
}

export async function completeCoverageExecution({
  context,
  root,
  env,
  candidateSha,
  baseSha,
  method,
  measureOnly,
  measureFullSuite,
  fullSuite,
  argv,
  coveragePolicy,
  smallDiffDecision,
  vitest,
  runGate,
  persistResult,
  persistDiagnostic,
  writeCoverageEvidence,
  writeCoveragePublicationProof,
  readCoverageInsights,
  archiveObservation = archiveVoluntaryZoneObservation,
  createTestManifest,
  blobHash,
  runVitest,
  captureExecution,
  computeConfigurationFingerprint,
}) {
  if (measureOnly) {
    completeVoluntaryCoverage({ context, root, candidateSha, vitest, writeCoverageEvidence, readCoverageInsights, archiveObservation, persistDiagnostic });
    return false;
  }
  if (coveragePolicy.suspension?.active === true) {
    completeSuspendedCoverage({ context, root, candidateSha, vitest, measureFullSuite, writeCoverageEvidence, writeCoveragePublicationProof, runGate, persistResult, persistDiagnostic });
    return false;
  }
  if (fullSuite) {
    completeFullSuiteCoverage({ context, root, env, candidateSha, vitest, baseSha, writeCoverageEvidence, writeCoveragePublicationProof, runGate, persistResult, persistDiagnostic });
    return false;
  }
  if (smallDiffDecision.eligible) {
    completeSmallDiffCoverage({ context, candidateSha, runGate, persistResult });
    return false;
  }
  if (!context.testManifest) {
    createExecutionTestManifest(context, vitest, { createTestManifestFn: createTestManifest, candidateSha, baseSha, method, repositoryRoot: root, blobHashFn: blobHash });
  }
  env.CMM_COVERAGE_BASE_SHA = baseSha;
  return runIncrementalCoverageIterations({
    context, root, initialCoverageGenerated: vitest.coverageGenerated, persistDiagnostic,
    candidateSha, baseSha, method, argv, runVitest, captureExecution,
    createTestManifest, blobHash, computeConfigurationFingerprint,
    writeCoverageEvidence, writeCoveragePublicationProof, runGate,
  });
}
