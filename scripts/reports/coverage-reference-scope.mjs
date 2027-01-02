import fs from "node:fs";
import { assertSafeDirectoryRoot } from "../ci/safe-paths.mjs";
import { buildCoverageInsightsReport } from "../checks/check-coverage-insights.mjs";
import { validateSonarCoverageReports } from "../checks/prepare-sonarqube-coverage.mjs";
import { aggregateFiles, fileRow } from "./coverage-reference-projection.mjs";

const CI_SOURCE_PREFIX = "/home/runner/work/CleanmyMap/CleanmyMap/";

function normalizeCiReport(value) {
  if (typeof value !== "string") return value;
  return value.replaceAll(CI_SOURCE_PREFIX, "");
}

function reportFsApi(summaryFile, lcovFile, coverageFinalFile = null) {
  return {
    existsSync(file) {
      const normalized = String(file).replaceAll("\\", "/");
      if (normalized.endsWith("coverage-final.json")) return Boolean(coverageFinalFile && fs.existsSync(coverageFinalFile));
      return fs.existsSync(file);
    },
    readFileSync(file, encoding) {
      const normalized = String(file).replaceAll("\\", "/");
      if (summaryFile && normalized.endsWith("coverage-summary.json")) {
        const summary = JSON.parse(fs.readFileSync(summaryFile, "utf8"));
        const transformed = Object.fromEntries(Object.entries(summary).map(([key, value]) => [
          key === "total" ? key : normalizeCiReport(key),
          value,
        ]));
        return encoding === "utf8" ? JSON.stringify(transformed) : Buffer.from(JSON.stringify(transformed));
      }
      if (lcovFile && normalized.endsWith("lcov.info")) {
        let content = fs.readFileSync(lcovFile, "utf8");
        content = content.replaceAll(CI_SOURCE_PREFIX, "");
        return encoding === "utf8" ? content : Buffer.from(content);
      }
      if (coverageFinalFile && normalized.endsWith("coverage-final.json")) {
        const content = fs.readFileSync(coverageFinalFile, "utf8");
        return encoding === "utf8" ? content : Buffer.from(content);
      }
      return fs.readFileSync(file, encoding);
    },
  };
}

function coverageMeasurement(scope, provenance, reportedMethod = null, observedFileCount = null) {
  if (scope !== "web") {
    return { kind: "GLOBAL", method: "scope-wide report", publicationProofKind: "NOT_APPLICABLE", instrumentedFileCount: observedFileCount };
  }
  const targeted = provenance.proof?.targetedScope;
  const method = targeted?.method ?? reportedMethod;
  const provenInstrumentedFiles = targeted?.instrumentedFiles;
  return {
    kind: method === "vitest-full" ? "GLOBAL" : method === "vitest-related" ? "TARGETED" : "UNKNOWN",
    method,
    publicationProofKind: targeted ? "TARGETED" : "UNVERIFIED",
    instrumentedFileCount: Array.isArray(provenInstrumentedFiles) && provenInstrumentedFiles.length > 0
      ? provenInstrumentedFiles.length
      : observedFileCount,
  };
}

