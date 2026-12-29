#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { cacheShare, compatibilityChecks, independentCrossCheck, loadPrimaryArtifacts, summaryTotals, writeArtifacts } from "./attribute-codex-usage-artifacts.mjs";

const NA = "NA";
const TOKEN_FIELDS = [
  "input_tokens",
  "cached_input_tokens",
  "uncached_input_tokens",
  "cache_write_input_tokens",
  "output_tokens",
  "reasoning_output_tokens",
  "total_tokens",
];
const REFERENCE_WINDOW = {
  start: "2026-03-18T00:00:00.000Z",
  end: "2026-09-18T23:59:59.999Z",
};

function parseArgs(argv) {
  const args = {
    inputDir: null,
    outputDir: null,
    canonicalRoot: process.cwd(),
    canonicalOrigin: "https://github.com/maxd4/CleanmyMap.git",
    externalTool: "codex-usage",
    externalVersion: "0.0.0",
    externalStatus: "NOT_AVAILABLE",
    externalNote: "No executable or comparable usage metrics were exposed.",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--input-dir") args.inputDir = argv[++i];
    else if (arg === "--output-dir") args.outputDir = argv[++i];
    else if (arg === "--canonical-root") args.canonicalRoot = argv[++i];
    else if (arg === "--canonical-origin") args.canonicalOrigin = argv[++i];
    else if (arg === "--external-tool") args.externalTool = argv[++i];
    else if (arg === "--external-version") args.externalVersion = argv[++i];
    else if (arg === "--external-status") args.externalStatus = argv[++i];
    else if (arg === "--external-note") args.externalNote = argv[++i];
    else if (arg === "--help" || arg === "-h") args.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

function printHelp() {
  console.log(`Usage: node scripts/data/attribute-codex-usage.mjs \\
  --input-dir <lot-A-artifacts> --output-dir <attribution-artifacts> [options]

Options:
  --canonical-root <path>       CleanMyMap checkout used for alias detection
  --canonical-origin <url>      CleanMyMap repository URL
  --external-tool <name>        Independently attempted tool name
  --external-version <version>  Exact tool version
  --external-status <status>    PASS, PARTIAL, NOT_AVAILABLE or NOT_RUN
  --external-note <text>        Evidence note for the external attempt
`);
}

function isNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function asNumber(value) {
  return isNumber(value) ? value : null;
}

function normalizePath(value) {
  if (typeof value !== "string" || value.length === 0) return null;
  let normalized = value.replaceAll("\\", "/").toLowerCase();
  while (normalized.endsWith("/")) normalized = normalized.slice(0, -1);
  return normalized;
}

function normalizeOrigin(value) {
  if (typeof value !== "string" || value.length === 0) return null;
  let normalized = value.trim().toLowerCase();
  while (normalized.endsWith("/")) normalized = normalized.slice(0, -1);
  if (normalized.endsWith(".git")) normalized = normalized.slice(0, -4);
  return normalized;
}

function sameOrInside(candidate, root) {
  if (!candidate || !root) return false;
  return candidate === root || candidate.startsWith(`${root}/`);
}

function runGit(cwd, args) {
  if (!cwd || !fs.existsSync(cwd)) return null;
  const result = spawnSync(gitExecutable(), ["-C", cwd, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  });
  if (result.status !== 0) return null;
  const value = result.stdout.trim();
  return value || null;
}

function probeGit(cwd) {
  if (!cwd || !fs.existsSync(cwd)) {
    return { exists: false, root: null, origin: null, branch: null };
  }
  return {
    exists: true,
    root: runGit(cwd, ["rev-parse", "--show-toplevel"]),
    origin: runGit(cwd, ["config", "--get", "remote.origin.url"]),
    branch: runGit(cwd, ["branch", "--show-current"]),
  };
}

function cleanOrigin(origin, canonicalOrigin) {
  return Boolean(origin && canonicalOrigin && normalizeOrigin(origin) === normalizeOrigin(canonicalOrigin));
}

function sessionGit(session, probe) {
  return {
    root: session.git_root || session.gitRoot || probe.root || null,
    origin: session.git?.repository_url || session.git_origin || probe.origin || null,
    branch: session.git?.branch || probe.branch || null,
  };
}

function classifySession(session, { canonicalRoot, canonicalOrigin }) {
  const cwd = typeof session.cwd === "string" ? session.cwd : null;
  const probe = probeGit(cwd);
  const git = sessionGit(session, probe);
  const cwdIsClean = sameOrInside(normalizePath(cwd), normalizePath(canonicalRoot));
  const rootIsClean = sameOrInside(normalizePath(git.root), normalizePath(canonicalRoot));
  const originIsClean = cleanOrigin(git.origin, canonicalOrigin);
  const hasCleanEvidence = cwdIsClean || rootIsClean || originIsClean;
  const hasOtherOrigin = Boolean(git.origin) && !originIsClean;
  const hasOtherRoot = Boolean(git.root) && !rootIsClean;
  const conflict = hasCleanEvidence && (hasOtherOrigin || hasOtherRoot);
  let classification = "AMBIGUOUS";
  let proof = "missing_or_conflicting_project_evidence";
  if (!conflict && hasCleanEvidence) {
    classification = "CLEANMYMAP";
    proof = originIsClean ? "repository_origin" : rootIsClean ? "git_root" : "canonical_path";
  } else if (!conflict && (hasOtherOrigin || hasOtherRoot)) {
    classification = "OTHER_PROJECT";
    proof = hasOtherOrigin ? "repository_origin" : "git_root";
  }
  return {
    classification,
    proof,
    projectPath: cwd || NA,
    gitRoot: git.root || NA,
    gitOrigin: git.origin || NA,
    branch: git.branch || NA,
    probe: {
      cwdExists: probe.exists,
      usedLiveGitProbe: Boolean(probe.root || probe.origin || probe.branch),
    },
  };
}

function tokenValues(session) {
  const values = session.tokenReconstruction?.values || session.token_counters || {};
  return Object.fromEntries(TOKEN_FIELDS.map((field) => [field, asNumber(values[field])]));
}

function metricStatus(available, sessionCount) {
  if (available === 0) return NA;
  return available === sessionCount ? "COMPLETE" : "PARTIAL";
}

function toTimestamp(value) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? timestamp : null;
}

function contributionEntries(session, field) {
  const entries = session.tokenReconstruction?.contributions?.[field];
  return Array.isArray(entries)
    ? entries.filter((entry) => toTimestamp(entry.timestamp) !== null && isNumber(entry.value))
    : [];
}

function entriesForPeriod(session, field, start, end) {
  const entries = contributionEntries(session, field).filter((entry) => {
    const timestamp = toTimestamp(entry.timestamp);
    return timestamp >= start && timestamp <= end;
  });
  if (entries.length > 0 || session.tokenReconstruction?.contributions?.[field]) return entries;
  const sessionStart = toTimestamp(session.start);
  const sessionEnd = toTimestamp(session.end || session.start);
  const value = tokenValues(session)[field];
  if (sessionStart !== null && sessionEnd !== null && sessionStart >= start && sessionEnd <= end && isNumber(value)) {
    return [{ timestamp: new Date(sessionEnd).toISOString(), value }];
  }
  return [];
}

function sessionOverlaps(session, start, end) {
  const sessionStart = toTimestamp(session.start);
  const sessionEnd = toTimestamp(session.end || session.start);
  return sessionStart !== null && sessionEnd !== null && sessionStart <= end && sessionEnd >= start;
}

function aggregateContributions(sessions, start, end) {
  const fields = {};
  const activeSessions = sessions.filter((session) => sessionOverlaps(session, start, end));
  for (const field of TOKEN_FIELDS) {
    const entries = [];
    for (const session of activeSessions) {
      for (const entry of entriesForPeriod(session, field, start, end)) entries.push({ session, entry });
    }
    fields[field] = {
      value: entries.length ? entries.reduce((sum, item) => sum + item.entry.value, 0) : NA,
      availableSessionCount: new Set(entries.map((item) => item.session.session_id)).size,
      missingSessionCount: activeSessions.length - new Set(entries.map((item) => item.session.session_id)).size,
      status: metricStatus(new Set(entries.map((item) => item.session.session_id)).size, activeSessions.length),
    };
  }
  return {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    sessionCount: activeSessions.length,
    fields,
  };
}

function addMetricRow(map, key, session, entries) {
  if (!map.has(key)) {
    map.set(key, {
      sessions: new Set(),
      metrics: Object.fromEntries(TOKEN_FIELDS.map((field) => [field, 0])),
      available: Object.fromEntries(TOKEN_FIELDS.map((field) => [field, new Set()])),
      firstSeen: null,
      lastSeen: null,
      models: new Set(),
    });
  }
  const row = map.get(key);
  row.sessions.add(session.session_id);
  for (const model of session.models || []) row.models.add(model);
  row.firstSeen = row.firstSeen && row.firstSeen < session.start ? row.firstSeen : session.start;
  row.lastSeen = row.lastSeen && row.lastSeen > session.end ? row.lastSeen : session.end;
  for (const [field, value] of Object.entries(entries)) {
    if (isNumber(value)) {
      row.metrics[field] += value;
      row.available[field].add(session.session_id);
    }
  }
}

function finalizeGroupedRow(key, row) {
  const sessionCount = row.sessions.size;
  const fields = {};
  for (const field of TOKEN_FIELDS) {
    const available = row.available[field].size;
    fields[field] = {
      value: available ? row.metrics[field] : NA,
      availableSessionCount: available,
      missingSessionCount: sessionCount - available,
      status: metricStatus(available, sessionCount),
    };
  }
  return {
    key,
    sessionCount,
    ...fields,
    firstSeen: row.firstSeen || NA,
    lastSeen: row.lastSeen || NA,
    models: [...row.models].sort((left, right) => left.localeCompare(right, "en")),
  };
}

function projectBreakdown(sessions) {
  const groups = new Map();
  for (const session of sessions) {
    const attribution = session.attribution;
    const key = JSON.stringify([attribution.classification, attribution.projectPath, attribution.gitRoot, attribution.gitOrigin]);
    addMetricRow(groups, key, session, tokenValues(session));
  }
  return [...groups.entries()].map(([key, row]) => {
    const [classification, projectPath, gitRoot, gitOrigin] = JSON.parse(key);
    return {
      classification,
      projectPath,
      gitRoot,
      gitOrigin,
      ...finalizeGroupedRow(key, row),
    };
  }).sort((a, b) => `${a.classification}:${a.projectPath}`.localeCompare(`${b.classification}:${b.projectPath}`));
}

function monthlyBreakdown(sessions, start, end, scope) {
  const groups = new Map();
  for (const session of sessions) {
    for (const field of TOKEN_FIELDS) {
      for (const entry of entriesForPeriod(session, field, start, end)) {
        const timestamp = toTimestamp(entry.timestamp);
        const month = new Date(timestamp).toISOString().slice(0, 7);
        const key = `${scope}|${session.attribution.classification}|${month}`;
        if (!groups.has(key)) groups.set(key, { scope, classification: session.attribution.classification, month, sessions: new Set(), metrics: Object.fromEntries(TOKEN_FIELDS.map((name) => [name, 0])) });
        const row = groups.get(key);
        row.sessions.add(session.session_id);
        row.metrics[field] += entry.value;
      }
    }
  }
  return [...groups.values()].map((row) => ({
    scope: row.scope,
    classification: row.classification,
    month: row.month,
    sessions: row.sessions.size,
    input: row.metrics.input_tokens,
    cachedInput: row.metrics.cached_input_tokens,
    uncachedInput: row.metrics.uncached_input_tokens,
    cacheWriteInput: row.metrics.cache_write_input_tokens,
    output: row.metrics.output_tokens,
    reasoningOutput: row.metrics.reasoning_output_tokens,
    total: row.metrics.total_tokens,
  })).sort((a, b) => `${a.classification}|${a.month}`.localeCompare(`${b.classification}|${b.month}`));
}

function dailyBreakdown(sessions, start, end, classification) {
  const filtered = sessions.filter((session) => session.attribution.classification === classification);
  const rows = new Map();
  for (const session of filtered) {
    for (const field of TOKEN_FIELDS) {
      for (const entry of contributionEntries(session, field)) {
        const timestamp = toTimestamp(entry.timestamp);
        if (timestamp < start || timestamp > end) continue;
        const day = new Date(timestamp).toISOString().slice(0, 10);
        if (!rows.has(day)) rows.set(day, { day, sessions: new Set(), metrics: Object.fromEntries(TOKEN_FIELDS.map((name) => [name, 0])) });
        const row = rows.get(day);
        row.sessions.add(session.session_id);
        row.metrics[field] += entry.value;
      }
    }
  }
  return [...rows.values()].map((row) => ({
    day: row.day,
    sessions: row.sessions.size,
    ...Object.fromEntries(TOKEN_FIELDS.map((field) => [field, row.metrics[field]])),
  })).sort((a, b) => a.day.localeCompare(b.day));
}

function modelBreakdown(sessions, classification) {
  const groups = new Map();
  for (const session of sessions.filter((item) => item.attribution.classification === classification)) {
    const models = Array.isArray(session.models) && session.models.length ? session.models : [NA];
    const key = models.length === 1 ? models[0] : "MULTIPLE_MODELS";
    addMetricRow(groups, key, session, tokenValues(session));
  }
  return [...groups.entries()].map(([key, row]) => ({ model: key, ...finalizeGroupedRow(key, row) })).sort((a, b) => a.model.localeCompare(b.model));
}

function classifyAndAggregate(artifacts, args) {
  const sessions = artifacts["normalized-sessions.json"].sessions.map((session) => ({
    session_id: session.session_id,
    start: session.start,
    end: session.end,
    cwd: session.cwd || null,
    models: Array.isArray(session.models) ? session.models : [],
    git: session.git || {},
    tokenReconstruction: session.tokenReconstruction || {},
    attribution: classifySession(session, args),
  }));
  const byClass = Object.fromEntries(["CLEANMYMAP", "OTHER_PROJECT", "AMBIGUOUS"].map((classification) => [classification, sessions.filter((session) => session.attribution.classification === classification)]));
  const full = aggregateContributions(sessions, toTimestamp(artifacts["telemetry-summary.json"].firstAvailableTrace), toTimestamp(artifacts["telemetry-summary.json"].lastAvailableTrace));
  const six = aggregateContributions(sessions, toTimestamp(REFERENCE_WINDOW.start), toTimestamp(REFERENCE_WINDOW.end));
  const cleanFull = aggregateContributions(byClass.CLEANMYMAP, toTimestamp(artifacts["telemetry-summary.json"].firstAvailableTrace), toTimestamp(artifacts["telemetry-summary.json"].lastAvailableTrace));
  const cleanSix = aggregateContributions(byClass.CLEANMYMAP, toTimestamp(REFERENCE_WINDOW.start), toTimestamp(REFERENCE_WINDOW.end));
  const allTotals = summaryTotals(six, TOKEN_FIELDS);
  const fullClassTotals = Object.fromEntries(Object.entries(byClass).map(([classification, items]) => [classification, summaryTotals(aggregateContributions(items, toTimestamp(artifacts["telemetry-summary.json"].firstAvailableTrace), toTimestamp(artifacts["telemetry-summary.json"].lastAvailableTrace)), TOKEN_FIELDS)]));
  const classTotals = Object.fromEntries(Object.entries(byClass).map(([classification, items]) => [classification, summaryTotals(aggregateContributions(items, toTimestamp(REFERENCE_WINDOW.start), toTimestamp(REFERENCE_WINDOW.end)), TOKEN_FIELDS)]));
  const observedTotal = allTotals.total_tokens;
  const shares = Object.fromEntries(Object.entries(classTotals).map(([classification, totals]) => [classification, isNumber(observedTotal) && isNumber(totals.total_tokens) && observedTotal > 0 ? totals.total_tokens / observedTotal : NA]));
  const fullTotalTokens = full.fields.total_tokens.value;
  const fullShares = Object.fromEntries(Object.entries(fullClassTotals).map(([classification, totals]) => [classification, isNumber(fullTotalTokens) && isNumber(totals.total_tokens) && fullTotalTokens > 0 ? totals.total_tokens / fullTotalTokens : NA]));
  const allCacheShare = cacheShare(six, NA);
  const cleanmymapCacheShare = cacheShare(cleanSix, NA);
  const externalCrossCheck = independentCrossCheck(args);
  const report = {
    schemaVersion: "codex-usage-attribution-v1",
    generatedAt: new Date().toISOString(),
    primarySource: path.resolve(args.inputDir),
    firstAvailableTrace: artifacts["telemetry-summary.json"].firstAvailableTrace,
    lastAvailableTrace: artifacts["telemetry-summary.json"].lastAvailableTrace,
    periods: { FULL_LOCAL_HISTORY: full, REFERENCE_6_MONTH_WINDOW: six },
    classificationCounts: Object.fromEntries(Object.entries(byClass).map(([key, value]) => [key, value.length])),
    classificationEvidence: "cwd, Git root and repository origin only; no prompts or responses read",
    attribution: sessions.map((session) => ({
      session_id: session.session_id,
      start: session.start,
      end: session.end,
      models: session.models,
      tokenQuality: session.tokenReconstruction.quality?.status || NA,
      tokenValues: tokenValues(session),
      attribution: session.attribution,
    })),
    allProjectsTotal: allTotals,
    totalsByPeriod: {
      FULL_LOCAL_HISTORY: { ALL_PROJECTS_TOTAL: summaryTotals(full, TOKEN_FIELDS), CLEANMYMAP_TOTAL: fullClassTotals.CLEANMYMAP, OTHER_PROJECT_TOTAL: fullClassTotals.OTHER_PROJECT, AMBIGUOUS_TOTAL: fullClassTotals.AMBIGUOUS },
      REFERENCE_6_MONTH_WINDOW: { ALL_PROJECTS_TOTAL: allTotals, CLEANMYMAP_TOTAL: classTotals.CLEANMYMAP, OTHER_PROJECT_TOTAL: classTotals.OTHER_PROJECT, AMBIGUOUS_TOTAL: classTotals.AMBIGUOUS },
    },
    cleanmymap: {
      FULL_LOCAL_HISTORY: summaryTotals(cleanFull, TOKEN_FIELDS),
      REFERENCE_6_MONTH_WINDOW: summaryTotals(cleanSix, TOKEN_FIELDS),
      fields: { FULL_LOCAL_HISTORY: cleanFull.fields, REFERENCE_6_MONTH_WINDOW: cleanSix.fields },
    },
    otherProjectTotal: classTotals.OTHER_PROJECT,
    ambiguousTotal: classTotals.AMBIGUOUS,
    shares: {
      CLEANMYMAP_SHARE_OF_ALL_CODEX_USAGE: shares.CLEANMYMAP,
      OTHER_PROJECT_SHARE: shares.OTHER_PROJECT,
      AMBIGUOUS_SHARE: shares.AMBIGUOUS,
      denominator: "observed REFERENCE_6_MONTH_WINDOW total_tokens; sessions with missing counters are excluded from numeric sums",
    },
    sharesByPeriod: {
      FULL_LOCAL_HISTORY: { CLEANMYMAP: fullShares.CLEANMYMAP, OTHER_PROJECT: fullShares.OTHER_PROJECT, AMBIGUOUS: fullShares.AMBIGUOUS },
      REFERENCE_6_MONTH_WINDOW: { CLEANMYMAP: shares.CLEANMYMAP, OTHER_PROJECT: shares.OTHER_PROJECT, AMBIGUOUS: shares.AMBIGUOUS },
    },
    cacheShare: allCacheShare,
    cleanmymapCacheShare,
    traceCoverage: artifacts["telemetry-summary.json"].sixMonthWindowCoverage,
    modelBreakdown: modelBreakdown(sessions, "CLEANMYMAP"),
    projectBreakdown: projectBreakdown(sessions),
    monthlyBreakdown: [
      ...monthlyBreakdown(sessions, toTimestamp(artifacts["telemetry-summary.json"].firstAvailableTrace), toTimestamp(artifacts["telemetry-summary.json"].lastAvailableTrace), "FULL_LOCAL_HISTORY"),
      ...monthlyBreakdown(sessions, toTimestamp(REFERENCE_WINDOW.start), toTimestamp(REFERENCE_WINDOW.end), "REFERENCE_6_MONTH_WINDOW"),
    ],
    cleanmymapDailyBreakdown: dailyBreakdown(sessions, toTimestamp(REFERENCE_WINDOW.start), toTimestamp(REFERENCE_WINDOW.end), "CLEANMYMAP"),
    historicalCompatibility: compatibilityChecks(six, allCacheShare),
    externalCrossCheck,
    sourceSchema: {
      schemaAudit: artifacts["schema-audit.json"].schemaVersion || "lot-A-schema-audit",
      tokenFields: artifacts["schema-audit.json"].tokenFields,
      observedTokenSources: artifacts["schema-audit.json"].observedTokenSources,
    },
    limitations: [
      "The local trace starts on 2026-07-11; no zero-usage inference is made for earlier months.",
      "Six sessions have no usable counters.",
      "Sessions with multiple models are not split between models.",
      "External tool attempt did not expose comparable metrics.",
    ],
  };
  return report;
}

export {
  aggregateContributions,
  classifySession,
  classifyAndAggregate,
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }
  if (!args.inputDir || !args.outputDir) throw new Error("--input-dir and --output-dir are required");
  const artifacts = loadPrimaryArtifacts(args.inputDir);
  const report = classifyAndAggregate(artifacts, args);
  writeArtifacts(report, args.outputDir, TOKEN_FIELDS);
  console.log(JSON.stringify({ outputDir: path.resolve(args.outputDir), sessions: report.attribution.length, classificationCounts: report.classificationCounts, externalCrossCheck: report.externalCrossCheck.status }, null, 2));
}
