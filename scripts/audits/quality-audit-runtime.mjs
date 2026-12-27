import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { gitExecutable } from "../ci/git-executable.mjs";
import { QUALITY_GATE_AUDITS, AUXILIARY_AUDITS, AUDIT_MODES, REPOSITORY_ROOT, ACQUIRED_ARCHITECTURE_DECISIONS, QualityAuditError } from "./quality-audit-contract.mjs";
import { executeAudit } from "./quality-audit-execution.mjs";
import { attentionRequired, statusForAudit } from "./quality-audit-result-policy.mjs";
import { createAuditPaths, beginActiveAudit, endActiveAudit, writeAuditArtifactFiles } from "./quality-audit-storage.mjs";
import { isQualityAuditSkippedByPolicy, summarizeQualityAuditStatus } from "./quality-audit-policy.mjs";
import { QUALITY_CATALOG, QUALITY_PROFILES, executeQualityPlan, isCompleteQualityMeasurement, planQualityAudit, qualityMeasurementStatus } from "./quality-audit-catalog.mjs";
import {
  consolidateQualityResults,
  createQualityProducers,
  describeQualityAnalysis,
  describeQualitySelectors,
  matchesQualityTargets,
  parseQualitySelectors,
  qualifyNativeQualityResult,
  runSelectedQualityAnalysis,
} from "./quality-audit-producers.mjs";
import { auditCandidate, auditMetadata } from "./audit-contract.mjs";
import { hasNativeMeasurement, qualityResultExitCode } from "./quality-verdict.mjs";
import { captureDuplicationBaselines, attachDuplicationBaselines } from "./quality-finding-qualification.mjs";
import { duplicationScopesForFiles, projectDuplicationOccurrences } from "../checks/targeted-duplication.mjs";
import { runDuplicationPolicy } from "../checks/check-duplication.mjs";
import { runComplexityPolicy } from "../checks/check-complexity-policy.mjs";
import { runTopHeavyPolicy } from "../checks/check-top-heavy-files.mjs";
import { buildCoverageInsightsReport } from "../checks/check-coverage-insights.mjs";
import { normalizeCoverageInsightsScope } from "../checks/check-coverage-insights.mjs";
import { normalizeScopeIntegrityScope } from "./scope-integrity-diagnostic.mjs";
import { registerQualityAuditExport } from "./audit-export-inputs.mjs";
import { normalizeQualityScope } from "../checks/quality-scope.mjs";
import { scopeMetadata } from "../checks/quality-scope.mjs";
import { runCoverageDuplicationDiagnostic } from "./coverage-duplication-diagnostic.mjs";
import { loadDuplicationFromProof } from "./coverage-duplication-diagnostic.mjs";
import { buildQualityStructureFromRepository } from "../reports/quality-structure.mjs";
import { buildArchitectureCouplingFromRepository, buildArchitectureCouplingProjection } from "../reports/quality-file-index.mjs";
import { buildDocumentationMaintainabilityReport } from "./documentation-maintainability.mjs";
import { parseHumanDecisions } from "../reports/generate-modularity-radar.mjs";
import { resolveE2eCampaignPolicy } from "../ci/e2e-campaign-policy.mjs";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import { writeSerializedJsonInChunks } from "./json-stream.mjs";
import { serialize } from "./quality-audit-serialization.mjs";
import { qualitySummaryFindingLines } from "./quality-export-projection.mjs";
import { scopeCoverageSummary } from "./quality-scope-summary.mjs";
import { QUALITY_SPECIALIZED_CONTROL_REFERENCES } from "./quality-control-inventory.mjs";
import {
  beginQualityAuditMemoryPhase,
  addRadarProjection,
  buildAggregateInputs,
  executeAuditBatch,
  writeAggregateArtifacts,
  writeAuditManifests,
  buildQualityProjection,
  retainRunArtifacts,
} from "./quality-audit-aggregate.mjs";

function qualityAuditExitCode(result, { strict = false } = {}) {
  return qualityResultExitCode(result, { strict });
}

function usage() {
  const modes = [...new Set([...AUDIT_MODES, ...Object.values(QUALITY_CATALOG).filter((entry) => !entry.internal).map((entry) => entry.id), ...QUALITY_PROFILES])];
  return `Usage: npm run audit:quality -- <${modes.join("|")}> [--scope=web|mobile|node|python|sql|all]`;
}

function git(args, root) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

export function captureRepositorySnapshot({ root = REPOSITORY_ROOT, gitRunner = git } = {}) {
  const auditedHead = gitRunner(["rev-parse", "HEAD"], root);
  return { auditedHead };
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
      : summarizeQualityAuditStatus(evaluatedManifests);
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

// Keep the legacy all/index writer alongside shared producer projections.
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
      if (!proof && !options.measure) return { status: "NOT_MEASURED", measurementStatus: "NOT_MEASURED", reason: "ATTESTED_DUPLICATION_PROOF_MISSING", results: [] };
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
      if (!proof) return { status: "NOT_MEASURED", measurementStatus: "NOT_MEASURED", reason: "ATTESTED_DUPLICATION_PROOF_MISSING", results: [] };
      return {
        ...proof, scope: "all", measurementStatus: "MEASURED",
        status: proof.results.some((entry) => entry.comparison.status === "FAIL") ? "FAIL" : "PASS",
      };
    }
    if (id === "coverage-duplication" && !previousResults.duplication?.results?.length) {
      return { status: "NOT_MEASURED", measurementStatus: "NOT_MEASURED", reason: "DUPLICATION_MEASUREMENT_UNAVAILABLE" };
    }
    if (id === "coverage-duplication" && previousResults.duplication?.evidenceScope === "SELECTED_FILES") {
      return { status: "NOT_MEASURED", measurementStatus: "NOT_MEASURED", reason: "GLOBAL_DUPLICATION_METRICS_UNAVAILABLE" };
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
          selectedFiles: selection().files.filter((file) => matchesQualityTargets(file, ["top-heavy-source"])) }) }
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
  }, { fast: options.fast });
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
    // The legacy aggregate can exceed export limits; persist the consolidated contract separately.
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
  writeAuditArtifactFiles({
    paths,
    report: orchestration,
    manifest,
    summary: `# Quality audit — ${mode}\n\n- Completeness: ${orchestration.completeness}\n`
      + `- Execution: ${orchestration.executionStatus}\n- Policy: ${orchestration.policyStatus}\n`,
  });
  return { mode, scope, runId, auditedHead: start.auditedHead, status, orchestration, results: [], paths };
}
