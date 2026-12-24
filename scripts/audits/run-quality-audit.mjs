#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

import { gitExecutable } from "../ci/git-executable.mjs";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import {
  formatDeadCodeReport,
  hasBlockingDeadCodeFindings,
  runDeadCodePolicy,
  runKnipReport,
  KNIP_ANALYSIS_METADATA,
} from "../checks/dead-code-policy.mjs";
import { formatDuplicationReport, runDuplicationPolicy } from "../checks/check-duplication.mjs";
import { duplicationScopesForFiles, projectDuplicationOccurrences } from "../checks/targeted-duplication.mjs";
import { runCycleGate } from "../checks/check-cycles.mjs";
import { runComplexityPolicy } from "../checks/check-complexity-policy.mjs";
import { runMaintainabilityAudit } from "../checks/check-maintainability.mjs";
import { runTypeSafetyAudit } from "../checks/check-type-safety.mjs";
import { buildCoverageInsightsReport, formatCoverageInsightsReport, normalizeCoverageInsightsScope } from "../checks/check-coverage-insights.mjs";
import { formatCoverageDuplicationReport, runCoverageDuplicationDiagnostic } from "./coverage-duplication-diagnostic.mjs";
import {
  formatScopeIntegrityReport,
  normalizeScopeIntegrityScope,
  parseScopeIntegrityOptions,
  runScopeIntegrityDiagnostic,
} from "./scope-integrity-diagnostic.mjs";
import { runTopHeavyPolicy } from "../checks/check-top-heavy-files.mjs";
import { createRepositoryView } from "../checks/repository-view.mjs";
import {
  createCorrelationSignalsFromAuditResults,
  createRadarRows,
  extractHumanDecisions,
  parseHumanDecisions,
  readHumanDecisionsFromView,
} from "../reports/generate-modularity-radar.mjs";
import { buildArchitectureCouplingFromRepository, buildArchitectureCouplingProjection, generateQualityFileIndex } from "../reports/quality-file-index.mjs";
import { buildQualityHotspotsReport, buildQualityTestabilityReport } from "../reports/quality-audit-signals.mjs";
import { buildQualityStructureFromRepository } from "../reports/quality-structure.mjs";
import { buildDocumentationMaintainabilityReport, buildDocumentationNotMeasured } from "./documentation-maintainability.mjs";
import { buildUiDensityNotMeasured, buildUiDensityReport, formatUiDensityReport } from "./ui-density.mjs";
import { writeSerializedJsonInChunks } from "./json-stream.mjs";
import {
  beginActiveAudit,
  createAuditPaths,
  endActiveAudit,
  retainQualityAuditArtifacts,
  writeAuditArtifactFiles,
} from "./quality-audit-storage.mjs";
import { isQualityAuditSkippedByPolicy } from "./quality-audit-policy.mjs";
import { normalizeQualityScope, scopeMetadata } from "../checks/quality-scope.mjs";
import { QUALITY_CATALOG, QUALITY_PROFILES, executeQualityPlan, isCompleteQualityMeasurement, planQualityAudit, qualityMeasurementStatus } from "./quality-audit-catalog.mjs";
import { consolidateQualityResults, createQualityProducers, describeQualityAnalysis, describeQualitySelectors, matchesQualityTargets, parseQualitySelectors, qualifyNativeQualityResult, runSelectedQualityAnalysis } from "./quality-audit-producers.mjs";
import { parseExplicitFileOptions } from "./quality-audit-options.mjs";
import { auditCandidate, auditContractHelp, auditMetadata } from "./audit-contract.mjs";
import { hasNativeMeasurement, qualityResultExitCode } from "./quality-verdict.mjs";
import { describeAuditCatalog } from "./audit-family.mjs";
import { registerQualityAuditExport } from "./audit-export-inputs.mjs";
import { captureDuplicationBaselines, attachDuplicationBaselines } from "./quality-finding-qualification.mjs";
import { QUALITY_SPECIALIZED_CONTROL_REFERENCES } from "./quality-control-inventory.mjs";
import { resolveE2eCampaignPolicy } from "../ci/e2e-campaign-policy.mjs";

const QUALITY_GATE_AUDITS = Object.freeze(["dead-code", "duplication", "top-heavy", "complexity", "cycles"]);
const AUXILIARY_AUDITS = Object.freeze(["maintainability", "type-safety", "hotspots", "testability", "structure", "coverage", "ui-density", "scope-integrity"]);
export const AUDIT_MODES = Object.freeze([...QUALITY_GATE_AUDITS, ...AUXILIARY_AUDITS, "coverage-duplication", "all"]);
const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ACQUIRED_ARCHITECTURE_DECISIONS = new Set([
  "PROACTIVE_SPLIT",
  "COHESIVE_SINGLE_FILE",
  "ALREADY_MODULARIZED",
  "DEFERRED_SPLIT",
]);

class QualityAuditError extends Error {
  constructor(message, code = "QUALITY_AUDIT_FAILED") {
    super(message);
    this.name = "QualityAuditError";
    this.code = code;
  }
}

export { createAuditPaths };

function usage() {
  return `Usage: npm run audit:quality -- <${supportedAuditModes().join("|")}> [--scope=web|mobile|node|python|sql|all]`;
}

export function parseAuditMode(argv = process.argv.slice(2)) {
  const mode = argv.find((argument) => !argument.startsWith("--"));
  if (!mode || !supportedAuditModes().includes(mode)) {
    throw new QualityAuditError(`Mode d'audit inconnu ou manquant. ${usage()}`, "INVALID_MODE");
  }
  return mode;
}

export function parseAuditScope(argv = process.argv.slice(2), mode = null) {
  const rawScope = argv.find((argument) => argument.startsWith("--scope="))?.slice("--scope=".length) ?? "all";
  const resolvedMode = mode ?? argv.find((argument) => !argument.startsWith("--")) ?? null;
  if (resolvedMode === "coverage-duplication") {
    return normalizeCoverageInsightsScope(rawScope);
  }
  if (resolvedMode === "scope-integrity") {
    return normalizeScopeIntegrityScope(rawScope);
  }
  return normalizeQualityScope(rawScope);
}


export function parseCoverageDuplicationOptions(argv = process.argv.slice(2)) {
  const { files, hasExplicitFiles, baseRef } = parseExplicitFileOptions(argv);
  const changed = argv.includes("--changed");
  const measure = argv.includes("--measure");
  return { files, hasExplicitFiles, baseRef, changed, measure };
}

function git(args, root) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

export function captureRepositorySnapshot({ root = REPOSITORY_ROOT, gitRunner = git } = {}) {
  const auditedHead = gitRunner(["rev-parse", "HEAD"], root);
  return { auditedHead };
}

export function serialize(value, active = new WeakSet()) {
  if (value === undefined) return null;
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) return { name: value.name, message: value.message, code: value.code };
  if (value instanceof Set) {
    if (active.has(value)) return "[Circular]";
    active.add(value);
    try {
      return [...value].map((entry) => serialize(entry, active));
    } finally {
      active.delete(value);
    }
  }
  if (value instanceof Map) {
    if (active.has(value)) return "[Circular]";
    active.add(value);
    try {
      return Object.fromEntries([...value.entries()].map(([key, entry]) => [String(key), serialize(entry, active)]));
    } finally {
      active.delete(value);
    }
  }
  if (typeof value !== "object") return String(value);
  if (active.has(value)) return "[Circular]";
  active.add(value);
  try {
    if (Array.isArray(value)) return value.map((entry) => serialize(entry, active));
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, serialize(entry, active)]));
  } finally {
    active.delete(value);
  }
}

const DUPLICATION_COMPARISON_STATUSES = new Set(["PASS", "PASS_WITH_GRACE", "FAIL"]);

