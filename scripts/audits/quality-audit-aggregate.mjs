import path from "node:path";
import { performance } from "node:perf_hooks";
import { attentionRequired, transverseDuplicationAttentionRequired, validateScopedDuplicationApplication, scopedDuplicationApplicationStatus, statusForAudit } from "./quality-audit-result-policy.mjs";
import { serialize } from "./quality-audit-serialization.mjs";
import { isCompleteQualityMeasurement, qualityMeasurementStatus } from "./quality-audit-catalog.mjs";
import { auditMetadata } from "./audit-contract.mjs";
import { createAuditPaths, retainQualityAuditArtifacts, writeAuditArtifactFiles } from "./quality-audit-storage.mjs";
import { writeSerializedJsonInChunks } from "./json-stream.mjs";
import { qualitySummaryFindingLines } from "./quality-export-projection.mjs";
import { scopeCoverageSummary } from "./quality-scope-summary.mjs";
import { buildDocumentationNotMeasured } from "./documentation-maintainability.mjs";
import { buildUiDensityNotMeasured } from "./ui-density.mjs";
import { createCorrelationSignalsFromAuditResults, createRadarRows } from "../reports/generate-modularity-radar.mjs";
import { buildArchitectureCouplingProjection, generateQualityFileIndex } from "../reports/quality-file-index.mjs";
import { qualifyNativeQualityResult } from "./quality-audit-producers.mjs";

const ATTENTION_EXPLANATIONS = Object.freeze({
  "dead-code": "Generated dead-code gate projection. A false attention flag means no new or stale review is pending; historical actionable and justified items remain baselined.",
  duplication: "This summary is a generated projection of the duplication gate. "
    + "`attentionRequired: false` means that no failing duplication scope, new clone delta, or stale justification was observed; justified historical clones remain in the baseline.",
  "top-heavy": "This summary is a generated projection of the top-heavy gate. "
    + "`attentionRequired: false` means that no new top-heavy delta or unqualified REVIEW requiring a new analysis was observed; it does not mean that historical large-file debt is absent.",
  complexity: "This summary is a generated projection of the complexity and function-length gate. "
    + "`attentionRequired: false` means that no complexity/length violation, regression, or stale baseline entry was observed; historical baseline entries remain tracked.",
  cycles: "This summary is a generated projection of the import-cycle gate. "
    + "`attentionRequired: false` means that no new runtime cycle, incomplete graph, or stale baseline entry was observed on a complete graph; type-only and test cycles remain informative.",
  maintainability: "This summary is a generated projection of the raw auxiliary result. "
    + "`attentionRequired: false` means that no measurement failure, selected local finding, or cognitive function above the informative target was observed; it does not define or waive a historical ratchet.",
  "type-safety": "This summary is a generated projection of the auxiliary type-safety and async-safety audit. "
    + "`attentionRequired: false` means that no measurement failure or new diagnostic requiring review was observed.",
  hotspots: "This summary is a generated projection of the auxiliary hotspots analysis (Git churn + structural debt). It is descriptive and non-blocking.",
  testability: "This summary is a generated projection of the auxiliary domain testability analysis. It is descriptive and non-blocking.",
  structure: "This summary is a generated projection of the folder cohesion and structure analysis. "
    + "`attentionRequired: false` means that no folder with concordant structural signals requiring review was observed; it does not modify historical gates.",
  coverage: "This summary is a generated projection of the auxiliary coverage insights analysis. `attentionRequired: false` means that no coverage measurement failure or actionable risk deficit was flagged.",
  "ui-density": "This summary is a generated projection of non-blocking static text heuristics. It does not establish rendered visual density or alter historical quality gates.",
});

