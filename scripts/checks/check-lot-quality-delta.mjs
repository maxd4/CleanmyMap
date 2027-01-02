#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { analyzeQualityGaming, collectChangedRecords } from "./check-quality-gaming.mjs";
import { runComplexityPolicy, isComplexitySourcePath } from "./check-complexity-policy.mjs";
import { runTopHeavyPolicy } from "./check-top-heavy-files.mjs";
import { createRepositoryView } from "./repository-view.mjs";
import { collectMeasuredRows, measureContent } from "./top-heavy-measurement.mjs";
import { FILE_KIND_POLICY } from "./top-heavy-policy.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { runUnusedVars, runLotLint } from "./lot-quality-style.mjs";
import { detectNewDeadExports, detectNewImportCycles } from "./lot-quality-import-graph.mjs";
import { runCoverageFloor } from "./lot-quality-coverage.mjs";
import { runBaselineTighten } from "./lot-quality-baseline.mjs";
import { runTypeSafetyDelta } from "./lot-quality-type-safety.mjs";
import { withLotQualityLock } from "./lot-quality-queue.mjs";
import { buildQualityAdvice, formatQualityAdvice } from "./advice-formatter.mjs";
import { analyzeSources } from "../audits/over-fragmentation-diagnostic.mjs";
import { DOCUMENTATION_THRESHOLDS } from "../audits/documentation-maintainability.mjs";
import documentationBaseline from "../audits/documentation-maintainability-baseline.json" with { type: "json" };