function transverseDuplicationAttentionRequired(result) {
  return (result.results ?? []).some((entry) =>
    (entry.metrics?.newClones ?? 0) > 0
    || entry.comparison?.failures?.length > 0
    || entry.comparison?.status === "PASS_WITH_GRACE"
  ) || (result.justificationReport?.staleKeepIntentional?.length ?? 0) > 0
    || (result.justificationReport?.staleNoActionNoise?.length ?? 0) > 0;
}

function validateScopedDuplicationApplication(result) {
  const diagnostics = [];
  if (!Array.isArray(result?.results) || result.results.length === 0) {
    diagnostics.push("scoped duplication results are absent or empty");
  }
  for (const [index, entry] of (result?.results ?? []).entries()) {
    const comparison = entry?.applicationComparison;
    if (!comparison || typeof comparison !== "object") {
      diagnostics.push(`application comparison is missing for result ${index}`);
      continue;
    }
    if (!DUPLICATION_COMPARISON_STATUSES.has(comparison.status)) {
      diagnostics.push(`application comparison status is invalid for result ${index}`);
    }
    if (!Array.isArray(comparison.failures)) {
      diagnostics.push(`application comparison failures are invalid for result ${index}`);
    }
    if (!Array.isArray(comparison.newFingerprints)) {
      diagnostics.push(`application comparison fingerprints are invalid for result ${index}`);
    }
    if (comparison.measurementStatus !== "PASS" || comparison.measurementValid !== true) {
      diagnostics.push(...(Array.isArray(comparison.diagnostics) && comparison.diagnostics.length > 0
        ? comparison.diagnostics
        : [`application measurement is not validated for result ${index}`]));
    }
    if (Array.isArray(comparison.failures)
      && ((comparison.status === "PASS" && comparison.failures.length > 0)
        || (comparison.status !== "PASS" && comparison.failures.length === 0))) {
      diagnostics.push(`application comparison status and failures disagree for result ${index}`);
    }
  }
  return { valid: diagnostics.length === 0, diagnostics: [...new Set(diagnostics)] };
}

function scopedDuplicationApplicationStatus(result) {
  const statuses = (result.results ?? []).map((entry) => entry.applicationComparison?.status);
  return statuses.includes("FAIL")
    ? "FAIL"
    : statuses.includes("PASS_WITH_GRACE") ? "PASS_WITH_GRACE" : "PASS";
}

function statusForAudit(audit, result) {
  if (result?.status === "SKIPPED_BY_POLICY") return "SKIPPED_BY_POLICY";
  if (audit !== "duplication" && result?.status === "FAIL") return "FAIL";
  if (audit === "dead-code") return hasBlockingDeadCodeFindings(result.comparison) ? "FAIL" : "PASS";
  if (audit === "duplication") {
    const scoped = result.scope && result.scope !== "all";
    if (scoped) {
      return validateScopedDuplicationApplication(result).valid ? scopedDuplicationApplicationStatus(result) : "FAIL";
    }
    if (result?.status === "FAIL") return "FAIL";
    const statuses = (result.results ?? []).map((entry) => entry.comparison?.status);
    return statuses.includes("FAIL") || (result.justificationReport?.stale?.length ?? 0) > 0
      ? "FAIL"
      : statuses.includes("PASS_WITH_GRACE") ? "PASS_WITH_GRACE" : "PASS";
  }
  if (audit === "cycles") return result.gateStatus === "PASS" ? "PASS" : "FAIL";
  if (audit === "scope-integrity" && result.status === "WARN") return "PASS_WITH_GRACE";
  return result.status ?? "NOT_MEASURED";
}

function isComplexityResult(result) {
  return Boolean(result)
    && (result.status === "PASS" || result.status === "FAIL")
    && Array.isArray(result.metrics)
    && Array.isArray(result.result?.failures)
    && Array.isArray(result.result?.reviews)
    && Array.isArray(result.result?.improvements)
    && Array.isArray(result.result?.stale);
}

function isCycleResult(result) {
  return Boolean(result)
    && typeof result.gateStatus === "string"
    && (result.status === "SKIPPED_BY_POLICY"
      || (result.baseline
        && result.report
        && result.report.enumeration === "complete"
        && (!result.report.completeness || result.report.completeness === "COMPLETE")))
    && Array.isArray(result.cycles)
    && Array.isArray(result.cycleObjects)
    && Array.isArray(result.comparison?.added)
    && Array.isArray(result.comparison?.stale);
}

function isMaintainabilityResult(result) {
  return Boolean(result)
    && (result.status === "PASS" || result.status === "FAIL")
    && result.kind === "quality-maintainability"
    && result.summary
    && Array.isArray(result.metrics)
    && Array.isArray(result.findings)
    && Array.isArray(result.diagnostics);
}

function isTypeSafetyResult(result) {
  return Boolean(result)
    && (result.status === "PASS" || result.status === "FAIL")
    && result.kind === "quality-type-safety"
    && result.summary
    && Array.isArray(result.findings)
    && Array.isArray(result.diagnostics)
    && Array.isArray(result.coverage);
}

function isHotspotsResult(result) {
  return Boolean(result)
    && result.kind === "quality-hotspots"
    && (result.status === "PASS" || result.status === "FAIL")
    && Array.isArray(result.files)
    && result.methodology
    && result.summary;
}

function isTestabilityResult(result) {
  return Boolean(result)
    && result.kind === "quality-testability"
    && (result.status === "PASS" || result.status === "FAIL")
    && Array.isArray(result.domains)
    && Array.isArray(result.diagnostics)
    && result.summary;
}

function isCoverageResult(result) {
  return Boolean(result)
    && result.kind === "quality-coverage-insights"
    && result.status === "PASS"
    && result.blocking === false
    && Array.isArray(result.scopes)
    && result.duplication
    && Array.isArray(result.warnings)
    && Array.isArray(result.diagnostics)
    && result.summary;
}

function isStructureResult(result) {
  return Boolean(result)
    && result.kind === "quality-structure"
    && result.status === "PASS"
    && result.blocking === false
    && result.measurementStatus === "MEASURED"
    && Array.isArray(result.folders)
    && Array.isArray(result.foldersRequiringReview)
    && result.summary
    && Array.isArray(result.diagnostics);
}

function isUiDensityResult(result) {
  return Boolean(result)
    && result.kind === "quality-ui-density"
    && result.status === "PASS"
    && result.blocking === false
    && ["MEASURED", "MEASURED_WITH_LIMITS", "MEASUREMENT_FAILED"].includes(result.measurementStatus)
    && Array.isArray(result.files)
    && Array.isArray(result.diagnostics)
    && result.summary;
}

function preserveMalformedAsyncResult(audit, result) {
  return {
    ...(result && typeof result === "object" ? result : {}),
    status: "FAIL",
    error: {
      name: "QualityAuditError",
      message: `Résultat ${audit} absent ou malformé.`,
      code: "MALFORMED_RESULT",
    },
    readProvenance: "WORKTREE_LIVE",
  };
}

