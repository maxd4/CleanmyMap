#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { computeConfigurationFingerprint, computeCoverageEnvironmentFingerprint, validateCoverageEvidence, writeCoverageEvidence } from "../checks/coverage-evidence.mjs";
import { buildCoverageInsightsReport } from "../checks/check-coverage-insights.mjs";
import { runCoverageCheck } from "../checks/check-coverage.mjs";
import { REPORT_DEFINITIONS, validateSonarCoverageReports } from "../checks/prepare-sonarqube-coverage.mjs";
import { runCoveragePublicationGate, writeCoveragePublicationProof, findReusableWebCoverageProof, getCandidateDiffFiles, getCoveragePublicationRequirements } from "./coverage-publication.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { buildVitestArguments } from "./targeted-web-coverage-command.mjs";
import { COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT, isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { normalizeCoverageSummarySources } from "../checks/coverage-source-paths.mjs";
import { buildCoverageDiagnostics, writeCoverageDiagnostics } from "./coverage-diagnostics.mjs";
import { composeIncrementalCoverageReports, evaluateSmallDiffExemption, getCumulativeGitDiffStats, hasPriorCoverageDeficit } from "./incremental-web-coverage.mjs";
import { verifyBehavioralValidationProof, writeBehavioralValidationProof } from "./behavioral-validation-proof.mjs";
import { resolveMaxWorkers, runVitestProcess, withProgressAndJsonReporters } from "./vitest-process-runner.mjs";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const runAbortController = new AbortController();
process.once("SIGINT", () => runAbortController.abort());
process.once("SIGTERM", () => runAbortController.abort());
function gitText(args) {
  return execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8" }).trim();
}

function blobHash(candidateSha, relativePath) {
  const content = execFileSync(gitExecutable(), ["show", `${candidateSha}:${relativePath}`], {
    cwd: repositoryRoot,
    encoding: "buffer",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return createHash("sha256").update(content).digest("hex");
}

function resolveRuntimeFiles({ baseSha, candidateSha }) {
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

async function runVitest({ fullSuite, files, candidateSha, coverageEnabled = true, argv = process.argv }) {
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
  const requestedWorkers = resolveMaxWorkers(argv);
  let args = buildVitestArguments({ fullSuite, files, coverage: coverageEnabled });
  if (requestedWorkers !== null) args.push(`--maxWorkers=${requestedWorkers}`);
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
  console.log(`TARGETED_VITEST_TOTAL_SECONDS: ${(elapsedMs / 1000).toFixed(3)} status=${result.status}`);
  return {
    reportPath,
    startedAt,
    elapsedMs,
    commandPreparationMs,
    exitCode: result.exitCode,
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

function readJsonIfPresent(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); } catch { return null; }
}

function isFreshReport(filePath, execution) {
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

function persistDiagnostic(context) {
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

function archiveVoluntaryZoneObservation(context, root) {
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

function captureVitestExecution(context, vitest, { root = repositoryRoot, persist = persistDiagnostic } = {}) {
  context.testReport = isFreshReport(vitest.reportPath, vitest) ? readJsonIfPresent(vitest.reportPath) : null;
  if (context.testReport && context.reportRoot) {
    fs.mkdirSync(context.reportRoot, { recursive: true });
    const archivedReport = path.join(context.reportRoot, "vitest-test-report.json");
    context.testReport = normalizeVitestTestReportPaths(context.testReport, {
      materializedRoot: root,
      canonicalRoot: process.env.CMM_CANONICAL_REPO_ROOT || root,
    });
    fs.writeFileSync(archivedReport, `${JSON.stringify(context.testReport)}\n`, "utf8");
    context.testReportPath = archivedReport;
    const reportHash = createHash("sha256").update(fs.readFileSync(archivedReport)).digest("hex");
    fs.writeFileSync(path.join(context.reportRoot, "vitest-test-report.identity.json"), `${JSON.stringify({
      schemaVersion: 1,
      candidateSha: context.candidateSha,
      baseSha: context.baseSha,
      reportSha256: reportHash,
      reportPath: path.relative(root, archivedReport).replaceAll("\\", "/"),
      testCount: context.testReport.numTotalTests ?? null,
      selectedSuites: context.testReport.testResults?.length ?? null,
      status: context.testReport.success === true ? "PASS" : "FAIL",
    }, null, 2)}\n`, "utf8");
  }
  context.testExecution = {
    status: vitest.status === "TIMEOUT" ? "TIMEOUT"
      : vitest.status === "INTERRUPTED" ? "INTERRUPTED"
        : vitest.launchFailed ? "RUNNER_FAILURE"
        : context.testReport?.numFailedTests > 0 ? "FAIL"
          : vitest.exitCode === 0 && context.testReport?.success === true ? "PASS" : "RUNNER_FAILURE",
    exitCode: vitest.exitCode,
    telemetry: vitest.telemetry ?? null,
    elapsedMs: vitest.elapsedMs ?? null,
    phaseDurationsMs: { commandPreparation: vitest.commandPreparationMs ?? null, processTotal: vitest.elapsedMs ?? null },
  };
  const suiteResults = context.testReport?.testResults ?? [];
  context.testExecution.selectedSuites = suiteResults.length;
  console.log(`TARGETED_VITEST_SUITES_SELECTED: ${suiteResults.length} tests=${context.testReport?.numTotalTests ?? "unknown"} workers=${vitest.telemetry?.requestedMaxWorkers ?? "default"}`);
  const suiteStarts = suiteResults.map((entry) => Number(entry.startTime)).filter(Number.isFinite);
  const suiteEnds = suiteResults.map((entry) => Number(entry.endTime)).filter(Number.isFinite);
  if (suiteStarts.length > 0) {
    const firstSuiteStart = Math.min(...suiteStarts);
    const lastSuiteEnd = suiteEnds.length > 0 ? Math.max(...suiteEnds) : firstSuiteStart;
    context.testExecution.phaseDurationsMs.selectionAndStartup = Math.max(0, firstSuiteStart - vitest.startedAt);
    context.testExecution.phaseDurationsMs.suiteWindow = Math.max(0, lastSuiteEnd - firstSuiteStart);
    console.log(`TARGETED_TEST_SELECTION_AND_STARTUP_SECONDS: ${(Math.max(0, firstSuiteStart - vitest.startedAt) / 1000).toFixed(3)} suites=${suiteResults.length}`);
    console.log(`TARGETED_TEST_SUITES_ELAPSED_SECONDS: ${(Math.max(0, lastSuiteEnd - firstSuiteStart) / 1000).toFixed(3)}`);
  } else {
    console.log(`TARGETED_TEST_SELECTION_AND_STARTUP_SECONDS: NOT_MEASURED suites=${suiteResults.length}`);
  }
  if (context.testExecution.status === "PASS") return true;

  context.failureCode = context.method === "vitest-zone-observation" && suiteResults.length === 0
    ? "VOLUNTARY_ZONE_HAS_NO_CONSUMER_TESTS"
    : vitest.status === "TIMEOUT" ? "VITEST_TIMEOUT"
    : vitest.status === "INTERRUPTED" ? "VITEST_INTERRUPTED"
      : vitest.launchFailed ? "VITEST_LAUNCH_FAILED"
    : context.testExecution.status === "FAIL" ? "VITEST_TESTS_FAILED" : "VITEST_EXECUTION_FAILED";
  const summaryPath = path.join(root, "apps/web/coverage/coverage-summary.json");
  const lcovPath = path.join(root, "apps/web/coverage/lcov.info");
  if (isFreshReport(summaryPath, vitest) && isFreshReport(lcovPath, vitest)) {
    context.insightScope = readCoverageInsights(root, context.candidateSha, root);
  }
  const diagnosticPath = persist(context);
  if (diagnosticPath) console.log(`COVERAGE_DIAGNOSTICS_WRITTEN: ${diagnosticPath}`);
  console.error(`TARGETED_WEB_COVERAGE: FAIL candidate=${context.candidateSha} code=${context.failureCode}`);
  return false;
}

export async function runTargetedWebCoverage({
  root = repositoryRoot,
  argv = process.argv,
  env = process.env,
  dependencies = {},
} = {}) {
  const runVitestFn = dependencies.runVitest ?? runVitest;
  const createTestManifestFn = dependencies.createTestManifest ?? createTestManifest;
  const verifyBehavioralProofFn = dependencies.verifyBehavioralValidationProof ?? verifyBehavioralValidationProof;
  const writeBehavioralProofFn = dependencies.writeBehavioralValidationProof ?? writeBehavioralValidationProof;
  const writeCoverageEvidenceFn = dependencies.writeCoverageEvidence ?? writeCoverageEvidence;
  const writeCoveragePublicationProofFn = dependencies.writeCoveragePublicationProof ?? writeCoveragePublicationProof;
  const runCoveragePublicationGateFn = dependencies.runCoveragePublicationGate ?? runCoveragePublicationGate;
  const findReusableWebCoverageProofFn = dependencies.findReusableWebCoverageProof ?? findReusableWebCoverageProof;
  const blobHashFn = dependencies.blobHash ?? blobHash;
  const computeConfigurationFingerprintFn = dependencies.computeConfigurationFingerprint ?? computeConfigurationFingerprint;
  const coveragePolicy = dependencies.coveragePolicy ?? COVERAGE_ENFORCEMENT_POLICY;
  const persistDiagnosticFn = dependencies.persistDiagnostic ?? persistDiagnostic;
  const readCoverageInsightsFn = dependencies.readCoverageInsights ?? readCoverageInsights;
  const resolveRuntimeFilesFn = dependencies.resolveRuntimeFiles ?? resolveRuntimeFiles;
  const getCandidateDiffFilesFn = dependencies.getCandidateDiffFiles
    ?? (dependencies.resolveRuntimeFiles ? () => [] : getCandidateDiffFiles);
  const getDiffStatsFn = dependencies.getCumulativeGitDiffStats
    ?? (dependencies.resolveRuntimeFiles
      ? () => ({ added: 0, deleted: 0, total: 0, binaryFiles: 0, generatedOrLockfiles: 0 })
      : getCumulativeGitDiffStats);
  const priorDeficitFn = dependencies.hasPriorCoverageDeficit
    ?? (dependencies.resolveRuntimeFiles ? () => false : hasPriorCoverageDeficit);
  const gitTextFn = dependencies.gitText ?? gitText;
  const baseRef = argv.find((argument) => argument.startsWith("--base-ref="))?.slice("--base-ref=".length)
    ?? env.CMM_COVERAGE_BASE_SHA;
  if (!baseRef || !/^[0-9a-f]{40}$/i.test(baseRef)) throw new Error("Targeted Web coverage requires --base-ref=<full SHA>.");
  const baseSha = gitTextFn(["rev-parse", "--verify", `${baseRef}^{commit}`]);
  const candidateSha = gitTextFn(["rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40}$/i.test(candidateSha)) throw new Error("Targeted Web coverage requires an exact committed candidate.");
  const zoneArgument = argv.find((argument) => argument.startsWith("--zone-files="))?.slice("--zone-files=".length) ?? null;
  const measureOnly = argv.includes("--measure-only") && Boolean(zoneArgument);
  const zoneFiles = measureOnly ? resolveVoluntaryZoneFiles({ requestedFiles: zoneArgument, candidateSha, blobHash: blobHashFn }) : null;
  if (measureOnly && gitTextFn(["status", "--porcelain", "--untracked-files=all"]).length > 0) {
    throw new Error("Voluntary zone measurement requires a clean worktree so the built runtime matches the candidate SHA.");
  }
  const fullSuite = !measureOnly && argv.includes("--full-suite");
  const measureFullSuite = fullSuite && argv.includes("--measure");
  const method = measureOnly ? "vitest-zone-observation" : fullSuite ? "vitest-full" : "vitest-related";
  const publicationRoot = env.CMM_COVERAGE_PUBLICATION_ROOT
    ? path.resolve(env.CMM_COVERAGE_PUBLICATION_ROOT)
    : path.join(env.CMM_CANONICAL_REPO_ROOT ? path.resolve(env.CMM_CANONICAL_REPO_ROOT) : root, "artifacts/coverage-publication");
  const observationId = measureOnly ? randomUUID() : null;
  const context = {
    repositoryRoot: root, candidateSha, baseSha, files: [], method,
    reportRoot: path.join(publicationRoot, candidateSha, "web", ...(observationId ? ["zone-observations", observationId] : [])),
    testExecution: { status: "NOT_RUN" }, testReport: null, testManifest: null, coverageResult: null,
    insightScope: null, proofStatus: "NOT_CREATED", gateStatus: "NOT_RUN", failureCode: null,
    diffStats: null, coverageExemption: null, coverageMode: measureOnly ? "VOLUNTARY_OBSERVATION" : "SUSPENDED",
  };
  const exactChangedFiles = getCandidateDiffFilesFn({ repositoryRoot: root, baseRef: baseSha, candidateSha });
  context.diffStats = getDiffStatsFn({ repositoryRoot: root, baseRef: baseSha, candidateSha });
  const existingDeficit = !coveragePolicy.suspension?.active && priorDeficitFn({
    repositoryRoot: root,
    baseSha,
    candidateSha,
    publicationRoot: env.CMM_COVERAGE_PUBLICATION_ROOT ? path.resolve(env.CMM_COVERAGE_PUBLICATION_ROOT) : undefined,
  });
  const smallDiffDecision = !fullSuite && !coveragePolicy.suspension?.active
    ? evaluateSmallDiffExemption({ diffStats: context.diffStats, changedFiles: exactChangedFiles, existingDeficit })
    : { eligible: false, reason: "ENFORCEMENT_SUSPENDED" };
  const coverageEnabled = measureOnly || measureFullSuite
    || (!coveragePolicy.suspension?.active && (fullSuite || !smallDiffDecision.eligible));
  context.coverageExemption = smallDiffDecision.eligible ? {
    status: "EXEMPT_SMALL_DIFF",
    diffAddedLines: context.diffStats.added,
    diffDeletedLines: context.diffStats.deleted,
    diffTotalLines: context.diffStats.total,
    reason: smallDiffDecision.reason,
  } : null;
  context.coverageMode = measureOnly ? "VOLUNTARY_OBSERVATION"
    : coveragePolicy.suspension?.active ? "SUSPENDED"
      : fullSuite ? "FULL_GLOBAL"
    : smallDiffDecision.eligible ? "EXEMPT_SMALL_DIFF" : "INCREMENTAL";
  const runGate = () => {
    const gateStartedAt = performance.now();
    context.gateStatus = "RUNNING";
    try {
      const gateResult = runCoveragePublicationGateFn({
        repositoryRoot: root, candidateSha, baseRef: baseSha, currentRef: candidateSha,
        policy: coveragePolicy,
        forceFullWeb: fullSuite,
        priorDeficitResolver: () => existingDeficit,
        onCoverageResult: ({ result }) => { context.coverageResult = result; },
        coverageCheck: (options) => runCoverageCheck(options),
      });
      context.proofStatus = gateResult.status === "EXEMPT_SMALL_DIFF" ? "EXEMPT_SMALL_DIFF"
        : ["NOT_REQUIRED", "OBSERVE"].includes(gateResult.status)
        ? (gateResult.status === "OBSERVE" ? "SUSPENDED" : "NOT_REQUIRED")
        : "VALID";
      context.gateStatus = gateResult.status === "EXEMPT_SMALL_DIFF" ? "EXEMPT_SMALL_DIFF" : "PASS";
      return gateResult;
    } catch (error) {
      context.gateStatus = "FAIL";
      context.proofStatus = context.coverageResult ? "VALID" : "INVALID";
      context.failureCode = context.coverageResult ? "COVERAGE_GATE_FAILED" : "COVERAGE_PROOF_INVALID";
      context.error = error;
      return null;
    } finally {
      console.log(`COVERAGE_PUBLICATION_GATE_SECONDS: ${((performance.now() - gateStartedAt) / 1000).toFixed(3)} status=${context.gateStatus}`);
    }
  };
  const persistResult = () => {
    const reportRoot = ["PASS", "EXEMPT_SMALL_DIFF"].includes(context.gateStatus) ? context.reportRoot : root;
    try { context.insightScope = readCoverageInsightsFn(reportRoot, candidateSha, root); } catch { /* Keep the primary gate result. */ }
    const diagnosticPath = persistDiagnosticFn(context);
    if (diagnosticPath) console.log(`COVERAGE_DIAGNOSTICS_WRITTEN: ${diagnosticPath}`);
  };
  const proofRepositoryRoot = env.CMM_CANONICAL_REPO_ROOT || root;
  const reusableBehavior = verifyBehavioralProofFn({
    repositoryRoot: proofRepositoryRoot,
    candidateSha,
    baseSha,
  });
  if (!measureOnly && !fullSuite && reusableBehavior.verified) {
    const gateResult = runGate();
    if (gateResult) {
      context.testExecution = { status: "PASS", reused: true };
      context.testManifest = {
        candidateSha,
        baseSha,
        testCount: reusableBehavior.proof.testCount,
        testFiles: reusableBehavior.proof.testFiles,
      };
      persistResult();
      console.log(`TARGETED_WEB_TESTS: PASS candidate=${candidateSha} files=${context.files.length} evidence=REUSED`);
      return context;
    }
  }
  const proofPath = path.join(context.reportRoot, "coverage-publication-proof.json");
  const reusableProof = !fullSuite && !coveragePolicy.suspension?.active && !smallDiffDecision.eligible && !fs.existsSync(proofPath)
    ? findReusableWebCoverageProofFn(root, candidateSha, env.CMM_COVERAGE_PUBLICATION_ROOT)
    : null;
  if (!fullSuite && (fs.existsSync(proofPath) || reusableProof) && !coveragePolicy.suspension?.active && !smallDiffDecision.eligible) {
    const reuseStartedAt = performance.now();
    context.files = resolveRuntimeFilesFn({ baseSha, candidateSha });
    const behavior = await runVitestFn({ fullSuite, files: context.files, candidateSha, coverageEnabled: false, argv });
    if (!captureVitestExecution(context, behavior, { root, persist: persistDiagnosticFn })) return context;
    if (runGate()) {
      persistResult();
      console.log(`COVERAGE_PROOF_REUSE_SECONDS: ${((performance.now() - reuseStartedAt) / 1000).toFixed(3)} status=VALID identity=${reusableProof ? "SAME_TREE" : "EXACT_CANDIDATE"}`);
      console.log(`TARGETED_WEB_TESTS: PASS candidate=${candidateSha} files=${context.files.length} coverage=REUSED`);
      return context;
    }
    context.coverageResult = null;
    context.failureCode = null;
    context.proofStatus = "NOT_CREATED";
    context.gateStatus = "NOT_RUN";
    console.log(`COVERAGE_PROOF_REUSE_SECONDS: ${((performance.now() - reuseStartedAt) / 1000).toFixed(3)} status=INVALID`);
  }
  const scopeStartedAt = performance.now();
  context.files = zoneFiles ?? resolveRuntimeFilesFn({ baseSha, candidateSha });
  console.log(`TARGETED_RUNTIME_SCOPE_SELECTION_SECONDS: ${((performance.now() - scopeStartedAt) / 1000).toFixed(3)} files=${context.files.length} source=runner`);
  if (context.files.length === 0 && !fullSuite) {
    context.testExecution = { status: "NOT_RUN" };
    runGate();
    persistResult();
    return context;
  }
  try {
    const vitest = await runVitestFn({ fullSuite, files: context.files, candidateSha, coverageEnabled, argv });
    if (!captureVitestExecution(context, vitest, { root, persist: persistDiagnosticFn })) return context;
    try {
      context.testManifest = createTestManifestFn({ reportPath: context.testReportPath, candidateSha, baseSha, method, execution: vitest.execution, repositoryRoot: proofRepositoryRoot, outputRoot: root, blobHashFn, keepReport: true });
    } catch (error) {
      console.warn(`BEHAVIORAL_PROOF_NOT_RECORDED: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (context.testManifest) {
      try {
      writeBehavioralProofFn({
        repositoryRoot: proofRepositoryRoot,
        candidateSha,
        baseSha,
        method,
        testManifest: context.testManifest,
        reportPath: context.testReportPath,
      });
      } catch (error) {
        console.warn(`BEHAVIORAL_PROOF_NOT_RECORDED: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (measureOnly) {
      if (!context.testManifest || !Number.isInteger(context.testManifest.testCount) || context.testManifest.testCount < 1) {
        context.gateStatus = "FAIL";
        context.failureCode = "VOLUNTARY_ZONE_HAS_NO_CONSUMER_TESTS";
        context.error = new Error("Voluntary zone measurement found no executable consumer tests for the selected runtime files.");
        persistDiagnosticFn(context);
        return context;
      }
      if (vitest.coverageGenerated !== true || !fs.existsSync(path.join(root, "apps/web/coverage/coverage-final.json"))) {
        context.gateStatus = "FAIL";
        context.failureCode = "VOLUNTARY_COVERAGE_REPORT_MISSING";
        context.error = new Error("Voluntary zone observation did not produce a fresh coverage-final.json.");
        persistDiagnosticFn(context);
        return context;
      }
      writeCoverageEvidenceFn({ repositoryRoot: root, scope: "web" });
      context.insightScope = readCoverageInsightsFn(root, candidateSha, root);
      context.observationPath = archiveVoluntaryZoneObservation(context, root);
      context.measurementStatus = "OBSERVED";
      context.gateStatus = "NOT_APPLICABLE";
      context.proofStatus = "VOLUNTARY_OBSERVATION";
      console.log(`TARGETED_WEB_ZONE_MEASUREMENT: PASS candidate=${candidateSha} files=${context.files.length} gate=NOT_APPLICABLE enforcement=SUSPENDED observation=${context.observationPath}`);
      return context;
    }
    if (coveragePolicy.suspension?.active === true) {
      if (measureFullSuite) {
        const reportPaths = [
          path.join(root, "apps/web/coverage/coverage-summary.json"),
          path.join(root, "apps/web/coverage/lcov.info"),
          path.join(root, "apps/web/coverage/coverage-final.json"),
        ];
        if (vitest.coverageGenerated !== true || reportPaths.some((reportPath) => !isFreshReport(reportPath, vitest))) {
          context.gateStatus = "FAIL";
          context.proofStatus = "INVALID";
          context.failureCode = "FULL_GLOBAL_COVERAGE_REPORT_MISSING_OR_STALE";
          context.error = new Error("Informative full-suite measurement requires fresh global V8 summary, LCOV, and coverage-final reports from its own successful Vitest execution.");
          persistDiagnosticFn(context);
          return context;
        }
        writeCoverageEvidenceFn({ repositoryRoot: root, scope: "web" });
        writeCoveragePublicationProofFn({ repositoryRoot: root, scope: "web" });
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
    if (fullSuite) {
      const reportPaths = [
        path.join(root, "apps/web/coverage/coverage-summary.json"),
        path.join(root, "apps/web/coverage/lcov.info"),
        path.join(root, "apps/web/coverage/coverage-final.json"),
      ];
      if (vitest.coverageGenerated !== true || reportPaths.some((reportPath) => !isFreshReport(reportPath, vitest))) {
        context.gateStatus = "FAIL";
        context.proofStatus = "INVALID";
        context.failureCode = "FULL_GLOBAL_COVERAGE_REPORT_MISSING_OR_STALE";
        context.error = new Error("FULL requires fresh global V8 summary, LCOV, and coverage-final reports from its own successful Vitest execution.");
        persistDiagnosticFn(context);
        return context;
      }
      const evidenceStartedAt = performance.now();
      env.CMM_COVERAGE_BASE_SHA = baseSha;
      writeCoverageEvidenceFn({ repositoryRoot: root, scope: "web" });
      writeCoveragePublicationProofFn({ repositoryRoot: root, scope: "web" });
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
    if (smallDiffDecision.eligible) {
      const gateResult = runGate();
      context.proofStatus = "EXEMPT_SMALL_DIFF";
      context.coverageResult = null;
      persistResult();
      console.log(`TARGETED_WEB_TESTS: PASS candidate=${candidateSha} files=${context.files.length} coverage=EXEMPT_SMALL_DIFF diff=${context.diffStats.added}+${context.diffStats.deleted}`);
      if (gateResult?.status !== "EXEMPT_SMALL_DIFF") throw new Error("Small-diff exemption did not match the publication gate decision.");
      return context;
    }
    if (!context.testManifest) {
      context.testManifest = createTestManifestFn({ reportPath: vitest.reportPath, candidateSha, baseSha, method, execution: vitest.execution, repositoryRoot: root, blobHashFn });
    }
    const evidenceStartedAt = performance.now();
    env.CMM_COVERAGE_BASE_SHA = baseSha;
    const initialSummaryPath = path.join(root, "apps/web/coverage/coverage-summary.json");
    const initialLcovPath = path.join(root, "apps/web/coverage/lcov.info");
    const hasV8Reports = vitest.coverageGenerated === true
      && fs.existsSync(initialSummaryPath) && fs.existsSync(initialLcovPath);
    if (!hasV8Reports) {
      writeCoverageEvidenceFn({ repositoryRoot: root, scope: "web" });
      writeCoveragePublicationProofFn({ repositoryRoot: root, scope: "web" });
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
        if (iteration > 1) {
          const retry = await runVitestFn({ fullSuite: false, files: iterationFiles, candidateSha, coverageEnabled: true, argv });
          if (!captureVitestExecution(context, retry, { root, persist: persistDiagnosticFn })) return context;
          context.testManifest = createTestManifestFn({ reportPath: retry.reportPath, candidateSha, baseSha, method, execution: retry.execution, repositoryRoot: root, blobHashFn });
          const deficient = new Set(iterationFiles);
          for (let index = measurements.length - 1; index >= 0; index -= 1) {
            measurements[index].files = measurements[index].files.filter((entry) => !deficient.has(entry.path.replace(/^apps\/web\//, "")));
            if (measurements[index].files.length === 0) measurements.splice(index, 1);
          }
        }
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
          summaryPath: snapshotSummary, lcovPath: snapshotLcov,
          summarySha256: createHash("sha256").update(fs.readFileSync(snapshotSummary)).digest("hex"),
          lcovSha256: createHash("sha256").update(fs.readFileSync(snapshotLcov)).digest("hex"),
          configurationFingerprint: computeConfigurationFingerprintFn({ repositoryRoot: root, candidateRef: candidateSha, scope: "web" }),
          policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
          candidateSha, baseSha, files, testFiles: context.testManifest?.testFiles ?? [], testCount: context.testManifest?.testCount ?? 0,
        });
        for (const file of iterationFiles) retainedFiles.add(file);
        const composite = composeIncrementalCoverageReports({ repositoryRoot: root, measurements });
        composite.candidateSha = candidateSha;
        composite.baseSha = baseSha;
        composite.method = method;
        fs.writeFileSync(summaryPath, `${JSON.stringify(composite.summary, null, 2)}\n`, "utf8");
        fs.writeFileSync(lcovPath, composite.lcov, "utf8");
        const manifestPath = path.join(root, "apps/web/coverage/coverage-targeted-tests.json");
        const manifest = {
          schemaVersion: 1, method, candidateSha, baseSha, success: true,
          testCount: composite.testCount, testFileCount: composite.testFiles.length,
          testFiles: composite.testFiles,
          fileMeasurements: composite.files,
          measurements: composite.measurements,
        };
        fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
        context.testManifest = manifest;
        const proofStartedAt = performance.now();
        writeCoverageEvidenceFn({ repositoryRoot: root, scope: "web" });
        writeCoveragePublicationProofFn({ repositoryRoot: root, scope: "web" });
        const gateResult = runGate();
        const assessments = context.coverageResult?.candidateFileCoverage?.assessments ?? [];
        const deficient = assessments.filter((entry) => entry.status === "FAIL" || (entry.failures?.length ?? 0) > 0)
          .map((entry) => entry.file.replace(/^apps\/web\//, ""));
        if (iteration === 1) {
          for (const assessment of assessments) {
            if (["PASS", "PASS_WITH_TOLERANCE"].includes(assessment.status)) {
              initiallyCompliantFiles.add(assessment.file.replace(/^apps\/web\//, ""));
            }
          }
        }
        iterationDiagnostics.push({ iteration, files: [...iterationFiles], deficientFiles: deficient, durationSeconds: (performance.now() - iterationStartedAt) / 1000 });
        if (gateResult && deficient.length === 0) break;
        if (deficient.length === 0 || deficient.every((file) => iterationFiles.includes(file) && iteration > 1)) break;
        iterationFiles = deficient.filter((file) => context.files.includes(file));
        iteration += 1;
        if (iteration > context.files.length + 1) throw new Error("Incremental V8 iteration did not converge.");
        console.log(`COVERAGE_INCREMENTAL_ITERATION_SECONDS: ${(performance.now() - proofStartedAt) / 1000} files=${iterationFiles.length}`);
      }
      context.incrementalCoverage = {
        totalFiles: context.files.length,
        compliantFilesRetained: [...initiallyCompliantFiles].filter((file) => {
          const assessment = (context.coverageResult?.candidateFileCoverage?.assessments ?? []).find((entry) => entry.file.endsWith(file));
          return assessment && ["PASS", "PASS_WITH_TOLERANCE"].includes(assessment.status);
        }).sort(),
        toleratedFiles: (context.coverageResult?.candidateFileCoverage?.assessments ?? [])
          .filter((entry) => entry.status === "PASS_WITH_TOLERANCE" || (entry.toleratedMetrics?.length ?? 0) > 0)
          .map((entry) => entry.file).sort(),
        deficientFiles: (context.coverageResult?.candidateFileCoverage?.assessments ?? []).filter((entry) => entry.status === "FAIL").map((entry) => entry.file),
        newlyMeasuredFiles: [...retainedFiles].sort(),
        measurementsAvoided: Math.max(0, retainedFiles.size - iterationDiagnostics.slice(1).reduce((count, entry) => count + entry.files.length, 0)),
        iterations: iterationDiagnostics,
        durationSeconds: iterationDiagnostics.reduce((sum, entry) => sum + entry.durationSeconds, 0),
      };
    } finally {
      fs.rmSync(measurementDirectory, { recursive: true, force: true });
    }
  } catch (error) {
    const requirements = getCoveragePublicationRequirements({ changedFiles: exactChangedFiles, policy: coveragePolicy, diffStats: context.diffStats }).requirements;
    if (requirements.length === 0 && context.testExecution.status === "PASS") {
      context.failureCode = null;
      context.proofStatus = coveragePolicy.suspension?.active ? "SUSPENDED" : "EXEMPT_SMALL_DIFF";
      context.gateStatus = "PASS";
      context.error = error;
      console.warn(`TARGETED_WEB_COVERAGE: OBSERVE_ONLY ${error instanceof Error ? error.message : String(error)}`);
    } else {
      context.failureCode ??= context.testManifest === null ? "COVERAGE_PROOF_INVALID" : "COVERAGE_PROOF_WRITE_FAILED";
      context.proofStatus = "INVALID";
      context.gateStatus = context.coverageResult ? "FAIL" : "NOT_RUN";
      context.error = error;
      console.error(`TARGETED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (context.gateStatus !== "NOT_RUN" || context.proofStatus === "INVALID") {
    try { persistResult(); }
    catch (error) {
      console.error(`COVERAGE_DIAGNOSTICS_PERSIST_FAILED: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
  return context;
}

async function main() {
  prepareHeavyArtifactBudget({ root: repositoryRoot });
  const context = await runTargetedWebCoverage();
  if (context.measurementStatus === "OBSERVED") return;
  if (context.testExecution.status === "INTERRUPTED") process.exitCode = 130;
  else if (context.testExecution.status === "TIMEOUT") process.exitCode = 124;
  else
  if (!["PASS", "EXEMPT_SMALL_DIFF"].includes(context.gateStatus)) process.exitCode = 1;
  else console.log(`TARGETED_WEB_COVERAGE: PASS candidate=${context.candidateSha} files=${context.files.length} method=${context.method}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`TARGETED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