export function makeSummary({ audit, manifest, result, paths }) {
  const explanation = ATTENTION_EXPLANATIONS[audit]
    ?? `This summary is a generated projection of the ${audit} audit result.`;
  const measurementStatus = result?.measurementStatus ?? "NOT_MEASURED";
  const status = ["NOT_MEASURED", "STALE"].includes(measurementStatus)
    ? `${measurementStatus} (verdict non évalué)` : manifest.status;
  const lines = [
    `# Quality audit — ${audit}`,
    "",
    `- Audited HEAD: \`${manifest.auditedHead}\``,
    `- Read provenance: **${manifest.readProvenance}**`,
    `- Result class: **${manifest.resultClass}**`,
    `- Status: **${status}** ; measurement: **${measurementStatus}**`,
    `- Attention required: **${manifest.attentionRequired ? "yes" : "no"}**`,
    `- Raw report: \`${path.relative(path.dirname(paths.summary), paths.report).replaceAll("\\", "/")}\``,
    explanation,
    ...qualitySummaryFindingLines(result),
  ];
  if (audit === "coverage-duplication" && result?.summary) {
    lines.splice(6, 0,
      `- Total files: ${result.summary.totalFiles} (instrumentable: ${result.summary.instrumentableFiles})`,
      `- Files with duplication: ${result.summary.filesWithDuplication} (cross-runtime: ${result.summary.crossRuntimeCloneFiles})`,
      `- Reception verdicts: PASS=${result.summary.receptionCounts?.PASS ?? 0}, FAIL=${result.summary.receptionCounts?.FAIL ?? 0}, NOT_MEASURED=${result.summary.receptionCounts?.NOT_MEASURED ?? 0}`,
      `- Timing (ms): total=${result.timing?.totalMs ?? "n/a"} (coverage=${result.timing?.coverageMs ?? "n/a"}, duplication=${result.timing?.duplicationMs ?? "n/a"})`,
    );
  }
  if (audit === "scope-integrity" && result?.summary) {
    lines.splice(6, 0,
      `- Total files evaluated: ${result.summary.totalFilesEvaluated}`,
      `- Findings: ${result.summary.totalFindings} (errors=${result.summary.errorFindings}, warnings=${result.summary.warningFindings})`,
      `- Duration (ms): ${result.durationMs ?? "n/a"}`,
    );
  }
  if (audit === "dead-code" && result?.comparison) {
    lines.splice(6, 0,
      `- Current findings: ${result.comparison.currentCount}`,
      `- New findings: ${result.comparison.newFindings.length}`,
      `- Historical actionable: ${result.comparison.historicalActionableFindings.length}`,
      `- KEEP_JUSTIFIED: ${result.comparison.keepJustifiedFindings.length}`,
      `- Stale justifications: ${result.comparison.staleKeepJustifications.length}`,
    );
  }
  if (audit === "duplication" && result?.results) {
    for (const entry of result.results) {
      lines.splice(
        6,
        0,
        `- ${entry.scopeName}: ${entry.metrics?.clones ?? "n/a"} clones, `
          + `${entry.metrics?.duplicatedLines ?? "n/a"} duplicated lines, `
          + `${entry.metrics?.duplicatedTokens ?? "n/a"} duplicated tokens, `
          + `${entry.occurrences?.length ?? 0} occurrence pairs projected`,
      );
    }
    lines.splice(6, 0,
      `- KEEP_INTENTIONAL: ${result.justificationReport?.keepIntentional ?? 0}`,
      `- NO_ACTION_NOISE: ${result.justificationReport?.noActionNoise ?? 0}`,
      `- STALE_KEEP_INTENTIONAL: ${result.justificationReport?.staleKeepIntentional?.length ?? 0}`,
      `- STALE_NO_ACTION_NOISE: ${result.justificationReport?.staleNoActionNoise?.length ?? 0}`,
    );
  }
  if (audit === "top-heavy" && result?.rows) {
    lines.splice(6, 0,
      `- Current REVIEW: ${result.evaluation?.reviewWarnings?.length ?? 0}`,
      `- REVIEW with acquired decision: ${result.evaluation?.reviewWarningsWithDecision?.filter((row) => row.decisionAcquired).length ?? 0}`,
      `- REVIEW requiring decision: ${result.evaluation?.reviewWarningsRequiringDecision?.length ?? 0}`,
      `- Review improvements: ${result.evaluation?.reviewImprovements?.length ?? 0}`,
      `- Proximity candidates below REVIEW: ${result.proximityRows.length}`,
      `- Measured files: ${result.rows.length}`,
      `- Radar projection: ${result.radarProjection?.rows?.length ?? 0} rows`,
    );
  }
  if (audit === "complexity" && result?.result) {
    lines.splice(
      6,
      0,
      `- Measured functions: ${result.metrics.length}`,
      `- Violations: ${result.result.failures.length}`,
      `- Improvements: ${result.result.improvements.length}`,
      `- Review signals: ${result.result.reviews.length}`,
    );
  }
  if (audit === "maintainability" && result?.summary) {
    lines.splice(6, 0,
      `- Measured files/functions: ${result.summary.filesMeasured}/${result.summary.functionsMeasured}`,
      `- Files not measured: ${result.summary.filesNotMeasured ?? "NOT_MEASURED"}`,
      `- Cognitive complexity functions: ${result.summary.cognitiveComplexityFunctions}`,
      `- Cognitive complexity above target ${result.rules?.["sonarjs/cognitive-complexity"]?.thresholdTarget ?? "—"}: ${result.summary.cognitiveComplexityAboveTarget}`,
      `- Control-flow profiles / decision points: ${result.summary.controlFlowFunctions ?? "NOT_MEASURED"}/${result.summary.controlFlowDecisionPoints ?? "NOT_MEASURED"}`,
      `- Local maintainability findings: ${result.summary.localMaintainabilityFindings}`,
      `- Elapsed: ${result.summary.elapsedMs} ms`,
    );
  }
  if (audit === "type-safety" && result?.summary) {
    lines.splice(6, 0,
      `- Files in scope/measured: ${result.summary.filesInScope}/${result.summary.filesMeasured}`,
      `- Typed coverage: ${result.summary.filesWithTypedCoverage}`,
      `- TYPE_SAFETY findings: ${result.summary.findingsByFamily?.TYPE_SAFETY ?? 0}`,
      `- ASYNC_SAFETY findings: ${result.summary.findingsByFamily?.ASYNC_SAFETY ?? 0}`,
      `- Measurement diagnostics: ${result.diagnostics?.length ?? 0}`,
      `- Elapsed: ${result.summary.elapsedMs} ms`,
    );
  }
  if (audit === "hotspots" && result?.summary) {
    lines.splice(6, 0,
      `- Window: ${result.methodology?.historyWindowDays ?? "—"} days`,
      `- Files measured: ${result.summary.filesMeasured ?? 0}`,
      `- High activity: ${result.summary.highActivityFiles ?? 0}`,
      `- Hotspot candidates: ${result.summary.hotspotCandidates ?? 0}`,
      `- Regression recurrence: ${result.summary.regressionRecurrence ?? "NOT_MEASURED"}`,
    );
  }
  if (audit === "testability" && result?.summary) {
    lines.splice(6, 0,
      `- Domains measured: ${result.summary.domainsMeasured ?? 0}`,
      `- Critical domains without sufficient evidence: ${result.summary.criticalDomainsWithoutSufficientEvidence ?? "NOT_MEASURED"}`,
      `- Diagnostics: ${result.diagnostics?.length ?? 0}`,
      "- Coverage, test presence and mutation are reported only when attributable; no test runner is launched by this audit.",
    );
  }
  if (audit === "structure" && result?.summary) {
    lines.splice(6, 0,
      `- Folders measured: ${result.summary.foldersMeasured}`,
      `- Folders with descriptive signals: ${result.summary.foldersWithSignals}`,
      `- Folders requiring concordant review: ${result.summary.foldersRequiringReview}`,
      `- Import edges measured: ${result.summary.importEdgesMeasured}`,
      "- Non-blocking structural review; no reorganization is recommended from file count alone.",
    );
  }
  if (audit === "coverage" && result?.summary) {
    lines.splice(6, 0,
      `- Scopes measured: ${result.summary.scopesMeasured}/${result.summary.scopes}`,
      `- Coverage warnings (<${result.thresholds?.coverageWarningPct ?? 80}%): ${(result.warnings ?? []).filter((warning) => warning.code === "COVERAGE_BELOW_TARGET").length}`,
      `- Duplication warnings (>${result.thresholds?.duplicationWarningPct ?? 3}%): ${(result.warnings ?? []).filter((warning) => warning.code === "DUPLICATION_ABOVE_TARGET").length}`,
      `- Uncovered branch files (top 30): ${result.summary.topUncoveredBranchFiles?.length ?? 0}`,
      `- Diagnostics: ${result.diagnostics?.length ?? 0}`,
      `- Elapsed: ${result.summary.elapsedMs ?? "NOT_MEASURED"} ms`,
    );
  }
  if (audit === "ui-density" && result?.summary) {
    lines.splice(6, 0,
      `- Components measured: ${result.summary.componentsMeasured}`,
      `- Static text characters: ${result.summary.staticTextCharacters}`,
      `- Screen-reader-only text characters (excluded from visible total): ${result.summary.accessibilityOnlyCharacters ?? 0}`,
      `- Signals (P1/P2/P3): ${result.summary.byPriority.P1_REVIEW}/${result.summary.byPriority.P2_REVIEW}/${result.summary.byPriority.P3_REVIEW}`,
      `- Dynamic/conditional locations not measured: ${result.summary.dynamicOrConditionalLocations}`,
      `- Measurement failures: ${result.measurementFailures ?? 0}`,
      "- Static text heuristics are non-blocking and do not measure rendered visual density.",
    );
  }
  if (audit === "cycles" && result?.comparison) {
    lines.splice(6, 0, `- Current cycles: ${result.cycles.length}`, `- New cycles: ${result.comparison.added.length}`, `- Stale baseline entries: ${result.comparison.stale.length}`);
  }
  if (audit === "cycles" && result?.status === "SKIPPED_BY_POLICY") {
    lines.splice(6, 0, `- Policy reason: ${result.reason}`);
  }
  if (result?.error) lines.splice(6, 0, `- Error: ${result.error.message}`);
  return `${lines.join("\n")}\n`;
}

