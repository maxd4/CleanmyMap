#!/usr/bin/env node

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

import { buildCoverageInsightsReport, normalizeCoverageInsightsScope } from "../checks/check-coverage-insights.mjs";
import { REPORT_DEFINITIONS } from "../checks/prepare-sonarqube-coverage.mjs";
import { runDuplicationPolicy } from "../checks/check-duplication.mjs";
import {
  COVERAGE_METRICS,
  COVERAGE_PER_FILE_TOLERANCE_PP,
  COVERAGE_RISK_FAMILIES,
  COVERAGE_UNCLASSIFIED_RISK_DOMAIN,
  NODE_PYTHON_RISK_FAMILIES,
  classifyCoverageFile,
  getApplicableCoverageMetrics,
  isInstrumentableCoveragePath,
} from "../checks/coverage-policy.mjs";
import {
  DUPLICATION_SCOPES,
  duplicationRuntimeForPath,
  readJscpdFingerprints,
  readJscpdMetrics,
  readJscpdOccurrences,
  resolveDuplicationPath,
} from "../checks/duplication-policy.mjs";
import { evaluateReception, inferRuntimeScope } from "../checks/reception-gate.mjs";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";
import { readOfflineQualityRun } from "../reports/quality-file-index.mjs";
import {
  runScopeIntegrityDiagnostic,
  summarizeScopeIntegrityForIndex,
} from "./scope-integrity-diagnostic.mjs";

const RUNTIMES = Object.freeze(["web", "mobile", "node", "python"]);
const CRITICALITY_WEIGHTS = Object.freeze({
  security: 100,
  "security-authz-integrity": 100,
  "ci-migrations-publication": 100,
  business: 60,
  "api-persistence": 60,
  "business-api-persistence": 60,
  "other-node-python": 30,
  "new-code-non-critical": 30,
  "ui-presentational": 20,
  unclassified: 20,
  "mobile-global": 40,
});

