#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { validateCoverageEvidence, writeCoverageEvidence } from "../checks/coverage-evidence.mjs";
import { buildCoverageInsightsReport } from "../checks/check-coverage-insights.mjs";
import { runCoverageCheck } from "../checks/check-coverage.mjs";
import { REPORT_DEFINITIONS, validateSonarCoverageReports } from "../checks/prepare-sonarqube-coverage.mjs";
import { runCoveragePublicationGate, writeCoveragePublicationProof, getCandidateDiffFiles } from "./coverage-publication.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { buildVitestArguments } from "./targeted-web-coverage-command.mjs";
import { isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { buildCoverageDiagnostics, writeCoverageDiagnostics } from "./coverage-diagnostics.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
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

function runVitest({ fullSuite, files }) {
  const webRoot = path.join(repositoryRoot, "apps/web");
  const reportPath = path.join(webRoot, "coverage/coverage-related-results.json");
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  const coveragePaths = [
    reportPath,
    path.join(webRoot, "coverage/coverage-summary.json"),
    path.join(webRoot, "coverage/lcov.info"),
  ];
  const priorReportStats = new Map(coveragePaths.map((filePath) => {
    try {
      const stat = fs.statSync(filePath);
      return [filePath, { mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, size: stat.size }];
    } catch { return [filePath, null]; }
  }));
  fs.rmSync(reportPath, { force: true });
  const startedAt = Date.now();
  const args = buildVitestArguments({ fullSuite, files });
  const vitestCli = path.join(repositoryRoot, "node_modules/vitest/vitest.mjs");
  const result = spawnSync(process.execPath, [vitestCli, ...args.slice(1)], {
    cwd: webRoot,
    encoding: "utf8",
    stdio: "inherit",
    shell: false,
    env: { ...process.env, CI: "true" },
  });
  return {
    reportPath,
    startedAt,
    exitCode: result.status ?? 1,
    launchFailed: Boolean(result.error),
    args,
    priorReportStats,
  };
}

export function createTestManifest({ reportPath, candidateSha, baseSha, method, repositoryRoot: root = repositoryRoot, blobHashFn = blobHash }) {
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  if (report.success !== true || !Number.isInteger(report.numTotalTests) || report.numTotalTests < 1
    || !Array.isArray(report.testResults) || report.testResults.length === 0) {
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
  };
  const manifestPath = path.join(root, "apps/web/coverage/coverage-targeted-tests.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  fs.rmSync(reportPath, { force: true });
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
  });
  return writeCoverageDiagnostics({
    repositoryRoot: root,
    publicationRoot: process.env.CMM_COVERAGE_PUBLICATION_ROOT
      ? path.resolve(process.env.CMM_COVERAGE_PUBLICATION_ROOT)
      : path.join(root, "artifacts/coverage-publication"),
    candidateSha: context.candidateSha,
    diagnostic,
  });
}

