#!/usr/bin/env node
/**
 * Génère le radar canonique de modularisation.
 *
 * Ce rapport orchestre des sources existantes. Il ne recalcule pas la
 * politique top-heavy et ne fusionne pas les gates de qualité en un score.
 * Les décisions et leurs justifications vivent dans le registre canonique
 * modularity-decisions.md et ne sont jamais recopiées dans le radar généré.
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  createRepositoryView,
  parseNamedOption,
  parseRepositoryRef,
  resolveRepositoryRef,
} from "../checks/repository-view.mjs";
import {
  collectMeasuredRows,
  TOP_HEAVY_SCAN_ROOTS,
} from "../checks/top-heavy-measurement.mjs";
import {
  isAboveHard,
  isAboveReview,
} from "../checks/top-heavy-policy.mjs";
import { getComplexityTarget } from "../checks/complexity-policy.mjs";
import { getRadarGroups } from "./analyze-heavy-files.mjs";
import { listFlatQualityArtifacts } from "../audits/quality-audit-storage.mjs";
import { DEFAULT_TOP, OUTPUT_PATH, QUALITY_AUDITS, SIGNAL_STATES } from "./modularity-radar-config.mjs";
import { readHumanDecisionsFromView } from "./modularity-radar-decisions.mjs";
import { buildRadarMarkdown } from "./modularity-radar-render.mjs";
export { MODULARITY_DECISIONS_PATH } from "./modularity-radar-config.mjs";
export { extractHumanDecisions, parseDecisionSummary, parseHumanDecisions, readHumanDecisionsFromView } from "./modularity-radar-decisions.mjs";
export { buildRadarMarkdown, compactSignalText } from "./modularity-radar-render.mjs";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const MODULARITY_SCAN_ROOTS = TOP_HEAVY_SCAN_ROOTS;

export function resolveRadarRef(ref, root = REPOSITORY_ROOT) {
  return resolveRepositoryRef(ref, root);
}

function signal(state, detail = "") {
  if (!SIGNAL_STATES.has(state)) throw new Error(`Signal inconnu: ${state}`);
  return { state, detail };
}

function normalizeFile(file) {
  const normalized = String(file ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
  if (normalized.startsWith("apps/web/") || normalized.startsWith("apps/mobile/") || normalized.startsWith("scripts/")) return normalized;
  if (normalized.startsWith("src/")) return `apps/web/${normalized}`;
  return normalized;
}

function addFileCount(counts, file, amount = 1) {
  const normalized = normalizeFile(file);
  if (normalized) counts.set(normalized, (counts.get(normalized) ?? 0) + amount);
}

function createEmptyCorrelationSignals(detail) {
  return {
    measured: false,
    detail,
    gateMeasured: { complexity: false, deadCode: false, duplication: false, cycles: false },
    complexityByFile: new Map(),
    deadCodeByFile: new Map(),
    cycleByFile: new Map(),
    duplicationByFile: new Map(),
  };
}

function createMeasuredCorrelationSignals({ complexityByFile = new Map(), deadCodeByFile = new Map(), cycleByFile = new Map(), duplicationByFile = new Map(), gateMeasured = {} }) {
  return {
    measured: true,
    detail: "mesures actuelles disponibles des gates quality:...",
    gateMeasured: {
      complexity: gateMeasured.complexity ?? true,
      deadCode: gateMeasured.deadCode ?? true,
      duplication: gateMeasured.duplication ?? true,
      cycles: gateMeasured.cycles ?? true,
    },
    complexityByFile,
    deadCodeByFile,
    cycleByFile,
    duplicationByFile,
  };
}

function occurrenceFiles(occurrence) {
  return [occurrence?.occurrenceA?.path, occurrence?.occurrenceB?.path]
    .map(normalizeFile)
    .filter(Boolean);
}

function addCurrentComplexityFindings(metrics, complexityByFile) {
  for (const metric of metrics ?? []) {
    const target = getComplexityTarget(metric.metric, metric.category);
    if (target !== null && metric.value > target) addFileCount(complexityByFile, metric.path);
  }
}

function addDeadCodeFindings(comparison, deadCodeByFile) {
  for (const finding of [
    ...(comparison?.newFindings ?? []),
    ...(comparison?.historicalActionableFindings ?? []),
  ]) addFileCount(deadCodeByFile, finding.file);
}

function addCycleFindings(cycleObjects, cycleByFile) {
  for (const cycle of cycleObjects ?? []) {
    for (const file of cycle?.files ?? []) addFileCount(cycleByFile, file);
  }
}

function addDuplicationFindings(results, justificationReport, duplicationByFile) {
  const qualified = new Set([
    ...(justificationReport?.classifications?.KEEP_INTENTIONAL ?? []),
    ...(justificationReport?.classifications?.NO_ACTION_NOISE ?? []),
  ]);
  for (const result of results ?? []) {
    for (const occurrence of result.occurrences ?? []) {
      const identity = `${result.scopeName}:${occurrence.fingerprint}`;
      if (qualified.has(identity)) continue;
      for (const file of occurrenceFiles(occurrence)) addFileCount(duplicationByFile, file);
    }
  }
}

export function createCorrelationSignalsFromAuditResults(resultsByAudit) {
  const complexity = resultsByAudit?.complexity;
  const deadCode = resultsByAudit?.["dead-code"];
  const duplication = resultsByAudit?.duplication;
  const cycles = resultsByAudit?.cycles;
  const topHeavy = resultsByAudit?.["top-heavy"];
  if (!topHeavy || !complexity?.result || !deadCode?.comparison || !Array.isArray(duplication?.results) || !Array.isArray(cycles?.cycleObjects)) {
    return createEmptyCorrelationSignals("les rapports courants des cinq gates ne sont pas disponibles");
  }

  const complexityByFile = new Map();
  const deadCodeByFile = new Map();
  const cycleByFile = new Map();
  const duplicationByFile = new Map();
  addCurrentComplexityFindings(complexity.metrics, complexityByFile);
  addDeadCodeFindings(deadCode.comparison, deadCodeByFile);
  const cyclesMeasured = cycles.status !== "SKIPPED_BY_POLICY";
  if (cyclesMeasured) addCycleFindings(cycles.cycleObjects, cycleByFile);
  addDuplicationFindings(duplication.results, duplication.justificationReport, duplicationByFile);
  return createMeasuredCorrelationSignals({
    complexityByFile,
    deadCodeByFile,
    cycleByFile,
    duplicationByFile,
    gateMeasured: { cycles: cyclesMeasured },
  });
}

function readFilesystemJson(root, relativePath) {
  try {
    return JSON.parse(readFileSync(path.join(root, ...relativePath.split("/")), "utf8"));
  } catch {
    return null;
  }
}

function qualityManifestIsCoherent(manifest, audit, auditedSha, runId = undefined) {
  return manifest
    && manifest.schemaVersion === 1
    && manifest.audit === audit
    && manifest.auditedHead === auditedSha
    && (runId === undefined || manifest.runId === runId);
}

function reportStatus(audit, report) {
  if (report?.error) return "FAIL";
  if (typeof report?.status === "string") return report.status;
  if (audit === "cycles" && typeof report?.gateStatus === "string") {
    if (report.gateStatus === "PASS") return "PASS";
    if (report.gateStatus === "SKIPPED_BY_POLICY") return "SKIPPED_BY_POLICY";
    return "FAIL";
  }
  return null;
}

function reportsMatchManifests(reports, manifests) {
  return QUALITY_AUDITS.every((audit) => {
    const measuredStatus = reportStatus(audit, reports[audit]);
    return !measuredStatus || !manifests[audit]?.status || measuredStatus === manifests[audit].status;
  });
}

function legacyQualityAuditRunIds(root, auditedSha) {
  const shaRoot = path.join(root, "artifacts", "quality-audits", auditedSha);
  let entries = [];
  try {
    entries = readdirSync(shaRoot, { withFileTypes: true });
  } catch {
    return [null];
  }
  return [null, ...entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)];
}

function readFlatQualityRun({ root, auditedSha, runId }) {
  const artifacts = listFlatQualityArtifacts({ root, auditedSha });
  const byKey = new Map(artifacts.filter((artifact) => artifact.runId === runId).map((artifact) => [`${artifact.audit}:${artifact.kind}`, artifact]));
  const reports = {};
  const manifests = {};
  const generatedAt = [];
  for (const audit of QUALITY_AUDITS) {
    const manifestArtifact = byKey.get(`${audit}:manifest`);
    const reportArtifact = byKey.get(`${audit}:report`);
    const manifest = manifestArtifact ? readFilesystemJson(root, path.relative(root, manifestArtifact.path).replaceAll("\\", "/")) : null;
    const report = reportArtifact ? readFilesystemJson(root, path.relative(root, reportArtifact.path).replaceAll("\\", "/")) : null;
    if (!qualityManifestIsCoherent(manifest, audit, auditedSha, runId ?? undefined) || !report) return null;
    generatedAt.push(Date.parse(manifest.generatedAt));
    manifests[audit] = manifest;
    reports[audit] = report;
  }
  if (!reportsMatchManifests(reports, manifests)) return null;
  return { reports, generatedAt: Math.max(...generatedAt) };
}

function readLegacyQualityRun({ root, auditedSha, runId }) {
  const reports = {};
  const manifests = {};
  const generatedAt = [];
  for (const audit of QUALITY_AUDITS) {
    const base = runId
      ? `artifacts/quality-audits/${auditedSha}/${runId}/${audit}`
      : `artifacts/quality-audits/${auditedSha}/${audit}`;
    const manifest = readFilesystemJson(root, `${base}/manifest.json`);
    const report = readFilesystemJson(root, `${base}/report.json`);
    if (!qualityManifestIsCoherent(manifest, audit, auditedSha, runId ?? undefined) || !report) return null;
    generatedAt.push(Date.parse(manifest.generatedAt));
    manifests[audit] = manifest;
    reports[audit] = report;
  }
  if (!reportsMatchManifests(reports, manifests)) return null;
  return { reports, generatedAt: Math.max(...generatedAt) };
}

export function loadQualityAuditArtifacts({ root = REPOSITORY_ROOT, auditedSha, runId } = {}) {
  if (!/^[0-9a-f]{40}$/i.test(auditedSha ?? "")) return createEmptyCorrelationSignals("RADAR_REF incomplet");
  const flatRunIds = [...new Set(listFlatQualityArtifacts({ root, auditedSha }).map((artifact) => artifact.runId))];
  const flatCandidates = (runId === undefined ? flatRunIds : [runId])
    .map((candidateRunId) => ({ runId: candidateRunId, run: readFlatQualityRun({ root, auditedSha, runId: candidateRunId }) }))
    .filter((candidate) => candidate.run)
    .sort((left, right) => right.run.generatedAt - left.run.generatedAt);
  if (flatCandidates[0]) return createCorrelationSignalsFromAuditResults(flatCandidates[0].run.reports);

  const legacyCandidates = (runId === undefined ? legacyQualityAuditRunIds(root, auditedSha) : [runId])
    .map((candidateRunId) => ({ runId: candidateRunId, run: readLegacyQualityRun({ root, auditedSha, runId: candidateRunId }) }))
    .filter((candidate) => candidate.run)
    .sort((left, right) => right.run.generatedAt - left.run.generatedAt);
  if (legacyCandidates[0]) return createCorrelationSignalsFromAuditResults(legacyCandidates[0].run.reports);
  return createEmptyCorrelationSignals(`preuve quality incomplète ou non stable pour ${auditedSha}`);
}

function signalForRow(row, correlations) {
  const signalFromMap = (map, gate) => correlations.gateMeasured?.[gate] === false
    ? signal("NOT_MEASURED", correlations.detail)
    : correlations.measured
    ? signal(map.has(row.file) ? "PRESENT" : "NONE", map.has(row.file) ? `${map.get(row.file)} finding(s) actuel(s)` : "")
    : signal("NOT_MEASURED", correlations.detail);
  return {
    size: isAboveReview(row)
      ? signal("PRESENT", isAboveHard(row) ? "HARD" : "REVIEW")
      : signal("NONE"),
    complexity: signalFromMap(correlations.complexityByFile, "complexity"),
    cycle: signalFromMap(correlations.cycleByFile, "cycles"),
    deadCode: signalFromMap(correlations.deadCodeByFile, "deadCode"),
    duplication: signalFromMap(correlations.duplicationByFile, "duplication"),
    testability: signal("NOT_MEASURED", "quality:coverage n'est pas attribuable ici au fichier candidat"),
  };
}

export function createRadarRows(rows, correlations) {
  return rows.map((row) => ({ ...row, signals: signalForRow(row, correlations) }));
}

export function createRadarReport({ root = REPOSITORY_ROOT, ref }) {
  const refInfo = resolveRadarRef(ref, root);
  const view = createRepositoryView({ root, ref: refInfo.resolved });
  const human = readHumanDecisionsFromView(view, { requireRegistry: refInfo.status === "CURRENT_AT_GENERATION" });
  const rows = collectMeasuredRows(view, MODULARITY_SCAN_ROOTS);
  const correlations = loadQualityAuditArtifacts({ root, auditedSha: refInfo.resolved });
  const radarRows = createRadarRows(rows, correlations).map((row) => ({
    ...row,
    ref: refInfo.resolved,
  }));
  const groups = getRadarGroups(rows);
  return { refInfo, view, rows, radarRows, correlations, humanDecisions: human.decisions, humanDecisionSource: human.sourcePath, ...groups };
}

export function main(args = process.argv.slice(2)) {
  try {
    const requestedRef = parseRepositoryRef(args);
    const refInfo = resolveRadarRef(requestedRef);
    const report = createRadarReport({ ref: requestedRef });
    const outputPath = path.resolve(REPOSITORY_ROOT, parseNamedOption(args, "output") ?? OUTPUT_PATH);
    const markdown = buildRadarMarkdown({
      report,
      refInfo,
      humanDecisions: report.humanDecisions,
      top: Number(parseNamedOption(args, "top") ?? DEFAULT_TOP),
    });

    if (args.includes("--write")) {
      if (refInfo.status !== "CURRENT_AT_GENERATION" && !args.includes("--allow-historical")) {
        throw new Error(`Ref ${refInfo.resolved} is ${refInfo.status}; --write exige --ref=HEAD ou --allow-historical.`);
      }
      writeFileSync(outputPath, markdown, "utf8");
      console.log(`Radar généré: ${outputPath}`);
    } else {
      console.log(`Radar de modularisation — REF=${refInfo.resolved} STATUS=${refInfo.status}`);
      console.log(`Mesurés: ${report.rows.length}; architectural: ${report.architectural.length}; tests: ${report.tests.length}; generated: ${report.generated.length}`);
      console.log("Mode lecture seule; utiliser --write pour actualiser le document.");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isDirectExecution) main();