function normalizePath(file) {
  return String(file ?? "").replaceAll("\\", "/").replace(/^\.\//, "").trim();
}

function defaultGit(args, root) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

export function resolveSelectedFiles({
  root = process.cwd(),
  scope = "all",
  files = null,
  hasExplicitFiles = false,
  baseRef = null,
  changed = false,
  gitRunner = defaultGit,
} = {}) {
  const activeScope = normalizeCoverageInsightsScope(scope);
  const explicitList = Array.isArray(files) ? files.map(normalizePath).filter(Boolean) : [];
  const selectionRequested = hasExplicitFiles || explicitList.length > 0 || Boolean(baseRef) || Boolean(changed);
  if (!selectionRequested) return null;

  let candidates = [...new Set(explicitList)];
  if (!hasExplicitFiles && explicitList.length === 0 && baseRef) {
    const diffOut = gitRunner(["diff", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", `${baseRef}..HEAD`], root);
    candidates = diffOut.split(/\r?\n/).map(normalizePath).filter(Boolean);
  } else if (!hasExplicitFiles && explicitList.length === 0 && changed) {
    const statusOut = gitRunner(["status", "--porcelain"], root);
    candidates = statusOut
      .split(/\r?\n/)
      .filter((line) => line.length >= 4)
      .map((line) => normalizePath(line.slice(3).split(" -> ").pop()))
      .filter(Boolean);
  }

  const unique = [...new Set(candidates)].sort((a, b) => a.localeCompare(b, "en"));
  if (activeScope === "all") return unique;
  return unique.filter((filePath) => duplicationRuntimeForPath(filePath, root) === activeScope);
}

function mergeLineRanges(intervals) {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  const merged = [{ startLine: sorted[0].startLine, endLine: sorted[0].endLine }];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = merged[merged.length - 1];
    const next = sorted[i];
    if (next.startLine <= prev.endLine) {
      prev.endLine = Math.max(prev.endLine, next.endLine);
    } else {
      merged.push({ startLine: next.startLine, endLine: next.endLine });
    }
  }
  return merged;
}

export function mergeDuplicationIntervals(occurrences = []) {
  if (!Array.isArray(occurrences) || occurrences.length === 0) {
    return {
      duplicatedLines: 0,
      duplicatedTokens: 0,
      rawCloneTokens: 0,
      tokenMeasurementMode: "EXACT",
      mergedIntervals: [],
    };
  }
  const sorted = [...occurrences]
    .filter((occ) => Number.isInteger(occ?.startLine) && Number.isInteger(occ?.endLine) && occ.endLine >= occ.startLine)
    .sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);

  if (sorted.length === 0) {
    return {
      duplicatedLines: 0,
      duplicatedTokens: 0,
      rawCloneTokens: 0,
      tokenMeasurementMode: "EXACT",
      mergedIntervals: [],
    };
  }

  let coveredMerged = [];
  let totalTokens = 0;
  let rawCloneTokens = 0;
  let hasOverlap = false;

  for (const occ of sorted) {
    const spanLines = occ.endLine - occ.startLine + 1;
    let overlappingLines = 0;
    for (const prev of coveredMerged) {
      const overlapStart = Math.max(occ.startLine, prev.startLine);
      const overlapEnd = Math.min(occ.endLine, prev.endLine);
      if (overlapEnd >= overlapStart) {
        overlappingLines += overlapEnd - overlapStart + 1;
      }
    }
    if (overlappingLines > 0) hasOverlap = true;
    const uncoveredLines = Math.max(0, spanLines - overlappingLines);
    const occTokens = Number.isFinite(occ.tokens) ? occ.tokens : 0;
    rawCloneTokens += occTokens;
    totalTokens += spanLines > 0 ? Math.round((uncoveredLines / spanLines) * occTokens) : 0;
    coveredMerged = mergeLineRanges([...coveredMerged, { startLine: occ.startLine, endLine: occ.endLine }]);
  }

  const duplicatedLines = coveredMerged.reduce((sum, interval) => sum + (interval.endLine - interval.startLine + 1), 0);
  return {
    duplicatedLines,
    duplicatedTokens: totalTokens,
    rawCloneTokens,
    tokenMeasurementMode: hasOverlap ? "ESTIMATED_UNIFORM_OVERLAP" : "EXACT",
    mergedIntervals: coveredMerged,
  };
}

function resolveNeededDuplicationScopes({ scope, targetFiles }) {
  if (!targetFiles || targetFiles.length === 0) {
    if (scope === "all") return Object.keys(DUPLICATION_SCOPES);
    return ["runtime", "tests", "fixtures/data"];
  }
  const needed = new Set();
  for (const filePath of targetFiles) {
    if (filePath.endsWith(".sql")) {
      needed.add("sql-tests");
    } else if (/\.(test|spec)\./.test(filePath) || /(?:^|\/)(?:test_[^/]+|[^/]+_test|conftest)\.py$/.test(filePath)) {
      needed.add("tests");
    } else if (/(?:^|\/)(?:data|fixtures|mocks)(?:\/|$)|\.(?:fixtures|test-fixtures|mocks)\./.test(filePath)) {
      needed.add("fixtures/data");
    } else {
      needed.add("runtime");
    }
  }
  return needed.size > 0 ? [...needed] : ["runtime", "tests"];
}

export function loadDuplicationFromProof({ root, auditedSha, fsApi = fs, proofValidator = validateDuplicationPublicationProof }) {
  if (!auditedSha) return null;
  try {
    const validated = proofValidator({ repositoryRoot: root, candidateSha: auditedSha });
    const proofDir = path.dirname(validated.proofFile);
    const results = [];
    for (const scopeEntry of validated.proof.scopes) {
      const jsonPath = path.join(proofDir, ...scopeEntry.report.jsonPath.split("/"));
      const sarifPath = path.join(proofDir, ...scopeEntry.report.sarifPath.split("/"));
      const report = JSON.parse(fsApi.readFileSync(jsonPath, "utf8"));
      const sarif = JSON.parse(fsApi.readFileSync(sarifPath, "utf8"));
      const occurrences = readJscpdOccurrences(report, sarif, scopeEntry.name);
      results.push({
        scopeName: scopeEntry.name,
        metrics: readJscpdMetrics(report),
        duplicates: report.duplicates ?? [],
        fingerprints: new Set(scopeEntry.fingerprints ?? readJscpdFingerprints(sarif)),
        occurrences,
        execution: scopeEntry.execution ?? null,
        qualifiedNewFingerprints: scopeEntry.qualifiedNewFingerprints ?? [],
        comparison: { status: scopeEntry.ratchetStatus, failures: scopeEntry.failures ?? [] },
      });
    }
    return {
      source: "PUBLICATION_PROOF",
      readProvenance: "COMMITTED_SNAPSHOT",
      proofFile: validated.proofFile,
      results,
      qualificationBaselines: validated.qualificationBaselines,
      justificationReport: validated.justificationReport ?? { status: "NOT_EXPOSED_BY_VALIDATED_PROOF", classifications: {}, stale: [] },
    };
  } catch {
    return null;
  }
}

function collectDuplicationByFile({ root, results }) {
  const byFile = new Map();
  const addOccurrence = (filePath, occ) => {
    const resolved = resolveDuplicationPath(filePath, root);
    if (!resolved) return;
    const list = byFile.get(resolved) ?? [];
    list.push(occ);
    byFile.set(resolved, list);
  };

  for (const scopeResult of results ?? []) {
    const scopeName = scopeResult.scopeName;
    const duplicates = scopeResult.duplicates ?? [];
    const occurrences = scopeResult.occurrences ?? [];
    occurrences.forEach((occ, index) => {
      const rawDup = duplicates[index] ?? null;
      const pathA = resolveDuplicationPath(occ.occurrenceA.path, root);
      const pathB = resolveDuplicationPath(occ.occurrenceB.path, root);
      const runtimeA = duplicationRuntimeForPath(pathA, root);
      const runtimeB = duplicationRuntimeForPath(pathB, root);
      const isCrossRuntime = runtimeA !== runtimeB;
      const tokens = Number.isInteger(rawDup?.tokens) ? rawDup.tokens : 0;

      addOccurrence(pathA, {
        scope: scopeName,
        fingerprint: occ.fingerprint,
        startLine: occ.occurrenceA.startLine,
        endLine: occ.occurrenceA.endLine,
        tokens,
        peerPath: pathB,
        peerStartLine: occ.occurrenceB.startLine,
        peerEndLine: occ.occurrenceB.endLine,
        peerRuntime: runtimeB,
        isCrossRuntime,
      });
      addOccurrence(pathB, {
        scope: scopeName,
        fingerprint: occ.fingerprint,
        startLine: occ.occurrenceB.startLine,
        endLine: occ.occurrenceB.endLine,
        tokens,
        peerPath: pathA,
        peerStartLine: occ.occurrenceA.startLine,
        peerEndLine: occ.occurrenceA.endLine,
        peerRuntime: runtimeA,
        isCrossRuntime,
      });
    });
  }
  return byFile;
}

function runTargetedCoverageProducers({
  root,
  auditedSha,
  scope,
  coverageReport,
  targetFiles,
  baseRef,
  spawnFn = spawnSync,
  nodeExecutable = process.execPath,
}) {
  const targetRuntimes = scope === "all"
    ? (targetFiles
      ? [...new Set(targetFiles.map((f) => inferRuntimeScope(f)).filter(Boolean))]
      : RUNTIMES)
    : [scope];
  const actions = [];

  for (const runtime of targetRuntimes) {
    const existing = coverageReport.scopes?.find((entry) => entry.scope === runtime);
    if (existing?.state === "MEASURED") {
      actions.push({ runtime, status: "REUSED_ATTESTED", reason: "Fresh attested coverage already available." });
      continue;
    }

    let scriptPath = null;
    let args = [];
    if (runtime === "web") {
      scriptPath = path.join(root, "scripts", "ci", "run-targeted-web-coverage.mjs");
      const effectiveBaseRef = baseRef || auditedSha;
      const webFiles = (targetFiles ?? []).filter((f) => inferRuntimeScope(f) === "web");
      if (effectiveBaseRef && /^[0-9a-f]{40}$/i.test(effectiveBaseRef)) {
        args.push(`--base-ref=${effectiveBaseRef}`);
      }
      if (webFiles.length > 0) {
        args.push(`--zone-files=${webFiles.join(",")}`, "--measure-only");
      }
    } else if (runtime === "mobile") {
      scriptPath = path.join(root, "scripts", "ci", "run-mobile-coverage.mjs");
      args = ["--measure"];
    } else if (runtime === "node") {
      scriptPath = path.join(root, "scripts", "ci", "run-node-coverage.mjs");
      args = ["--measure"];
    } else if (runtime === "python") {
      scriptPath = path.join(root, "scripts", "ci", "run-python-coverage.mjs");
      args = ["--measure"];
    }

    if (!scriptPath) continue;
    const started = performance.now();
    const res = spawnFn(nodeExecutable, [scriptPath, ...args], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    const elapsedMs = Math.round(performance.now() - started);
    const ok = res.status === 0 && !res.error;
    actions.push({
      runtime,
      status: ok ? "MEASURED" : "FAILED",
      exitCode: res.status ?? null,
      elapsedMs,
      script: normalizePath(path.relative(root, scriptPath)),
      args,
    });
  }
  return actions;
}

function resolveFileTargets(filePath, runtime) {
  if (!RUNTIMES.includes(runtime)) return { riskCategory: null, minimum: null };
  const classification = runtime === "mobile"
    ? { domain: "mobile-global" }
    : classifyCoverageFile(filePath, { scope: runtime });
  const domain = classification.domain;
  if (runtime === "mobile") {
    return { riskCategory: domain, minimum: { statements: 80, lines: 80, branches: 70, functions: 80 } };
  }
  if (runtime === "node" || runtime === "python") {
    return {
      riskCategory: domain,
      minimum: NODE_PYTHON_RISK_FAMILIES[domain]?.minimum ?? NODE_PYTHON_RISK_FAMILIES["other-node-python"].minimum,
    };
  }
  const family = domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN
    ? COVERAGE_RISK_FAMILIES["new-code-non-critical"]
    : (COVERAGE_RISK_FAMILIES[domain] ?? COVERAGE_RISK_FAMILIES["new-code-non-critical"]);
  return { riskCategory: domain, minimum: family.minimum };
}

function buildCoverageBreakdown(coverageEntry, runtime, minimum) {
  const applicable = getApplicableCoverageMetrics(runtime);
  const metrics = {};
  for (const name of COVERAGE_METRICS) {
    if (!applicable.includes(name)) {
      metrics[name] = { covered: null, total: null, pct: null, nominalTarget: null, acceptedFloor: null, status: "NOT_APPLICABLE" };
      continue;
    }
    const raw = coverageEntry?.metrics?.[name];
    const target = minimum?.[name] ?? null;
    const floor = target !== null ? Math.max(0, target - COVERAGE_PER_FILE_TOLERANCE_PP) : null;
    if (!raw || raw.state !== "MEASURED" || !Number.isInteger(raw.total)) {
      metrics[name] = {
        covered: null,
        total: null,
        pct: null,
        nominalTarget: target,
        acceptedFloor: floor,
        status: raw?.state ?? "NOT_MEASURED",
      };
      continue;
    }
    const status = floor !== null && raw.pct < floor
      ? "UNDER_TARGET"
      : target !== null && raw.pct < target
        ? "PASS_WITH_TOLERANCE"
        : "PASS";
    metrics[name] = {
      covered: raw.covered,
      total: raw.total,
      pct: raw.pct,
      nominalTarget: target,
      acceptedFloor: floor,
      status,
    };
  }
  return metrics;
}

function isFileInAnalyzedDuplicationPerimeter(filePath, neededDupScopes = []) {
  const normalized = normalizePath(filePath);
  if (!normalized) return false;
  if (/(?:^|\/)(?:node_modules|\.next|\.expo|\.turbo|dist|build|generated|vendor|coverage|__snapshots__|\.venv|venv|__pycache__|\.pytest_cache|artifacts|documentation|CANDIDATS_LOT_[^/]+|candidates)(?:\/|$)/.test(normalized)) {
    return false;
  }
  if (/\.snap$/.test(normalized)) return false;
  if (normalized.endsWith(".sql")) {
    return neededDupScopes.includes("sql-tests")
      && (normalized.startsWith("apps/web/supabase/tests/") || normalized.startsWith("e2e/"));
  }
  if (!/\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|py)$/.test(normalized)) return false;
  const inSupportedRoot = normalized.startsWith("apps/web/src/")
    || normalized.startsWith("apps/web/scripts/")
    || normalized.startsWith("apps/web/data/")
    || normalized.startsWith("apps/mobile/")
    || normalized.startsWith("scripts/")
    || normalized.startsWith("maintenance/python/")
    || normalized.startsWith("e2e/");
  if (!inSupportedRoot) return false;
  const isTestFile = /\.(?:test|spec)\./.test(normalized) || /(?:^|\/)(?:test_[^/]+|[^/]+_test|conftest)\.py$/.test(normalized);
  if (isTestFile) return neededDupScopes.includes("tests");
  const isFixtureData = normalized.startsWith("apps/web/data/")
    || normalized.startsWith("apps/web/src/data/")
    || normalized.startsWith("apps/web/src/lib/data/")
    || normalized.startsWith("apps/web/src/fixtures/")
    || normalized.startsWith("scripts/data/")
    || normalized.startsWith("maintenance/python/src/fixtures/")
    || normalized.startsWith("apps/web/src/__tests__/support/")
    || normalized.startsWith("apps/mobile/tests/support/");
  if (isFixtureData) return neededDupScopes.includes("fixtures/data");
  return neededDupScopes.includes("runtime");
}

function validateRefreshedCoverageActions(actions, coverageReport) {
  for (const action of actions) {
    if (action.status !== "MEASURED") continue;
    const refreshed = coverageReport.scopes?.find((entry) => entry.scope === action.runtime);
    if (!refreshed || refreshed.state !== "MEASURED") action.status = "PRODUCER_REPORT_INVALID";
  }
}

function indexPreviousCoverage(map, scopes) {
  for (const scope of scopes) {
    for (const file of scope.files ?? []) {
      if (!map.has(file.path)) map.set(file.path, file);
    }
  }
}

function readPreviousCoverageMap({ root, auditedSha, baseRef = null, fsApi = fs, gitRunner = defaultGit }) {
  const auditsDir = path.join(root, "artifacts", "quality-audits");
  if (!fsApi.existsSync(auditsDir)) return { map: new Map(), referenceSha: null };
  const prevMap = new Map();
  try {
    const candidateShas = [];
    if (baseRef) {
      const resolvedBase = gitRunner(["rev-parse", "--verify", `${baseRef}^{commit}`], root);
      if (resolvedBase && resolvedBase !== auditedSha) candidateShas.push(resolvedBase);
    } else if (auditedSha && /^[0-9a-f]{40}$/i.test(auditedSha)) {
      const ancestors = gitRunner(["rev-list", "--max-count=10", `${auditedSha}^`], root)
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => /^[0-9a-f]{40}$/i.test(s));
      candidateShas.push(...ancestors);
    }
    for (const prevSha of candidateShas) {
      if (!fsApi.existsSync(path.join(auditsDir, prevSha))) continue;
      const run = readOfflineQualityRun({ root, auditedHead: prevSha, fsApi });
      const cov = run?.reports?.coverage;
      if (!cov?.scopes) continue;
      indexPreviousCoverage(prevMap, cov.scopes);
      if (prevMap.size > 0) return { map: prevMap, referenceSha: prevSha };
    }
  } catch {
    return { map: new Map(), referenceSha: null };
  }
  return { map: prevMap, referenceSha: null };
}

