import fs from "node:fs";
import path from "node:path";

import { assertSafeDirectoryRoot, assertSafeExternalPath, resolveLexicalPathWithinRoot, resolvePathWithinRoot } from "./safe-paths.mjs";

function safeRelativePath(repositoryRoot, value) {
  const resolved = path.resolve(repositoryRoot, value);
  const relative = path.relative(repositoryRoot, resolved).replaceAll("\\", "/");
  if (!relative || relative === ".." || relative.startsWith("../") || path.isAbsolute(relative)) return null;
  return relative;
}

function additionalToReach(covered, total, threshold) {
  if (!Number.isFinite(covered) || !Number.isFinite(total) || !Number.isFinite(threshold) || total <= 0) return null;
  return Math.max(0, Math.ceil((threshold * total - covered * 100) / 100 - 1e-9));
}

function summarizeTests({ repositoryRoot, report, testManifest, testExecution }) {
  const sourceSuites = Array.isArray(report?.testResults)
    ? report.testResults.map((entry) => ({
      path: typeof entry.name === "string" ? safeRelativePath(repositoryRoot, entry.name) : null,
      status: String(entry.status ?? "unknown").toUpperCase(),
      passed: Number.isInteger(entry.assertionResults?.filter((assertion) => assertion.status === "passed").length)
        ? entry.assertionResults.filter((assertion) => assertion.status === "passed").length : null,
      failed: Number.isInteger(entry.assertionResults?.filter((assertion) => assertion.status === "failed").length)
        ? entry.assertionResults.filter((assertion) => assertion.status === "failed").length : null,
      durationMs: Number.isFinite(entry.startTime) && Number.isFinite(entry.endTime) ? Math.max(0, entry.endTime - entry.startTime) : null,
    })).filter((entry) => entry.path).sort((left, right) => left.path.localeCompare(right.path, "en"))
    : [];
  const manifestSuites = Array.isArray(testManifest?.testFiles)
    ? testManifest.testFiles.map((entry) => ({ path: entry.path, status: "PASSED", passed: null, failed: 0 }))
    : [];
  const suites = sourceSuites.length ? sourceSuites : manifestSuites;
  return {
    status: testExecution.status,
    exitCode: testExecution.exitCode ?? null,
    total: Number.isInteger(report?.numTotalTests) ? report.numTotalTests : testManifest?.testCount ?? null,
    passed: Number.isInteger(report?.numPassedTests) ? report.numPassedTests : testManifest?.testCount ?? null,
    failed: Number.isInteger(report?.numFailedTests) ? report.numFailedTests : testExecution.status === "FAIL" ? null : 0,
    selectedSuites: Number.isInteger(testExecution.selectedSuites) ? testExecution.selectedSuites : report?.testResults?.length ?? testManifest?.testFileCount ?? null,
    durationMs: Number.isFinite(testExecution.elapsedMs) ? Math.round(testExecution.elapsedMs) : null,
    phaseDurationsMs: testExecution.phaseDurationsMs ?? null,
    resources: testExecution.telemetry ? {
      requestedMaxWorkers: testExecution.telemetry.requestedMaxWorkers ?? null,
      availableParallelism: testExecution.telemetry.availableParallelism ?? null,
      cpuSeconds: testExecution.telemetry.cpuSeconds ?? null,
      averageCpuPercentOfOneCore: testExecution.telemetry.averageCpuPercentOfOneCore ?? null,
      peakRssBytes: testExecution.telemetry.peakRssBytes ?? null,
      resourceSamples: testExecution.telemetry.resourceSamples ?? 0,
    } : null,
    suites,
  };
}