function captureVitestExecution(context, vitest, { root = repositoryRoot, persist = persistDiagnostic } = {}) {
  context.testReport = isFreshReport(vitest.reportPath, vitest) ? readJsonIfPresent(vitest.reportPath) : null;
  context.testExecution = {
    status: vitest.launchFailed ? "RUNNER_FAILURE"
      : context.testReport?.numFailedTests > 0 ? "FAIL"
        : vitest.exitCode === 0 ? "PASS" : "RUNNER_FAILURE",
    exitCode: vitest.exitCode,
  };
  if (context.testExecution.status === "PASS") return true;

  context.failureCode = vitest.launchFailed ? "VITEST_LAUNCH_FAILED"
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

export function runTargetedWebCoverage({
  root = repositoryRoot,
  argv = process.argv,
  env = process.env,
  dependencies = {},
} = {}) {
  const runVitestFn = dependencies.runVitest ?? runVitest;
  const createTestManifestFn = dependencies.createTestManifest ?? createTestManifest;
  const writeCoverageEvidenceFn = dependencies.writeCoverageEvidence ?? writeCoverageEvidence;
  const writeCoveragePublicationProofFn = dependencies.writeCoveragePublicationProof ?? writeCoveragePublicationProof;
  const runCoveragePublicationGateFn = dependencies.runCoveragePublicationGate ?? runCoveragePublicationGate;
  const persistDiagnosticFn = dependencies.persistDiagnostic ?? persistDiagnostic;
  const readCoverageInsightsFn = dependencies.readCoverageInsights ?? readCoverageInsights;
  const resolveRuntimeFilesFn = dependencies.resolveRuntimeFiles ?? resolveRuntimeFiles;
  const gitTextFn = dependencies.gitText ?? gitText;
  const baseRef = argv.find((argument) => argument.startsWith("--base-ref="))?.slice("--base-ref=".length)
    ?? env.CMM_COVERAGE_BASE_SHA;
  if (!baseRef || !/^[0-9a-f]{40}$/i.test(baseRef)) throw new Error("Targeted Web coverage requires --base-ref=<full SHA>.");
  const baseSha = gitTextFn(["rev-parse", "--verify", `${baseRef}^{commit}`]);
  const candidateSha = gitTextFn(["rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40}$/i.test(candidateSha)) throw new Error("Targeted Web coverage requires an exact committed candidate.");
  const fullSuite = argv.includes("--full-suite");
  const files = resolveRuntimeFilesFn({ baseSha, candidateSha });
  if (files.length === 0 && !fullSuite) throw new Error("Targeted Web coverage was requested without an instrumentable candidate runtime file.");
  const method = fullSuite ? "vitest-full" : "vitest-related";
  const context = {
    repositoryRoot: root, candidateSha, baseSha, files, method,
    reportRoot: path.join(env.CMM_COVERAGE_PUBLICATION_ROOT ? path.resolve(env.CMM_COVERAGE_PUBLICATION_ROOT) : path.join(root, "artifacts/coverage-publication"), candidateSha, "web"),
    testExecution: { status: "NOT_RUN" }, testReport: null, testManifest: null, coverageResult: null,
    insightScope: null, proofStatus: "NOT_CREATED", gateStatus: "NOT_RUN", failureCode: null,
  };
  try {
    const vitest = runVitestFn({ fullSuite, files });
    if (!captureVitestExecution(context, vitest, { root, persist: persistDiagnosticFn })) return context;
    context.testManifest = createTestManifestFn({ reportPath: vitest.reportPath, candidateSha, baseSha, method, repositoryRoot: root });
    env.CMM_COVERAGE_BASE_SHA = baseSha;
    writeCoverageEvidenceFn({ repositoryRoot: root, scope: "web" });
    writeCoveragePublicationProofFn({ repositoryRoot: root, scope: "web" });
    context.gateStatus = "RUNNING";
    try {
      runCoveragePublicationGateFn({
        repositoryRoot: root, candidateSha, baseRef: baseSha, currentRef: candidateSha,
        onCoverageResult: ({ result }) => { context.coverageResult = result; },
        coverageCheck: (options) => runCoverageCheck(options),
      });
      context.proofStatus = "VALID";
      context.gateStatus = "PASS";
    } catch (error) {
      context.gateStatus = "FAIL";
      context.proofStatus = context.coverageResult ? "VALID" : "INVALID";
      context.failureCode = context.coverageResult ? "COVERAGE_GATE_FAILED" : "COVERAGE_PROOF_INVALID";
      context.error = error;
    }
  } catch (error) {
    context.failureCode ??= context.testManifest === null ? "COVERAGE_PROOF_INVALID" : "COVERAGE_PROOF_WRITE_FAILED";
    context.proofStatus = "INVALID";
    context.gateStatus = context.coverageResult ? "FAIL" : "NOT_RUN";
    context.error = error;
    console.error(`TARGETED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
  }
  if (context.gateStatus !== "NOT_RUN" || context.proofStatus === "INVALID") {
    const reportRoot = context.gateStatus === "PASS" ? context.reportRoot : root;
    try { context.insightScope = readCoverageInsightsFn(reportRoot, candidateSha, root); } catch { /* Preserve the primary failure and persist what remains available. */ }
    try {
      const diagnosticPath = persistDiagnosticFn(context);
      if (diagnosticPath) console.log(`COVERAGE_DIAGNOSTICS_WRITTEN: ${diagnosticPath}`);
    } catch (error) {
      console.error(`COVERAGE_DIAGNOSTICS_PERSIST_FAILED: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
  return context;
}

function main() {
  const context = runTargetedWebCoverage();
  if (context.gateStatus !== "PASS") process.exitCode = 1;
  else console.log(`TARGETED_WEB_COVERAGE: PASS candidate=${context.candidateSha} files=${context.files.length} method=${context.method}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) {
    console.error(`TARGETED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
