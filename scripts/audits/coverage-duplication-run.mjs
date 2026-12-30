#!/usr/bin/env node

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { buildCoverageInsightsReport, normalizeCoverageInsightsScope } from "../checks/check-coverage-insights.mjs";
import { REPORT_DEFINITIONS } from "../checks/prepare-sonarqube-coverage.mjs";
import { runDuplicationPolicy } from "../checks/check-duplication.mjs";
import { COVERAGE_METRICS, isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { duplicationRuntimeForPath } from "../checks/duplication-policy.mjs";
import { evaluateReception } from "../checks/reception-gate.mjs";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import { runScopeIntegrityDiagnostic, summarizeScopeIntegrityForIndex } from "./scope-integrity-diagnostic.mjs";
import {
  RUNTIMES,
  defaultGit,
  collectDuplicationByFile,
  loadDuplicationFromProof,
  mergeDuplicationIntervals,
  normalizePath,
  resolveNeededDuplicationScopes,
  resolveSelectedFiles,
} from "./coverage-duplication-evidence.mjs";
import {
  buildCoverageBreakdown,
  computePriorityScore,
  isFileInAnalyzedDuplicationPerimeter,
  readPreviousCoverageMap,
  readSeparateAuditTimings,
  resolveFileTargets,
  runTargetedCoverageProducers,
  validateRefreshedCoverageActions,
} from "./coverage-duplication-measurement.mjs";
export async function runCoverageDuplicationDiagnostic({
  root = process.cwd(),
  auditedSha = null,
  scope = "all",
  files = [],
  hasExplicitFiles = false,
  baseRef = null,
  changed = false,
  measure = false,
  fsApi = fs,
  coverageRunner = buildCoverageInsightsReport,
  duplicationRunner = runDuplicationPolicy,
  proofValidator = validateDuplicationPublicationProof,
  spawnFn = spawnSync,
  gitRunner = defaultGit,
} = {}) {
  const totalStart = performance.now();
  const activeScope = normalizeCoverageInsightsScope(scope);
  const targetFiles = resolveSelectedFiles({ root, scope: activeScope, files, hasExplicitFiles, baseRef, changed, gitRunner });

  if (Array.isArray(targetFiles) && targetFiles.length === 0) {
    const totalMs = Math.round(performance.now() - totalStart);
    return {
      schemaVersion: 1,
      kind: "quality-coverage-duplication",
      status: "EMPTY_SELECTION",
      measurementStatus: "NOT_MEASURED",
      receptionStatus: "NOT_APPLICABLE",
      blocking: false,
      scope: activeScope,
      auditedSha,
      selection: {
        mode: hasExplicitFiles || files?.length ? "EXPLICIT_FILES" : baseRef ? "BASE_REF_DIFF" : "WORKTREE_CHANGED",
        empty: true,
        targetFiles: [],
        baseRef,
        measureRequested: measure,
        measurementActions: [],
      },
      provenance: {
        coverage: { measurementStatus: "NOT_MEASURED", scopes: {}, referenceSha: null },
        duplication: { source: "NOT_RUN", readProvenance: "NOT_RUN", scopesMeasured: [] },
      },
      summary: {
        totalFiles: 0,
        instrumentableFiles: 0,
        filesWithDuplication: 0,
        crossRuntimeCloneFiles: 0,
        receptionCounts: { PASS: 0, PASS_WITH_TOLERANCE: 0, FAIL: 0, NOT_MEASURED: 0 },
      },
      timing: {
        coverageMs: 0,
        duplicationMs: 0,
        aggregationMs: 0,
        totalMs,
        comparisonToSeparateAudits: readSeparateAuditTimings({ root, auditedSha, fsApi }),
      },
      files: [],
    };
  }

  const measuredSources = loadCoverageAndDuplicationSources({
    root, auditedSha, activeScope, targetFiles, baseRef, measure, fsApi, coverageRunner,
    duplicationRunner, proofValidator, spawnFn, gitRunner,
  });

  return buildCoverageDuplicationResult({ root, auditedSha, activeScope, targetFiles, hasExplicitFiles, files, baseRef,
    measure, totalStart, fsApi, gitRunner, measuredSources });
}

async function buildCoverageDuplicationResult({ root, auditedSha, activeScope, targetFiles, hasExplicitFiles, files,
  baseRef, measure, totalStart, fsApi, gitRunner, measuredSources }) {
  const { coverageReport, measurementActions, coverageMs, neededDupScopes, duplicationSource, duplicationMs } = measuredSources;
  const aggStart = performance.now();
  const coverageScopeStates = Object.fromEntries((coverageReport.scopes ?? []).map((scope) => [scope.scope, scope.state]));
  const coverageByFile = new Map((coverageReport.scopes ?? []).flatMap((scope) => (scope.files ?? [])
    .map((entry) => [normalizePath(entry.path), { ...entry, scopeState: scope.state }])));
  const duplicationByFile = collectDuplicationByFile({ root, results: duplicationSource.results });
  const previous = readPreviousCoverageMap({ root, auditedSha, baseRef, fsApi, gitRunner });
  const fileEntries = buildCoverageFileEntries({ root, auditedSha, targetFiles, activeScope, coverageByFile,
    duplicationByFile, previousCoverage: previous.map, neededDupScopes, duplicationSource, coverageScopeStates });
  const rankedFiles = rankCoverageFileEntries(fileEntries);
  const aggregationMs = Math.round(performance.now() - aggStart);
  const totalMs = Math.round(performance.now() - totalStart);
  const measurementStatus = resolveMeasurementStatus(rankedFiles, measurementActions, duplicationSource);
  const scopeIntegrity = await readScopeIntegrity({ root, auditedSha, activeScope, targetFiles, fsApi, gitRunner });
  return {
    schemaVersion: 1, kind: "quality-coverage-duplication", status: measurementStatus.status,
    measurementStatus: measurementStatus.value, receptionStatus: measurementStatus.reception,
    blocking: false, scope: activeScope, auditedSha, ...(scopeIntegrity ? { scopeIntegrity } : {}),
    selection: {
      mode: targetFiles ? (hasExplicitFiles || files?.length ? "EXPLICIT_FILES" : baseRef ? "BASE_REF_DIFF" : "WORKTREE_CHANGED") : "SCOPE_ALL",
      empty: false, targetFiles, baseRef, measureRequested: measure, measurementActions,
    },
    provenance: {
      coverage: { measurementStatus: coverageReport.measurementStatus, scopes: coverageScopeStates,
        referenceSha: previous.referenceSha },
      duplication: {
        source: duplicationSource.source, readProvenance: duplicationSource.readProvenance,
        scopesMeasured: neededDupScopes, candidateSha: auditedSha,
        ...(duplicationSource.candidateTreeSha ? { candidateTreeSha: duplicationSource.candidateTreeSha } : {}),
        ...(typeof duplicationSource.candidateTreeVerified === "boolean" ? { candidateTreeVerified: duplicationSource.candidateTreeVerified } : {}),
        ...(duplicationSource.toolVersion ? { toolVersion: duplicationSource.toolVersion } : {}),
        ...(Array.isArray(duplicationSource.reportArtifacts) ? { reportArtifacts: duplicationSource.reportArtifacts } : {}),
      },
    },
    summary: summarizeCoverageFileEntries(rankedFiles),
    timing: { coverageMs, duplicationMs, aggregationMs, totalMs,
      comparisonToSeparateAudits: readSeparateAuditTimings({ root, auditedSha, fsApi }) },
    files: rankedFiles,
  };
}

function buildCoverageFileEntries({ root, auditedSha, targetFiles, activeScope, coverageByFile, duplicationByFile,
  previousCoverage, neededDupScopes, duplicationSource, coverageScopeStates }) {
  const candidatePaths = new Set(targetFiles ?? coverageByFile.keys());
  if (!targetFiles) for (const filePath of duplicationByFile.keys()) {
    if (activeScope === "all" || duplicationRuntimeForPath(filePath, root) === activeScope) candidatePaths.add(filePath);
  }
  return [...candidatePaths].sort((a, b) => a.localeCompare(b, "en")).map((filePath) => buildCoverageFileEntry({
    root, auditedSha, filePath, coverageByFile, duplicationByFile, previousCoverage, neededDupScopes,
    duplicationSource, coverageScopeStates,
  }));
}

function buildCoverageFileEntry({ root, auditedSha, filePath, coverageByFile, duplicationByFile, previousCoverage,
  neededDupScopes, duplicationSource, coverageScopeStates }) {
  const runtime = duplicationRuntimeForPath(filePath, root);
  const covEntry = coverageByFile.get(filePath) ?? null;
  const { riskCategory, minimum } = resolveFileTargets(filePath, runtime);
  const coverageMetrics = buildCoverageBreakdown(covEntry, runtime, minimum);
  const instrumentable = RUNTIMES.includes(runtime) && isInstrumentableCoveragePath(filePath, { scope: runtime });
  const rawOccurrences = duplicationByFile.get(filePath) ?? [];
  const mergedDup = mergeDuplicationIntervals(rawOccurrences);
  const fingerprints = [...new Set(rawOccurrences.map((occurrence) => occurrence.fingerprint).filter(Boolean))].sort();
  const homologueFiles = [...new Set(rawOccurrences.map((occurrence) => occurrence.peerPath).filter(Boolean))].sort();
  const receptionVerdict = resolveFileReception({ filePath, runtime, covEntry, instrumentable, auditedSha });
  const duplication = buildFileDuplicationSummary({ filePath, rawOccurrences, mergedDup, fingerprints, homologueFiles,
    neededDupScopes, duplicationSource });
  const previous = previousCoverage.get(filePath) ?? null;
  const evolution = {
    coverage: previous ? {
      before: Object.fromEntries(COVERAGE_METRICS.map((metric) => [metric, previous.metrics?.[metric]?.pct ?? null])),
      after: Object.fromEntries(COVERAGE_METRICS.map((metric) => [metric, coverageMetrics[metric]?.pct ?? null])),
    } : null,
    duplication: { cloneCount: rawOccurrences.length, fingerprintsCount: fingerprints.length },
  };
  return {
    path: filePath, runtime, riskCategory, instrumentable,
    coverage: {
      state: covEntry ? covEntry.scopeState : (instrumentable ? (coverageScopeStates[runtime] ?? "NOT_MEASURED") : "NOT_APPLICABLE"),
      ...coverageMetrics,
      uncovered: covEntry ? {
        lines: covEntry.uncoveredLines ?? [], functions: covEntry.uncoveredFunctions ?? [],
        branchLines: covEntry.uncoveredBranchLines ?? [], statements: covEntry.uncoveredStatements ?? null,
        detailedFunctions: covEntry.uncoveredDetailedFunctions ?? null,
        detailedBranches: covEntry.uncoveredDetailedBranches ?? null,
      } : null,
    },
    duplication, evolution, receptionVerdict,
    priorityScore: computePriorityScore({ riskCategory, coverageMetrics, receptionVerdict, duplication }),
  };
}

function resolveFileReception({ filePath, runtime, covEntry, instrumentable, auditedSha }) {
  if (!instrumentable) return "NOT_APPLICABLE";
  if (!covEntry || covEntry.scopeState !== "MEASURED") {
    return covEntry?.scopeState === "STALE_EVIDENCE" ? "STALE" : "NOT_MEASURED";
  }
  const reception = evaluateReception({
    candidateSha: auditedSha ?? "0".repeat(40), expectedCandidateSha: auditedSha ?? "0".repeat(40),
    files: [{ path: filePath, scope: runtime, after: Object.fromEntries(COVERAGE_METRICS.map((metric) => [metric,
      covEntry.metrics?.[metric]?.state === "MEASURED"
        ? { covered: covEntry.metrics[metric].covered, total: covEntry.metrics[metric].total } : null])) }],
  });
  return reception.files?.[0]?.status ?? "NOT_MEASURED";
}

function buildFileDuplicationSummary({ filePath, rawOccurrences, mergedDup, fingerprints, homologueFiles,
  neededDupScopes, duplicationSource }) {
  const inPerimeter = isFileInAnalyzedDuplicationPerimeter(filePath, neededDupScopes);
  const failed = duplicationSource.results.some((result) => result.execution?.status === "FAIL");
  const state = !inPerimeter ? "EXCLUDED_FROM_SCOPE"
    : failed || duplicationSource.results.length === 0 ? "NOT_MEASURED"
      : duplicationSource.source === "PUBLICATION_PROOF" ? "REUSED_PROOF" : "MEASURED";
  return {
    state, duplicatedLines: mergedDup.duplicatedLines, duplicatedTokens: mergedDup.duplicatedTokens,
    rawCloneTokens: mergedDup.rawCloneTokens, tokenMeasurementMode: mergedDup.tokenMeasurementMode,
    mergedIntervals: mergedDup.mergedIntervals, cloneCount: rawOccurrences.length, fingerprints,
    occurrences: rawOccurrences, homologueFiles,
  };
}

function rankCoverageFileEntries(fileEntries) {
  return [...fileEntries].sort((left, right) => right.priorityScore - left.priorityScore
    || left.path.localeCompare(right.path, "en")).map((entry, index) => ({ ...entry, priorityRank: index + 1 }));
}

function resolveMeasurementStatus(files, measurementActions, duplicationSource) {
  const failed = measurementActions.some((action) => ["FAILED", "PRODUCER_REPORT_INVALID"].includes(action.status))
    || duplicationSource.results.some((result) => result.execution?.status === "FAIL");
  const incomplete = files.some((file) => (file.instrumentable && file.coverage.state !== "MEASURED")
    || file.duplication.state === "NOT_MEASURED");
  const value = failed ? "FAILED" : incomplete ? "PARTIAL" : "MEASURED";
  const reception = value !== "MEASURED" || files.some((file) => file.receptionVerdict === "FAIL" || file.duplication.cloneCount > 0)
    ? "PARTIEL" : "TERMINÉ";
  return { value, reception, status: value === "FAILED" ? "FAIL" : value === "PARTIAL" ? "PARTIAL" : "PASS" };
}

function summarizeCoverageFileEntries(files) {
  const count = (predicate) => files.filter(predicate).length;
  const receptionCounts = Object.fromEntries(["PASS", "PASS_WITH_TOLERANCE", "FAIL"]
    .map((status) => [status, count((file) => file.receptionVerdict === status)]));
  receptionCounts.NOT_MEASURED = count((file) => ["NOT_MEASURED", "STALE"].includes(file.receptionVerdict));
  return {
    totalFiles: files.length, instrumentableFiles: count((file) => file.instrumentable),
    filesWithDuplication: count((file) => file.duplication.cloneCount > 0),
    crossRuntimeCloneFiles: count((file) => file.duplication.occurrences.some((occurrence) => occurrence.isCrossRuntime)),
    receptionCounts,
  };
}

async function readScopeIntegrity({ root, auditedSha, activeScope, targetFiles, fsApi, gitRunner }) {
  try {
    const report = await runScopeIntegrityDiagnostic({ root, auditedSha, scope: activeScope,
      ...(targetFiles ? { files: targetFiles, hasExplicitFiles: true } : {}), fsApi, gitRunner });
    return summarizeScopeIntegrityForIndex(report);
  } catch {
    return null;
  }
}

function loadCoverageAndDuplicationSources({ root, auditedSha, activeScope, targetFiles, baseRef, measure, fsApi,
  coverageRunner, duplicationRunner, proofValidator, spawnFn, gitRunner }) {
  const covStart = performance.now();
  const targetRuntimes = targetFiles
    ? [...new Set(targetFiles.map((file) => duplicationRuntimeForPath(file, root)).filter((runtime) => RUNTIMES.includes(runtime)))]
    : (activeScope === "all" ? [...RUNTIMES] : [activeScope]);
  const selectedReports = REPORT_DEFINITIONS.filter((definition) => targetRuntimes.includes(definition.scope));
  let coverageReport = selectedReports.length > 0
    ? coverageRunner({ root, auditedSha, scope: activeScope, reports: selectedReports, baseRef,
      includeUncoveredElements: true, fsApi })
    : { measurementStatus: "NOT_MEASURED", scopes: [] };
  let measurementActions = [];
  if (measure) {
    measurementActions = runTargetedCoverageProducers({ root, auditedSha, scope: activeScope, coverageReport,
      targetFiles, baseRef, spawnFn });
    if (measurementActions.some((action) => action.status === "MEASURED") && selectedReports.length > 0) {
      coverageReport = coverageRunner({ root, auditedSha, scope: activeScope, reports: selectedReports, baseRef,
        includeUncoveredElements: true, fsApi });
      validateRefreshedCoverageActions(measurementActions, coverageReport);
    }
  }
  const coverageMs = Math.round(performance.now() - covStart);
  const dupStart = performance.now();
  const neededDupScopes = resolveNeededDuplicationScopes({ scope: activeScope, targetFiles });
  const duplicationSource = loadDuplicationFromProof({ root, auditedSha, fsApi, proofValidator })
    ?? runScopedDuplication({ root, auditedSha, activeScope, neededDupScopes, fsApi, duplicationRunner, gitRunner });
  return { coverageReport, measurementActions, coverageMs, neededDupScopes, duplicationSource,
    duplicationMs: Math.round(performance.now() - dupStart) };
}

function runScopedDuplication({ root, auditedSha, activeScope, neededDupScopes, fsApi, duplicationRunner, gitRunner }) {
  const scopedPublicationRoot = auditedSha
    ? path.join(root, "artifacts", "quality-audits", auditedSha, "jscpd-scoped") : null;
  const result = duplicationRunner({ publicationRoot: scopedPublicationRoot,
    scope: activeScope === "node" || activeScope === "python" ? "all" : activeScope, scopes: neededDupScopes });
  const results = result.results ?? [];
  const reportArtifacts = results.filter((entry) => entry?.reportArtifacts?.jsonPath && entry?.reportArtifacts?.sarifPath
    && fsApi.existsSync(entry.reportArtifacts.jsonPath) && fsApi.existsSync(entry.reportArtifacts.sarifPath))
    .map((entry) => ({ scope: entry.scopeName,
      jsonPath: normalizePath(path.relative(root, entry.reportArtifacts.jsonPath)),
      sarifPath: normalizePath(path.relative(root, entry.reportArtifacts.sarifPath)),
      jsonSha256: createHash("sha256").update(fsApi.readFileSync(entry.reportArtifacts.jsonPath)).digest("hex"),
      sarifSha256: createHash("sha256").update(fsApi.readFileSync(entry.reportArtifacts.sarifPath)).digest("hex"),
      execution: entry.execution ?? null }));
  const candidateTree = verifyCandidateDuplicationTree(auditedSha, root, gitRunner);
  return { source: "JSCPD_SCOPED_RUN", readProvenance: candidateTree.verified ? "COMMITTED_SNAPSHOT" : "WORKTREE_LIVE",
    toolVersion: result.toolVersion ?? null, candidateTreeSha: candidateTree.sha, candidateTreeVerified: candidateTree.verified,
    reportArtifacts, results };
}

function verifyCandidateDuplicationTree(auditedSha, root, gitRunner) {
  if (!auditedSha || !/^[0-9a-f]{40}$/i.test(auditedSha)) return { sha: null, verified: false };
  try {
    const sha = gitRunner(["rev-parse", `${auditedSha}^{tree}`], root).trim();
    const dirtyFiles = gitRunner(["status", "--porcelain"], root).split(/\r?\n/)
      .filter((line) => line.length >= 4)
      .map((line) => normalizePath(line.slice(3).split(" -> ").pop()))
      .filter((file) => file && duplicationRuntimeForPath(file, root));
    return { sha, verified: Boolean(sha) && dirtyFiles.length === 0 };
  } catch {
    return { sha: null, verified: false };
  }
}

export function formatCoverageDuplicationReport(report) {
  const lines = [
    `COVERAGE_DUPLICATION_DIAGNOSTIC scope=${report.scope} files=${report.summary.totalFiles} dupFiles=${report.summary.filesWithDuplication} totalMs=${report.timing.totalMs}`,
    `  COVERAGE_STATUS: ${report.provenance.coverage.measurementStatus} (${Object.entries(report.provenance.coverage.scopes)
      .map(([k, v]) => `${k}=${v}`).join(", ") || "none"})`,
    `  DUPLICATION_SOURCE: ${report.provenance.duplication.source} (${report.provenance.duplication.scopesMeasured.join(",")})`,
    ...(report.scopeIntegrity ? [`  SCOPE_INTEGRITY: ${report.scopeIntegrity.status} (evaluated=${report.scopeIntegrity.totalFilesEvaluated}, findings=${report.scopeIntegrity.totalFindings}, errors=${report.scopeIntegrity.errorFindings})`] : []),
    `  TIMING_MS: coverage=${report.timing.coverageMs} duplication=${report.timing.duplicationMs} `
      + `aggregation=${report.timing.aggregationMs} total=${report.timing.totalMs}`,
  ];
  const top = (report.files ?? []).slice(0, 15);
  for (const f of top) {
    const covStr = f.coverage.lines?.pct !== null && f.coverage.lines?.pct !== undefined ? `${f.coverage.lines.pct}%` : f.coverage.state;
    lines.push(`  #${f.priorityRank} [${f.runtime}/${f.riskCategory ?? "n/a"}] ${f.path} `
      + `| lines=${covStr} | dupLines=${f.duplication.duplicatedLines} `
      + `clones=${f.duplication.cloneCount} | reception=${f.receptionVerdict} `
      + `| score=${f.priorityScore}`);
  }
  return lines.join("\n");
}