function classifyEvidence({ readProvenance, status, measurementStatus, error }) {
  if (status === "SKIPPED_BY_POLICY") {
    return { readProvenance: "NOT_RUN", resultClass: "SKIPPED_BY_POLICY" };
  }
  if (error || ["MEASUREMENT_FAILED", "NOT_MEASURED", "STALE"].includes(measurementStatus) || status === "NOT_MEASURED") {
    return { readProvenance, resultClass: "NOT_MEASURED" };
  }
  return {
    readProvenance,
    resultClass: status === "FAIL" ? "FAILURE" : ["PARTIAL", "MIXED", "MEASURED_WITH_LIMITS"].includes(measurementStatus) ? "PARTIAL" : "MEASURED",
  };
}
function auditErrorResult(error) {
  return { status: "FAIL", error: { name: error?.name ?? "Error", message: error?.message ?? String(error), code: error?.code } };
}

function beginQualityAuditMemoryPhase(phase) {
  if (process.env.CMM_QUALITY_AUDIT_MEMORY !== "1") return () => {};
  const before = process.memoryUsage();
  const peak = { rss: before.rss, heapUsed: before.heapUsed, external: before.external };
  console.log(`QUALITY_AUDIT_PHASE_START phase=${phase} rss=${before.rss} heapUsed=${before.heapUsed} heapTotal=${before.heapTotal} external=${before.external}`);
  const sample = () => {
    const current = process.memoryUsage();
    peak.rss = Math.max(peak.rss, current.rss);
    peak.heapUsed = Math.max(peak.heapUsed, current.heapUsed);
    peak.external = Math.max(peak.external, current.external);
  };
  const timer = setInterval(sample, 250);
  timer.unref();
  return (event = "END") => {
    clearInterval(timer);
    sample();
    const current = process.memoryUsage();
    console.log(
      `QUALITY_AUDIT_PHASE_${event} phase=${phase} rss=${current.rss} heapUsed=${current.heapUsed} `
        + `heapTotal=${current.heapTotal} external=${current.external} peakRss=${peak.rss} `
        + `peakHeapUsed=${peak.heapUsed} peakExternal=${peak.external} `
        + `heapDelta=${current.heapUsed - before.heapUsed} rssDelta=${current.rss - before.rss}`,
    );
  };
}