function readSeparateAuditTimings({ root, auditedSha, fsApi = fs }) {
  if (!auditedSha) return { status: "NOT_MEASURED", reason: "No audited SHA" };
  const shaRoot = path.join(root, "artifacts", "quality-audits", auditedSha);
  if (!fsApi.existsSync(shaRoot)) return { status: "NOT_MEASURED", reason: "No prior audit manifests for SHA" };
  const latestByAudit = {};
  for (const name of fsApi.readdirSync(shaRoot)) {
    const match = name.match(/^(coverage|duplication|all)--(.+)--manifest\.json$/);
    if (!match) continue;
    try {
      const manifest = JSON.parse(fsApi.readFileSync(path.join(shaRoot, name), "utf8"));
      const auditName = match[1];
      const existing = latestByAudit[auditName];
      if (!existing || String(manifest.generatedAt ?? "") > String(existing.generatedAt ?? "")) {
        latestByAudit[auditName] = manifest;
      }
    } catch {
      // Ignore malformed manifest
    }
  }
  return {
    status: Object.keys(latestByAudit).length > 0 ? "OBSERVED" : "NOT_MEASURED",
    manifestsFound: Object.keys(latestByAudit),
  };
}

function computePriorityScore({ riskCategory, coverageMetrics, receptionVerdict, duplication }) {
  const crit = CRITICALITY_WEIGHTS[riskCategory] ?? 20;
  let covDeficit = 0;
  if (receptionVerdict === "FAIL") covDeficit += 50;
  else if (receptionVerdict === "PASS_WITH_TOLERANCE") covDeficit += 15;
  else if (receptionVerdict === "NOT_MEASURED") covDeficit += 10;

  const pcts = Object.values(coverageMetrics)
    .map((m) => m.pct)
    .filter((v) => typeof v === "number");
  if (pcts.length > 0) {
    const minPct = Math.min(...pcts);
    covDeficit += Math.max(0, 100 - minPct) * 0.5;
  }

  const dupScore = Math.min(50, (duplication.duplicatedLines ?? 0) * 1.5)
    + (duplication.cloneCount ?? 0) * 5
    + (duplication.occurrences?.some((o) => o.isCrossRuntime) ? 15 : 0);

  return Math.round((crit + covDeficit + dupScore) * 100) / 100;
}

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

  const covStart = performance.now();
  const targetRuntimes = targetFiles
    ? [...new Set(targetFiles.map((f) => duplicationRuntimeForPath(f, root)).filter((r) => RUNTIMES.includes(r)))]
    : (activeScope === "all" ? [...RUNTIMES] : [activeScope]);
  const selectedReports = REPORT_DEFINITIONS.filter((def) => targetRuntimes.includes(def.scope));

  let coverageReport = selectedReports.length > 0
    ? coverageRunner({
      root,
      auditedSha,
      scope: activeScope,
      reports: selectedReports,
      baseRef,
      includeUncoveredElements: true,
      fsApi,
    })
    : { measurementStatus: "NOT_MEASURED", scopes: [] };

  let measurementActions = [];
  if (measure) {
    measurementActions = runTargetedCoverageProducers({
      root,
      auditedSha,
      scope: activeScope,
      coverageReport,
      targetFiles,
      baseRef,
      spawnFn,
    });
    if (measurementActions.some((a) => a.status === "MEASURED") && selectedReports.length > 0) {
      coverageReport = coverageRunner({
        root,
        auditedSha,
        scope: activeScope,
        reports: selectedReports,
        baseRef,
        includeUncoveredElements: true,
        fsApi,
      });
      validateRefreshedCoverageActions(measurementActions, coverageReport);
    }
  }
  const coverageMs = Math.round(performance.now() - covStart);

  const dupStart = performance.now();
  const neededDupScopes = resolveNeededDuplicationScopes({ scope: activeScope, targetFiles });
  let duplicationSource = loadDuplicationFromProof({ root, auditedSha, fsApi, proofValidator });
  if (!duplicationSource) {
    const scopedPublicationRoot = auditedSha
      ? path.join(root, "artifacts", "quality-audits", auditedSha, "jscpd-scoped")
      : null;
    const dupPolicyResult = duplicationRunner({
      publicationRoot: scopedPublicationRoot,
      scope: activeScope === "node" || activeScope === "python" ? "all" : activeScope,
      scopes: neededDupScopes,
    });
    const scopedResults = dupPolicyResult.results ?? [];
    const reportArtifacts = scopedResults
      .filter((entry) => entry?.reportArtifacts?.jsonPath && entry?.reportArtifacts?.sarifPath && fsApi.existsSync(entry.reportArtifacts.jsonPath) && fsApi.existsSync(entry.reportArtifacts.sarifPath))
      .map((entry) => ({
        scope: entry.scopeName,
        jsonPath: normalizePath(path.relative(root, entry.reportArtifacts.jsonPath)),
        sarifPath: normalizePath(path.relative(root, entry.reportArtifacts.sarifPath)),
        jsonSha256: createHash("sha256").update(fsApi.readFileSync(entry.reportArtifacts.jsonPath)).digest("hex"),
        sarifSha256: createHash("sha256").update(fsApi.readFileSync(entry.reportArtifacts.sarifPath)).digest("hex"),
        execution: entry.execution ?? null,
      }));
    let candidateTreeSha = null;
    let candidateTreeVerified = false;
    if (auditedSha && /^[0-9a-f]{40}$/i.test(auditedSha)) {
      try {
        candidateTreeSha = gitRunner(["rev-parse", `${auditedSha}^{tree}`], root).trim();
        const statusOut = gitRunner(["status", "--porcelain"], root);
        const dirtyFiles = statusOut
          .split(/\r?\n/)
          .filter((line) => line.length >= 4)
          .map((line) => normalizePath(line.slice(3).split(" -> ").pop()))
          .filter((file) => file && Boolean(duplicationRuntimeForPath(file, root)));
        candidateTreeVerified = Boolean(candidateTreeSha) && dirtyFiles.length === 0;
      } catch {
        candidateTreeSha = null;
        candidateTreeVerified = false;
      }
    }
    duplicationSource = {
      source: "JSCPD_SCOPED_RUN",
      readProvenance: candidateTreeVerified ? "COMMITTED_SNAPSHOT" : "WORKTREE_LIVE",
      toolVersion: dupPolicyResult.toolVersion ?? null,
      candidateTreeSha,
      candidateTreeVerified,
      reportArtifacts,
      results: scopedResults,
    };
  }
  const duplicationMs = Math.round(performance.now() - dupStart);

  const aggStart = performance.now();
  const coverageByFile = new Map();
  const coverageScopeStates = {};
  for (const s of coverageReport.scopes ?? []) {
    coverageScopeStates[s.scope] = s.state;
    for (const f of s.files ?? []) {
      coverageByFile.set(normalizePath(f.path), { ...f, scopeState: s.state });
    }
  }

  const duplicationByFile = collectDuplicationByFile({ root, results: duplicationSource.results });
  const { map: prevCoverageMap, referenceSha: prevReferenceSha } = readPreviousCoverageMap({ root, auditedSha, baseRef, fsApi, gitRunner });

  const allCandidatePaths = new Set();
  if (targetFiles) {
    for (const f of targetFiles) allCandidatePaths.add(f);
  } else {
    for (const f of coverageByFile.keys()) allCandidatePaths.add(f);
    for (const f of duplicationByFile.keys()) {
      if (activeScope === "all" || duplicationRuntimeForPath(f, root) === activeScope) {
        allCandidatePaths.add(f);
      }
    }
  }

  const fileEntries = [];
  for (const filePath of [...allCandidatePaths].sort((a, b) => a.localeCompare(b, "en"))) {
    const runtime = duplicationRuntimeForPath(filePath, root);
    const covEntry = coverageByFile.get(filePath) ?? null;
    const { riskCategory, minimum } = resolveFileTargets(filePath, runtime);
    const coverageMetrics = buildCoverageBreakdown(covEntry, runtime, minimum);
    const instrumentable = RUNTIMES.includes(runtime) && isInstrumentableCoveragePath(filePath, { scope: runtime });

    const rawOccurrences = duplicationByFile.get(filePath) ?? [];
    const mergedDup = mergeDuplicationIntervals(rawOccurrences);
    const fingerprints = [...new Set(rawOccurrences.map((o) => o.fingerprint).filter(Boolean))].sort();
    const homologueFiles = [...new Set(rawOccurrences.map((o) => o.peerPath).filter(Boolean))].sort();

    let receptionVerdict = "NOT_APPLICABLE";
    if (instrumentable) {
      if (!covEntry || covEntry.scopeState !== "MEASURED") {
        receptionVerdict = covEntry?.scopeState === "STALE_EVIDENCE" ? "STALE" : "NOT_MEASURED";
      } else {
        const receptionEval = evaluateReception({
          candidateSha: auditedSha ?? "0".repeat(40),
          expectedCandidateSha: auditedSha ?? "0".repeat(40),
          files: [{
            path: filePath,
            scope: runtime,
            after: Object.fromEntries(
              COVERAGE_METRICS.map((m) => [m, covEntry.metrics?.[m]?.state === "MEASURED" ? { covered: covEntry.metrics[m].covered, total: covEntry.metrics[m].total } : null]),
            ),
          }],
        });
        receptionVerdict = receptionEval.files?.[0]?.status ?? "NOT_MEASURED";
      }
    }

    const prevCov = prevCoverageMap.get(filePath) ?? null;
    const evolution = {
      coverage: prevCov
        ? {
          before: Object.fromEntries(COVERAGE_METRICS.map((m) => [m, prevCov.metrics?.[m]?.pct ?? null])),
          after: Object.fromEntries(COVERAGE_METRICS.map((m) => [m, coverageMetrics[m]?.pct ?? null])),
        }
        : null,
      duplication: {
        cloneCount: rawOccurrences.length,
        fingerprintsCount: fingerprints.length,
      },
    };

    const inDupPerimeter = isFileInAnalyzedDuplicationPerimeter(filePath, neededDupScopes);
    const dupHasError = duplicationSource.results.some((r) => r.execution?.status === "FAIL");
    const dupState = !inDupPerimeter
      ? "EXCLUDED_FROM_SCOPE"
      : dupHasError || duplicationSource.results.length === 0
        ? "NOT_MEASURED"
        : duplicationSource.source === "PUBLICATION_PROOF"
          ? "REUSED_PROOF"
          : "MEASURED";

    const duplicationSummary = {
      state: dupState,
      duplicatedLines: mergedDup.duplicatedLines,
      duplicatedTokens: mergedDup.duplicatedTokens,
      rawCloneTokens: mergedDup.rawCloneTokens,
      tokenMeasurementMode: mergedDup.tokenMeasurementMode,
      mergedIntervals: mergedDup.mergedIntervals,
      cloneCount: rawOccurrences.length,
      fingerprints,
      occurrences: rawOccurrences,
      homologueFiles,
    };

    const priorityScore = computePriorityScore({
      riskCategory,
      coverageMetrics,
      receptionVerdict,
      duplication: duplicationSummary,
    });

    fileEntries.push({
      path: filePath,
      runtime,
      riskCategory,
      instrumentable,
      coverage: {
        state: covEntry ? covEntry.scopeState : (instrumentable ? (coverageScopeStates[runtime] ?? "NOT_MEASURED") : "NOT_APPLICABLE"),
        ...coverageMetrics,
        uncovered: covEntry
          ? {
            lines: covEntry.uncoveredLines ?? [],
            functions: covEntry.uncoveredFunctions ?? [],
            branchLines: covEntry.uncoveredBranchLines ?? [],
            statements: covEntry.uncoveredStatements ?? null,
            detailedFunctions: covEntry.uncoveredDetailedFunctions ?? null,
            detailedBranches: covEntry.uncoveredDetailedBranches ?? null,
          }
          : null,
      },
      duplication: duplicationSummary,
      evolution,
      receptionVerdict,
      priorityScore,
    });
  }

  const rankedFiles = [...fileEntries]
    .sort((a, b) => b.priorityScore - a.priorityScore || a.path.localeCompare(b.path, "en"))
    .map((entry, idx) => ({ ...entry, priorityRank: idx + 1 }));

  const aggregationMs = Math.round(performance.now() - aggStart);
  const totalMs = Math.round(performance.now() - totalStart);
  const separateComparison = readSeparateAuditTimings({ root, auditedSha, fsApi });

  const anyProducerFailed = measurementActions.some((a) => a.status === "FAILED" || a.status === "PRODUCER_REPORT_INVALID");
  const anyDupFailed = duplicationSource.results.some((r) => r.execution?.status === "FAIL");
  const anyCovIncomplete = rankedFiles.some((f) => f.instrumentable && f.coverage.state !== "MEASURED");
  const anyDupIncomplete = rankedFiles.some((f) => f.duplication.state === "NOT_MEASURED");
  const measurementStatus = anyProducerFailed || anyDupFailed
    ? "FAILED"
    : (anyCovIncomplete || anyDupIncomplete ? "PARTIAL" : "MEASURED");
  const receptionStatus = measurementStatus !== "MEASURED"
    || rankedFiles.some((f) => f.receptionVerdict === "FAIL" || f.duplication.cloneCount > 0)
    ? "PARTIEL"
    : "TERMINÉ";
  const status = measurementStatus === "FAILED"
    ? "FAIL"
    : measurementStatus === "PARTIAL"
      ? "PARTIAL"
      : "PASS";

  let scopeIntegrity = null;
  try {
    const scopeReport = await runScopeIntegrityDiagnostic({
      root,
      auditedSha,
      scope: activeScope,
      ...(targetFiles ? { files: targetFiles, hasExplicitFiles: true } : {}),
      fsApi,
      gitRunner,
    });
    scopeIntegrity = summarizeScopeIntegrityForIndex(scopeReport);
  } catch {
    scopeIntegrity = null;
  }

  return {
    schemaVersion: 1,
    kind: "quality-coverage-duplication",
    status,
    measurementStatus,
    receptionStatus,
    blocking: false,
    scope: activeScope,
    auditedSha,
    ...(scopeIntegrity ? { scopeIntegrity } : {}),
    selection: {
      mode: targetFiles ? (hasExplicitFiles || files?.length ? "EXPLICIT_FILES" : baseRef ? "BASE_REF_DIFF" : "WORKTREE_CHANGED") : "SCOPE_ALL",
      empty: false,
      targetFiles,
      baseRef,
      measureRequested: measure,
      measurementActions,
    },
    provenance: {
      coverage: {
        measurementStatus: coverageReport.measurementStatus,
        scopes: coverageScopeStates,
        referenceSha: prevReferenceSha,
      },
      duplication: {
        source: duplicationSource.source,
        readProvenance: duplicationSource.readProvenance,
        scopesMeasured: neededDupScopes,
        candidateSha: auditedSha,
        ...(duplicationSource.candidateTreeSha ? { candidateTreeSha: duplicationSource.candidateTreeSha } : {}),
        ...(typeof duplicationSource.candidateTreeVerified === "boolean" ? { candidateTreeVerified: duplicationSource.candidateTreeVerified } : {}),
        ...(duplicationSource.toolVersion ? { toolVersion: duplicationSource.toolVersion } : {}),
        ...(Array.isArray(duplicationSource.reportArtifacts) ? { reportArtifacts: duplicationSource.reportArtifacts } : {}),
      },
    },
    summary: {
      totalFiles: rankedFiles.length,
      instrumentableFiles: rankedFiles.filter((f) => f.instrumentable).length,
      filesWithDuplication: rankedFiles.filter((f) => f.duplication.cloneCount > 0).length,
      crossRuntimeCloneFiles: rankedFiles.filter((f) => f.duplication.occurrences.some((o) => o.isCrossRuntime)).length,
      receptionCounts: {
        PASS: rankedFiles.filter((f) => f.receptionVerdict === "PASS").length,
        PASS_WITH_TOLERANCE: rankedFiles.filter((f) => f.receptionVerdict === "PASS_WITH_TOLERANCE").length,
        FAIL: rankedFiles.filter((f) => f.receptionVerdict === "FAIL").length,
        NOT_MEASURED: rankedFiles.filter((f) => f.receptionVerdict === "NOT_MEASURED" || f.receptionVerdict === "STALE").length,
      },
    },
    timing: {
      coverageMs,
      duplicationMs,
      aggregationMs,
      totalMs,
      comparisonToSeparateAudits: separateComparison,
    },
    files: rankedFiles,
  };
}

