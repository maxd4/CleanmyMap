import { getComplexityTarget } from "./complexity-policy.mjs";
import { FILE_KIND_POLICY } from "./top-heavy-policy.mjs";

const FAMILY_ORDER = ["top-heavy", "complexity", "functionLength", "duplication", "coverage"];

function finite(value) {
  return Number.isFinite(value) ? value : null;
}

function round(value, places = 2) {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}

function entry({ family, file, symbol = null, metric = null, current, threshold, delta, recommendedTarget, source, action }) {
  return { family, file, symbol, metric, current: finite(current), threshold: finite(threshold), delta: finite(delta),
    recommendedTarget: finite(recommendedTarget), source, action };
}

export function topHeavyAdvice({ file, currentLines, reviewLines, hardLines, baselineLines = null, kind = "runtime" }) {
  if (![currentLines, reviewLines, hardLines].every(Number.isFinite) || currentLines <= reviewLines) return null;
  const threshold = currentLines > hardLines ? hardLines : reviewLines;
  const durable = Math.floor(reviewLines * 0.8);
  const source = Number.isFinite(baselineLines) && baselineLines > reviewLines ? "baseline" : "new";
  return entry({ family: "top-heavy", file, metric: "lines", current: currentLines, threshold,
    delta: currentLines - threshold, recommendedTarget: durable, source,
    action: `${kind}: ramener le fichier à ${durable} lignes ou moins (marge durable de 20 % sous REVIEW)` });
}

export function complexityAdvice({ family = "complexity", file, symbol, metric, current, target, blockAbove, baselineValue = null }) {
  if (![current, target].every(Number.isFinite) || current <= target) return null;
  const durable = Number.isFinite(blockAbove) ? Math.floor(blockAbove * 0.75) : Math.floor(target * 0.75);
  const source = Number.isFinite(baselineValue) ? "baseline" : "new";
  return entry({ family, file, symbol, metric, current, threshold: target, delta: current - target,
    recommendedTarget: durable, source,
    action: Number.isFinite(blockAbove)
      ? `viser ${durable} ou moins; ${Math.max(0, blockAbove - current)} point(s) avant le seuil bloquant ${blockAbove}`
      : `viser ${durable} ou moins; distance au seuil bloquant inconnue` });
}

export function duplicationAdvice({ file, symbol = null, clones, duplicatedLines, mirrorFile = null, baselineClones = null,
  baselineDuplicatedLines = null, targetClones = null, targetDuplicatedLines = null }) {
  const current = finite(clones);
  const lines = finite(duplicatedLines);
  const threshold = finite(targetClones);
  const lineThreshold = finite(targetDuplicatedLines);
  if (current === null && lines === null) return null;
  const baselineKnown = Number.isFinite(baselineClones) || Number.isFinite(baselineDuplicatedLines);
  const targetKnown = threshold !== null || lineThreshold !== null;
  const source = baselineKnown ? "baseline" : targetKnown ? "target" : "new";
  const delta = current !== null && threshold !== null ? current - threshold
    : lines !== null && lineThreshold !== null ? lines - lineThreshold : null;
  const recommendedTarget = targetKnown ? (lineThreshold ?? threshold) : null;
  const mirror = mirrorFile ? `; miroir principal : ${mirrorFile}` : "";
  const action = delta !== null && delta > 0
    ? `résorber ${delta} clone(s)/ligne(s) au-delà de la cible${mirror}`
    : `qualifier les clones et préserver les justifications valides${mirror}`;
  return entry({ family: "duplication", file, symbol, metric: "clones/duplicatedLines", current: current ?? lines,
    threshold: threshold ?? lineThreshold, delta, recommendedTarget, source, action });
}

export function coverageAdvice({ file, symbol = null, metrics }) {
  const entries = [];
  const floorPct = 100 / 2;
  for (const metricName of ["statements", "branches", "functions", "lines"]) {
    const value = metrics?.[metricName];
    const covered = finite(value?.covered);
    const total = finite(value?.total);
    const pct = finite(value?.pct);
    if (covered === null || total === null || total < 1 || pct === null) {
      entries.push(entry({ family: "coverage", file, symbol, metric: metricName, current: null, threshold: floorPct,
        delta: null, recommendedTarget: floorPct, source: "target", action: "mesure inconnue; ne pas assimiler à 0" }));
      continue;
    }
    const missing = Math.max(0, Math.ceil(total * floorPct / 100) - covered);
    const gap = Math.max(0, round(floorPct - pct));
    if (gap === 0) continue;
    entries.push(entry({ family: "coverage", file, symbol, metric: metricName, current: pct, threshold: floorPct,
      delta: round(pct - floorPct), recommendedTarget: floorPct, source: "target",
      action: `combler ${gap} point(s), soit au moins ${missing} élément(s) couvert(s) sur ${total}` }));
  }
  return entries;
}