function duplicationProjectionMetadata(result) {
  if (!result?.scope || result.scope === "all") return null;
  const validation = validateScopedDuplicationApplication(result);
  const applicationStatus = validation.valid ? scopedDuplicationApplicationStatus(result) : "FAIL";
  const applicationAttentionRequired = !validation.valid || attentionRequired("duplication", result);
  const applicationDiagnostics = [...new Set([
    ...validation.diagnostics,
    ...(result.results ?? []).flatMap((entry) => entry.applicationComparison?.diagnostics ?? []),
  ])];
  const transverseStatuses = (result.results ?? []).map((entry) => entry.comparison?.status);
  const transverseStatus = transverseStatuses.includes("FAIL") || (result.justificationReport?.stale?.length ?? 0) > 0
    ? "FAIL"
    : transverseStatuses.includes("PASS_WITH_GRACE") ? "PASS_WITH_GRACE" : "PASS";
  const transverseAttentionRequired = transverseDuplicationAttentionRequired(result);
  const transverseDiagnostics = [
    ...(result.results ?? []).flatMap((entry) => entry.comparison?.failures ?? []),
    ...(result.justificationReport?.stale ?? []).map((identity) => `stale durable justification (${identity})`),
  ];
  return {
    applicationStatus,
    applicationAttentionRequired,
    applicationMeasurementStatus: validation.valid ? "PASS" : "FAIL",
    applicationDiagnostics,
    transverseStatus,
    transverseAttentionRequired,
    transverseDiagnostics,
  };
}