export function formatCoverageDuplicationReport(report) {
  const lines = [
    `COVERAGE_DUPLICATION_DIAGNOSTIC scope=${report.scope} files=${report.summary.totalFiles} dupFiles=${report.summary.filesWithDuplication} totalMs=${report.timing.totalMs}`,
    `  COVERAGE_STATUS: ${report.provenance.coverage.measurementStatus} (${Object.entries(report.provenance.coverage.scopes).map(([k, v]) => `${k}=${v}`).join(", ") || "none"})`,
    `  DUPLICATION_SOURCE: ${report.provenance.duplication.source} (${report.provenance.duplication.scopesMeasured.join(",")})`,
    ...(report.scopeIntegrity ? [`  SCOPE_INTEGRITY: ${report.scopeIntegrity.status} (evaluated=${report.scopeIntegrity.totalFilesEvaluated}, findings=${report.scopeIntegrity.totalFindings}, errors=${report.scopeIntegrity.errorFindings})`] : []),
    `  TIMING_MS: coverage=${report.timing.coverageMs} duplication=${report.timing.duplicationMs} aggregation=${report.timing.aggregationMs} total=${report.timing.totalMs}`,
  ];
  const top = (report.files ?? []).slice(0, 15);
  for (const f of top) {
    const covStr = f.coverage.lines?.pct !== null && f.coverage.lines?.pct !== undefined ? `${f.coverage.lines.pct}%` : f.coverage.state;
    lines.push(`  #${f.priorityRank} [${f.runtime}/${f.riskCategory ?? "n/a"}] ${f.path} | lines=${covStr} | dupLines=${f.duplication.duplicatedLines} clones=${f.duplication.cloneCount} | reception=${f.receptionVerdict} | score=${f.priorityScore}`);
  }
  return lines.join("\n");
}
