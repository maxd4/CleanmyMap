import { formatDeadCodeReport, runDeadCodePolicy, runKnipReport, KNIP_ANALYSIS_METADATA } from "../checks/dead-code-policy.mjs";
import { formatDuplicationReport, runDuplicationPolicy } from "../checks/check-duplication.mjs";
import { runCycleGate } from "../checks/check-cycles.mjs";
import { runComplexityPolicy } from "../checks/check-complexity-policy.mjs";
import { runMaintainabilityAudit } from "../checks/check-maintainability.mjs";
import { runTypeSafetyAudit } from "../checks/check-type-safety.mjs";
import { buildCoverageInsightsReport, formatCoverageInsightsReport, normalizeCoverageInsightsScope } from "../checks/check-coverage-insights.mjs";
import { runCoverageDuplicationDiagnostic, formatCoverageDuplicationReport } from "./coverage-duplication-diagnostic.mjs";
import { formatScopeIntegrityReport, normalizeScopeIntegrityScope, runScopeIntegrityDiagnostic } from "./scope-integrity-diagnostic.mjs";
import { runTopHeavyPolicy } from "../checks/check-top-heavy-files.mjs";
import { createRepositoryView } from "../checks/repository-view.mjs";
import { readHumanDecisionsFromView } from "../reports/generate-modularity-radar.mjs";
import { buildQualityHotspotsReport, buildQualityTestabilityReport } from "../reports/quality-audit-signals.mjs";
import { buildQualityStructureFromRepository } from "../reports/quality-structure.mjs";
import { buildUiDensityNotMeasured, buildUiDensityReport, formatUiDensityReport } from "./ui-density.mjs";
import { isQualityAuditSkippedByPolicy } from "./quality-audit-policy.mjs";
import { normalizeQualityScope } from "../checks/quality-scope.mjs";
import { QualityAuditError } from "./quality-audit-contract.mjs";
import { captureDuplicationBaselines, attachDuplicationBaselines } from "./quality-finding-qualification.mjs";
import {
  buildHumanDecisionsByFile,
  enrichTopHeavyEvaluation,
  isComplexityResult,
  isCycleResult,
  isMaintainabilityResult,
  isTypeSafetyResult,
  isHotspotsResult,
  isTestabilityResult,
  isStructureResult,
  isCoverageResult,
  isUiDensityResult,
  preserveMalformedAsyncResult,
  statusForAudit,
} from "./quality-audit-result-policy.mjs";

function createCodeAuditExecutors({ root, activeScope, previousResults }) {
  return {
    "dead-code": () => {
      const report = runKnipReport();
      const result = runDeadCodePolicy({ report, scope: activeScope });
      return { result: { ...result, ...report[KNIP_ANALYSIS_METADATA], status: statusForAudit("dead-code", result), formatted: formatDeadCodeReport(result) }, readProvenance: "WORKTREE_LIVE" };
    },
    "over-fragmentation": async () => {
      const { buildOverFragmentationReport } = await import("./over-fragmentation-diagnostic.mjs");
      const report = buildOverFragmentationReport({ root, scope: activeScope,
        deadCodeReport: previousResults["dead-code"] ?? null, duplicationReport: previousResults.duplication ?? null });
      return { result: { ...report, status: "PASS", measurementStatus: "MEASURED", policyScope: "informational" }, readProvenance: "WORKTREE_LIVE" };
    },
    duplication: () => {
      const before = captureDuplicationBaselines(root);
      const result = runDuplicationPolicy({ scope: activeScope });
      const qualified = attachDuplicationBaselines(result, before, captureDuplicationBaselines(root));
      return { result: { ...qualified, status: statusForAudit("duplication", result), formatted: formatDuplicationReport(result) }, readProvenance: "WORKTREE_LIVE" };
    },
  };
}

function runTopHeavyAudit({ root, auditedHead, activeScope, topHeavyRunner, repositoryViewFactory }) {
  const ref = auditedHead || "HEAD";
  const result = topHeavyRunner({ root, args: [`--ref=${ref}`, "--enforce", `--scope=${activeScope}`] });
  const view = repositoryViewFactory({ root, ref });
  const humanDecisions = readHumanDecisionsFromView(view);
  const humanDecisionsByFile = buildHumanDecisionsByFile(humanDecisions.markdown);
  const enrichedResult = { ...result, evaluation: enrichTopHeavyEvaluation(result.evaluation, humanDecisionsByFile) };
  return { result: { ...enrichedResult, status: statusForAudit("top-heavy", enrichedResult) }, readProvenance: "COMMITTED_SNAPSHOT" };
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
    ...createCodeAuditExecutors({ root, activeScope, previousResults }),
    "top-heavy": () => runTopHeavyAudit({ root, auditedHead, activeScope, topHeavyRunner, repositoryViewFactory }),
    complexity: async () => ({ result: await complexityRunner({ scope: activeScope }), readProvenance: "WORKTREE_LIVE", validate: isComplexityResult }),
    "type-safety": async () => ({ result: await typeSafetyRunner({ root, scope: activeScope }), readProvenance: "WORKTREE_LIVE", validate: isTypeSafetyResult }),
    hotspots: () => ({ result: hotspotsRunner({ root, auditedSha: auditedHead, reports: previousResults, scope: activeScope }), readProvenance: "COMMITTED_SNAPSHOT", validate: isHotspotsResult }),
    testability: () => ({ result: testabilityRunner({ root, auditedSha: auditedHead, scope: activeScope }), readProvenance: "MIXED", validate: isTestabilityResult }),
    structure: () => ({ result: structureRunner({ root, auditedSha: auditedHead, runId, scope: activeScope }), readProvenance: "COMMITTED_SNAPSHOT", validate: isStructureResult }),
    coverage: () => ({
      result: coverageRunner({
        root,
        auditedSha: auditedHead,
        duplicationReport: previousResults.duplication?.executionStatus === "FAIL" ? null : previousResults.duplication ?? null,
        scope: activeScope,
        baseRef: previousResults.baseRef ?? null,
        includeUncoveredElements: true,
      }),
      readProvenance: "MIXED",
      validate: isCoverageResult,
      format: formatCoverageInsightsReport,
    }),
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