export async function executeAuditBatch(audits, { engine, root, snapshot, runId, scope = "all", coverageDuplicationOptions = {}, scopeIntegrityOptions = {} }) {
  const results = [];
  for (const audit of audits) {
    const started = performance.now();
    const finishMemoryPhase = beginQualityAuditMemoryPhase(`audit:${audit}`);
    const previousResults = Object.fromEntries(results.map((entry) => [entry.audit, entry.result]));
    let raw;
    try {
      raw = await engine(audit, root, {
        auditedHead: snapshot.auditedHead,
        runId,
        snapshot,
        complexityResult: previousResults.complexity ?? null,
        previousResults,
        scope,
        coverageDuplicationOptions,
        scopeIntegrityOptions,
      });
    } catch (error) {
      raw = audit === "ui-density"
        ? buildUiDensityNotMeasured({ auditedSha: snapshot.auditedHead, scope, error })
        : auditErrorResult(error);
    }
    if (audit === "structure" && raw?.kind === "quality-structure") {
      raw = { ...raw, auditedHead: raw.auditedHead ?? snapshot.auditedHead, runId: raw.runId ?? runId, scope: raw.scope ?? scope };
    }
    if (audit === "ui-density" && raw?.kind === "quality-ui-density") {
      raw = { ...raw, auditedHead: raw.auditedHead ?? snapshot.auditedHead, scope: raw.scope ?? scope };
    }
    const status = statusForAudit(audit, raw);
    const attention = attentionRequired(audit, raw);
    const projection = audit === "duplication" ? duplicationProjectionMetadata(raw) : null;
    const nativeResult = raw && typeof raw === "object" ? { ...raw, ...(projection ?? {}), status } : raw;
    results.push({
      audit,
      result: nativeResult && typeof nativeResult === "object" ? qualifyNativeQualityResult(audit, nativeResult) : nativeResult,
      status,
      attentionRequired: attention,
      durationMs: Math.round(performance.now() - started),
      ...(projection ?? {}),
    });
    finishMemoryPhase();
  }
  return results;
}