export function buildScope({
  scope,
  root,
  repositoryRoot,
  summaryFile,
  lcovFile,
  coverageFinalFile = null,
  definition,
  auditedSha,
  proofState,
  publicationRoot = null,
  attest = false,
  measurementMethod = null,
  validateAttestedProvenance,
  sanitizeMessage,
}) {
  assertSafeDirectoryRoot(root, { label: `${scope} coverage root` });
  if (!fs.existsSync(lcovFile) || (definition.format !== "cobertura" && !fs.existsSync(summaryFile))) {
    throw new Error(`${scope} coverage input is missing; refusing to emit a partial reference.`);
  }
  const provenance = attest
    ? validateAttestedProvenance({ repositoryRoot, reportRoot: root, publicationRoot, auditedSha, scope, definition })
    : {
      state: proofState,
      proof: null,
      proofRoot: null,
      evidence: null,
      consumedReportHashes: {},
      diagnostics: [{ code: "PRESENT_NOT_ATTESTED", message: `${scope} report is present but no exact candidate publication proof is claimed.` }],
      error: null,
    };
  const validationFsApi = reportFsApi(summaryFile, lcovFile, coverageFinalFile);
  const report = buildCoverageInsightsReport({
    root,
    auditedSha,
    reports: [definition],
    fsApi: validationFsApi,
    validateEvidence: () => {
      if (scope !== "web" || provenance.state === "CI_EXACT_SHA") return provenance.evidence ?? {};
      throw new Error(provenance.error ?? "Web coverage evidence is not attested.");
    },
    validatePublicationProof: () => {
      if (provenance.state === "CI_EXACT_SHA") return provenance.proof ?? {};
      throw new Error(provenance.error ?? `${scope} coverage is not attested.`);
    },
    validateSonar: ({ root: validationRoot, reports }) => validateSonarCoverageReports({
      root: validationRoot,
      reports,
      write: false,
      mode: "SONAR_PARTIAL",
      fsApi: validationFsApi,
      sourceFsApi: fs,
      sourceRootDirectory: repositoryRoot,
    }),
  });
  const source = report.scopes[0];
  const { finalState, finalProvenance, files, observed } = buildScopeObservation({
    report,
    scope,
    root,
    auditedSha,
    definition,
    validationFsApi,
    provenance,
  });
  const measurement = coverageMeasurement(scope, provenance, measurementMethod, observed.files.length);
  const cleanDiagnostics = [...source.diagnostics, ...finalProvenance.diagnostics]
    .map((diagnostic) => ({ ...diagnostic, message: sanitizeMessage(diagnostic.message, [repositoryRoot, root, publicationRoot]) }));
  return {
    scope,
    measurement,
    state: finalState,
    proofState: finalState,
    metrics: aggregateFiles(files),
    files,
    observed,
    diagnostics: cleanDiagnostics,
    provenance: { ...finalProvenance, diagnostics: finalProvenance.diagnostics
      .map((diagnostic) => ({ ...diagnostic, message: sanitizeMessage(diagnostic.message, [repositoryRoot, root, publicationRoot]) })) },
  };
}

function buildScopeObservation({ report, scope, root, auditedSha, definition, validationFsApi, provenance }) {
  const source = report.scopes[0];
  const reportValidationFailed = source.diagnostics.some((diagnostic) => [
    "COVERAGE_VALIDATION_FAILED",
    "COVERAGE_MEASUREMENT_FAILED",
    "COVERAGE_EVIDENCE_UNAVAILABLE",
  ].includes(diagnostic.code));
  const finalState = reportValidationFailed ? "EVIDENCE_UNVERIFIED" : provenance.state;
  const finalProvenance = finalState === provenance.state
    ? provenance
    : {
      ...provenance,
      state: finalState,
      diagnostics: [...provenance.diagnostics, { code: "COVERAGE_REPORT_UNVERIFIED", message: "Coverage report validation failed; metrics are not attested." }],
    };
  const files = source.files.map((file) => ({ ...fileRow(file, scope), proofState: finalState }));
  let observed;
  if (reportValidationFailed) {
    observed = { status: "MEASUREMENT_FAILED", metrics: aggregateFiles(files), files: [] };
  } else if (finalState === "CI_EXACT_SHA") {
    observed = { status: "CI_ATTESTED", metrics: aggregateFiles(files), files };
  } else {
    const observedReport = buildCoverageInsightsReport({
      root,
      auditedSha,
      reports: [definition],
      fsApi: validationFsApi,
      validateEvidence: () => ({ gitHead: auditedSha }),
      validatePublicationProof: () => ({ candidateSha: auditedSha }),
      validateSonar: () => [{ status: "VALID" }],
    });
    const observedFiles = (observedReport.scopes[0]?.files ?? []).map((file) => ({ ...fileRow(file, scope), proofState: finalState }));
    observed = { status: "OBSERVED_NOT_ATTESTED", metrics: aggregateFiles(observedFiles), files: observedFiles };
  }
  return {
    finalState,
    finalProvenance,
    files,
    observed,
  };
}

export function blockedScope({ scope, reason, excludedReports = [] }) {
  const metrics = aggregateFiles([]);
  const diagnostics = [{ code: "MEASUREMENT_NOT_AVAILABLE", message: reason }];
  return {
    scope,
    measurement: { kind: "NOT_RUN", method: "not-run", publicationProofKind: "NOT_AVAILABLE", instrumentedFileCount: null },
    state: "BLOCKED",
    proofState: "NOT_AVAILABLE",
    metrics,
    files: [],
    observed: { status: "BLOCKED", metrics, files: [] },
    diagnostics,
    provenance: {
      scope,
      file: null,
      data: null,
      reportHashes: {},
      campaignOrigin: "NOT_RUN",
      evidenceSha: null,
      hashDivergences: [],
      validation: { state: "BLOCKED", diagnostics, consumedReportHashes: {} },
      excludedReports,
    },
  };
}
