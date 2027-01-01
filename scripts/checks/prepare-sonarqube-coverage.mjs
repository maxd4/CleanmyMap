#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import {
  REPORT_DEFINITIONS,
  createSonarProducerResult,
  hasValidResultStatus,
  knownScope,
  repositoryFile,
  reportDefinition,
  resultScopeFromFile,
  resultStatus,
  stageSonarCoverageReport,
  validateReport,
  validateSonarCoverageReports,
} from "./sonarqube-coverage-reports.mjs";
export { REPORT_DEFINITIONS, createSonarProducerResult, parseCobertura, stageSonarCoverageReport, validateSonarCoverageReports } from "./sonarqube-coverage-reports.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { fileURLToPath } from "node:url";

function resultAnnouncedPass(result) {
  return resultStatus(result, "producer") === "PASS" || resultStatus(result, "validator") === "PASS";
}

function readProducerResults(directory, { analyzedSha, runId }) {
  const results = new Map();
  const omissions = [];
  const invalidScopes = new Set();
  if (!directory || !fs.existsSync(directory)) return { results, omissions };

  const recordOmission = ({ fileName, scope, result, kind, reason }) => {
    const resolvedScope = knownScope(scope);
    const omission = {
      scope: resolvedScope ?? "unknown",
      file: fileName,
      kind,
      announcedPass: resultAnnouncedPass(result),
      reason,
      producerStatus: resultStatus(result, "producer"),
      validatorStatus: resultStatus(result, "validator"),
    };
    omissions.push(omission);
    if (resolvedScope) {
      invalidScopes.add(resolvedScope);
      results.delete(resolvedScope);
    }
  };

  for (const fileName of fs.readdirSync(directory).filter((candidate) => candidate.endsWith(".json")).sort((left, right) => left.localeCompare(right, "en"))) {
    const filePath = resolvePathWithinRoot(directory, fileName, { label: "Sonar producer result" });
    const fileScope = resultScopeFromFile(fileName);
    let result = null;
    try {
      result = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch {
      recordOmission({
        fileName,
        scope: fileScope,
        result,
        kind: "MALFORMED_RESULT",
        reason: `SonarQube producer result was omitted because it is not valid JSON: ${fileName}.`,
      });
      continue;
    }

    const scope = knownScope(result?.scope) ?? fileScope;
    if (
      !result ||
      typeof result !== "object" ||
      result.schemaVersion !== 1 ||
      !knownScope(result.scope) ||
      !result.producer ||
      !result.validator ||
      !hasValidResultStatus(result, "producer") ||
      !hasValidResultStatus(result, "validator")
    ) {
      recordOmission({
        fileName,
        scope,
        result,
        kind: "MALFORMED_RESULT",
        reason: `SonarQube producer result was omitted because its schema is invalid: ${fileName}.`,
      });
      continue;
    }
    if (result.analyzedSha !== analyzedSha || String(result.runId) !== String(runId)) {
      recordOmission({
        fileName,
        scope,
        result,
        kind: "INVALID_PROVENANCE",
        reason: `SonarQube producer result was omitted because it is not attached to the analyzed SHA/run: ${fileName}.`,
      });
      continue;
    }
    if (invalidScopes.has(result.scope) || results.has(result.scope)) {
      recordOmission({
        fileName,
        scope: result.scope,
        result,
        kind: "DUPLICATE_RESULT",
        reason: `SonarQube producer results were omitted because the scope has multiple result files: ${result.scope}.`,
      });
      continue;
    }
    results.set(result.scope, result);
  }
  return { results, omissions };
}

function effectiveSonarProperties({ root, importedScopes }) {
  const properties = fs.readFileSync(repositoryFile(root, "sonar-project.properties"), "utf8");
  const imported = new Set(importedScopes);
  const javascriptPaths = REPORT_DEFINITIONS
    .filter((definition) => definition.format !== "cobertura" && imported.has(definition.scope))
    .map((definition) => definition.lcovPath);
  const pythonPaths = REPORT_DEFINITIONS
    .filter((definition) => definition.format === "cobertura" && imported.has(definition.scope))
    .map((definition) => definition.coveragePath);
  return properties.split(/\r?\n/).flatMap((line) => {
    if (line.startsWith("sonar.javascript.lcov.reportPaths=")) return javascriptPaths.length > 0 ? [`sonar.javascript.lcov.reportPaths=${javascriptPaths.join(",")}`] : [];
    if (line.startsWith("sonar.python.coverage.reportPaths=")) return pythonPaths.length > 0 ? [`sonar.python.coverage.reportPaths=${pythonPaths.join(",")}`] : [];
    return [line];
  }).join("\n");
}

export function prepareSonarPartialCoverage({
  root = process.cwd(),
  producerResultsDir,
  analyzedSha,
  runId,
  allowPartialOnTestFailure = false,
  propertiesOut,
  manifestOut,
} = {}) {
  const producerResultSet = readProducerResults(producerResultsDir, { analyzedSha, runId });
  const omissionsByScope = new Map(producerResultSet.omissions.filter((omission) => omission.scope !== "unknown").map((omission) => [omission.scope, omission]));
  const reports = REPORT_DEFINITIONS.map((definition) => prepareScopeReport({
    definition,
    omission: omissionsByScope.get(definition.scope),
    producerResult: producerResultSet.results.get(definition.scope),
    root,
    allowPartialOnTestFailure,
  }));
  const importedScopes = reports.filter((report) => report.imported).map((report) => report.scope);
  const producerStatuses = reports.map((report) => report.producerStatus);
  const manifest = {
    schemaVersion: 1,
    analyzedSha,
    runId: String(runId),
    coverageMode: allowPartialOnTestFailure ? "BEST_EFFORT_PARTIAL" : "STRICT",
    reports,
    omittedResults: producerResultSet.omissions,
    statuses: {
      sonarCoverage: importedScopes.length === REPORT_DEFINITIONS.length ? "COMPLETE" : importedScopes.length > 0 ? "PARTIAL" : "UNAVAILABLE",
      sonarTests: producerStatuses.every((status) => status === "PASS") ? "PASS" : producerStatuses.some((status) => status === "FAIL") ? "FAIL" : "NOT_RUN",
      sonarIntegrity: reports.some((report) => report.integrityIssue) || producerResultSet.omissions.some((omission) => omission.scope === "unknown") ? "FAIL" : "PASS",
    },
  };
  fs.mkdirSync(path.dirname(propertiesOut), { recursive: true });
  fs.mkdirSync(path.dirname(manifestOut), { recursive: true });
  fs.writeFileSync(propertiesOut, effectiveSonarProperties({ root, importedScopes }));
  fs.writeFileSync(manifestOut, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function reportPath(definition) {
  return definition.format === "cobertura" ? definition.coveragePath : definition.lcovPath;
}

function omittedScopeReport(definition, omission) {
  return {
    scope: definition.scope,
    path: reportPath(definition),
    producerStatus: omission.producerStatus,
    validatorStatus: omission.validatorStatus,
    imported: false,
    integrityIssue: true,
    omission,
    reason: omission.reason,
  };
}

function missingScopeReport(definition) {
  const reason = "No producer result was published for this scope.";
  return {
    scope: definition.scope,
    path: reportPath(definition),
    producerStatus: "NOT_RUN",
    validatorStatus: "NOT_RUN",
    imported: false,
    integrityIssue: true,
    omission: { scope: definition.scope, file: null, kind: "MISSING_RESULT", announcedPass: false, reason },
    reason,
  };
}

function staleReportPath(definition, producerStartedAt, root) {
  const startedAtMs = typeof producerStartedAt === "number" ? producerStartedAt : Date.parse(String(producerStartedAt ?? ""));
  if (!Number.isFinite(startedAtMs)) return { invalidStartTime: true, path: null };
  const paths = definition.format === "cobertura" ? [definition.coveragePath] : [definition.lcovPath, definition.summaryPath];
  const stalePath = paths.find((relativePath) => {
    try { return fs.statSync(repositoryFile(root, relativePath)).mtimeMs <= startedAtMs; }
    catch { return true; }
  });
  return stalePath ? { invalidStartTime: false, path: stalePath } : null;
}

function rejectedBestEffortReport(definition, producerResult, stale) {
  const reason = stale.invalidStartTime
    ? "Best-effort coverage was omitted because the producer start time is missing or invalid."
    : `Best-effort coverage was omitted because the report predates the producer: ${stale.path}.`;
  return {
    scope: definition.scope,
    path: reportPath(definition),
    producerStatus: producerResult.producer.status,
    validatorStatus: producerResult.validator.status,
    imported: false,
    coverageMode: "BEST_EFFORT_PARTIAL",
    integrityIssue: true,
    omission: { scope: definition.scope, file: stale.path, kind: "STALE_ARTIFACT", announcedPass: false, reason },
    reason,
  };
}

function invalidScopeReport(definition, producerResult, bestEffortFailure, error) {
  const reason = error instanceof Error ? error.message : String(error);
  const announcedPass = producerResult.producer.status === "PASS" && producerResult.validator.status === "PASS";
  return {
    scope: definition.scope,
    path: reportPath(definition),
    producerStatus: producerResult.producer.status,
    validatorStatus: "FAIL",
    imported: false,
    integrityIssue: announcedPass || bestEffortFailure,
    omission: { scope: definition.scope, file: reportPath(definition), kind: "INVALID_ARTIFACT", announcedPass, reason },
    reason,
  };
}

function prepareScopeReport({ definition, omission, producerResult, root, allowPartialOnTestFailure }) {
  if (omission) return omittedScopeReport(definition, omission);
  if (!producerResult) return missingScopeReport(definition);
  const bestEffortFailure = allowPartialOnTestFailure
    && producerResult.producer.status === "FAIL"
    && producerResult.validator.status === "PASS";
  if (producerResult.producer.status !== "PASS" && !bestEffortFailure) {
    return {
      scope: definition.scope,
      producerStatus: producerResult.producer.status,
      validatorStatus: producerResult.validator.status,
      imported: false,
      integrityIssue: producerResult.producer.status === "FAIL" && producerResult.validator.status === "FAIL",
      reason: producerResult.reason,
    };
  }
  if (producerResult.validator.status !== "PASS") {
    return { scope: definition.scope, producerStatus: producerResult.producer.status, validatorStatus: producerResult.validator.status, imported: false, reason: producerResult.reason };
  }
  if (bestEffortFailure) {
    const stale = staleReportPath(definition, producerResult.producerStartedAt, root);
    if (stale) return rejectedBestEffortReport(definition, producerResult, stale);
  }
  try {
    const validated = validateReport({ definition, root, write: false });
    return {
      ...validated,
      producerStatus: producerResult.producer.status,
      validatorStatus: producerResult.validator.status,
      imported: true,
      coverageMode: bestEffortFailure ? "BEST_EFFORT_PARTIAL" : producerResult.coverageMode ?? "STRICT",
      reusedFromRunId: producerResult.reusedFromRunId ?? null,
      reason: null,
    };
  } catch (error) {
    return invalidScopeReport(definition, producerResult, bestEffortFailure, error);
  }
}

export function assertCompleteSonarCoverageManifest(manifest) {
  if (!manifest || manifest.schemaVersion !== 1) {
    throw new Error("Canonical SonarQube coverage manifest is missing or incompatible.");
  }
  if (!/^[0-9a-f]{40}$/i.test(String(manifest.analyzedSha ?? "")) || !String(manifest.runId ?? "")) {
    throw new Error("Canonical SonarQube coverage manifest has no candidate SHA/run provenance.");
  }
  if (manifest.statuses?.sonarCoverage !== "COMPLETE") {
    throw new Error(`Canonical SonarQube coverage requires COMPLETE coverage (received ${manifest.statuses?.sonarCoverage ?? "NOT_RUN"}).`);
  }
  if (manifest.statuses?.sonarTests !== "PASS") {
    throw new Error(`Canonical SonarQube coverage requires PASS tests (received ${manifest.statuses?.sonarTests ?? "NOT_RUN"}).`);
  }
  if (manifest.statuses?.sonarIntegrity !== "PASS") {
    throw new Error(`Canonical SonarQube coverage requires PASS integrity (received ${manifest.statuses?.sonarIntegrity ?? "NOT_RUN"}).`);
  }
  const definitionsByScope = new Map(REPORT_DEFINITIONS.map((definition) => [definition.scope, definition]));
  const reports = Array.isArray(manifest.reports) ? manifest.reports : [];
  if (reports.length !== REPORT_DEFINITIONS.length || new Set(reports.map((report) => report?.scope)).size !== REPORT_DEFINITIONS.length) {
    throw new Error("Canonical SonarQube coverage requires exactly one report per domain.");
  }
  for (const definition of REPORT_DEFINITIONS) {
    const report = reports.find((candidate) => candidate?.scope === definition.scope);
    const expectedPath = definition.format === "cobertura" ? definition.coveragePath : definition.lcovPath;
    if (
      !report
      || report.producerStatus !== "PASS"
      || report.validatorStatus !== "PASS"
      || report.imported !== true
      || report.path !== expectedPath
    ) {
      throw new Error(`Canonical SonarQube coverage report is not fully validated for ${definition.scope}.`);
    }
    if (!definitionsByScope.has(report.scope)) {
      throw new Error(`Canonical SonarQube coverage contains an unknown domain: ${report.scope}.`);
    }
  }
  return manifest;
}

export function prepareSonarFullCoverage(options = {}) {
  const manifest = prepareSonarPartialCoverage(options);
  return assertCompleteSonarCoverageManifest(manifest);
}

export function finalizeSonarAnalysis({ manifest = null, scannerOutcome, preparationOutcome } = {}) {
  const analysisStatus = preparationOutcome !== "success"
    ? "NOT_RUN"
    : scannerOutcome === "success" ? "COMPLETE" : scannerOutcome === "failure" ? "FAILED" : "NOT_RUN";
  const coverageStatus = manifest?.statuses?.sonarCoverage ?? "UNAVAILABLE";
  const testsStatus = manifest?.statuses?.sonarTests ?? "NOT_RUN";
  const integrityStatus = manifest?.statuses?.sonarIntegrity ?? "NOT_RUN";
  console.log(`SONAR_ANALYSIS_STATUS: ${analysisStatus}`);
  console.log(`SONAR_COVERAGE_STATUS: ${coverageStatus}`);
  console.log(`SONAR_COVERAGE_MODE: ${manifest?.coverageMode ?? "UNKNOWN"}`);
  console.log(`SONAR_TESTS_STATUS: ${testsStatus}`);
  console.log(`SONAR_INTEGRITY_STATUS: ${integrityStatus}`);
  console.log(`ANALYZED_SHA: ${manifest?.analyzedSha ?? "unknown"}`);
  for (const report of manifest?.reports ?? []) {
    const status = `SONAR_COVERAGE_${report.scope.toUpperCase()}: producer=${report.producerStatus} `
      + `validator=${report.validatorStatus} import=${report.imported ? "YES" : "NO"}`;
    console.log(`${status}${report.reason ? ` reason=${report.reason}` : ""}`);
  }
  const canonicalCoverageComplete = coverageStatus === "COMPLETE"
    && testsStatus === "PASS"
    && integrityStatus === "PASS";
  return analysisStatus === "COMPLETE" && canonicalCoverageComplete ? 0 : 1;
}

function cliArgs() {
  return Object.fromEntries(process.argv.slice(2).filter((argument) => argument.startsWith("--")).map((argument) => {
    const [key, ...value] = argument.slice(2).split("=");
    return [key, value.join("=") || true];
  }));
}

function runStrictMode(args) {
  const reports = validateSonarCoverageReports({ reports: args.scope ? [reportDefinition(args.scope)] : REPORT_DEFINITIONS });
  for (const report of reports) console.log(`SONAR_LCOV_${report.scope.toUpperCase()}: files=${report.files} normalized=${report.normalized ? "yes" : "no"}`);
}

function runStageMode(args) {
  const report = stageSonarCoverageReport({ scope: args.scope, outputRoot: args.outputRoot });
  console.log(`SONAR_COVERAGE_STAGED: ${report.scope}`);
}

function runWriteResultMode(args) {
  const result = createSonarProducerResult({
    scope: args.scope,
    analyzedSha: args.sha,
    runId: args.runId,
    producerOutcome: process.env.SONAR_PRODUCER_OUTCOME,
    validatorOutcome: process.env.SONAR_VALIDATOR_OUTCOME,
    producerStartedAt: process.env.SONAR_PRODUCER_STARTED_AT || null,
    coverageMode: process.env.SONAR_COVERAGE_MODE || "STRICT",
    reusedFromRunId: process.env.SONAR_REUSED_FROM_RUN_ID || null,
  });
  fs.mkdirSync(path.dirname(args.resultPath), { recursive: true });
  fs.writeFileSync(args.resultPath, `${JSON.stringify(result, null, 2)}\n`);
}

function runPrepareMode(args, mode) {
  const options = {
    producerResultsDir: args.producerResultsDir,
    analyzedSha: args.sha,
    runId: args.runId,
    allowPartialOnTestFailure: args.allowPartialOnTestFailure === "true",
    propertiesOut: args.propertiesOut,
    manifestOut: args.manifestOut,
  };
  const manifest = mode === "SONAR_FULL" ? prepareSonarFullCoverage(options) : prepareSonarPartialCoverage(options);
  console.log(`SONAR_COVERAGE_STATUS: ${manifest.statuses.sonarCoverage}`);
  console.log(`SONAR_COVERAGE_MODE: ${manifest.coverageMode}`);
  console.log(`SONAR_TESTS_STATUS: ${manifest.statuses.sonarTests}`);
  console.log(`SONAR_INTEGRITY_STATUS: ${manifest.statuses.sonarIntegrity}`);
  for (const report of manifest.reports) {
    const status = `SONAR_COVERAGE_${report.scope.toUpperCase()}: producer=${report.producerStatus} `
      + `validator=${report.validatorStatus} import=${report.imported ? "YES" : "NO"}`;
    console.log(`${status}${report.reason ? ` reason=${report.reason}` : ""}`);
  }
}

function runFinalizeMode(args) {
  const manifest = fs.existsSync(args.manifestPath) ? JSON.parse(fs.readFileSync(args.manifestPath, "utf8")) : null;
  process.exitCode = finalizeSonarAnalysis({ manifest, scannerOutcome: process.env.SONAR_SCANNER_OUTCOME, preparationOutcome: process.env.SONAR_PREPARATION_OUTCOME });
}

function executeMode(args) {
  const mode = args.mode ?? "STRICT";
  const handlers = {
    STRICT: runStrictMode,
    STAGE: runStageMode,
    WRITE_RESULT: runWriteResultMode,
    SONAR_PARTIAL: (options) => runPrepareMode(options, mode),
    SONAR_FULL: (options) => runPrepareMode(options, mode),
    FINALIZE: runFinalizeMode,
  };
  const handler = handlers[mode];
  if (!handler) throw new Error(`Unknown SonarQube coverage command mode: ${mode}`);
  handler(args);
}

function main() {
  try { executeMode(cliArgs()); }
  catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
if (process.argv[1] && currentFile === path.resolve(process.argv[1])) main();