export function addRadarProjection(results) {
  const resultsByAudit = Object.fromEntries(results.map(({ audit, result }) => [audit, result]));
  const topHeavy = results.find((entry) => entry.audit === "top-heavy");
  if (topHeavy?.result?.rows) {
    const compatible = ["top-heavy", "cycles", "dead-code", "duplication", "complexity"].every((id) =>
      !resultsByAudit[id]?.measurementStatus || resultsByAudit[id].measurementStatus === "MEASURED");
    const correlations = createCorrelationSignalsFromAuditResults(compatible ? resultsByAudit : {});
    topHeavy.result = {
      ...topHeavy.result,
      radarProjection: {
        rows: createRadarRows(topHeavy.result.rows, correlations),
        evidence: { measured: correlations.measured, detail: correlations.detail },
      },
    };
  }
  return results;
}

export function writeAuditManifests({ root, auditedHead, runId, generatedAt, results, fsApi, scope = "all", command = null, candidate = null }) {
  return results.map((entry) => {
    const phase = `write:${entry.audit}`;
    const finishMemoryPhase = beginQualityAuditMemoryPhase(phase);
    const readProvenance = entry.result?.readProvenance ?? "WORKTREE_LIVE";
    const evidence = classifyEvidence({ readProvenance, status: entry.status, measurementStatus: entry.result?.measurementStatus, error: entry.result?.error });
    const paths = createAuditPaths({ root, auditedHead, audit: entry.audit, runId });
    const manifest = {
      schemaVersion: 1,
      audit: entry.audit,
      runId,
      auditedHead,
      scope,
      ...evidence,
      contract: auditMetadata({ command, candidate: candidate ?? { sha: auditedHead, tree: null, worktree: "UNKNOWN" },
        requestedScope: { audit: entry.audit, scope }, analyzedScope: { mode: "NATIVE_ENGINE_INPUTS", scope: entry.result?.scope ?? scope },
        durationMs: entry.durationMs, executionStatus: entry.result?.error ? "FAIL" : "PASS", policyStatus: entry.status,
        completeness: isCompleteQualityMeasurement(qualityMeasurementStatus(entry.result)) ? "COMPLETE" : "PARTIAL", provenance: readProvenance,
        limits: isCompleteQualityMeasurement(qualityMeasurementStatus(entry.result)) ? [] : ["MEASUREMENT_NOT_ATTESTED"],
      }),
      status: entry.status,
      attentionRequired: entry.attentionRequired,
      ...(entry.applicationStatus ? {
        applicationStatus: entry.applicationStatus,
        applicationAttentionRequired: entry.applicationAttentionRequired,
        applicationMeasurementStatus: entry.applicationMeasurementStatus,
        applicationDiagnostics: entry.applicationDiagnostics,
        transverseStatus: entry.transverseStatus,
        transverseAttentionRequired: entry.transverseAttentionRequired,
        transverseDiagnostics: entry.transverseDiagnostics,
      } : {}),
      generatedAt,
    };
    writeAuditArtifactFiles({
      paths,
      writeReport: (writeBuffer) => writeSerializedJsonInChunks(entry.result, writeBuffer),
      manifest: serialize(manifest),
      summary: makeSummary({ audit: entry.audit, manifest, result: entry.result, paths }),
      fsApi,
    });
    finishMemoryPhase();
    return { ...entry, paths, manifest, ...evidence };
  });
}

export async function buildAggregateInputs({ root, auditedHead, runId, documentationRunner, architectureBuilder, structure }) {
  const phase = "aggregate-inputs";
  const finishMemoryPhase = beginQualityAuditMemoryPhase(phase);
  let documentation;
  try {
    documentation = await documentationRunner({ root, auditedSha: auditedHead, runId });
  } catch (error) {
    documentation = buildDocumentationNotMeasured({ auditedHead, runId, error, reason: "MEASUREMENT_FAILED" });
  }
  let architecture;
  try {
    architecture = architectureBuilder({ root, auditedSha: auditedHead });
  } catch (error) {
    architecture = buildArchitectureCouplingProjection({ error });
  }
  const result = { documentation, architecture: { ...architecture, structure: structure ?? null } };
  finishMemoryPhase();
  return result;
}