function summarizeFileBlockers(coverageResult, insightScope) {
  const insightsByPath = new Map((insightScope?.files ?? []).map((entry) => [entry.path, entry]));
  const assessments = coverageResult?.candidateFileCoverage?.assessments ?? [];
  return assessments.map((assessment) => {
    const filePath = `apps/web/${assessment.file}`;
    const insight = insightsByPath.get(filePath);
    const failures = (assessment.failures ?? []).map((failure) => {
      const metrics = assessment.metrics?.[failure.metric];
      const target = failure.target ?? metrics?.nominalTarget ?? null;
      const acceptedFloor = failure.acceptedFloor ?? metrics?.acceptedFloor ?? target;
      return {
        metric: failure.metric ?? null,
        covered: failure.covered ?? metrics?.covered ?? null,
        total: failure.total ?? metrics?.total ?? null,
        threshold: target,
        acceptedFloor,
        additionalToPass: failure.covered !== undefined && failure.total !== undefined
          ? additionalToReach(failure.covered, failure.total, acceptedFloor)
          : (metrics ? additionalToReach(metrics.covered, metrics.total, acceptedFloor) : null),
        additionalToNominal: metrics ? additionalToReach(metrics.covered, metrics.total, target) : null,
        reason: failure.code ?? failure.reason ?? null,
      };
    });
    return {
      path: filePath,
      riskFamily: assessment.domain,
      status: assessment.status,
      blockers: failures,
      uncovered: insight ? {
        lines: insight.uncoveredLines ?? [],
        functions: insight.uncoveredFunctions ?? [],
        branches: insight.decisionPoints.filter((entry) => !entry.covered).map(({ line, block, branch }) => ({ line, block, branch })),
      } : { lines: [], functions: [], branches: [] },
    };
  }).sort((left, right) => left.path.localeCompare(right.path, "en"));
}

function summarizeFileObservations(coverageResult, insightScope) {
  const assessed = new Set((coverageResult?.candidateFileCoverage?.assessments ?? []).map((entry) => `apps/web/${entry.file}`));
  return (insightScope?.files ?? []).filter((entry) => !assessed.has(entry.path)).map((entry) => ({
    path: entry.path,
    riskFamily: entry.riskFamily ?? "unclassified",
    status: "OBSERVED_UNATTESTED",
    metrics: Object.fromEntries(["statements", "lines", "functions", "branches"].map((name) => {
      const metric = entry.metrics?.[name];
      return [name, metric ? { covered: metric.covered ?? null, total: metric.total ?? null, pct: metric.pct ?? null } : null];
    })),
    uncovered: {
      lines: entry.uncoveredLines ?? [],
      functions: entry.uncoveredFunctions ?? [],
      branches: (entry.decisionPoints ?? []).filter((point) => !point.covered)
        .map(({ line, block, branch }) => ({ line, block, branch })),
    },
  })).filter((entry) => entry.uncovered.lines.length || entry.uncovered.functions.length || entry.uncovered.branches.length)
    .sort((left, right) => left.path.localeCompare(right.path, "en"));
}

function summarizeFamilyBlockers(coverageResult, fileDiagnostics) {
  const fileFailures = new Set(fileDiagnostics.flatMap((file) => file.blockers.map((entry) => `${file.riskFamily}:${entry.metric}`)));
  return (coverageResult?.policy?.failures ?? []).filter((failure) => failure.domain && failure.metric
    && !fileFailures.has(`${failure.domain}:${failure.metric}`)).map((failure) => ({
    riskFamily: failure.domain,
    metric: failure.metric,
    covered: failure.covered ?? null,
    total: failure.total ?? null,
    threshold: failure.target ?? null,
    additionalToPass: additionalToReach(failure.covered, failure.total, failure.target),
    affectedFiles: (coverageResult.candidateFileCoverage?.assessments ?? [])
      .filter((entry) => entry.domain === failure.domain).map((entry) => `apps/web/${entry.file}`).sort(),
  })).sort((left, right) => left.riskFamily.localeCompare(right.riskFamily, "en") || left.metric.localeCompare(right.metric, "en"));
}

