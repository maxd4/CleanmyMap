#!/usr/bin/env node

/**
 * Mesure l'evolution versionnee du depot sans checkout historique.
 *
 * Le script lit uniquement les arbres Git resolus par SHA. Les valeurs ne
 * contiennent donc aucune date d'execution et restent reproductibles pour une
 * meme histoire Git. Il ne modifie jamais l'index, le worktree ou une ref.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { gitExecutable } from "../ci/git-executable.mjs";
import { createGitRepositoryView } from "../checks/repository-view.mjs";
import {
  collectMeasuredRows,
  TOP_HEAVY_SCAN_ROOTS,
} from "../checks/top-heavy-measurement.mjs";
import {
  isAboveHard,
  isAboveReview,
  isInPreventiveZone,
} from "../checks/top-heavy-policy.mjs";
import { reserveArtifactFamily } from "../ci/candidate-lifecycle.mjs";
import { buildMonthlySeries, compareMeasures, testRuntimeRatio } from "./repository-growth-series.mjs";
import { buildMarkdown } from "./repository-growth-markdown.mjs";
import {
  DEFAULT_GROWTH_BUDGETS,
  evaluateGrowthBudgets,
  findUnreferencedGeneratedCandidates,
  measureDetailedProfiles,
  measureGitObjectHistory,
  summarizeConsumedCandidates,
} from "./repository-growth-details.mjs";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_OUTPUT_DIR = "artifacts/reports/repository-growth/current";
const DEFAULT_MONTHS = 12;
const CATEGORY_ORDER = Object.freeze([
  "web_runtime",
  "mobile_runtime",
  "web_tests",
  "mobile_tests",
  "e2e_tests",
  "script_tests",
  "documentation",
  "scripts_ci",
  "shared_infrastructure",
  "sql_migrations",
  "data_configuration",
  "media_binaries",
  "vendored_generated_lockfiles",
  "other_text",
  "submodules",
]);

const CATEGORY_LABELS = Object.freeze({
  web_runtime: "Web runtime",
  mobile_runtime: "Mobile runtime",
  web_tests: "Web tests",
  mobile_tests: "Mobile tests",
  e2e_tests: "E2E tests",
  script_tests: "Script tests",
  documentation: "Documentation",
  scripts_ci: "Scripts / CI",
  shared_infrastructure: "Shared infrastructure",
  sql_migrations: "SQL / migrations",
  data_configuration: "Data / configuration",
  media_binaries: "Media / binaries",
  vendored_generated_lockfiles: "Vendored / generated / lockfiles",
  other_text: "Other text",
  submodules: "Submodules",
});

const DEFINITIONS = Object.freeze({
  physicalLines: "A non-empty blob has one line per CRLF, LF or lone CR terminator, plus one final line when the blob does not end in a line terminator. An empty blob has zero lines.",
  bytes: "Raw Git blob bytes, not decoded character count.",
  monthlyPoint: "The first-parent commit reached by the canonical branch at or before the UTC end of the requested month; the exact SHA is retained.",
  ratios: "Test/runtime volume ratios use physical lines and are not code coverage measurements.",
});

function git(args, root = REPOSITORY_ROOT) {
  return execFileSync(gitExecutable(), args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
}

function resolveCommit(ref, root = REPOSITORY_ROOT) {
  if (!ref) throw new Error("Une ref Git est requise.");
  return git(["rev-parse", "--verify", `${ref}^{commit}`], root).trim();
}

function commitDate(ref, root = REPOSITORY_ROOT) {
  const seconds = Number(git(["show", "-s", "--format=%ct", ref], root).trim());
  if (!Number.isSafeInteger(seconds)) throw new Error(`Date Git invalide pour ${ref}.`);
  return {
    epochSeconds: seconds,
    utc: new Date(seconds * 1000).toISOString(),
  };
}

function parseTreeEntries(raw) {
  return raw.split("\0").filter(Boolean).map((record) => {
    const separator = record.indexOf("\t");
    if (separator < 0) throw new Error(`Entree Git illisible: ${record}`);
    const header = record.slice(0, separator).split(/\s+/);
    const size = header[1] === "blob" ? Number(header[3]) : 0;
    if (header[1] === "blob" && (!Number.isSafeInteger(size) || size < 0)) {
      throw new Error(`Taille de blob invalide pour ${record.slice(separator + 1)}.`);
    }
    return {
      mode: header[0],
      type: header[1],
      objectId: header[2],
      size,
      path: record.slice(separator + 1).replaceAll("\\", "/"),
    };
  });
}

function listTreeEntries(ref, root = REPOSITORY_ROOT) {
  return parseTreeEntries(git(["ls-tree", "--full-tree", "-r", "-l", "-z", ref, "--"], root));
}

function isLockfile(file) {
  return /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.ya?ml|bun\.lock(?:b)?|composer\.lock|Gemfile\.lock)$/i.test(file);
}

function isGeneratedOrVendored(file) {
  return /(?:^|\/)(?:node_modules|vendor|third_party|\.next|dist|build|coverage|artifacts)(?:\/|$)/i.test(file)
    || /(?:^|\/)(?:generated|__generated__)(?:\/|$)|\.generated\./i.test(file)
    || /(?:^|\/)next-env\.d\.ts$/i.test(file);
}

function isKnownMedia(file) {
  return /\.(?:avif|bmp|gif|ico|jpeg|jpg|mp3|mp4|mov|ogg|otf|pdf|png|psd|ttf|wav|webm|webp|woff2?|zip|gz|7z|tar|wasm|bin)$/i.test(file);
}

function isTestPath(file) {
  return /(?:(?:^|\/)(?:__tests__|tests?|fixtures?)(?:\/|$)|\.(?:test|spec)(?:\.[^.]+)*\.[^.]+$)/i.test(file);
}

function isDocumentation(file) {
  return /^(?:documentation\/|docs\/)/i.test(file)
    || /(?:^|\/)(?:README|CHANGELOG|CONTRIBUTING|SECURITY)(?:\.[^.]+)?$/i.test(file)
    || /\.(?:md|mdx|rst|adoc|txt)$/i.test(file);
}

function isDataOrConfiguration(file) {
  return /(?:^|\/)(?:package\.json|tsconfig(?:\.[^.]+)?\.json|\.env(?:\.[^.]+)?|Dockerfile|Makefile)$/i.test(file)
    || /\.(?:json|jsonc|ya?ml|toml|ini|xml|csv|properties)$/i.test(file)
    || /(?:^|\/)(?:config|configs|constants|data)(?:\/|$)/i.test(file);
}

export function classifyPath(file) {
  const normalized = String(file ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
  if (isLockfile(normalized) || isGeneratedOrVendored(normalized)) return "vendored_generated_lockfiles";
  if (isDocumentation(normalized)) return "documentation";
  if (/^e2e(?:\/|$)/i.test(normalized)) return "e2e_tests";
  if (/^apps\/web\//i.test(normalized) && isTestPath(normalized)) return "web_tests";
  if (/^apps\/mobile\//i.test(normalized) && isTestPath(normalized)) return "mobile_tests";
  if (/^(?:scripts\/.*\.(?:test|spec)\.|scripts\/.*\/tests?\/)/i.test(normalized)) return "script_tests";
  if (/\.sql$/i.test(normalized) || /(?:^|\/)supabase\/migrations(?:\/|$)/i.test(normalized)) return "sql_migrations";
  if (/^\.github(?:\/|$)/i.test(normalized) || /^(?:\.githooks|infrastructure)(?:\/|$)/i.test(normalized)) return "shared_infrastructure";
  if (/^scripts(?:\/|$)/i.test(normalized)) return "scripts_ci";
  if (isDataOrConfiguration(normalized)) return "data_configuration";
  if (isKnownMedia(normalized)) return "media_binaries";
  if (/^apps\/web(?:\/|$)/i.test(normalized)) return "web_runtime";
  if (/^apps\/mobile(?:\/|$)/i.test(normalized)) return "mobile_runtime";
  return "other_text";
}

export function countPhysicalLines(content) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
  if (buffer.length === 0) return 0;
  let lines = 0;
  let index = 0;
  let endedWithTerminator = false;
  while (index < buffer.length) {
    const byte = buffer[index];
    if (byte === 13) {
      lines += 1;
      endedWithTerminator = true;
      index += buffer[index + 1] === 10 ? 2 : 1;
      continue;
    }
    if (byte === 10) {
      lines += 1;
      endedWithTerminator = true;
      index += 1;
      continue;
    }
    endedWithTerminator = false;
    index += 1;
  }
  return endedWithTerminator ? lines : lines + 1;
}

function hasNulByte(content) {
  return content.includes(0);
}

function emptyMeasure() {
  return { files: 0, bytes: 0, physicalLines: 0, lineMeasuredFiles: 0, lineNotApplicableFiles: 0 };
}

function addMeasure(target, entry, lineCount) {
  target.files += 1;
  target.bytes += entry.size;
  if (lineCount === null) {
    target.lineNotApplicableFiles += 1;
  } else {
    target.physicalLines += lineCount;
    target.lineMeasuredFiles += 1;
  }
}

function normalizeMeasure(measure) {
  return {
    files: measure.files,
    bytes: measure.bytes,
    physicalLines: measure.lineMeasuredFiles > 0 ? measure.physicalLines : null,
    lineMeasuredFiles: measure.lineMeasuredFiles,
    lineNotApplicableFiles: measure.lineNotApplicableFiles,
  };
}

export function measureEntries(entries, readBinary, { largeBinaryBytes = DEFAULT_GROWTH_BUDGETS.largeBinaryBytes } = {}) {
  const categories = Object.fromEntries(CATEGORY_ORDER.map((category) => [category, emptyMeasure()]));
  for (const entry of entries) {
    let category = entry.type === "commit" ? "submodules" : classifyPath(entry.path);
    let lineCount = category === "media_binaries" || category === "submodules" ? null : 0;
    if (entry.type === "blob" && lineCount !== null) {
      const content = readBinary(entry.path);
      if (hasNulByte(content)) {
        category = "media_binaries";
        lineCount = null;
      } else {
        lineCount = countPhysicalLines(content);
      }
    }
    addMeasure(categories[category], entry, lineCount);
  }

  const normalizedCategories = Object.fromEntries(
    CATEGORY_ORDER.map((category) => [category, { label: CATEGORY_LABELS[category], ...normalizeMeasure(categories[category]) }]),
  );
  const total = emptyMeasure();
  for (const category of CATEGORY_ORDER) {
    const measure = categories[category];
    total.files += measure.files;
    total.bytes += measure.bytes;
    total.physicalLines += measure.physicalLines;
    total.lineMeasuredFiles += measure.lineMeasuredFiles;
    total.lineNotApplicableFiles += measure.lineNotApplicableFiles;
  }
  const normalizedTotals = { scope: "monorepo", ...normalizeMeasure(total) };
  return {
    categories: normalizedCategories,
    totals: normalizedTotals,
    detailedProfiles: measureDetailedProfiles(entries, { largeBinaryBytes }),
  };
}

function measureTopHeavy(ref, root = REPOSITORY_ROOT) {
  const view = createGitRepositoryView(ref, root);
  const rows = collectMeasuredRows(view, TOP_HEAVY_SCAN_ROOTS);
  return {
    status: "MEASURED",
    source: "scripts/checks/top-heavy-measurement.mjs + top-heavy-policy.mjs",
    filesOverReview: rows.filter(isAboveReview).length,
    filesOverHard: rows.filter(isAboveHard).length,
    filesPreventive: rows.filter(isInPreventiveZone).length,
  };
}

function readCommitLog(ref, root = REPOSITORY_ROOT) {
  return git(["log", "--first-parent", "--format=%H%x09%ct", ref], root)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [sha, secondsText] = line.split("\t");
      return { sha, epochSeconds: Number(secondsText) };
    });
}

export function selectCommitAtOrBefore(commits, epochSeconds) {
  return commits.find((commit) => commit.epochSeconds <= epochSeconds) ?? null;
}

function notMeasuredQuality(reason) {
  return { status: "NOT_MEASURED", reason };
}

function buildQuality(ref, root = REPOSITORY_ROOT) {
  return {
    topHeavy: measureTopHeavy(ref, root),
    complexity: notMeasuredQuality("Aucune preuve quality:complexity attribuable a cette SHA sans reconstruire un checkout AST.") ,
    cycles: notMeasuredQuality("Aucune preuve quality:cycles attribuable a cette SHA sans reconstruire son index GitNexus.") ,
    duplication: notMeasuredQuality("Aucune preuve quality:duplication attribuable a cette SHA sans executer jscpd sur un arbre materialise."),
    deadCode: notMeasuredQuality("Aucune preuve quality:dead-code attribuable a cette SHA sans executer Knip sur un arbre materalise.") ,
  };
}

function measureRef(ref, root = REPOSITORY_ROOT, options = {}) {
  const resolved = resolveCommit(ref, root);
  const entries = listTreeEntries(resolved, root);
  const view = createGitRepositoryView(resolved, root);
  const inventory = measureEntries(entries, (file) => view.readBinary(file), options);
  return {
    ref: { requested: ref, resolved, committedAtUtc: commitDate(resolved, root).utc },
    inventory,
    quality: buildQuality(resolved, root),
    ratios: testRuntimeRatio(inventory, DEFINITIONS.ratios),
    entries,
    readBinary: (file) => view.readBinary(file),
  };
}

function publicMeasure(measured) {
  return {
    ref: measured.ref,
    inventory: measured.inventory,
    quality: measured.quality,
    ratios: measured.ratios,
  };
}

function measureAddedFiles(baseRef, currentRef, currentEntries, root = REPOSITORY_ROOT) {
  const names = git(["diff", "--name-only", "--diff-filter=A", "-z", baseRef, currentRef, "--"], root)
    .split("\0").filter(Boolean);
  const entries = new Map(currentEntries.map((entry) => [entry.path, entry]));
  return names.map((file) => {
    const entry = entries.get(file);
    return entry ? { path: file, sizeBytes: entry.size } : null;
  }).filter(Boolean);
}

function parseOption(args, name, fallback = null) {
  const prefix = `--${name}=`;
  const option = args.find((arg) => arg.startsWith(prefix));
  return option ? option.slice(prefix.length) : fallback;
}

function parsePositiveInteger(value, name) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`--${name} doit etre un entier positif.`);
  return parsed;
}

function parseAsOf(value, fallbackEpochSeconds) {
  if (!value) return fallbackEpochSeconds;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("--as-of doit utiliser YYYY-MM-DD.");
  const epoch = Date.parse(`${value}T23:59:59.999Z`);
  if (!Number.isFinite(epoch)) throw new Error(`Date --as-of invalide: ${value}.`);
  return Math.floor(epoch / 1000);
}

export function createReport({ root = REPOSITORY_ROOT, ref = "HEAD", compare = null, branch = "main", months = DEFAULT_MONTHS, asOf = null, budgets = DEFAULT_GROWTH_BUDGETS } = {}) {
  const currentMeasured = measureRef(ref, root, { largeBinaryBytes: budgets.largeBinaryBytes });
  const current = publicMeasure(currentMeasured);
  const compareRef = compare ?? `${current.ref.resolved}^`;
  let comparison = null;
  let addedFiles = [];
  try {
    const base = measureRef(compareRef, root, { largeBinaryBytes: budgets.largeBinaryBytes });
    comparison = { base: base.ref, current: current.ref, delta: compareMeasures(current.inventory, base.inventory, CATEGORY_ORDER) };
    addedFiles = measureAddedFiles(base.ref.resolved, current.ref.resolved, currentMeasured.entries, root);
  } catch (error) {
    if (compare) throw error;
  }

  const branchResolved = resolveCommit(branch, root);
  const branchCommits = readCommitLog(branchResolved, root);
  const currentEpochSeconds = Math.floor(Date.parse(current.ref.committedAtUtc) / 1000);
  const anchorEpochSeconds = parseAsOf(asOf, currentEpochSeconds);
  const monthlyCache = new Map();
  const measureMonthlyRef = (sha) => {
    if (!monthlyCache.has(sha)) monthlyCache.set(sha, publicMeasure(measureRef(sha, root, { largeBinaryBytes: budgets.largeBinaryBytes })));
    return monthlyCache.get(sha);
  };
  const monthly = {
    branch: { requested: branch, resolved: branchResolved },
    anchorUtc: new Date(anchorEpochSeconds * 1000).toISOString(),
    months,
    points: buildMonthlySeries({ commits: branchCommits, anchorEpochSeconds, months, measureRef: measureMonthlyRef, selectCommitAtOrBefore }),
  };

  const currentCommits = readCommitLog(current.ref.resolved, root);
  const windows = {};
  for (const days of [30, 90]) {
    const selected = selectCommitAtOrBefore(currentCommits, currentEpochSeconds - days * 24 * 60 * 60);
    if (!selected) {
      windows[String(days)] = { status: "INSUFFICIENT_HISTORY", reason: `Aucun commit reachable at or before ${days} days before the current ref.` };
      continue;
    }
    const base = measureRef(selected.sha, root, { largeBinaryBytes: budgets.largeBinaryBytes });
    windows[String(days)] = {
      status: "MEASURED",
      base: base.ref,
      current: current.ref,
      delta: compareMeasures(current.inventory, base.inventory, CATEGORY_ORDER),
    };
  }

  const growthBudget = evaluateGrowthBudgets({
    addedFiles,
    netGrowthBytes: comparison ? comparison.delta.bytes.absolute : null,
    budgets,
  });
  const currentView = createGitRepositoryView(current.ref.resolved, root);
  const generatedFileReview = findUnreferencedGeneratedCandidates(currentMeasured.entries, (file) => currentView.readBinary(file));
  const candidateConsumption = summarizeConsumedCandidates(root, currentView);
  const objectHistory = measureGitObjectHistory({
    root,
    ref: branchResolved,
    currentBlobIds: currentMeasured.entries.filter((entry) => entry.type === "blob").map((entry) => entry.objectId),
  });

  return {
    schemaVersion: 3,
    definitions: DEFINITIONS,
    current,
    comparison,
    monthly,
    windows,
    growthBudget,
    objectHistory,
    generatedFileReview,
    candidateConsumption,
  };
}

export function main(args = process.argv.slice(2)) {
  const options = {
    ref: parseOption(args, "ref", "HEAD"),
    compare: parseOption(args, "compare"),
    branch: parseOption(args, "branch", "main"),
    months: parsePositiveInteger(parseOption(args, "months", String(DEFAULT_MONTHS)), "months"),
    asOf: parseOption(args, "as-of"),
    outputDir: parseOption(args, "output-dir", DEFAULT_OUTPUT_DIR),
    budgets: {
      maxNewFileBytes: parsePositiveInteger(parseOption(args, "max-new-file-bytes", String(DEFAULT_GROWTH_BUDGETS.maxNewFileBytes)), "max-new-file-bytes"),
      maxNetGrowthBytes: parsePositiveInteger(parseOption(args, "max-net-growth-bytes", String(DEFAULT_GROWTH_BUDGETS.maxNetGrowthBytes)), "max-net-growth-bytes"),
      largeBinaryBytes: parsePositiveInteger(parseOption(args, "large-binary-bytes", String(DEFAULT_GROWTH_BUDGETS.largeBinaryBytes)), "large-binary-bytes"),
    },
  };
  const report = createReport(options);
  const { jsonPath, markdownPath } = writeRepositoryGrowthArtifacts({ report, repositoryRoot: REPOSITORY_ROOT, outputDir: options.outputDir });
  process.stdout.write(`Repository growth mesure: ${jsonPath}\nRepository growth rapport: ${markdownPath}\n`);
  return report;
}

export function writeRepositoryGrowthArtifacts({ report, repositoryRoot = REPOSITORY_ROOT, outputDir = DEFAULT_OUTPUT_DIR } = {}) {
  const absoluteOutputDir = path.resolve(repositoryRoot, outputDir);
  const defaultOutputDir = path.resolve(repositoryRoot, DEFAULT_OUTPUT_DIR);
  if (absoluteOutputDir !== defaultOutputDir) throw new Error("Repository growth output must use the canonical artifacts/reports/repository-growth/current path.");
  const jsonPath = path.join(absoluteOutputDir, "repository-growth.json");
  const markdownPath = path.join(absoluteOutputDir, "repository-growth.md");
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const markdown = buildMarkdown(report, { categoryOrder: CATEGORY_ORDER, definitions: DEFINITIONS });
  const reservation = reserveArtifactFamily({ repositoryRoot, family: "reports", type: "repository-growth",
    runId: "current", outputPath: absoluteOutputDir, maximumBytes: Buffer.byteLength(json) + Buffer.byteLength(markdown) + 4096 });
  const token = `${process.pid}.${randomUUID()}`;
  const temporaryJsonPath = `${jsonPath}.${token}.tmp`;
  const temporaryMarkdownPath = `${markdownPath}.${token}.tmp`;
  try {
    mkdirSync(absoluteOutputDir, { recursive: true });
    writeFileSync(temporaryJsonPath, json, { encoding: "utf8", flag: "wx" });
    writeFileSync(temporaryMarkdownPath, markdown, { encoding: "utf8", flag: "wx" });
    renameSync(temporaryJsonPath, jsonPath);
    renameSync(temporaryMarkdownPath, markdownPath);
    reservation.check();
  } finally {
    rmSync(temporaryJsonPath, { force: true });
    rmSync(temporaryMarkdownPath, { force: true });
    reservation.release();
  }
  return { jsonPath, markdownPath };
}

const isDirectExecution = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectExecution) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.stack || error.message : String(error));
    process.exitCode = 1;
  }
}
