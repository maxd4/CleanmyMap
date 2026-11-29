#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { writeCoverageEvidence } from "../checks/coverage-evidence.mjs";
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

function createTestManifest({ reportPath, candidateSha, baseSha, method }) {
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  if (report.success !== true || !Number.isInteger(report.numTotalTests) || report.numTotalTests < 1
    || !Array.isArray(report.testResults) || report.testResults.length === 0) {
    throw new Error("Vitest did not return a successful, non-empty behavioral test report.");
  }
  const testFiles = report.testResults.map((result) => {
    const absolute = path.resolve(result.name);
    const relative = path.relative(repositoryRoot, absolute).replaceAll("\\", "/");
    if (!/^apps\/web\/src\/.*\.test\.tsx?$/i.test(relative) || result.status !== "passed") {
      throw new Error(`Vitest result is outside the accepted Web test scope or failed: ${relative}.`);
    }
    return { path: relative, sha256: blobHash(candidateSha, relative) };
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
  const manifestPath = path.join(repositoryRoot, "apps/web/coverage/coverage-targeted-tests.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  fs.rmSync(reportPath, { force: true });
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

function targetedPublicationRoot() {
  return process.env.CMM_COVERAGE_PUBLICATION_ROOT
    ? path.resolve(process.env.CMM_COVERAGE_PUBLICATION_ROOT)
    : path.join(repositoryRoot, "artifacts/coverage-publication");
}

function targetedReportRoot(candidateSha) {
  return path.join(targetedPublicationRoot(), candidateSha, "web");
}

function readCoverageInsights(reportRoot, candidateSha) {
  const reports = REPORT_DEFINITIONS.filter((definition) => definition.scope === "web");
  const report = buildCoverageInsightsReport({
    root: reportRoot,
    auditedSha: candidateSha,
    reports,
    scope: "web",
    includeUncoveredElements: true,
    validateEvidence: () => ({ gitHead: candidateSha }),
    validateSonar: ({ root, reports: selected }) => validateSonarCoverageReports({
      root,
      reports: selected,
      write: false,
      mode: "SONAR_PARTIAL",
      sourceRootDirectory: repositoryRoot,
    }),
  });
  return report.scopes[0] ?? null;
}

function persistDiagnostic(context) {
  if (!context.candidateSha || !context.baseSha) return null;
  const diagnostic = buildCoverageDiagnostics({
    repositoryRoot,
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
    repositoryRoot,
    publicationRoot: targetedPublicationRoot(),
    candidateSha: context.candidateSha,
    diagnostic,
  });
}

function captureVitestExecution(context, vitest) {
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
  const summaryPath = path.join(repositoryRoot, "apps/web/coverage/coverage-summary.json");
  const lcovPath = path.join(repositoryRoot, "apps/web/coverage/lcov.info");
  if (isFreshReport(summaryPath, vitest) && isFreshReport(lcovPath, vitest)) {
    context.insightScope = readCoverageInsights(repositoryRoot, context.candidateSha);
    context.reportRoot = path.join(repositoryRoot, "artifacts/coverage-publication", context.candidateSha, "web");
  }
  const diagnosticPath = persistDiagnostic(context);
  if (diagnosticPath) console.log(`COVERAGE_DIAGNOSTICS_WRITTEN: ${diagnosticPath}`);
  console.error(`TARGETED_WEB_COVERAGE: FAIL candidate=${context.candidateSha} code=${context.failureCode}`);
  process.exitCode = 1;
  return false;
}

function runPublicationGate(context) {
  context.proofStatus = "CREATED";
  context.gateStatus = "RUNNING";
  try {
    runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: context.candidateSha,
      baseRef: context.baseSha,
      currentRef: context.candidateSha,
      onCoverageResult: ({ result }) => { context.coverageResult = result; },
      coverageCheck: (options) => runCoverageCheck(options),
    });
    context.proofStatus = "VALID";
    context.gateStatus = "PASS";
  } catch {
    context.gateStatus = "FAIL";
    context.proofStatus = context.coverageResult ? "VALID" : "INVALID";
    context.failureCode = context.coverageResult ? "COVERAGE_GATE_FAILED" : "COVERAGE_PROOF_INVALID";
    console.error(`TARGETED_WEB_COVERAGE_GATE: FAIL code=${context.failureCode}`);
  }
  context.insightScope = readCoverageInsights(context.reportRoot, context.candidateSha);
  const diagnosticPath = persistDiagnostic(context);
  console.log(`COVERAGE_DIAGNOSTICS_WRITTEN: ${diagnosticPath}`);
}

function main() {
  const baseRef = process.argv.find((argument) => argument.startsWith("--base-ref="))?.slice("--base-ref=".length)
    ?? process.env.CMM_COVERAGE_BASE_SHA;
  if (!baseRef || !/^[0-9a-f]{40}$/i.test(baseRef)) throw new Error("Targeted Web coverage requires --base-ref=<full SHA>.");
  const baseSha = gitText(["rev-parse", "--verify", `${baseRef}^{commit}`]);
  const candidateSha = gitText(["rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40}$/i.test(candidateSha)) throw new Error("Targeted Web coverage requires an exact committed candidate.");
  const fullSuite = process.argv.includes("--full-suite");
  const files = resolveRuntimeFiles({ baseSha, candidateSha });
  if (files.length === 0 && !fullSuite) throw new Error("Targeted Web coverage was requested without an instrumentable candidate runtime file.");
  const method = fullSuite ? "vitest-full" : "vitest-related";
  const context = {
    candidateSha, baseSha, files, method,
    reportRoot: targetedReportRoot(candidateSha),
    testExecution: { status: "NOT_RUN" },
    testReport: null,
    testManifest: null,
    coverageResult: null,
    insightScope: null,
    proofStatus: "NOT_CREATED",
    gateStatus: "NOT_RUN",
    failureCode: null,
  };
  const vitest = runVitest({ fullSuite, files });
  if (!captureVitestExecution(context, vitest)) return;

  context.testManifest = createTestManifest({ reportPath: vitest.reportPath, candidateSha, baseSha, method });
  process.env.CMM_COVERAGE_BASE_SHA = baseSha;
  writeCoverageEvidence({ repositoryRoot, scope: "web" });
  writeCoveragePublicationProof({ repositoryRoot, scope: "web" });
  runPublicationGate(context);
  if (context.gateStatus !== "PASS") {
    process.exitCode = 1;
    return;
  }
  console.log(`TARGETED_WEB_COVERAGE: PASS candidate=${candidateSha} files=${files.length} method=${method}`);
}

try {
  main();
} catch (error) {
  console.error(`TARGETED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