function normalizedFiles(files) {
  return [...new Set(files.map((file) => file.replaceAll("\\", "/").replace(/^\.\//, "")))].sort();
}

function isAbove(value, threshold) {
  return threshold !== null && (value.lines > threshold.lines || value.bytes > threshold.bytes);
}

function beyondRatifiedMaximum(row, entry) {
  return row.lines > entry.maxLines || row.bytes > entry.maxBytes;
}

function identifyThresholdCrossing(row, previous, policy) {
  const hardCrossed = isAbove(row, policy.hard) && !isAbove(previous ?? { lines: 0, bytes: 0 }, policy.hard);
  if (hardCrossed) {
    return [{ file: row.file, kind: row.kind, metric: "top-heavy HARD", value: row, threshold: policy.hard }];
  }
  if (isAbove(row, policy.review) && !isAbove(previous ?? { lines: 0, bytes: 0 }, policy.review)) {
    return [{ file: row.file, kind: row.kind, metric: "top-heavy REVIEW", value: row, threshold: policy.review }];
  }
  return [];
}

function identifyRefactorMarginViolation(row, previous, policy) {
  if (!previous || !policy.review || !isAbove(previous, policy.review)) return [];
  if (row.lines >= previous.lines && row.bytes >= previous.bytes) return [];
  const margin = { lines: Math.floor(policy.review.lines * 0.8), bytes: Math.floor(policy.review.bytes * 0.8) };
  if (!isAbove(row, margin)) return [];
  return [{ file: row.file, kind: row.kind, metric: "top-heavy REVIEW refactor margin", value: row, threshold: margin }];
}

function identifyRatchetViolations(row, previous, allowed, review) {
  const violations = [];
  for (const [label, entry] of [["top-heavy HARD ratchet", allowed.get(row.file)], ["top-heavy REVIEW ratchet", review.get(row.file)]]) {
    if (!entry || !beyondRatifiedMaximum(row, entry)) continue;
    if (previous && beyondRatifiedMaximum(previous, entry)) continue;
    violations.push({ file: row.file, kind: row.kind, metric: label, value: row,
      threshold: { lines: entry.maxLines, bytes: entry.maxBytes } });
  }
  return violations;
}

function identifyTopHeavyRowViolations({ row, previous, allowed, review }) {
  const policy = FILE_KIND_POLICY[row.kind] ?? FILE_KIND_POLICY.runtime;
  const crossings = identifyThresholdCrossing(row, previous, policy);
  if (crossings.some((finding) => finding.metric === "top-heavy HARD")) return crossings;
  return [...crossings, ...identifyRefactorMarginViolation(row, previous, policy),
    ...identifyRatchetViolations(row, previous, allowed, review)];
}

export function identifyNewTopHeavyViolations({ beforeRows = [], afterRows = [], baseline = {}, evaluation = {}, qualityDeltaExemptionReason = "" }) {
  const before = new Map(beforeRows.map((row) => [row.file, row]));
  const allowed = new Map((baseline.allowed ?? []).map((entry) => [entry.path, entry]));
  const review = new Map((baseline.review ?? []).map((entry) => [entry.path, entry]));
  const violations = afterRows.flatMap((row) => identifyTopHeavyRowViolations({
    row, previous: before.get(row.file), allowed, review,
  }));

  const evaluatedPaths = new Set([
    ...(evaluation.ratchetViolations ?? []).map((row) => row.file),
    ...(evaluation.reviewRatchetViolations ?? []).map((row) => row.file),
  ]);
  const reason = String(qualityDeltaExemptionReason ?? "").trim();
  const evaluated = violations.filter((item) => !item.metric.includes("ratchet") || evaluatedPaths.has(item.file));
  const firstMargin = reason ? evaluated.find((item) => item.metric === "top-heavy REVIEW refactor margin") : null;
  return evaluated.filter((item) => item !== firstMargin);
}

const NEVER_EXEMPT_QUALITY_CODES = new Set(["gate-owner-modified", "active-doc-exclusion"]);
function normalizeQualityExemptions(exemptions, files) {
  if (exemptions === undefined) return [];
  if (!Array.isArray(exemptions)) throw new Error("LOT_QUALITY_EXEMPTIONS_INVALID: expected an array.");
  const allowedFiles = new Set(files);
  return exemptions.map((entry) => {
    const code = String(entry?.code ?? "").trim();
    const file = String(entry?.file ?? "").replaceAll("\\", "/").replace(/^\.\//, "").trim();
    const reason = String(entry?.reason ?? "").trim();
    if (!code || code === "*" || !file || file === "*" || !reason || !allowedFiles.has(file)) {
      throw new Error("LOT_QUALITY_EXEMPTION_INVALID: exact finding code, attributed file and non-empty reason are required.");
    }
    if (NEVER_EXEMPT_QUALITY_CODES.has(code)) throw new Error(`LOT_QUALITY_EXEMPTION_FORBIDDEN: ${code}.`);
    return { code, file, reason };
  });
}

function appendTopHeavyViolations(violations, warnings, topHeavy, qualityDeltaExemptionReason, strict) {
  for (const finding of identifyNewTopHeavyViolations({ beforeRows: topHeavy.beforeRows, afterRows: topHeavy.rows,
    baseline: topHeavy.baseline, evaluation: topHeavy.evaluation, qualityDeltaExemptionReason })) {
    const report = { family: "top-heavy", file: finding.file, line: null, metric: finding.metric,
      value: `${finding.value.lines} lines / ${finding.value.bytes} bytes`,
      threshold: `<= ${finding.threshold.lines} lines / ${finding.threshold.bytes} bytes`,
      reason: finding.metric === "top-heavy REVIEW refactor margin"
        ? `réduction depuis un dépassement REVIEW sans marge de 20 %; justifier l’exception via qualityDeltaExemptionReason dans commitCandidate pour la conserver dans la preuve d’attribution`
        : "new threshold crossing or ratified ceiling growth" };
    (strict ? violations : warnings).push(report);
  }
}

function appendGamingFindings(violations, warnings, gaming, qualityExemptions, files, legacyMarginReason, topHeavy, strict) {
  const exemptions = normalizeQualityExemptions(qualityExemptions, files);
  const exemptedFindings = [];
  for (const finding of gaming.findings ?? []) {
    const formatted = { family: `quality-gaming/${finding.code}`, file: finding.path, line: finding.line ?? null,
      metric: finding.family, value: null, threshold: null, reason: finding.message };
    if (NEVER_EXEMPT_QUALITY_CODES.has(finding.code)) {
      violations.push(formatted);
      continue;
    }
    const index = exemptions.findIndex((entry) => entry.code === finding.code && entry.file === finding.path);
    if (index >= 0) {
      exemptedFindings.push({ ...exemptions.splice(index, 1)[0], family: `quality-gaming/${finding.code}` });
      continue;
    }
    if (!strict) {
      warnings.push(formatted);
      continue;
    }
    violations.push(formatted);
  }
  if (legacyMarginReason) {
    const marginFindings = identifyNewTopHeavyViolations({ beforeRows: topHeavy.beforeRows, afterRows: topHeavy.rows,
      baseline: topHeavy.baseline, evaluation: topHeavy.evaluation }).filter((finding) => finding.metric === "top-heavy REVIEW refactor margin");
    if (marginFindings[0]) exemptedFindings.push({ code: "top-heavy-review-refactor-margin", file: marginFindings[0].file,
      reason: legacyMarginReason, family: "top-heavy" });
  }
  if (exemptions.length) throw new Error(`LOT_QUALITY_EXEMPTION_NOT_FOUND: ${exemptions.map((entry) => `${entry.code}@${entry.file}`).join(", ")}.`);
  return exemptedFindings;
}

function defaultTopHeavyRunner({ root, files, baseRef }) {
  const current = runTopHeavyPolicy({ root, args: ["--enforce"], selectedFiles: files });
  const baseView = createRepositoryView({ root, ref: baseRef });
  const baseFiles = files.filter((file) => baseView.isFile(file));
  const beforeRows = collectMeasuredRows({
    listFiles: () => baseFiles,
    readBinary: (file) => baseView.readBinary(file),
  }, ["selected"]);
  return { ...current, beforeRows };
}

function defaultComplexityRunner({ files, baseRef }) {
  return runComplexityPolicy({ selectedFiles: files, fromRef: baseRef });
}

function defaultGamingRunner({ root, files, baseRef }) {
  return analyzeQualityGaming(collectChangedRecords({ baseRef, files }, root));
}

const defaultUnusedVarsRunner = runUnusedVars;
const defaultLintRunner = runLotLint;
const defaultCyclesRunner = detectNewImportCycles;
const defaultDeadCodeRunner = detectNewDeadExports;
const defaultCoverageRunner = runCoverageFloor;
const defaultBaselineRunner = runBaselineTighten;
const MARKDOWN_FILE = /\.md$/i;
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/i;

function documentationMeasurements({ root, files, baseRef }) {
  const selected = files.filter((file) => MARKDOWN_FILE.test(file));
  if (!selected.length) return [];
  const base = createRepositoryView({ root, ref: baseRef });
  const budgets = new Map([...(documentationBaseline.currentGrowth ?? []), ...(documentationBaseline.existingOversized ?? [])]
    .map((item) => [item.path, item.maxLines]));
  return selected.map((file) => {
    const absolute = resolvePathWithinRoot(root, file, { label: "documentation advice file" });
    if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) return { file, status: "NOT_MEASURED" };
    const current = measureContent(fs.readFileSync(absolute));
    const baseBytes = base.isFile(file) ? base.readBinary(file) : Buffer.alloc(0);
    const previous = measureContent(baseBytes);
    return { file, status: "MEASURED", currentLines: current.lines,
      thresholdLines: budgets.get(file) ?? DOCUMENTATION_THRESHOLDS.surveillance,
      baselineLines: base.isFile(file) ? previous.lines : 0,
      currentBytes: current.bytes, baselineBytes: previous.bytes };
  });
}

function overFragmentationMeasurements({ root, files }) {
  const selected = files.filter((file) => SOURCE_FILE.test(file));
  if (!selected.length) return [];
  const sources = new Map(selected.flatMap((file) => {
    const absolute = resolvePathWithinRoot(root, file, { label: "over-fragmentation advice file" });
    return fs.existsSync(absolute) && fs.statSync(absolute).isFile() ? [[file, fs.readFileSync(absolute, "utf8")]] : [];
  }));
  const report = analyzeSources(sources);
  return selected.map((file) => ({ file, status: sources.has(file) ? "MEASURED" : "NOT_MEASURED",
    findings: (report.findings ?? []).filter((finding) => finding.file === file && !finding.status) }));
}

function appendFindings(violations, result, family) {
  const findings = result?.findings ?? [];
  for (const finding of findings) violations.push({
    family: finding.family ?? family,
    file: finding.file ?? "<lot>",
    line: finding.line ?? null,
    metric: finding.metric ?? family,
    value: finding.value ?? null,
    threshold: finding.threshold ?? null,
    reason: finding.reason ?? "review the targeted check result",
  });
  if (result?.status === "FAIL" && findings.length === 0) {
    violations.push({ family, file: "<lot>", line: null, metric: family, value: "FAIL", threshold: "PASS", reason: "runner failed without a detailed finding" });
  }
  if (result?.status === "NOT_MEASURED" && findings.length === 0) {
    violations.push({ family, file: "<lot>", line: null, metric: family, value: "NOT_MEASURED", threshold: "MEASURED", reason: "targeted evidence is unavailable" });
  }
}

export function lotQualityEvidence(report) {
  return { exemptedFindings: report.exemptedFindings, warnings: report.warnings, advice: report.advice };
}

export function formatLotQualityEvidence(report) {
  return `LOT_QUALITY_EVIDENCE_JSON=${JSON.stringify(lotQualityEvidence(report))}`;
}

export function formatLotQualityViolation(violation) {
  const location = `${violation.file}${violation.line ? `:${violation.line}` : ""}`;
  const value = violation.value ?? "n/a";
  const threshold = violation.threshold ?? "n/a";
  const action = String(violation.reason ?? "resolve the finding").replace(/\s+/g, " ").trim();
  return `${location} | ${violation.family}: ${violation.metric} | ${value} / ${threshold} | ${action}`;
}

function lotSelection(root, inputFiles, baseRef) {
  const files = normalizedFiles(inputFiles);
  if (files.length === 0) throw new Error("LOT_QUALITY_FILES_REQUIRED: pass the exact files attributed to this lot.");
  const resolvedBase = execFileSync("git", ["rev-parse", "--verify", "--end-of-options", `${baseRef}^{commit}`], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const existingFiles = files.filter((file) => {
    const absolute = resolvePathWithinRoot(root, file, { label: "lot quality file" });
    try { return fs.lstatSync(absolute).isFile(); }
    catch (error) { if (error?.code === "ENOENT") return false; throw error; }
  });
  return { files, resolvedBase, existingFiles, sourceFiles: existingFiles.filter(isComplexitySourcePath) };
}

function createTimedRunner(timingsEnabled, timings) {
  return async (name, runner, input) => {
    const started = process.hrtime.bigint();
    try { return await runner(input); }
    finally {
      if (timingsEnabled) timings.push({ engine: name, milliseconds: Number(process.hrtime.bigint() - started) / 1e6 });
    }
  };
}

async function runInitialEngines({ root, files, existingFiles, sourceFiles, resolvedBase, runners, timed }) {
  const [complexity, topHeavy, gaming, cycles, deadCode, baselineTighten] = await Promise.all([
    timed("complexity", runners.complexity, { root, files: sourceFiles, baseRef: resolvedBase }),
    timed("top-heavy", runners.topHeavy, { root, files: existingFiles, baseRef: resolvedBase }),
    timed("quality-gaming", runners.gaming, { root, files, baseRef: resolvedBase }),
    timed("cycles", runners.cycles, { root, files, baseRef: resolvedBase }),
    timed("dead-code", runners.deadCode, { root, files, baseRef: resolvedBase }),
    timed("baseline-tighten", runners.baseline, { root, files, baseRef: resolvedBase }),
  ]);
  const [unusedVars, lint] = await Promise.all([
    timed("unused-vars", runners.unusedVars, { root, files, baseRef: resolvedBase }),
    timed("lint", runners.lint, { root, files, baseRef: resolvedBase }),
  ]);
  const typeSafety = await timed("type-safety", runners.typeSafety, { root, files: sourceFiles, baseRef: resolvedBase });
  return { complexity, topHeavy, gaming, cycles, deadCode, baselineTighten, unusedVars, lint, typeSafety };
}

function appendComplexityFindings(violations, warnings, complexity, strict) {
  for (const failure of complexity.result?.failures ?? []) {
    const report = { family: "complexity", file: failure.path, line: failure.line ?? failure.functionStartLine ?? null,
      metric: failure.metric, value: failure.value, threshold: failure.ceiling ?? failure.limit ?? null, reason: failure.reason };
    (strict ? violations : warnings).push(report);
  }
  for (const stale of complexity.result?.stale ?? []) {
    const report = { family: "complexity-baseline", file: stale.path, line: stale.line ?? null,
      metric: stale.metric, value: null, threshold: null, reason: "stale baseline entry for an attributed file" };
    (strict ? violations : warnings).push(report);
  }
}

function assembleLotQualityReport({ selection, results, coverage, documentation, overFragmentation, qualityExemptions, qualityDeltaExemptionReason, strict }) {
  const { files, resolvedBase, existingFiles } = selection;
  const { complexity, topHeavy, gaming, unusedVars, lint, cycles, deadCode, baselineTighten, typeSafety } = results;
  const violations = [];
  const warnings = [];
  appendComplexityFindings(violations, warnings, complexity, strict);
  const marginReason = String(qualityDeltaExemptionReason ?? "").trim();
  appendTopHeavyViolations(violations, warnings, topHeavy, marginReason, strict);
  const exemptedFindings = appendGamingFindings(violations, warnings, gaming, qualityExemptions,
    files, marginReason, topHeavy, strict);
  for (const [result, family] of [[unusedVars, "unused-vars"], [lint, "lint"], [cycles, "cycles"],
    [deadCode, "dead-code-delta"], [baselineTighten, "baseline-tighten"], [typeSafety, "type-safety-delta"],
    [coverage, "coverage-floor-50"]]) appendFindings(violations, result, family);
  const advice = buildQualityAdvice({ files, complexity, topHeavy, gaming, coverage, cycles,
    typeSafety, documentation: { measurements: documentation }, overFragmentation: { measurements: overFragmentation } });
  return { status: violations.length ? "FAIL" : "PASS", baseRef: resolvedBase, files,
    measuredFiles: existingFiles, exemptedFindings, warnings, advice,
    complexity, topHeavy, gaming, unusedVars, lint, cycles, deadCode, baselineTighten, typeSafety, coverage, violations };
}

export async function runLotQualityDelta({
  root = process.cwd(),
  files: inputFiles = [],
  baseRef = "HEAD",
  complexityRunner = defaultComplexityRunner,
  topHeavyRunner = defaultTopHeavyRunner,
  gamingRunner = defaultGamingRunner,
  unusedVarsRunner = defaultUnusedVarsRunner,
  lintRunner = defaultLintRunner,
  cyclesRunner = defaultCyclesRunner,
  deadCodeRunner = defaultDeadCodeRunner,
  coverageRunner = defaultCoverageRunner,
  baselineRunner = defaultBaselineRunner,
  typeSafetyRunner = runTypeSafetyDelta,
  qualityExemptions = [],
  qualityDeltaExemptionReason = "",
  withCoverage,
  strict = false,
} = {}) {
  const selection = lotSelection(root, inputFiles, baseRef);
  const timingsEnabled = process.env.LOT_QUALITY_TIMINGS === "1";
  const timings = [];
  const timed = createTimedRunner(timingsEnabled, timings);
  const results = await runInitialEngines({ root, files: selection.files, existingFiles: selection.existingFiles, sourceFiles: selection.sourceFiles,
    resolvedBase: selection.resolvedBase,
    runners: { complexity: complexityRunner, topHeavy: topHeavyRunner, gaming: gamingRunner, cycles: cyclesRunner,
      deadCode: deadCodeRunner, baseline: baselineRunner, unusedVars: unusedVarsRunner, lint: lintRunner, typeSafety: typeSafetyRunner },
    timed });
  const documentation = documentationMeasurements({ root, files: selection.files, baseRef: selection.resolvedBase });
  const overFragmentation = overFragmentationMeasurements({ root, files: selection.files });
  const coverageEnabled = withCoverage ?? coverageRunner !== defaultCoverageRunner;
  let coverage = { status: "NOT_RUN", findings: [], measuredFiles: [] };
  let report = assembleLotQualityReport({ selection, results, coverage, documentation, overFragmentation, qualityExemptions, qualityDeltaExemptionReason, strict });
  if (report.violations.length === 0 && coverageEnabled) {
    coverage = await timed("coverage", coverageRunner, { root, files: selection.files, baseRef: selection.resolvedBase });
    report = assembleLotQualityReport({ selection, results, coverage, documentation, overFragmentation, qualityExemptions, qualityDeltaExemptionReason, strict });
  }
  if (timingsEnabled) {
    for (const timing of timings) console.error(`LOT_QUALITY_TIMING ${timing.engine}: ${timing.milliseconds.toFixed(1)} ms`);
  }
  return report;
}

function parseArguments(argv) {
  const options = { baseRef: "HEAD", files: [], qualityExemptions: [], qualityDeltaExemptionReason: "", withCoverage: false, strict: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") options.help = true;
    else if (argument === "--with-coverage") options.withCoverage = true;
    else if (argument === "--strict") options.strict = true;
    else if (argument.startsWith("--base-ref=")) options.baseRef = argument.slice("--base-ref=".length);
    else if (argument === "--base-ref" && argv[index + 1]) options.baseRef = argv[++index];
    else if (argument.startsWith("--files=")) options.files.push(...argument.slice("--files=".length).split(",").filter(Boolean));
    else if (argument === "--files" && argv[index + 1]) options.files.push(...argv[++index].split(",").filter(Boolean));
    else if (argument.startsWith("--quality-exemption=")) {
      const [code, file, ...reason] = argument.slice("--quality-exemption=".length).split("|");
      options.qualityExemptions.push({ code, file, reason: reason.join("|") });
    }
    else if (argument.startsWith("--top-heavy-review-margin-exemption=")) options.qualityDeltaExemptionReason = argument.slice("--top-heavy-review-margin-exemption=".length);
    else throw new Error(`Unknown option: ${argument}`);
  }
  return options;
}

export { parseArguments as parseLotQualityArguments };

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    console.log("Usage: npm run check:lot-quality -- --files=<path,...> [--base-ref=<ref>] [--strict] [--with-coverage] [--quality-exemption=<code>|<file>|<reason>] [--top-heavy-review-margin-exemption=<reason>]");
    return;
  }
  const report = await withLotQualityLock(
    {
      fileCount: options.files.length,
      onWait: ({ ownerPid, ownerFileCount, waitedSeconds }) => {
        console.error(
          `LOT_QUALITY_QUEUE waiting: pid=${ownerPid} (${ownerFileCount} file(s)) active; waited ${waitedSeconds}s.`,
        );
      },
    },
    () => runLotQualityDelta({ ...options, withCoverage: options.withCoverage || process.env.LOT_QUALITY_WITH_COVERAGE === "1" }),
  );
  console.log(
    `LOT_QUALITY_DELTA ${report.status}: ${report.files.length} attributed file(s); `
      + `complexity=${report.complexity.metrics?.length ?? 0}, `
      + `top-heavy=${report.topHeavy.rows?.length ?? 0}, `
      + `gaming=${report.gaming.findings?.length ?? 0}, `
      + `type-safety=${report.typeSafety.findings?.length ?? 0}.`,
  );
  console.log(formatLotQualityEvidence(report));
  for (const warning of report.warnings) {
    console.warn(`QUALITY_ADVISORY: ${formatLotQualityViolation(warning)}`);
  }
  for (const line of formatQualityAdvice(report.advice)) console.log(line);
  for (const violation of report.violations) {
    console.error(formatLotQualityViolation(violation));
  }
  if (report.status !== "PASS") process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  });
}