export function sortQualityAdvice(items = []) {
  return [...items].sort((a, b) => FAMILY_ORDER.indexOf(a.family) - FAMILY_ORDER.indexOf(b.family)
    || a.file.localeCompare(b.file, "en") || String(a.symbol ?? "").localeCompare(String(b.symbol ?? ""), "en")
    || String(a.metric ?? "").localeCompare(String(b.metric ?? ""), "en"));
}

function adviceForTopHeavy(files, report) {
  const attributed = new Set(files);
  const advice = [];
  for (const row of report.rows ?? []) {
    if (!attributed.has(row.file)) continue;
    const policy = FILE_KIND_POLICY[row.kind] ?? FILE_KIND_POLICY.runtime;
    const baseline = (report.beforeRows ?? []).find((item) => item.file === row.file);
    const item = topHeavyAdvice({ file: row.file, currentLines: row.lines, reviewLines: policy.review?.lines,
      hardLines: policy.hard?.lines, baselineLines: baseline?.lines, kind: row.kind });
    if (item) advice.push(item);
  }
  return advice;
}

function adviceForComplexity(files, report) {
  const attributed = new Set(files);
  const baselines = new Map((report.baseline?.entries ?? []).map((item) => [
    item.key ?? `${item.metric}:${item.path}:${item.functionIdentity}`, item,
  ]));
  const findings = [...(report.result?.failures ?? []), ...(report.result?.reviews ?? [])];
  const advice = [];
  for (const metric of report.metrics ?? []) {
    if (!attributed.has(metric.path)) continue;
    const target = getComplexityTarget(metric.metric, metric.category);
    if (target === null) continue;
    const item = complexityAdvice({ family: metric.metric, file: metric.path, symbol: metric.functionIdentity,
      metric: metric.metric, current: metric.value, target,
      blockAbove: findings.find((finding) => finding.key === metric.key)?.limit ?? null,
      baselineValue: baselines.get(metric.key)?.ceiling });
    if (item) advice.push(item);
  }
  return advice;
}

function adviceForDuplication(files, report) {
  const attributed = new Set(files);
  const advice = new Map();
  for (const finding of report.findings ?? []) {
    if (finding.code !== "normalized-added-clone" || !attributed.has(finding.path)) continue;
    const [left, right] = String(finding.evidence ?? "").split(" ~= ");
    const mirror = left === finding.path ? right?.split(";")[0] : left;
    const item = duplicationAdvice({ file: finding.path, clones: 1, duplicatedLines: null, mirrorFile: mirror || null });
    if (item) advice.set(`${item.file}\0${item.action}`, item);
  }
  return [...advice.values()];
}

function adviceForCoverage(files, report) {
  const attributed = new Set(files);
  return (report.measurements ?? []).filter((item) => attributed.has(item.file))
    .flatMap((measurement) => coverageAdvice({ file: measurement.file, metrics: measurement.metrics }));
}

export function buildQualityAdvice({ files = [], complexity = {}, topHeavy = {}, gaming = {}, coverage = {} } = {}) {
  return sortQualityAdvice([
    ...adviceForTopHeavy(files, topHeavy),
    ...adviceForComplexity(files, complexity),
    ...adviceForDuplication(files, gaming),
    ...adviceForCoverage(files, coverage),
  ]);
}

export function formatQualityAdvice(items = []) {
  return sortQualityAdvice(items).map((item) => {
    const target = item.symbol ? `${item.file}#${item.symbol}` : item.file;
    const current = item.current === null ? "unknown" : String(item.current);
    const threshold = item.threshold === null ? "unknown" : String(item.threshold);
    const delta = item.delta === null ? "distance inconnue" : `distance ${item.delta > 0 ? "+" : ""}${item.delta}`;
    return `QUALITY_ADVICE [${item.family}] ${target} : ${current} / ${threshold} (${delta}) — ${item.action}`;
  });
}
