const DUPLICATION_COMPARISON_STATUSES = new Set(["PASS", "PASS_WITH_GRACE", "FAIL"]);

export function transverseDuplicationAttentionRequired(result) {
  return (result.results ?? []).some((entry) =>
    (entry.metrics?.newClones ?? 0) > 0
    || entry.comparison?.failures?.length > 0
    || entry.comparison?.status === "PASS_WITH_GRACE"
  ) || (result.justificationReport?.staleKeepIntentional?.length ?? 0) > 0
    || (result.justificationReport?.staleNoActionNoise?.length ?? 0) > 0;
}

export function validateScopedDuplicationApplication(result) {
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

export function scopedDuplicationApplicationStatus(result) {
  const statuses = (result.results ?? []).map((entry) => entry.applicationComparison?.status);
  return statuses.includes("FAIL")
    ? "FAIL"
    : statuses.includes("PASS_WITH_GRACE") ? "PASS_WITH_GRACE" : "PASS";
}

export function statusForAudit(audit, result) {
  if (result?.status === "NOT_MEASURED") return "NOT_MEASURED";
  if (result?.status === "SKIPPED_BY_POLICY") return isQualityAuditSkippedByPolicy(audit) ? "SKIPPED_BY_POLICY" : "NOT_MEASURED";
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

export function isComplexityResult(result) {
  return Boolean(result)
    && (result.status === "PASS" || result.status === "FAIL")
    && Array.isArray(result.metrics)
    && Array.isArray(result.result?.failures)
    && Array.isArray(result.result?.reviews)
    && Array.isArray(result.result?.improvements)
    && Array.isArray(result.result?.stale);
}

export function isCycleResult(result) {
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

export function isMaintainabilityResult(result) {
  return Boolean(result)
    && (result.status === "PASS" || result.status === "FAIL")
    && result.kind === "quality-maintainability"
    && result.summary
    && Array.isArray(result.metrics)
    && Array.isArray(result.findings)
    && Array.isArray(result.diagnostics);
}

export function isTypeSafetyResult(result) {
  return Boolean(result)
    && (result.status === "PASS" || result.status === "FAIL")
    && result.kind === "quality-type-safety"
    && result.summary
    && Array.isArray(result.findings)
    && Array.isArray(result.diagnostics)
    && Array.isArray(result.coverage);
}

export function isHotspotsResult(result) {
  return Boolean(result)
    && result.kind === "quality-hotspots"
    && (result.status === "PASS" || result.status === "FAIL")
    && Array.isArray(result.files)
    && result.methodology
    && result.summary;
}

export function isTestabilityResult(result) {
  return Boolean(result)
    && result.kind === "quality-testability"
    && (result.status === "PASS" || result.status === "FAIL")
    && Array.isArray(result.domains)
    && Array.isArray(result.diagnostics)
    && result.summary;
}

export function isCoverageResult(result) {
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

export function isStructureResult(result) {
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

export function isUiDensityResult(result) {
  return Boolean(result)
    && result.kind === "quality-ui-density"
    && result.status === "PASS"
    && result.blocking === false
    && ["MEASURED", "MEASURED_WITH_LIMITS", "MEASUREMENT_FAILED"].includes(result.measurementStatus)
    && Array.isArray(result.files)
    && Array.isArray(result.diagnostics)
    && result.summary;
}

export function preserveMalformedAsyncResult(audit, result) {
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
import { parseHumanDecisions } from "../reports/generate-modularity-radar.mjs";
import { extractHumanDecisions } from "../reports/generate-modularity-radar.mjs";
import { hasBlockingDeadCodeFindings } from "../checks/dead-code-policy.mjs";
import { isQualityAuditSkippedByPolicy } from "./quality-audit-policy.mjs";
import { ACQUIRED_ARCHITECTURE_DECISIONS } from "./quality-audit-contract.mjs";