export function attentionRequired(audit, result) {
  if (!result || result.error) return true;
  if (result.status === "SKIPPED_BY_POLICY") return false;
  if (audit === "coverage-duplication") {
    return (result.summary?.receptionCounts?.FAIL ?? 0) > 0 || (result.summary?.filesWithDuplication ?? 0) > 0;
  }
  if (audit === "scope-integrity") {
    return Boolean(result.attentionRequired) || (result.summary?.errorFindings ?? 0) > 0;
  }
  if (audit === "dead-code") {
    const comparison = result.comparison;
    return !comparison
      || comparison.newFindings.length > 0
      || comparison.resolvedFindings.length > 0
      || comparison.historicalActionableFindings.length > 0
      || comparison.staleKeepJustifications.length > 0
      || comparison.baselineFresh === false;
  }
  if (audit === "duplication") {
    if (result.scope && result.scope !== "all") {
      const validation = validateScopedDuplicationApplication(result);
      if (!validation.valid) return true;
      return (result.results ?? []).some((entry) => {
        const comparison = entry.applicationComparison;
        return comparison?.status === "FAIL"
          || comparison?.status === "PASS_WITH_GRACE"
          || (comparison?.failures?.length ?? 0) > 0;
      });
    }
    return transverseDuplicationAttentionRequired(result);
  }
  if (audit === "top-heavy") {
    const evaluation = result.evaluation;
    return !evaluation
      || evaluation.blockingFindings.length > 0
      || (evaluation.reviewWarningsRequiringDecision ?? []).length > 0
      || evaluation.reviewImprovements.length > 0
      || evaluation.staleReviewBaselineEntries.length > 0
      || evaluation.staleBaselineEntries.length > 0;
  }
  if (audit === "complexity") {
    const resultSet = result.result;
    return !resultSet
      || resultSet.failures.length > 0
      || resultSet.stale.length > 0
      || resultSet.improvements.length > 0
      || resultSet.reviews.length > 0;
  }
  if (audit === "cycles") {
    return result.gateStatus !== "PASS"
      || result.comparison?.added?.length > 0
      || result.comparison?.stale?.length > 0;
  }
  if (audit === "maintainability") {
    return result.measurementStatus !== "MEASURED_NOT_RATCHETED"
      || (result.findings?.length ?? 0) > 0
      || (result.summary?.cognitiveComplexityAboveTarget ?? 0) > 0;
  }
  if (audit === "type-safety") {
    return result.measurementStatus !== "MEASURED_NOT_RATCHETED"
      || (result.findings?.length ?? 0) > 0
      || (result.summary?.newCandidateFindings ?? 0) > 0;
  }
  if (audit === "hotspots" || audit === "testability") return false;
  if (audit === "structure") return (result.summary?.foldersRequiringReview ?? 0) > 0;
  if (audit === "coverage") return Boolean(result.attentionRequired) || result.measurementStatus === "MEASUREMENT_FAILED";
  if (audit === "ui-density") return result.measurementStatus === "MEASUREMENT_FAILED"
    || (result.summary?.signals ?? 0) > 0
    || (result.summary?.filesNotMeasured ?? 0) > 0;
  return false;
}

export function buildHumanDecisionsByFile(markdown = "") {
  return Object.fromEntries(parseHumanDecisions(extractHumanDecisions(markdown)).map((entry) => {
    const architectureDecision = entry.ARCHITECTURE_DECISION || null;
    return [entry.file, {
      file: entry.file,
      architectureDecision,
      priority: entry.PRIORITY || null,
      dependencyOrBlocker: entry.DEPENDENCY_OR_BLOCKER || null,
      nextTrigger: entry.NEXT_TRIGGER || null,
      decisionAcquired: architectureDecision !== null && ACQUIRED_ARCHITECTURE_DECISIONS.has(architectureDecision),
    }];
  }));
}

export function enrichTopHeavyEvaluation(evaluation, humanDecisionsByFile) {
  const reviewWarnings = evaluation.reviewWarnings.map((row) => ({
    ...row,
    ...(humanDecisionsByFile[row.file] ?? {
      file: row.file,
      architectureDecision: null,
      priority: null,
      dependencyOrBlocker: null,
      nextTrigger: null,
      decisionAcquired: false,
    }),
  }));
  const reviewWarningsWithDecision = reviewWarnings.filter((row) => row.architectureDecision !== null);
  const reviewWarningsRequiringDecision = reviewWarnings.filter((row) => !row.decisionAcquired);
  return {
    ...evaluation,
    humanDecisions: Object.values(humanDecisionsByFile),
    humanDecisionsByFile,
    reviewWarningsWithDecision,
    reviewWarningsRequiringDecision,
  };
}

const ATTENTION_EXPLANATIONS = Object.freeze({
  "dead-code": "This summary is a generated projection of the dead-code gate. `attentionRequired: false` means that no new dead-code finding, historical actionable finding, or stale justification requiring review was observed; justified historical items remain in the baseline.",
  duplication: "This summary is a generated projection of the duplication gate. `attentionRequired: false` means that no failing duplication scope, new clone delta, or stale justification was observed; justified historical clones remain in the baseline.",
  "top-heavy": "This summary is a generated projection of the top-heavy gate. `attentionRequired: false` means that no new top-heavy delta or unqualified REVIEW requiring a new analysis was observed; it does not mean that historical large-file debt is absent.",
  complexity: "This summary is a generated projection of the complexity and function-length gate. `attentionRequired: false` means that no complexity/length violation, regression, or stale baseline entry was observed; historical baseline entries remain tracked.",
  cycles: "This summary is a generated projection of the import-cycle gate. `attentionRequired: false` means that no new runtime cycle, incomplete graph, or stale baseline entry was observed on a complete graph; type-only and test cycles remain informative.",
  maintainability: "This summary is a generated projection of the raw auxiliary result. `attentionRequired: false` means that no measurement failure, selected local finding, or cognitive function above the informative target was observed; it does not define or waive a historical ratchet.",
  "type-safety": "This summary is a generated projection of the auxiliary type-safety and async-safety audit. `attentionRequired: false` means that no measurement failure or new diagnostic requiring review was observed.",
  hotspots: "This summary is a generated projection of the auxiliary hotspots analysis (Git churn + structural debt). It is descriptive and non-blocking.",
  testability: "This summary is a generated projection of the auxiliary domain testability analysis. It is descriptive and non-blocking.",
  structure: "This summary is a generated projection of the folder cohesion and structure analysis. `attentionRequired: false` means that no folder with concordant structural signals requiring review was observed; it does not modify historical gates.",
  coverage: "This summary is a generated projection of the auxiliary coverage insights analysis. `attentionRequired: false` means that no coverage measurement failure or actionable risk deficit was flagged.",
  "ui-density": "This summary is a generated projection of non-blocking static text heuristics. It does not establish rendered visual density or alter historical quality gates.",
});

