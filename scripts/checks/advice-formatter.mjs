import { getComplexityTarget } from "./complexity-policy.mjs";
import { FILE_KIND_POLICY } from "./top-heavy-policy.mjs";

const FAMILY_ORDER = ["top-heavy", "complexity", "functionLength", "duplication", "coverage", "cycles", "type-safety", "documentation-maintainability", "over-fragmentation"];

function finite(value) {
  return Number.isFinite(value) ? value : null;
}

function round(value, places = 2) {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}

function entry({ family, file, symbol = null, metric = null, current, threshold, delta, recommendedTarget, source, action, status = null, details = undefined }) {
  return { family, file, symbol, metric, current: finite(current), threshold: finite(threshold), delta: finite(delta),
    recommendedTarget: finite(recommendedTarget), source, action, ...(status ? { status } : {}), ...(details ? { details } : {}) };
}

function notMeasured(family, file, metric, action) {
  return entry({ family, file, metric, current: null, threshold: null, delta: null, recommendedTarget: null,
    source: "unavailable", status: "NOT_MEASURED", action });
}

export function cyclesAdvice({ file, status, cyclePath = null }) {
  if (status !== "MEASURED") return [notMeasured("cycles", file, "cycle", "mesure du graphe indisponible; aucun zéro n'est supposé")];
  if (!Array.isArray(cyclePath) || cyclePath.length < 2) return [];
  return [entry({ family: "cycles", file, symbol: cyclePath[0], metric: "cycle-edges", current: cyclePath.length - 1,
    threshold: null, delta: cyclePath.length - 1, recommendedTarget: null, source: "current-total",
    action: `${cyclePath.join(" -> ")}; couper au minimum 1 arête` })];
}

export function typeSafetyAdvice({ file, status, current = null, baseline = null, delta = null }) {
  if (status !== "MEASURED" || !current || !baseline || !delta) {
    return [notMeasured("type-safety", file, "any/as-unknown-as/non-null", "mesure syntaxique indisponible; aucun zéro n'est supposé")];
  }
  const categories = ["any", "doubleAssertion", "nonNull"];
  const total = categories.reduce((sum, key) => sum + current[key], 0);
  if (total === 0) return [];
  const summary = categories.map((key) => `${key} ${current[key]} (${delta[key] > 0 ? "+" : ""}${delta[key]})`).join(", ");
  return [entry({ family: "type-safety", file, metric: "unsafe-constructs", current: total, threshold: null,
    delta: categories.reduce((sum, key) => sum + delta[key], 0), recommendedTarget: null, source: "current-total",
    action: `${summary}; remplacer par des types explicites ou une garde validée`,
    details: { current, baseline, delta } })];
}

export function documentationMaintainabilityAdvice({ file, status, currentLines = null, thresholdLines = null,
  baselineLines = null, currentBytes = null, baselineBytes = null }) {
  if (status !== "MEASURED" || !Number.isFinite(currentLines) || !Number.isFinite(thresholdLines)) {
    return [notMeasured("documentation-maintainability", file, "markdown-size", "mesure de taille indisponible; aucun zéro n'est supposé")];
  }
  const overLines = currentLines - thresholdLines;
  if (overLines <= 0) return [];
  const deltaBytes = Number.isFinite(currentBytes) && Number.isFinite(baselineBytes) ? currentBytes - baselineBytes : null;
  const byteText = deltaBytes === null ? "Ko net inconnus" : `${(deltaBytes / 1024).toFixed(2)} Ko nets`;
  return [entry({ family: "documentation-maintainability", file, metric: "markdown-lines", current: currentLines,
    threshold: thresholdLines, delta: overLines, recommendedTarget: thresholdLines,
    source: Number.isFinite(baselineLines) ? "baseline" : "target",
    action: `réduire de ${overLines} ligne(s) au budget (${byteText}); budget en octets non défini` })];
}

export function overFragmentationAdvice({ file, findings = [], status = "MEASURED" }) {
  if (status !== "MEASURED") return [notMeasured("over-fragmentation", file, "active-signals", "analyse indisponible; aucun zéro n'est supposé")];
  return findings.flatMap((finding) => {
    const trivial = finding.rule === "TRIVIAL_WRAPPER" && finding.confidence === "high";
    const singleUse = finding.rule === "SINGLE_USE_TRIVIAL_HELPER" && finding.confidence === "medium" && finding.instructionCount === 1;
    const chain = finding.callChain;
    if ((!trivial && !singleUse) || !Array.isArray(chain) || chain.length < 2) return [];
    const direct = `${chain[0]} -> ${chain[1]}`;
    return [entry({ family: "over-fragmentation", file, symbol: finding.function, metric: finding.rule,
      current: finding.instructionCount, threshold: null, delta: 0, recommendedTarget: null, source: "current-total",
      action: `délégation directe ${direct}; examiner l'inlining` })];
  });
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

export function buildQualityAdvice({ files = [], complexity = {}, topHeavy = {}, gaming = {}, coverage = {}, cycles = {},
  typeSafety = {}, documentation = {}, overFragmentation = {} } = {}) {
  const attributed = new Set(files);
  const cycleMeasurements = new Map((cycles.cycleMeasurements ?? cycles.measurements ?? []).map((item) => [item.file, item]));
  const typeMeasurements = new Map((typeSafety.measurements ?? []).map((item) => [item.file, item]));
  const missingCycles = cycles.status === "NOT_APPLICABLE" ? [] : files
    .filter((file) => /\.(?:[cm]?[jt]sx?)$/i.test(file) && !cycleMeasurements.has(file))
    .map((file) => ({ file, status: "NOT_MEASURED" }));
  const missingTypeSafety = files.filter((file) => /^apps\/(?:web|mobile)\//.test(file)
    && /\.(?:[cm]?[jt]sx?)$/i.test(file) && !typeMeasurements.has(file))
    .map((file) => ({ file, status: "NOT_MEASURED" }));
  return sortQualityAdvice([
    ...adviceForTopHeavy(files, topHeavy),
    ...adviceForComplexity(files, complexity),
    ...adviceForDuplication(files, gaming),
    ...adviceForCoverage(files, coverage),
    ...[...(cycles.cycleMeasurements ?? cycles.measurements ?? []), ...missingCycles].filter((item) => attributed.has(item.file)).flatMap(cyclesAdvice),
    ...[...(typeSafety.measurements ?? []), ...missingTypeSafety].filter((item) => attributed.has(item.file)).flatMap(typeSafetyAdvice),
    ...(documentation.measurements ?? []).filter((item) => attributed.has(item.file)).flatMap(documentationMaintainabilityAdvice),
    ...(overFragmentation.measurements ?? []).filter((item) => attributed.has(item.file)).flatMap((item) => overFragmentationAdvice(item)),
  ]);
}

export function formatQualityAdvice(items = []) {
  return sortQualityAdvice(items).map((item) => {
    const target = item.symbol ? `${item.file}#${item.symbol}` : item.file;
    const current = item.current === null ? "unknown" : String(item.current);
    const threshold = item.threshold === null ? "unknown" : String(item.threshold);
    const delta = item.delta === null ? "distance inconnue" : `distance ${item.delta > 0 ? "+" : ""}${item.delta}`;
    const state = item.status === "NOT_MEASURED" ? " NOT_MEASURED;" : "";
    return `QUALITY_ADVICE [${item.family}] ${target} :${state} ${current} / ${threshold} (${delta}) — ${item.action}`;
  });
}