export function writeAggregateArtifacts({ root, auditedHead, runId, generatedAt, manifests, overallStatus, overallAttention, documentation, architecture = null, orchestration = null, fsApi, scope = "all" }) {
  const paths = createAuditPaths({ root, auditedHead, audit: "all", runId });
  const aggregateEvidence = {
    readProvenance: manifests.every((entry) => entry.readProvenance === "COMMITTED_SNAPSHOT") ? "COMMITTED_SNAPSHOT" : "MIXED",
    resultClass: orchestration && orchestration.completeness !== "COMPLETE" ? "PARTIAL"
      : overallStatus === "FAIL" ? "FAILURE" : overallStatus === "SKIPPED_BY_POLICY" ? "SKIPPED_BY_POLICY" : "MEASURED",
  };
  const manifest = {
    schemaVersion: 1,
    audit: "all",
    runId,
    auditedHead,
    scope,
    ...aggregateEvidence,
    status: overallStatus,
    attentionRequired: overallAttention,
    generatedAt,
  };
  const aggregateReport = {
    status: overallStatus,
    scope,
    attentionRequired: overallAttention,
    audits: manifests.map(({
      audit,
      status,
      attentionRequired: attention,
      readProvenance,
      resultClass,
      applicationStatus,
      applicationAttentionRequired,
      applicationMeasurementStatus,
      applicationDiagnostics,
      transverseStatus,
      transverseAttentionRequired,
      transverseDiagnostics,
    }) => ({
      audit,
      status,
      attentionRequired: attention,
      readProvenance,
      resultClass,
      ...(applicationStatus ? { applicationStatus, applicationAttentionRequired, applicationMeasurementStatus, applicationDiagnostics, transverseStatus, transverseAttentionRequired, transverseDiagnostics } : {}),
    })),
    architecture,
    documentation,
    ...(orchestration ? { qualityOrchestration: orchestration } : {}),
  };
  writeAuditArtifactFiles({
    paths,
    writeReport: (writeBuffer) => writeSerializedJsonInChunks(aggregateReport, writeBuffer),
    manifest: serialize(manifest),
    summary: [
      "# Quality audit — all",
      "",
      `- Audited HEAD: \`${auditedHead}\``,
      `- Status: **${overallStatus}**`,
      `- Attention required: **${overallAttention ? "yes" : "no"}**`,
      "",
      ...manifests.map((entry) => `- ${entry.audit}: **${entry.status}**, attention **${entry.attentionRequired ? "yes" : "no"}**`),
      `- documentation-maintainability: **${documentation.status}**, attention **${documentation.attentionRequired ? "yes" : "no"}**`,
      ...scopeCoverageSummary(orchestration),
    ].join("\n") + "\n",
    fsApi,
  });
  return paths;
}
export async function buildQualityProjection({ root, auditedHead, runId, generatedAt, architecture, fsApi }) {
  const phase = "quality-index-projection";
  const finishMemoryPhase = beginQualityAuditMemoryPhase(phase);
  try {
    const projection = await generateQualityFileIndex({ root, auditedSha: auditedHead, runId, mode: "ALL", generatedAt, includeBundle: true, architecture, fsApi });
    finishMemoryPhase();
    return { projectionPaths: projection.paths, projectionStatus: "PASS" };
  } catch (error) {
    finishMemoryPhase("FAIL");
    return { projectionPaths: { error: error.message }, projectionStatus: "FAIL" };
  }
}
export async function retainRunArtifacts({ root, now, fsApi }) {
  try {
    return await retainQualityAuditArtifacts({ root, now, fsApi });
  } catch (error) {
    return { status: "FAIL", diagnostics: [`${error?.code ?? "RETENTION_FAILED"}: ${error?.message ?? String(error)}`], retainedSha: [], removedSha: [], migrated: [] };
  }
}