function makeSummary({ audit, manifest, result, paths }) {
  const explanation = ATTENTION_EXPLANATIONS[audit]
    ?? `This summary is a generated projection of the ${audit} audit result.`;
  const lines = [
    `# Quality audit — ${audit}`,
    "",
    `- Audited HEAD: \`${manifest.auditedHead}\``,
    `- Read provenance: **${manifest.readProvenance}**`,
    `- Result class: **${manifest.resultClass}**`,
    `- Status: **${manifest.status}**`,
    `- Attention required: **${manifest.attentionRequired ? "yes" : "no"}**`,
    `- Raw report: \`${path.relative(path.dirname(paths.summary), paths.report).replaceAll("\\", "/")}\``,
    "",
    explanation,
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
    for (const entry of result.results) lines.splice(6, 0, `- ${entry.scopeName}: ${entry.metrics?.clones ?? "n/a"} clones, ${entry.metrics?.duplicatedLines ?? "n/a"} duplicated lines, ${entry.metrics?.duplicatedTokens ?? "n/a"} duplicated tokens, ${entry.occurrences?.length ?? 0} occurrence pairs projected`);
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
    lines.splice(6, 0, `- Measured functions: ${result.metrics.length}`, `- Violations: ${result.result.failures.length}`, `- Improvements: ${result.result.improvements.length}`, `- Review signals: ${result.result.reviews.length}`);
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

function createAuditExecutors({
  root,
  auditedHead,
  complexityRunner,
  cycleRunner,
  maintainabilityRunner,
  typeSafetyRunner,
  hotspotsRunner,
  testabilityRunner,
  coverageRunner,
  coverageDuplicationRunner = runCoverageDuplicationDiagnostic,
  coverageDuplicationOptions = {},
  scopeIntegrityRunner = runScopeIntegrityDiagnostic,
  scopeIntegrityOptions = {},
  structureRunner,
  uiDensityRunner,
  runId,
  complexityResult,
  previousResults,
  topHeavyRunner,
  repositoryViewFactory,
  scope = "all",
}) {
  const activeScope = normalizeCoverageInsightsScope(scope);
  return {
    "dead-code": () => {
      const report = runKnipReport();
      const result = runDeadCodePolicy({ report, scope: activeScope });
      return { result: { ...result, ...report[KNIP_ANALYSIS_METADATA], status: statusForAudit("dead-code", result), formatted: formatDeadCodeReport(result) }, readProvenance: "WORKTREE_LIVE" };
    },
    duplication: () => {
      const before = captureDuplicationBaselines(root);
      const result = runDuplicationPolicy({ scope: activeScope });
      const qualified = attachDuplicationBaselines(result, before, captureDuplicationBaselines(root));
      return { result: { ...qualified, status: statusForAudit("duplication", result), formatted: formatDuplicationReport(result) }, readProvenance: "WORKTREE_LIVE" };
    },
    "top-heavy": () => {
      const ref = auditedHead || "HEAD";
      const result = topHeavyRunner({ root, args: [`--ref=${ref}`, "--enforce", `--scope=${activeScope}`] });
      const view = repositoryViewFactory({ root, ref });
      const humanDecisions = readHumanDecisionsFromView(view);
      const humanDecisionsByFile = buildHumanDecisionsByFile(humanDecisions.markdown);
      const enrichedResult = { ...result, evaluation: enrichTopHeavyEvaluation(result.evaluation, humanDecisionsByFile) };
      return { result: { ...enrichedResult, status: statusForAudit("top-heavy", enrichedResult) }, readProvenance: "COMMITTED_SNAPSHOT" };
    },
    complexity: async () => ({ result: await complexityRunner({ scope: activeScope }), readProvenance: "WORKTREE_LIVE", validate: isComplexityResult }),
    "type-safety": async () => ({ result: await typeSafetyRunner({ root, scope: activeScope }), readProvenance: "WORKTREE_LIVE", validate: isTypeSafetyResult }),
    hotspots: () => ({ result: hotspotsRunner({ root, auditedSha: auditedHead, reports: previousResults, scope: activeScope }), readProvenance: "COMMITTED_SNAPSHOT", validate: isHotspotsResult }),
    testability: () => ({ result: testabilityRunner({ root, auditedSha: auditedHead, scope: activeScope }), readProvenance: "MIXED", validate: isTestabilityResult }),
    structure: () => ({ result: structureRunner({ root, auditedSha: auditedHead, runId, scope: activeScope }), readProvenance: "COMMITTED_SNAPSHOT", validate: isStructureResult }),
    coverage: () => ({ result: coverageRunner({ root, auditedSha: auditedHead, duplicationReport: previousResults.duplication?.executionStatus === "FAIL" ? null : previousResults.duplication ?? null, scope: activeScope, baseRef: previousResults.baseRef ?? null, includeUncoveredElements: true }), readProvenance: "MIXED", validate: isCoverageResult, format: formatCoverageInsightsReport }),
    "coverage-duplication": async () => {
      const result = await coverageDuplicationRunner({
        root,
        auditedSha: auditedHead,
        scope: activeScope,
        ...coverageDuplicationOptions,
      });
      return {
        result,
        readProvenance: result?.provenance?.duplication?.readProvenance === "COMMITTED_SNAPSHOT" && result?.provenance?.coverage?.measurementStatus === "MEASURED"
          ? "COMMITTED_SNAPSHOT"
          : "MIXED",
        format: formatCoverageDuplicationReport,
      };
    },
    "scope-integrity": async () => {
      const result = await scopeIntegrityRunner({
        root,
        auditedSha: auditedHead,
        runId,
        toolReports: ["complexity", "maintainability", "cycles"].some((name) => previousResults[name])
          ? previousResults : null,
        scope: activeScope,
        ...scopeIntegrityOptions,
      });
      return {
        result,
        readProvenance: "MIXED",
        format: formatScopeIntegrityReport,
      };
    },
    "ui-density": () => ({ result: uiDensityRunner({ root, auditedSha: auditedHead, scope: activeScope }), readProvenance: "COMMITTED_SNAPSHOT", validate: isUiDensityResult, format: formatUiDensityReport }),
    cycles: async () => {
      const result = await cycleRunner({
        scope: activeScope,
        ...(auditedHead ? { expectedSha: auditedHead, requireVerifiedProvenance: true } : {}),
      });
      const skippedByPolicy = isQualityAuditSkippedByPolicy("cycles")
        && result?.status === "SKIPPED_BY_POLICY";
      const readProvenance = result?.report?.provenance?.verified === true
        ? "COMMITTED_SNAPSHOT"
        : "WORKTREE_LIVE";
      return skippedByPolicy
        ? { result, readProvenance: "NOT_RUN" }
        : { result, readProvenance, validate: isCycleResult };
    },
    maintainability: async () => ({ result: await maintainabilityRunner({ root, complexityReport: complexityResult ?? null, scope: activeScope }), readProvenance: "WORKTREE_LIVE", validate: isMaintainabilityResult }),
  };
}

function normalizeAuditExecution(audit, execution) {
  if (execution.validate && !execution.validate(execution.result)) {
    if (audit === "ui-density") {
      const fallback = buildUiDensityNotMeasured({
        auditedSha: execution.result?.auditedHead,
        scope: execution.result?.scope ?? "all",
        error: new QualityAuditError("Résultat ui-density absent ou malformé.", "MALFORMED_RESULT"),
      });
      return { ...fallback, formatted: formatUiDensityReport(fallback), readProvenance: execution.readProvenance };
    }
    return preserveMalformedAsyncResult(audit, execution.result);
  }
  const formatted = execution.format ? { formatted: execution.format(execution.result) } : {};
  return { ...execution.result, ...formatted, readProvenance: execution.readProvenance };
}

export async function executeAudit(
  audit,
  root,
  {
    auditedHead,
    runId,
    complexityRunner = runComplexityPolicy,
    cycleRunner = runCycleGate,
    maintainabilityRunner = runMaintainabilityAudit,
    typeSafetyRunner = runTypeSafetyAudit,
    hotspotsRunner = buildQualityHotspotsReport,
    testabilityRunner = buildQualityTestabilityReport,
    coverageRunner = buildCoverageInsightsReport,
    coverageDuplicationRunner = runCoverageDuplicationDiagnostic,
    coverageDuplicationOptions = {},
    scopeIntegrityRunner = runScopeIntegrityDiagnostic,
    scopeIntegrityOptions = {},
    structureRunner = buildQualityStructureFromRepository,
    uiDensityRunner = buildUiDensityReport,
    complexityResult = null,
    previousResults = {},
    topHeavyRunner = runTopHeavyPolicy,
    repositoryViewFactory = createRepositoryView,
    graphBuilder = undefined,
    scope = "all",
  } = {},
) {
  const activeScope = audit === "coverage-duplication"
    ? normalizeCoverageInsightsScope(scope)
    : audit === "scope-integrity"
      ? normalizeScopeIntegrityScope(scope)
      : normalizeQualityScope(scope);
  const executor = createAuditExecutors({
    root,
    auditedHead,
    complexityRunner,
    cycleRunner: graphBuilder ? (options) => cycleRunner({ ...options, graphBuilder }) : cycleRunner,
    maintainabilityRunner,
    typeSafetyRunner,
    hotspotsRunner,
    testabilityRunner,
    coverageRunner,
    coverageDuplicationRunner,
    coverageDuplicationOptions,
    scopeIntegrityRunner,
    scopeIntegrityOptions,
    structureRunner,
    uiDensityRunner,
    runId,
    complexityResult,
    previousResults,
    topHeavyRunner,
    repositoryViewFactory,
    scope: activeScope,
  })[audit];
  if (!executor) throw new QualityAuditError(`Unknown audit: ${audit}`, "INVALID_MODE");
  return normalizeAuditExecution(audit, await executor());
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
    console.log(`QUALITY_AUDIT_PHASE_${event} phase=${phase} rss=${current.rss} heapUsed=${current.heapUsed} heapTotal=${current.heapTotal} external=${current.external} peakRss=${peak.rss} peakHeapUsed=${peak.heapUsed} peakExternal=${peak.external} heapDelta=${current.heapUsed - before.heapUsed} rssDelta=${current.rss - before.rss}`);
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

async function executeAuditBatch(audits, { engine, root, snapshot, runId, scope = "all", coverageDuplicationOptions = {}, scopeIntegrityOptions = {} }) {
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
    const nativeResult = projection ? { ...raw, ...projection, status } : raw;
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

function addRadarProjection(results) {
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

function writeAuditManifests({ root, auditedHead, runId, generatedAt, results, fsApi, scope = "all", command = null, candidate = null }) {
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

function summarizeAuditStatus(manifests) {
  const statusPriority = ["FAIL", "SKIPPED_BY_POLICY", "PASS_WITH_GRACE"];
  return statusPriority.find((status) => manifests.some((entry) => entry.status === status)) ?? "PASS";
}

async function buildAggregateInputs({ root, auditedHead, runId, documentationRunner, architectureBuilder, structure }) {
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
  const result = {
    documentation,
    architecture: { ...architecture, structure: structure ?? null },
  };
  finishMemoryPhase();
  return result;
}

function writeAggregateArtifacts({ root, auditedHead, runId, generatedAt, manifests, overallStatus, overallAttention, documentation, architecture = null, orchestration = null, fsApi, scope = "all" }) {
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
    audits: manifests.map(({ audit, status, attentionRequired: attention, readProvenance, resultClass, applicationStatus, applicationAttentionRequired, applicationMeasurementStatus, applicationDiagnostics, transverseStatus, transverseAttentionRequired, transverseDiagnostics }) => ({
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
    ].join("\n") + "\n",
    fsApi,
  });
  return paths;
}

async function buildQualityProjection({ root, auditedHead, runId, generatedAt, architecture, fsApi }) {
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

async function retainRunArtifacts({ root, now, fsApi }) {
  try {
    return await retainQualityAuditArtifacts({ root, now, fsApi });
  } catch (error) {
    return { status: "FAIL", diagnostics: [`${error?.code ?? "RETENTION_FAILED"}: ${error?.message ?? String(error)}`], retainedSha: [], removedSha: [], migrated: [] };
  }
}

export async function runQualityAudit(mode, {
  orchestration = null,
  root = REPOSITORY_ROOT,
  snapshot = () => captureRepositorySnapshot({ root }),
  engine = executeAudit,
  architectureBuilder = buildArchitectureCouplingFromRepository,
  documentationRunner = buildDocumentationMaintainabilityReport,
  fsApi = fs,
  now = () => new Date().toISOString(),
  runId = randomUUID(),
  scope = "all",
  retainResults = true,
  coverageDuplicationOptions = {},
  scopeIntegrityOptions = {},
  command = null,
  candidate = null,
} = {}) {
  if (!AUDIT_MODES.includes(mode)) throw new QualityAuditError(`Mode d'audit inconnu. ${usage()}`, "INVALID_MODE");
  const audits = mode === "all" ? [...QUALITY_GATE_AUDITS, ...AUXILIARY_AUDITS] : [mode];
  const start = snapshot();
  const activeMarker = await beginActiveAudit({ root, auditedHead: start.auditedHead, runId, fsApi });

  try {
    const activeScope = mode === "coverage-duplication"
      ? normalizeCoverageInsightsScope(scope)
      : mode === "scope-integrity"
        ? normalizeScopeIntegrityScope(scope)
        : normalizeQualityScope(scope);
    const results = await executeAuditBatch(audits, { engine, root, snapshot: start, runId, scope: activeScope, coverageDuplicationOptions, scopeIntegrityOptions });
    if (mode === "all") addRadarProjection(results);

    const generatedAt = now();
    const manifests = writeAuditManifests({ root, auditedHead: start.auditedHead, runId, generatedAt, results, fsApi, scope: activeScope, command, candidate });
    const structureResult = results.find((entry) => entry.audit === "structure")?.result ?? null;
    if (!retainResults) {
      for (const entry of results) entry.result = null;
      for (const entry of manifests) entry.result = null;
      results.length = 0;
    }
    const evaluatedManifests = mode === "all" ? manifests.filter((entry) => QUALITY_GATE_AUDITS.includes(entry.audit)) : manifests;
    const overallStatus = orchestration
      ? orchestration.executionStatus === "FAIL" ? "FAIL" : orchestration.policyStatus
      : summarizeAuditStatus(evaluatedManifests);
    const overallAttention = manifests.some((entry) => entry.attentionRequired);
    let allPaths = null;
    let projectionPaths = null;
    let projectionStatus = mode === "all" ? "NOT_MEASURED" : null;
    let documentation = null;

    if (mode === "all") {
      const aggregate = await buildAggregateInputs({
        root,
        auditedHead: start.auditedHead,
        runId,
        documentationRunner,
        architectureBuilder,
        structure: structureResult,
      });
      documentation = aggregate.documentation;
      allPaths = writeAggregateArtifacts({
        root,
        auditedHead: start.auditedHead,
        runId,
        generatedAt,
        manifests,
        overallStatus,
        overallAttention,
        documentation,
        architecture: aggregate.architecture,
        orchestration,
        fsApi,
        scope: activeScope,
      });
      ({ projectionPaths, projectionStatus } = await buildQualityProjection({
        root,
        auditedHead: start.auditedHead,
        runId,
        generatedAt,
        architecture: aggregate.architecture,
        fsApi,
      }));
      if (!retainResults) aggregate.architecture = null;
    }

    const retention = await retainRunArtifacts({ root, now, fsApi });
    const resolvedScopeMeta = ["web", "mobile", "all"].includes(activeScope)
      ? scopeMetadata(activeScope)
      : { scope: activeScope, label: activeScope === "node" ? "Node" : "Python", roots: activeScope === "node" ? ["scripts", "apps/web/scripts"] : ["maintenance/python"], transverse: [] };
    return {
      mode,
      ...resolvedScopeMeta,
      runId,
      status: overallStatus,
      attentionRequired: overallAttention,
      auditedHead: start.auditedHead,
      allPaths,
      projectionPaths,
      projectionStatus,
      documentation,
      retention,
      results: manifests,
    };
  } finally {
    endActiveAudit(activeMarker, fsApi);
  }
}

// Profiles share the same producer results as the legacy artifact writer.
// The latter remains responsible for the established all/index file format.
export function persistQualityCheckpoint({ root, sha, runId, mode, options, results, reason }) {
  const paths = createAuditPaths({ root, auditedHead: sha, audit: QUALITY_PROFILES.includes(mode) ? `profile-${mode}` : mode, runId: `${runId}-checkpoint` });
  const manifest = { schemaVersion: 1, kind: "quality-producer-checkpoint", auditedHead: sha, runId,
    profile: mode, selectors: options, reason, status: "PARTIAL" };
  const report = { ...manifest, results: [...results] };
  writeAuditArtifactFiles({ paths, manifest, writeReport: (writeBuffer) => writeSerializedJsonInChunks(report, writeBuffer),
    summary: `# Quality checkpoint\n\n${reason}\n` });
  registerQualityAuditExport({ paths, status: "FAIL", orchestration: { contract: {
    requestedScope: { profile: mode, ...options }, analyzedScope: { sha, producers: [...results.keys()] },
    executionStatus: "FAIL", policyStatus: "NOT_MEASURED", completeness: "PARTIAL", limits: [reason],
  } } });
  return paths;
}

export function consolidateQualityCheckpoint(checkpoint, { sha, options, mode, requested }) {
  if (checkpoint?.kind !== "quality-producer-checkpoint" || checkpoint.auditedHead !== sha
    || checkpoint.profile !== mode || JSON.stringify(checkpoint.selectors) !== JSON.stringify(options)
    || !Array.isArray(checkpoint.results)) throw new Error("INCOMPATIBLE_QUALITY_CHECKPOINT");
  return consolidateQualityResults(new Map(checkpoint.results), requested,
    new Map(checkpoint.results).get("inventory")?.selection);
}

export async function runQualityProfile(mode, {
  root = REPOSITORY_ROOT,
  options = parseQualitySelectors([], mode),
  snapshot = () => captureRepositorySnapshot({ root }),
  runId = randomUUID(),
  engine = executeAudit,
  duplicationRunner = runDuplicationPolicy,
  duplicationProofLoader = loadDuplicationFromProof,
  persist = true,
  command = null,
  candidate = null,
} = {}) {
  const started = performance.now();
  const start = snapshot();
  const plan = planQualityAudit(mode, { scope: options.scope });
  if (options.measure && !plan.ordered.some((entry) => entry.id === "duplication")) {
    throw new QualityAuditError("--measure requires a profile or audit that includes duplication.", "INVALID_SELECTOR");
  }
  const runLegacy = async (id, { results, graph, selection }) => {
    const activeScope = ["web", "mobile", "all"].includes(options.scope) ? options.scope : "all";
    const uiFiles = mode === "ui" && !selection().targeted
      ? selection().files.filter((file) => matchesQualityTargets(file, ["ui"])) : null;
    const previousResults = Object.fromEntries([...results].map(([key, value]) => [key, value]));
    if (id === "duplication" && selection().targeted) {
      const files = selection().files;
      const scopes = duplicationScopesForFiles(files);
      // The selected corpus is live. A committed proof cannot cover local
      // changes to either selected files or their reference peers.
      const proof = git(["status", "--porcelain", "--untracked-files=normal"], root)
        ? null : duplicationProofLoader({ root, auditedSha: start.auditedHead });
      if (!proof && !options.measure) return { status: "SKIPPED_BY_POLICY", measurementStatus: "NOT_MEASURED", reason: "ATTESTED_DUPLICATION_PROOF_MISSING", results: [] };
      if (!scopes.length) return { status: "PASS", measurementStatus: "EXCLUDED_JUSTIFIED", reason: "NO_APPLICABLE_SELECTED_FILES", results: [] };
      const before = proof ? null : captureDuplicationBaselines(root);
      const nativeResult = proof ?? duplicationRunner({ scopes, justificationScopes: scopes, publicationRoot: null });
      const native = proof ? nativeResult : attachDuplicationBaselines(nativeResult, before, captureDuplicationBaselines(root));
      const projected = projectDuplicationOccurrences(native, files);
      const executionFailed = projected.results.some((entry) => entry.applicationComparison?.measurementValid !== true);
      const policyFailed = projected.results.some((entry) => entry.applicationComparison?.status === "FAIL");
      const failed = executionFailed || policyFailed;
      return { ...projected, status: failed ? "FAIL" : "PASS",
        executionStatus: executionFailed ? "FAIL" : "PASS",
        measurementStatus: executionFailed ? "NOT_MEASURED" : "PARTIAL", reason: "SELECTED_OCCURRENCES_ONLY",
        readProvenance: proof ? "ATTESTED_CANONICAL_PROOF" : "WORKTREE_LIVE", policyScope: "selected-occurrences" };
    }
    if (id === "duplication" && !options.measure) {
      const proof = duplicationProofLoader({ root, auditedSha: start.auditedHead });
      if (!proof) return { status: "SKIPPED_BY_POLICY", measurementStatus: "NOT_MEASURED", reason: "ATTESTED_DUPLICATION_PROOF_MISSING", results: [] };
      return {
        ...proof, scope: "all", measurementStatus: "MEASURED",
        status: proof.results.some((entry) => entry.comparison.status === "FAIL") ? "FAIL" : "PASS",
      };
    }
    if (id === "coverage-duplication" && !previousResults.duplication?.results?.length) {
      return { status: "SKIPPED_BY_POLICY", measurementStatus: "NOT_MEASURED", reason: "DUPLICATION_MEASUREMENT_UNAVAILABLE" };
    }
    if (id === "coverage-duplication" && previousResults.duplication?.evidenceScope === "SELECTED_FILES") {
      return { status: "SKIPPED_BY_POLICY", measurementStatus: "NOT_MEASURED", reason: "GLOBAL_DUPLICATION_METRICS_UNAVAILABLE" };
    }
    let firstCoverageRead = true;
    const coverageDuplicationRunner = (settings) => runCoverageDuplicationDiagnostic({
      ...settings, ...options, scope: activeScope,
      hasExplicitFiles: options.explicitFiles || options.explicitDirectories,
      coverageRunner: (args) => {
        if (firstCoverageRead) {
          firstCoverageRead = false;
          return previousResults.coverage;
        }
        return buildCoverageInsightsReport(args);
      },
      duplicationRunner: () => previousResults.duplication,
    });
    const selectedResult = selection().targeted || (uiFiles && ["maintainability", "ui-density"].includes(id))
      ? await runSelectedQualityAnalysis(id, { root, files: uiFiles ?? selection().files, complexityReport: previousResults.complexity ?? null })
      : null;
    const result = selectedResult ?? await engine(id, root, {
      auditedHead: start.auditedHead,
      runId,
      scope: id === "scope-integrity" ? options.scope
        : ["coverage", "coverage-duplication"].includes(id) && ["node", "python"].includes(options.scope) ? options.scope : activeScope,
      previousResults,
      complexityResult: previousResults.complexity ?? null,
      ...(id === "complexity" && (selection().targeted || uiFiles)
        ? { complexityRunner: (settings) => runComplexityPolicy({ ...settings,
          selectedFiles: (uiFiles ?? selection().files).filter((file) => matchesQualityTargets(file, ["application-typescript"])),
          fromRef: selection().baseSha }) }
        : {}),
      ...(id === "top-heavy" && selection().targeted
        ? { topHeavyRunner: (settings) => runTopHeavyPolicy({ ...settings,
          selectedFiles: selection().files.filter((file) => matchesQualityTargets(file, ["application-typescript"])) }) }
        : {}),
      ...(graph() ? { graphBuilder: () => graph() } : {}),
      ...(graph() ? { structureRunner: (settings) => buildQualityStructureFromRepository({ ...settings, importGraph: graph() }) } : {}),
      coverageDuplicationRunner,
      scopeIntegrityOptions: {
        view: results.get("inventory")?.selectionView ?? null,
        files: selection().targeted ? selection().files : options.files,
        hasExplicitFiles: selection().targeted || options.explicitFiles,
        changed: options.changed,
        baseRef: selection().targeted ? null : selection().baseSha,
      },
    });
    const status = result.error ? "FAIL" : statusForAudit(id, result);
    const hasMeasurementStatus = result.measurementStatus !== null && result.measurementStatus !== undefined;
    const nativeMeasured = !hasMeasurementStatus && hasNativeMeasurement(id, result);
    const measurementStatus = result.measurementStatus ?? (nativeMeasured ? "MEASURED" : "NOT_MEASURED");
    const normalizedMeasurement = measurementStatus === "MIXED" ? "PARTIAL"
      : measurementStatus === "MEASUREMENT_FAILED" ? "NOT_MEASURED"
        : measurementStatus === "MEASURED_NOT_RATCHETED" ? "MEASURED" : measurementStatus;
    const selectedEngine = (selection().targeted || uiFiles !== null) && ["top-heavy", "complexity", "maintainability", "type-safety", "ui-density", "file-naming", "identical-tests"].includes(id);
    const skipped = result.status === "SKIPPED_BY_POLICY" && isQualityAuditSkippedByPolicy(id);
    const malformed = !hasMeasurementStatus && !nativeMeasured && !result.error && !skipped;
    return { ...result, status, measurementStatus: normalizedMeasurement,
      ...(malformed ? { reason: "NATIVE_REPORT_UNVERIFIED" } : {}),
      executionStatus: result.error || malformed || measurementStatus === "MEASUREMENT_FAILED" || (id === "complexity" && result.diagnostics?.length) ? "FAIL" : "PASS",
      ...(selectedEngine ? { readProvenance: "WORKTREE_LIVE" } : {}),
      policyScope: selectedEngine ? "selected-files" : "repository" };
  };
  const execute = createQualityProducers({ root, auditedSha: start.auditedHead, runId, options, legacy: runLegacy });
  // Resolve directory paths before the plan runs, including producers without
  // inventory dependencies. An invalid selector must never start a global scan.
  if (options.explicitDirectories) execute.getSelection();
  const results = await executeQualityPlan(plan, async (id, context) => {
    const inventory = context.results.get("inventory");
    if (inventory?.selection?.targeted && inventory.selection.files.length === 0 && id !== "inventory") {
      return { measurementStatus: "EXCLUDED_JUSTIFIED", reason: "EMPTY_SELECTION" };
    }
    if (id !== "inventory" && inventory?.selection?.targeted
      && !inventory.selection.files.some((file) => matchesQualityTargets(file, context.producer.targets))) {
      return { measurementStatus: "EXCLUDED_JUSTIFIED", reason: "NO_APPLICABLE_SELECTED_FILES" };
    }
    return execute(id, context);
  });
  const selection = results.get("inventory")?.selection;
  const effectiveScope = ["web", "mobile"].includes(options.scope) ? options.scope : "all";
  for (const producer of plan.ordered) {
    const result = results.get(producer.id);
    if (producer.id === "inventory" || !result) continue;
    const producerSelection = mode === "ui" && ["complexity", "maintainability", "ui-density"].includes(producer.id) && !selection.targeted
      ? { ...selection, targeted: true, files: selection.files.filter((file) => matchesQualityTargets(file, ["ui"])) } : selection;
    result.analysisScope = describeQualityAnalysis(producer, result, producerSelection,
      ["coverage", "coverage-duplication", "scope-integrity"].includes(producer.id) ? options.scope : effectiveScope,
      results.get("import-graph")?.graph ?? null);
    result.selectionContract = describeQualitySelectors({ options, selection: producerSelection, producer, analysis: result.analysisScope });
    if (result.analysisScope.unmeasuredFiles?.length && result.measurementStatus === "MEASURED") {
      result.measurementStatus = "PARTIAL";
      result.reason = "APPLICABLE_FILES_NOT_MEASURED";
    }
  }
  let checkpointPaths = null;
  const checkpoint = (reason) => checkpointPaths ??= persistQualityCheckpoint({
    root, sha: start.auditedHead, runId, mode, options, results, reason,
  });
  if ([...results.values()].some((result) => result.executionStatus === "FAIL")) checkpoint("PRODUCER_FAILED");
  let consolidated;
  try {
    consolidated = consolidateQualityResults(results, plan.requested, results.get("inventory")?.selection);
  } catch (error) {
    checkpoint("CONSOLIDATION_FAILED");
    throw error;
  }
  if (consolidated.diagnostics.length) checkpoint("INVALID_FINDING_CONTRACT");
  const orchestration = {
    schemaVersion: 1,
    profile: mode,
    auditedSha: start.auditedHead,
    runId,
    selectors: options,
    selection: results.get("inventory")?.selection ?? null,
    specializedControls: mode === "all" ? QUALITY_SPECIALIZED_CONTROL_REFERENCES.map((reference) => {
      const e2ePolicy = reference.e2e ? resolveE2eCampaignPolicy({ eventName: "push" }) : null;
      return { ...reference,
        qualityFullStatus: e2ePolicy?.suspended ? "SUSPENDED / NOT_RUN" : "NOT_RUN",
        resultStatus: "NOT_MEASURED",
        reason: "REFERENCE_ONLY_NOT_EXECUTED_BY_QUALITY_FULL",
        ...(e2ePolicy ? { policyStatus: e2ePolicy.campaignStatus, suspensionEndDate: e2ePolicy.endDate } : {}),
      };
    }) : [],
    ...consolidated,
    ...(checkpointPaths ? { checkpointPaths } : {}),
  };
  if (selection?.issues?.length) {
    orchestration.completeness = "PARTIAL";
    if (orchestration.policyStatus !== "FAIL") orchestration.policyStatus = "NOT_MEASURED";
  }
  const candidateChanged = candidate && (candidate.sha !== start.auditedHead || snapshot().auditedHead !== start.auditedHead);
  if (candidateChanged) {
    orchestration.completeness = "PARTIAL";
    if (orchestration.policyStatus !== "FAIL") orchestration.policyStatus = "NOT_MEASURED";
  }
  orchestration.contract = auditMetadata({
    command, candidate: candidate ?? { sha: start.auditedHead, tree: null, worktree: "UNKNOWN" },
    requestedScope: { profile: mode, ...options },
    analyzedScope: orchestration.producers.map(({ id, analysisScope, selectionContract }) => ({ id, analysisScope, selectionContract })),
    durationMs: Math.round(performance.now() - started), executionStatus: orchestration.executionStatus,
    policyStatus: orchestration.policyStatus, completeness: orchestration.completeness,
    provenance: orchestration.producers.map(({ id, readProvenance, measurementStatus }) => ({
      id, readProvenance, measurementStatus, evidence: QUALITY_CATALOG[id]?.evidence ?? null,
    })), findings: orchestration.findings,
    exclusions: [...(orchestration.selection?.excluded ?? []), ...orchestration.producers
      .filter((producer) => producer.measurementStatus === "EXCLUDED_JUSTIFIED")
      .map(({ id, reason }) => ({ id, reason }))],
    limits: [...(candidateChanged ? ["CANDIDATE_CHANGED_DURING_AUDIT"] : []), ...(selection?.issues ?? []), ...orchestration.producers
      .filter((producer) => !isCompleteQualityMeasurement(producer.measurementStatus))
      .map(({ id, measurementStatus, reason }) => ({ id, measurementStatus, reason }))],
  });
  if (!persist) return orchestration;
  const scope = ["web", "mobile", "all"].includes(options.scope) ? options.scope : "all";
  if (mode === "all" && ["all", "web", "mobile"].includes(options.scope) && !options.changed && !options.explicitFiles && !options.explicitDirectories) {
    const graph = results.get("import-graph")?.graph;
    const boundary = results.get("architecture-boundary")?.boundary;
    const legacy = await runQualityAudit("all", {
      root, snapshot: () => start, runId, scope, orchestration, retainResults: false,
      engine: async (id) => results.get(id) ?? { status: "FAIL", error: { message: "Producer missing" } },
      documentationRunner: () => results.get("documentation-maintainability"),
      architectureBuilder: () => buildArchitectureCouplingProjection({ graph, boundary }),
    });
    if (legacy.projectionStatus === "FAIL") {
      orchestration.executionStatus = "FAIL";
      orchestration.completeness = "PARTIAL";
      orchestration.contract.executionStatus = "FAIL";
      orchestration.contract.completeness = "PARTIAL";
      orchestration.contract.limits.push("LEGACY_PROJECTION_FAILED");
    }
    // The legacy aggregate can exceed the export input limit and has a different
    // shape. Persist the consolidated contract separately for the canonical export.
    const exportPaths = createAuditPaths({ root, auditedHead: start.auditedHead, audit: "profile-all", runId });
    const contract = { ...orchestration.contract };
    delete contract.findings;
    const exportReport = { ...orchestration, contract };
    const exportStatus = orchestration.executionStatus === "FAIL" ? "FAIL" : orchestration.policyStatus;
    writeAuditArtifactFiles({
      paths: exportPaths,
      writeReport: (writeBuffer) => writeSerializedJsonInChunks(exportReport, writeBuffer),
      manifest: { schemaVersion: 1, audit: "profile-all", runId, auditedHead: start.auditedHead,
        status: exportStatus, executionStatus: orchestration.executionStatus,
        policyStatus: orchestration.policyStatus, completeness: orchestration.completeness },
      summary: `# Quality audit — all\n\n- Completeness: ${orchestration.completeness}\n- Execution: ${orchestration.executionStatus}\n- Policy: ${orchestration.policyStatus}\n`,
    });
    return { ...legacy, exportPaths, orchestration, status: exportStatus };
  }
  const audit = QUALITY_PROFILES.includes(mode) ? `profile-${mode}` : mode;
  const paths = createAuditPaths({ root, auditedHead: start.auditedHead, audit, runId });
  const status = orchestration.executionStatus === "FAIL" ? "FAIL" : orchestration.policyStatus;
  const manifest = { schemaVersion: 1, audit, runId, auditedHead: start.auditedHead, scope, status,
    requestedScope: orchestration.contract.requestedScope, ...(orchestration.selection?.targeted ? { selection: orchestration.selection } : {}),
    executionStatus: orchestration.executionStatus, policyStatus: orchestration.policyStatus,
    completeness: orchestration.completeness, exitCode: qualityAuditExitCode({ status, orchestration }, { strict: options.strict }),
    attentionRequired: status !== "PASS", readProvenance: "MIXED", resultClass: orchestration.completeness === "COMPLETE" ? "MEASURED" : "PARTIAL", generatedAt: new Date().toISOString() };
  writeAuditArtifactFiles({ paths, report: orchestration, manifest, summary: `# Quality audit — ${mode}\n\n- Completeness: ${orchestration.completeness}\n- Execution: ${orchestration.executionStatus}\n- Policy: ${orchestration.policyStatus}\n` });
  return { mode, scope, runId, auditedHead: start.auditedHead, status, orchestration, results: [], paths };
}

export function formatQualityAuditCliResult(result) {
  const lines = [
    `QUALITY_AUDIT_STATUS: ${result.status}`,
    `QUALITY_AUDIT_HEAD: ${result.auditedHead}`,
  ];
  for (const entry of result.results) {
    lines.push(`${entry.audit}: ${entry.status}; attention=${entry.attentionRequired}`);
    if (entry.applicationStatus) {
      lines.push(`${entry.audit}.application: ${entry.applicationStatus}; attention=${entry.applicationAttentionRequired}; measurement=${entry.applicationMeasurementStatus}`);
      for (const diagnostic of entry.applicationDiagnostics ?? []) lines.push(`${entry.audit}.application-diagnostic: ${diagnostic}`);
      lines.push(`${entry.audit}.transverse: ${entry.transverseStatus}; attention=${entry.transverseAttentionRequired}`);
      for (const diagnostic of entry.transverseDiagnostics ?? []) lines.push(`${entry.audit}.transverse-diagnostic: ${diagnostic}`);
    }
  }
  if (result.projectionStatus) lines.push(`QUALITY_AUDIT_PROJECTION_STATUS: ${result.projectionStatus}`);
  if (result.documentation) lines.push(`QUALITY_AUDIT_DOCUMENTATION: ${result.documentation.status}; attention=${result.documentation.attentionRequired}`);
  if (result.projectionPaths?.error) lines.push(`QUALITY_AUDIT_PROJECTION_ERROR: ${result.projectionPaths.error}`);
  if (result.retention?.diagnostics?.length) lines.push(`QUALITY_AUDIT_RETENTION: ${result.retention.status}; ${result.retention.diagnostics.join(", ")}`);
  if (result.orchestration) {
    lines.push(`QUALITY_AUDIT_COMPLETENESS: ${result.orchestration.completeness}`);
    lines.push(`QUALITY_AUDIT_EXECUTION: ${result.orchestration.executionStatus}`);
    lines.push(`QUALITY_AUDIT_POLICY: ${result.orchestration.policyStatus}`);
    for (const producer of result.orchestration.producers) lines.push(`${producer.id}: ${producer.measurementStatus}; policy=${producer.policyStatus}; execution=${producer.executionStatus}; ms=${producer.durationMs}`);
  }
  return lines;
}

export function qualityAuditExitCode(result, { strict = false } = {}) {
  return qualityResultExitCode(result, { strict });
}

function writeQualityAuditLines(lines) {
  for (const line of lines) {
    if (line.startsWith("QUALITY_AUDIT_PROJECTION_ERROR:") || line.startsWith("QUALITY_AUDIT_RETENTION:")) console.error(line);
    else console.log(line);
  }
}

async function runQualityProfileCli(args, mode) {
  try {
    if (args.filter((arg) => !arg.startsWith("--")).length !== 1) throw new Error("Un seul profil ou producteur est attendu.");
    const selectors = parseQualitySelectors(args, mode);
    if (selectors.measure && !planQualityAudit(mode, { scope: selectors.scope }).ordered.some((entry) => entry.id === "duplication")) {
      throw new QualityAuditError("--measure requires a profile or audit that includes duplication.", "INVALID_SELECTOR");
    }
    if (selectors.json) console.log = (...values) => console.error(...values);
    if (selectors.measure) prepareHeavyArtifactBudget({ root: REPOSITORY_ROOT });
    const result = await runQualityProfile(mode, { options: selectors,
      command: { executable: process.execPath, args: process.argv.slice(1), cwd: process.cwd() }, candidate: auditCandidate(REPOSITORY_ROOT) });
    registerQualityAuditExport(result);
    if (selectors.json) process.stdout.write(`${JSON.stringify(serialize(result))}\n`);
    else for (const line of formatQualityAuditCliResult(result)) console.log(line);
    process.exitCode = qualityAuditExitCode(result, { strict: selectors.strict });
  } catch (error) {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exitCode = 1;
  }
}

let profileCliHandled = false;
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const mode = args.find((arg) => !arg.startsWith("--"));
  if (args.includes("--help") || args.includes("--list")) {
    profileCliHandled = true;
    if (args.includes("--list")) {
      const catalog = describeAuditCatalog();
      console.log(JSON.stringify(catalog, null, args.includes("--json") ? 0 : 2));
    } else console.log(`${usage()}\n${auditContractHelp()}`);
  }
  const targeted = args.some((arg) => arg.startsWith("--") && !/^--scope=(?:all|web|mobile)$/.test(arg));
  const useProfile = QUALITY_PROFILES.includes(mode)
    || (supportedAuditModes().includes(mode) && !AUDIT_MODES.includes(mode))
    || (targeted && AUDIT_MODES.includes(mode));
  if (useProfile && !profileCliHandled) {
    profileCliHandled = true;
    await runQualityProfileCli(args, mode);
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url && !profileCliHandled) {
  try {
    parseQualitySelectors(process.argv.slice(2), process.argv.slice(2).find((arg) => !arg.startsWith("--")));
    if (process.argv.slice(2).filter((arg) => !arg.startsWith("--")).length !== 1) throw new Error("Un seul audit est attendu.");
    const mode = parseAuditMode();
    const runId = randomUUID();
    if (mode !== "coverage-duplication" && mode !== "scope-integrity") {
      prepareHeavyArtifactBudget({ root: REPOSITORY_ROOT });
    }
    const result = await runQualityAudit(mode, {
      runId,
      command: { executable: process.execPath, args: process.argv.slice(1), cwd: process.cwd() }, candidate: auditCandidate(REPOSITORY_ROOT),
      scope: parseAuditScope(process.argv.slice(2), mode),
      retainResults: false,
      ...(mode === "coverage-duplication" ? { coverageDuplicationOptions: parseCoverageDuplicationOptions() } : {}),
      ...(mode === "scope-integrity" ? { scopeIntegrityOptions: parseScopeIntegrityOptions() } : {}),
    });
    registerQualityAuditExport(result);
    writeQualityAuditLines(formatQualityAuditCliResult(result));
    if (result.status === "FAIL" || result.projectionStatus === "FAIL") process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

import { loadDuplicationFromProof } from "./coverage-duplication-diagnostic.mjs";

function supportedAuditModes() {
  return [...new Set([...AUDIT_MODES, ...Object.values(QUALITY_CATALOG).filter((entry) => !entry.internal).map((entry) => entry.id), ...QUALITY_PROFILES])];
}
