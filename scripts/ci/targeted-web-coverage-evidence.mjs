import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { computeCoverageEnvironmentFingerprint, validateCoverageEvidence } from "../checks/coverage-evidence.mjs";
import { buildCoverageInsightsReport } from "../checks/check-coverage-insights.mjs";
import { REPORT_DEFINITIONS, validateSonarCoverageReports } from "../checks/prepare-sonarqube-coverage.mjs";
import { getCandidateDiffFiles } from "./coverage-publication.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { buildVitestArguments } from "./targeted-web-coverage-command.mjs";
import { isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { buildCoverageDiagnostics, writeCoverageDiagnostics } from "./coverage-diagnostics.mjs";
import { resolveTargetedWorkers, runVitestProcess, withProgressAndJsonReporters } from "./vitest-process-runner.mjs";
import { normalizeCoverageSummarySources } from "../checks/coverage-source-paths.mjs";
import { COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT } from "../checks/coverage-policy.mjs";
import { composeIncrementalCoverageReports } from "./incremental-web-coverage.mjs";

export const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const runAbortController = new AbortController();
process.once("SIGINT", () => runAbortController.abort());
process.once("SIGTERM", () => runAbortController.abort());

export function gitText(args) {
  return execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8" }).trim();
}

export function measureCoverageIteration({ root, measurementDirectory, iteration, iterationFiles, candidateSha, baseSha, context, blobHashFn, computeConfigurationFingerprint, measurements }) {
  const summaryPath = path.join(root, "apps/web/coverage/coverage-summary.json");
  const lcovPath = path.join(root, "apps/web/coverage/lcov.info");
  const snapshotSummary = path.join(measurementDirectory, `iteration-${iteration}-summary.json`);
  const snapshotLcov = path.join(measurementDirectory, `iteration-${iteration}-lcov.info`);
  fs.copyFileSync(summaryPath, snapshotSummary);
  fs.copyFileSync(lcovPath, snapshotLcov);
  const measuredSummary = normalizeCoverageSummarySources(JSON.parse(fs.readFileSync(snapshotSummary, "utf8")), {
    repositoryRoot: root,
    sourceRoot: "apps/web",
  });
  const files = iterationFiles.map((file) => {
    const relative = `apps/web/${file}`;
    const row = measuredSummary[relative];
    if (!row) throw new Error(`Incremental V8 iteration omitted ${relative}.`);
    return {
      path: relative,
      sourceSha256: blobHashFn(candidateSha, relative),
      metrics: Object.fromEntries(["statements", "branches", "functions", "lines"].map((name) => [name, {
        covered: row[name].covered,
        total: row[name].total,
      }])),
    };
  });
  measurements.push({
    summaryPath: snapshotSummary,
    lcovPath: snapshotLcov,
    summarySha256: createHash("sha256").update(fs.readFileSync(snapshotSummary)).digest("hex"),
    lcovSha256: createHash("sha256").update(fs.readFileSync(snapshotLcov)).digest("hex"),
    configurationFingerprint: computeConfigurationFingerprint({ repositoryRoot: root, candidateRef: candidateSha, scope: "web" }),
    policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
    candidateSha,
    baseSha,
    files,
    testFiles: context.testManifest?.testFiles ?? [],
    testCount: context.testManifest?.testCount ?? 0,
  });
  return { summaryPath, lcovPath };
}

export function writeIncrementalCoverageProof({ root, context, candidateSha, baseSha, method, summaryPath, lcovPath, measurements, writeCoverageEvidence: writeEvidence, writeCoveragePublicationProof, runGate }) {
  const composite = composeIncrementalCoverageReports({ repositoryRoot: root, measurements });
  composite.candidateSha = candidateSha;
  composite.baseSha = baseSha;
  composite.method = method;
  fs.writeFileSync(summaryPath, `${JSON.stringify(composite.summary, null, 2)}\n`, "utf8");
  fs.writeFileSync(lcovPath, composite.lcov, "utf8");
  const manifest = {
    schemaVersion: 1,
    method,
    candidateSha,
    baseSha,
    success: true,
    testCount: composite.testCount,
    testFileCount: composite.testFiles.length,
    testFiles: composite.testFiles,
    fileMeasurements: composite.files,
    measurements: composite.measurements,
  };
  fs.writeFileSync(path.join(root, "apps/web/coverage/coverage-targeted-tests.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  context.testManifest = manifest;
  writeEvidence({ repositoryRoot: root, scope: "web" });
  writeCoveragePublicationProof({ repositoryRoot: root, scope: "web" });
  const gateResult = runGate();
  const assessments = context.coverageResult?.candidateFileCoverage?.assessments ?? [];
  const deficientFiles = assessments.filter((entry) => entry.status === "FAIL" || (entry.failures?.length ?? 0) > 0)
    .map((entry) => entry.file.replace(/^apps\/web\//, ""));
  return { gateResult, assessments, deficientFiles };
}

export function blobHash(candidateSha, relativePath) {
  const content = execFileSync(gitExecutable(), ["show", `${candidateSha}:${relativePath}`], {
    cwd: repositoryRoot,
    encoding: "buffer",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return createHash("sha256").update(content).digest("hex");
}

export function resolveRuntimeFiles({ baseSha, candidateSha }) {
  return getCandidateDiffFiles({ repositoryRoot, baseRef: baseSha, candidateSha })
    .filter((file) => file.startsWith("apps/web/") && !file.startsWith("apps/web/supabase/"))
    .map((file) => file.replace(/^apps\/web\//, ""))
    .filter((file) => isInstrumentableCoveragePath(file, { scope: "web" }))
    .filter((file) => {
      try {
        blobHash(candidateSha, `apps/web/${file}`);
        return true;
      } catch {
        return false;
      }
    })
    .sort((left, right) => left.localeCompare(right, "en"));
}

export function resolveVoluntaryZoneFiles({ requestedFiles, candidateSha, blobHash: blobHashFn = blobHash } = {}) {
  const values = Array.isArray(requestedFiles) ? requestedFiles : String(requestedFiles ?? "").split(",");
  const files = [...new Set(values.map((value) => String(value).trim()).filter(Boolean).map((value) => value.replace(/^apps\/web\//, "")))].sort((a, b) => a.localeCompare(b, "en"));
  if (files.length === 0) throw new Error("Voluntary zone coverage requires at least one runtime file.");
  for (const file of files) {
    if (!isInstrumentableCoveragePath(file, { scope: "web" })) throw new Error(`Zone file is outside instrumentable Web runtime: ${file}`);
    try { blobHashFn(candidateSha, `apps/web/${file}`); } catch { throw new Error(`Zone file is absent from candidate ${candidateSha}: ${file}`); }
  }
  return files;
}

export function normalizeVitestTestReportPaths(report, { materializedRoot, canonicalRoot } = {}) {
  if (!Array.isArray(report?.testResults)) throw new Error("VITEST_REPORT_TEST_RESULTS_REQUIRED");
  const usesWindowsPaths = /^[A-Za-z]:[\\/]/u.test(String(materializedRoot ?? ""));
  const pathApi = usesWindowsPaths ? path.win32 : path;
  const sourceRoot = pathApi.resolve(materializedRoot ?? process.cwd());
  const targetRoot = pathApi.resolve(canonicalRoot ?? sourceRoot);
  return {
    ...report,
    testResults: report.testResults.map((result) => {
      const sourcePath = pathApi.resolve(sourceRoot, String(result.name ?? ""));
      const relativePath = pathApi.relative(sourceRoot, sourcePath);
      if (relativePath === ".." || relativePath.startsWith(`..${pathApi.sep}`) || pathApi.isAbsolute(relativePath)) return result;
      return { ...result, name: pathApi.resolve(targetRoot, relativePath).replaceAll("\\", "/") };
    }),
  };
}

export async function runVitest({ fullSuite, files, candidateSha, coverageEnabled = true, argv = process.argv }) {
  const webRoot = path.join(repositoryRoot, "apps/web");
  const reportPath = path.join(webRoot, "coverage/coverage-related-results.json");
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  const coveragePaths = [
    reportPath,
    path.join(webRoot, "coverage/coverage-summary.json"),
    path.join(webRoot, "coverage/lcov.info"),
    path.join(webRoot, "coverage/coverage-final.json"),
  ];
  const priorReportStats = new Map(coveragePaths.map((filePath) => {
    try {
      const stat = fs.statSync(filePath);
      return [filePath, { mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, size: stat.size }];
    } catch { return [filePath, null]; }
  }));
  fs.rmSync(reportPath, { force: true });
  const startedAt = Date.now();
  const selectionStartedAt = performance.now();
  const requestedWorkers = resolveTargetedWorkers(argv);
  let args = buildVitestArguments({ fullSuite, files, coverage: coverageEnabled });
  args.push(`--maxWorkers=${requestedWorkers}`);
  ({ args } = withProgressAndJsonReporters(args));
  const commandPreparationMs = performance.now() - selectionStartedAt;
  console.log(`TARGETED_VITEST_COMMAND_PREPARATION_SECONDS: ${(commandPreparationMs / 1000).toFixed(3)} coverage=${coverageEnabled ? "enabled" : "suspended"}`);
  const vitestCli = path.join(repositoryRoot, "node_modules/vitest/vitest.mjs");
  const result = await runVitestProcess({
    command: process.execPath,
    args: [vitestCli, ...args.slice(1)],
    cwd: webRoot,
    env: { ...process.env, CI: "true" },
    requestedWorkers,
    signal: runAbortController.signal,
  });
  const elapsedMs = result.elapsedMs;
  console.log(`TARGETED_VITEST_TOTAL_SECONDS: ${(elapsedMs / 1000).toFixed(3)} status=${result.status} exitCode=${result.exitCode ?? "none"} signal=${result.signal ?? "none"}`);
  return {
    reportPath,
    startedAt,
    elapsedMs,
    commandPreparationMs,
    exitCode: result.exitCode,
    signal: result.signal ?? null,
    failureDiagnostic: result.failureDiagnostic ?? null,
    launchFailed: result.status === "LAUNCH_FAILURE",
    status: result.status,
    telemetry: result.metrics,
    args,
    execution: {
      status: result.status,
      exitCode: result.exitCode,
      elapsedMs: result.elapsedMs,
      command: "node",
      args: [vitestCli, ...args.slice(1)],
      cwd: "apps/web",
      candidateTreeSha: gitText(["rev-parse", `${candidateSha}^{tree}`]),
      selectedRuntimeFiles: fullSuite ? [] : files.map((file) => `apps/web/${file}`).sort((a, b) => a.localeCompare(b, "en")),
      environmentFingerprint: computeCoverageEnvironmentFingerprint({ environment: { ...process.env, CI: "true" } }),
    },
    priorReportStats,
    coverageGenerated: coverageEnabled
      && isFreshReport(path.join(webRoot, "coverage/coverage-summary.json"), { priorReportStats, startedAt })
      && isFreshReport(path.join(webRoot, "coverage/lcov.info"), { priorReportStats, startedAt })
      && isFreshReport(path.join(webRoot, "coverage/coverage-final.json"), { priorReportStats, startedAt }),
  };
}

export function createTestManifest({ reportPath, candidateSha, baseSha, method, execution, repositoryRoot: root = repositoryRoot, outputRoot = root, blobHashFn = blobHash, keepReport = false }) {
  const reportText = fs.readFileSync(reportPath, "utf8");
  const report = JSON.parse(reportText);
  if (report.success !== true || !Number.isInteger(report.numTotalTests) || report.numTotalTests < 1
    || !Array.isArray(report.testResults) || report.testResults.length === 0
    || execution?.status !== "PASS" || execution.exitCode !== 0 || !Number.isFinite(execution.elapsedMs) || execution.elapsedMs <= 0) {
    throw new Error("Vitest did not return a successful, non-empty behavioral test report.");
  }
  const testFiles = report.testResults.map((result) => {
    const absolute = path.resolve(result.name);
    const relative = path.relative(root, absolute).replaceAll("\\", "/");
    if (!/^apps\/web\/src\/.*\.test\.tsx?$/i.test(relative) || result.status !== "passed") {
      throw new Error(`Vitest result is outside the accepted Web test scope or failed: ${relative}.`);
    }
    return { path: relative, sha256: blobHashFn(candidateSha, relative) };
  }).sort((left, right) => left.path.localeCompare(right.path, "en"));
  if (new Set(testFiles.map((entry) => entry.path)).size !== testFiles.length) throw new Error("Vitest returned duplicate test-file identities.");
  const manifest = {
    schemaVersion: 1,
    method,
    candidateSha,
    baseSha,
    success: true,
    testCount: report.numPassedTests,
    testFileCount: testFiles.length,
    testFiles,
    execution: {
      ...execution,
      reportSha256: createHash("sha256").update(reportText).digest("hex"),
    },
  };
  const manifestPath = path.join(outputRoot, "apps/web/coverage/coverage-targeted-tests.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  if (!keepReport) fs.rmSync(reportPath, { force: true });
  return manifest;
}

export function createExecutionTestManifest(context, vitest, {
  createTestManifestFn = createTestManifest,
  reportPath = context.testReportPath ?? vitest.reportPath,
  candidateSha = context.candidateSha,
  baseSha = context.baseSha,
  method = context.method,
  repositoryRoot: root = context.repositoryRoot ?? repositoryRoot,
  outputRoot = root,
  blobHashFn = blobHash,
  keepReport = false,
} = {}) {
  context.testManifest = createTestManifestFn({
    reportPath,
    candidateSha,
    baseSha,
    method,
    execution: vitest.execution,
    repositoryRoot: root,
    outputRoot,
    blobHashFn,
    keepReport,
  });
  return context.testManifest;
}

function readJsonIfPresent(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); } catch { return null; }
}

export function isFreshReport(filePath, execution) {
  try {
    const stat = fs.statSync(filePath);
    const previous = execution.priorReportStats.get(filePath);
    return previous
      ? stat.mtimeMs > previous.mtimeMs || stat.ctimeMs > previous.ctimeMs || stat.size !== previous.size
      : stat.mtimeMs >= execution.startedAt;
  } catch { return false; }
}

export function readCoverageInsights(reportRoot, candidateSha, candidateRepositoryRoot = repositoryRoot) {
  const reports = REPORT_DEFINITIONS.filter((definition) => definition.scope === "web");
  const report = buildCoverageInsightsReport({
    root: reportRoot,
    auditedSha: candidateSha,
    reports,
    scope: "web",
    includeUncoveredElements: true,
    validateEvidence: () => validateCoverageEvidence({
      repositoryRoot: candidateRepositoryRoot,
      reportRoot,
      scope: "web",
      expectedCandidateSha: candidateSha,
      candidateRef: candidateSha,
    }),
    validateSonar: ({ root, reports: selected }) => validateSonarCoverageReports({
      root,
      reports: selected,
      write: false,
      mode: "SONAR_PARTIAL",
      sourceRootDirectory: candidateRepositoryRoot,
    }),
  });
  return report.scopes[0] ?? null;
}

export function persistDiagnostic(context) {
  if (!context.candidateSha || !context.baseSha) return null;
  const root = context.repositoryRoot ?? repositoryRoot;
  const diagnostic = buildCoverageDiagnostics({
    repositoryRoot: root,
    candidateSha: context.candidateSha,
    baseSha: context.baseSha,
    method: context.method,
    affectedFiles: context.files.map((file) => `apps/web/${file}`),
    testExecution: context.testExecution,
    testReport: context.testReport,
    testManifest: context.testManifest,
    coverageResult: context.coverageResult,
    insightScope: context.insightScope,
    proofStatus: context.proofStatus,
    gateStatus: context.gateStatus,
    failureCode: context.failureCode,
    coverageMode: context.coverageMode,
    diffStats: context.diffStats,
    coverageExemption: context.coverageExemption,
    incrementalCoverage: context.incrementalCoverage,
  });
  return writeCoverageDiagnostics({
    repositoryRoot: root,
    publicationRoot: process.env.CMM_COVERAGE_PUBLICATION_ROOT
      ? path.resolve(process.env.CMM_COVERAGE_PUBLICATION_ROOT)
      : path.join(process.env.CMM_CANONICAL_REPO_ROOT ? path.resolve(process.env.CMM_CANONICAL_REPO_ROOT) : root, "artifacts/coverage-publication"),
    candidateSha: context.candidateSha,
    diagnostic,
  });
}

export function archiveVoluntaryZoneObservation(context, root) {
  const coverageRoot = path.join(root, "apps/web/coverage");
  const names = ["coverage-final.json", "coverage-summary.json", "lcov.info", "coverage-evidence.json", "coverage-targeted-tests.json"];
  const artifacts = [];
  for (const name of names) {
    const sourcePath = path.join(coverageRoot, name);
    if (!fs.existsSync(sourcePath)) continue;
    const content = fs.readFileSync(sourcePath);
    const targetPath = path.join(context.reportRoot, name);
    fs.writeFileSync(targetPath, content, { flag: "wx" });
    artifacts.push({ file: name, bytes: content.length, sha256: createHash("sha256").update(content).digest("hex") });
  }
  if (!artifacts.some((artifact) => artifact.file === "coverage-targeted-tests.json") && context.testManifest) {
    const name = "coverage-targeted-tests.json";
    const content = Buffer.from(`${JSON.stringify(context.testManifest, null, 2)}\n`, "utf8");
    fs.writeFileSync(path.join(context.reportRoot, name), content, { flag: "wx" });
    artifacts.push({ file: name, bytes: content.length, sha256: createHash("sha256").update(content).digest("hex") });
  }
  if (!artifacts.some((artifact) => artifact.file === "coverage-final.json")
    || !artifacts.some((artifact) => artifact.file === "coverage-targeted-tests.json")) {
    throw new Error("Voluntary zone observation cannot be archived without its fresh V8 report and executed-test manifest.");
  }
  const reportPath = context.testReportPath;
  const testReportSha256 = reportPath && fs.existsSync(reportPath)
    ? createHash("sha256").update(fs.readFileSync(reportPath)).digest("hex") : null;
  const observation = {
    schemaVersion: 1,
    kind: "voluntary-web-coverage-zone-observation",
    status: "OBSERVED",
    gateStatus: "NOT_APPLICABLE",
    enforcement: "SUSPENDED",
    candidateSha: context.candidateSha,
    baseSha: context.baseSha,
    candidateTreeSha: context.testManifest.execution?.candidateTreeSha ?? null,
    runtimeFiles: context.files.map((file) => `apps/web/${file}`).sort(),
    testFiles: context.testManifest.testFiles,
    testReportSha256,
    artifacts,
  };
  const manifestPath = path.join(context.reportRoot, "observation.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(observation, null, 2)}\n`, { flag: "wx" });
  return manifestPath;
}

function archiveVitestTestReport(context, root) {
  if (!context.testReport || !context.reportRoot) return;
  fs.mkdirSync(context.reportRoot, { recursive: true });
  const archivedReport = path.join(context.reportRoot, "vitest-test-report.json");
  context.testReport = normalizeVitestTestReportPaths(context.testReport, {
    materializedRoot: root,
    canonicalRoot: process.env.CMM_CANONICAL_REPO_ROOT || root,
  });
  fs.writeFileSync(archivedReport, JSON.stringify(context.testReport) + "\n", "utf8");
  context.testReportPath = archivedReport;
  const reportHash = createHash("sha256").update(fs.readFileSync(archivedReport)).digest("hex");
  const identity = {
    schemaVersion: 1,
    candidateSha: context.candidateSha,
    baseSha: context.baseSha,
    reportSha256: reportHash,
    reportPath: path.relative(root, archivedReport).replaceAll("\\", "/"),
    testCount: context.testReport.numTotalTests ?? null,
    selectedSuites: context.testReport.testResults?.length ?? null,
    status: context.testReport.success === true ? "PASS" : "FAIL",
  };
  fs.writeFileSync(path.join(context.reportRoot, "vitest-test-report.identity.json"), JSON.stringify(identity, null, 2) + "\n", "utf8");
}

function getVitestExecutionStatus(vitest, report) {
  if (vitest.status === "TIMEOUT") return "TIMEOUT";
  if (vitest.status === "INTERRUPTED") return "INTERRUPTED";
  if (vitest.launchFailed) return "RUNNER_FAILURE";
  if (report?.numFailedTests > 0) return "FAIL";
  return vitest.exitCode === 0 && report?.success === true ? "PASS" : "RUNNER_FAILURE";
}

function recordVitestSuiteTimings(execution, suites, startedAt) {
  const starts = suites.map((entry) => Number(entry.startTime)).filter(Number.isFinite);
  const ends = suites.map((entry) => Number(entry.endTime)).filter(Number.isFinite);
  if (starts.length === 0) {
    console.log("TARGETED_TEST_SELECTION_AND_STARTUP_SECONDS: NOT_MEASURED suites=" + suites.length);
    return;
  }
  const firstStart = Math.min(...starts);
  const lastEnd = ends.length > 0 ? Math.max(...ends) : firstStart;
  execution.phaseDurationsMs.selectionAndStartup = Math.max(0, firstStart - startedAt);
  execution.phaseDurationsMs.suiteWindow = Math.max(0, lastEnd - firstStart);
  console.log("TARGETED_TEST_SELECTION_AND_STARTUP_SECONDS: " + (Math.max(0, firstStart - startedAt) / 1000).toFixed(3) + " suites=" + suites.length);
  console.log("TARGETED_TEST_SUITES_ELAPSED_SECONDS: " + (Math.max(0, lastEnd - firstStart) / 1000).toFixed(3));
}

function setVitestFailureCode(context, vitest, suiteResults) {
  if (context.method === "vitest-zone-observation" && suiteResults.length === 0) return "VOLUNTARY_ZONE_HAS_NO_CONSUMER_TESTS";
  if (vitest.status === "TIMEOUT") return "VITEST_TIMEOUT";
  if (vitest.status === "INTERRUPTED") return "VITEST_INTERRUPTED";
  if (vitest.launchFailed) return "VITEST_LAUNCH_FAILED";
  return context.testExecution.status === "FAIL" ? "VITEST_TESTS_FAILED" : "VITEST_EXECUTION_FAILED";
}

export function captureVitestExecution(context, vitest, { root = repositoryRoot, persist = persistDiagnostic } = {}) {
  context.testReport = isFreshReport(vitest.reportPath, vitest) ? readJsonIfPresent(vitest.reportPath) : null;
  archiveVitestTestReport(context, root);
  context.testExecution = {
    status: getVitestExecutionStatus(vitest, context.testReport),
    exitCode: vitest.exitCode,
    telemetry: vitest.telemetry ?? null,
    elapsedMs: vitest.elapsedMs ?? null,
    phaseDurationsMs: { commandPreparation: vitest.commandPreparationMs ?? null, processTotal: vitest.elapsedMs ?? null },
  };
  const suiteResults = context.testReport?.testResults ?? [];
  context.testExecution.selectedSuites = suiteResults.length;
  console.log("TARGETED_VITEST_SUITES_SELECTED: " + suiteResults.length + " tests=" + (context.testReport?.numTotalTests ?? "unknown") + " workers=" + (vitest.telemetry?.requestedMaxWorkers ?? "default"));
  recordVitestSuiteTimings(context.testExecution, suiteResults, vitest.startedAt);
  if (context.testExecution.status === "PASS") return true;

  context.failureCode = setVitestFailureCode(context, vitest, suiteResults);
  const summaryPath = path.join(root, "apps/web/coverage/coverage-summary.json");
  const lcovPath = path.join(root, "apps/web/coverage/lcov.info");
  if (isFreshReport(summaryPath, vitest) && isFreshReport(lcovPath, vitest)) {
    context.insightScope = readCoverageInsights(root, context.candidateSha, root);
  }
  const diagnosticPath = persist(context);
  if (diagnosticPath) console.log("COVERAGE_DIAGNOSTICS_WRITTEN: " + diagnosticPath);
  console.error("TARGETED_WEB_COVERAGE: FAIL candidate=" + context.candidateSha + " code=" + context.failureCode);
  return false;
}