export function buildCoverageDiagnostics({
  repositoryRoot,
  candidateSha,
  baseSha,
  method = null,
  affectedFiles = [],
  testExecution = { status: "NOT_RUN" },
  testReport = null,
  testManifest = null,
  coverageResult = null,
  insightScope = null,
  proofStatus = "NOT_CREATED",
  gateStatus = "NOT_RUN",
  failureCode = null,
  coverageMode = null,
  diffStats = null,
  coverageExemption = null,
  incrementalCoverage = null,
} = {}) {
  const files = summarizeFileBlockers(coverageResult, insightScope);
  const fileObservations = summarizeFileObservations(coverageResult, insightScope);
  const hasMeasuredDeficit = files.some((entry) => entry.blockers.some((blocker) => Number.isFinite(blocker.covered)
    && Number.isFinite(blocker.total) && Number.isFinite(blocker.threshold)))
    || (coverageResult?.policy?.failures ?? []).some((failure) => failure.code === "ENFORCE_THRESHOLD_NOT_MET");
  const measurementStatus = hasMeasuredDeficit ? "DEFICIT"
    : coverageResult ? "MEASURED"
      : proofStatus === "INVALID" || insightScope?.state === "EVIDENCE_UNVERIFIED" ? "UNVERIFIED"
        : insightScope?.state === "MEASURED" ? "OBSERVED_UNATTESTED" : "NOT_MEASURED";
  const status = coverageMode === "EXEMPT_SMALL_DIFF" ? "EXEMPT_SMALL_DIFF" : measurementStatus;
  const incremental = incrementalCoverage ?? {};
  return {
    schemaVersion: 2,
    kind: "cleanmymap-coverage-diagnostics",
    candidate: { sha: candidateSha, baseSha },
    method,
    outcome: {
      tests: testExecution.status,
      coverage: status,
      proof: proofStatus,
      gate: gateStatus,
      failureCode,
    },
    affectedFiles: [...new Set(affectedFiles.map((file) => safeRelativePath(repositoryRoot, file)).filter(Boolean))].sort(),
    tests: summarizeTests({ repositoryRoot, report: testReport, testManifest, testExecution }),
    measurementDiagnostics: (insightScope?.diagnostics ?? []).map((entry) => entry.code).filter(Boolean),
    fileBlockers: files.filter((entry) => entry.blockers.length > 0 || entry.uncovered.lines.length || entry.uncovered.functions.length || entry.uncovered.branches.length),
    fileObservations,
    familyBlockers: summarizeFamilyBlockers(coverageResult, files),
    incremental: {
      totalFiles: incremental.totalFiles ?? affectedFiles.length,
      compliantFilesRetained: incremental.compliantFilesRetained ?? [],
      toleratedFiles: incremental.toleratedFiles ?? [],
      deficientFiles: incremental.deficientFiles ?? [],
      invalidatedProofs: incremental.invalidatedProofs ?? [],
      newlyMeasuredFiles: incremental.newlyMeasuredFiles ?? [],
      exemptedFiles: incremental.exemptedFiles ?? (coverageExemption ? affectedFiles : []),
      measurementsAvoided: incremental.measurementsAvoided ?? 0,
      iterations: incremental.iterations ?? [],
      durationSeconds: incremental.durationSeconds ?? null,
    },
    diffStats: diffStats ? {
      added: diffStats.added,
      deleted: diffStats.deleted,
      total: diffStats.total,
      binaryFiles: diffStats.binaryFiles,
      generatedOrLockfiles: diffStats.generatedOrLockfiles,
    } : null,
    coverageExemption: coverageExemption ? {
      status: "EXEMPT_SMALL_DIFF",
      diffAddedLines: coverageExemption.diffAddedLines,
      diffDeletedLines: coverageExemption.diffDeletedLines,
      diffTotalLines: coverageExemption.diffTotalLines,
      reason: coverageExemption.reason,
    } : null,
  };
}

function ensureChildDirectory(parentRoot, name) {
  const child = resolveLexicalPathWithinRoot(parentRoot, name, { label: "coverage diagnostics" });
  try { fs.mkdirSync(child); } catch (error) { if (error?.code !== "EEXIST") throw error; }
  return assertSafeDirectoryRoot(child, { label: "coverage diagnostics" });
}

export function writeCoverageDiagnostics({ repositoryRoot, publicationRoot, candidateSha, diagnostic } = {}) {
  if (!/^[0-9a-f]{40}$/i.test(String(candidateSha ?? ""))) throw new Error("Coverage diagnostics require an exact candidate SHA.");
  const resolvedPublicationRoot = assertSafeExternalPath(publicationRoot, { label: "coverage publication root" });
  fs.mkdirSync(resolvedPublicationRoot, { recursive: true });
  const safePublicationRoot = assertSafeDirectoryRoot(resolvedPublicationRoot, { label: "coverage publication root" });
  const candidateRoot = ensureChildDirectory(safePublicationRoot, candidateSha);
  const reportRoot = ensureChildDirectory(candidateRoot, "web");
  const outputPath = resolvePathWithinRoot(reportRoot, "coverage-diagnostics.json", { label: "coverage diagnostics" });
  fs.writeFileSync(outputPath, `${JSON.stringify(diagnostic, null, 2)}\n`, "utf8");
  return path.relative(repositoryRoot, outputPath).replaceAll("\\", "/");
}
