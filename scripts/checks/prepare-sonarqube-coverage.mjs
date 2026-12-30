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
  propertiesOut,
  manifestOut,
} = {}) {
  const producerResultSet = readProducerResults(producerResultsDir, { analyzedSha, runId });
  const producerResults = producerResultSet.results;
  const omissionsByScope = new Map(producerResultSet.omissions.filter((omission) => omission.scope !== "unknown").map((omission) => [omission.scope, omission]));
  const reports = REPORT_DEFINITIONS.map((definition) => {
    const omission = omissionsByScope.get(definition.scope);
    if (omission) {
      return {
        scope: definition.scope,
        path: definition.format === "cobertura" ? definition.coveragePath : definition.lcovPath,
        producerStatus: omission.producerStatus,
        validatorStatus: omission.validatorStatus,
        imported: false,
        integrityIssue: true,
        omission,
        reason: omission.reason,
      };
    }
    const producerResult = producerResults.get(definition.scope);
    if (!producerResult) {
      return {
        scope: definition.scope,
        path: definition.format === "cobertura" ? definition.coveragePath : definition.lcovPath,
        producerStatus: "NOT_RUN",
        validatorStatus: "NOT_RUN",
        imported: false,
        integrityIssue: true,
        omission: { scope: definition.scope, file: null, kind: "MISSING_RESULT", announcedPass: false, reason: "No producer result was published for this scope." },
        reason: "No producer result was published for this scope.",
      };
    }
    if (producerResult.producer.status !== "PASS") {
      return { scope: definition.scope, producerStatus: producerResult.producer.status, validatorStatus: producerResult.validator.status, imported: false, reason: producerResult.reason };
    }
    if (producerResult.validator.status !== "PASS") {
      return { scope: definition.scope, producerStatus: producerResult.producer.status, validatorStatus: producerResult.validator.status, imported: false, reason: producerResult.reason };
    }
    try {
      const validated = validateReport({ definition, root, write: false });
      return { ...validated, producerStatus: "PASS", validatorStatus: "PASS", imported: true, reason: null };
    } catch (error) {
      return {
        scope: definition.scope,
        path: definition.format === "cobertura" ? definition.coveragePath : definition.lcovPath,
        producerStatus: producerResult.producer.status,
        validatorStatus: "FAIL",
        imported: false,
        integrityIssue: producerResult.producer.status === "PASS" && producerResult.validator.status === "PASS",
        omission: {
          scope: definition.scope,
          file: definition.format === "cobertura" ? definition.coveragePath : definition.lcovPath,
          kind: "INVALID_ARTIFACT",
          announcedPass: producerResult.producer.status === "PASS" && producerResult.validator.status === "PASS",
          reason: error instanceof Error ? error.message : String(error),
        },
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  });
  const importedScopes = reports.filter((report) => report.imported).map((report) => report.scope);
  const producerStatuses = reports.map((report) => report.producerStatus);
  const manifest = {
    schemaVersion: 1,
    analyzedSha,
    runId: String(runId),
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

function main() {
  const args = cliArgs();
  const mode = args.mode ?? "STRICT";
  try {
    if (mode === "STRICT") {
      const reports = validateSonarCoverageReports({ reports: args.scope ? [reportDefinition(args.scope)] : REPORT_DEFINITIONS });
      for (const report of reports) console.log(`SONAR_LCOV_${report.scope.toUpperCase()}: files=${report.files} normalized=${report.normalized ? "yes" : "no"}`);
      return;
    }
    if (mode === "STAGE") {
      const report = stageSonarCoverageReport({ scope: args.scope, outputRoot: args.outputRoot });
      console.log(`SONAR_COVERAGE_STAGED: ${report.scope}`);
      return;
    }
    if (mode === "WRITE_RESULT") {
      const result = createSonarProducerResult({
        scope: args.scope,
        analyzedSha: args.sha,
        runId: args.runId,
        producerOutcome: process.env.SONAR_PRODUCER_OUTCOME,
        validatorOutcome: process.env.SONAR_VALIDATOR_OUTCOME,
      });
      fs.mkdirSync(path.dirname(args.resultPath), { recursive: true });
      fs.writeFileSync(args.resultPath, `${JSON.stringify(result, null, 2)}\n`);
      return;
    }
    if (mode === "SONAR_PARTIAL" || mode === "SONAR_FULL") {
      const prepare = mode === "SONAR_FULL" ? prepareSonarFullCoverage : prepareSonarPartialCoverage;
      const manifest = prepare({
        producerResultsDir: args.producerResultsDir,
        analyzedSha: args.sha,
        runId: args.runId,
        propertiesOut: args.propertiesOut,
        manifestOut: args.manifestOut,
      });
      console.log(`SONAR_COVERAGE_STATUS: ${manifest.statuses.sonarCoverage}`);
      console.log(`SONAR_TESTS_STATUS: ${manifest.statuses.sonarTests}`);
      console.log(`SONAR_INTEGRITY_STATUS: ${manifest.statuses.sonarIntegrity}`);
      for (const report of manifest.reports) {
        const status = `SONAR_COVERAGE_${report.scope.toUpperCase()}: producer=${report.producerStatus} `
          + `validator=${report.validatorStatus} import=${report.imported ? "YES" : "NO"}`;
        console.log(`${status}${report.reason ? ` reason=${report.reason}` : ""}`);
      }
      return;
    }
    if (mode === "FINALIZE") {
      const manifest = fs.existsSync(args.manifestPath) ? JSON.parse(fs.readFileSync(args.manifestPath, "utf8")) : null;
      process.exitCode = finalizeSonarAnalysis({ manifest, scannerOutcome: process.env.SONAR_SCANNER_OUTCOME, preparationOutcome: process.env.SONAR_PREPARATION_OUTCOME });
      return;
    }
    throw new Error(`Unknown SonarQube coverage command mode: ${mode}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
if (process.argv[1] && currentFile === path.resolve(process.argv[1])) main();
