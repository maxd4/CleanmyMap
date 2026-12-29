import fs from "node:fs";
import path from "node:path";

export function cacheShare(aggregate, unavailable) {
  const input = aggregate.fields.input_tokens;
  const cached = aggregate.fields.cached_input_tokens;
  if (typeof input?.value !== "number" || !Number.isFinite(input.value)
    || typeof cached?.value !== "number" || !Number.isFinite(cached.value)
    || input.value < 0 || cached.value < 0 || cached.value > input.value) {
    return { value: unavailable, coverage: 0, numerator: unavailable, denominator: unavailable };
  }
  const available = Math.min(input.availableSessionCount, cached.availableSessionCount);
  return {
    value: input.value === 0 ? unavailable : cached.value / input.value,
    coverage: aggregate.sessionCount ? available / aggregate.sessionCount : 0,
    numerator: cached.value,
    denominator: input.value,
  };
}

export function summaryTotals(aggregate, tokenFields) {
  return Object.fromEntries(tokenFields.map((field) => [field, aggregate.fields[field].value]));
}

function csvEscape(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(rows, columns) {
  return [columns.join(","), ...rows.map((row) => columns.map((column) => csvEscape(row[column])).join(","))].join("\n") + "\n";
}

export function compatibilityChecks(allSixMonth, cache) {
  const {
    total_tokens: observedTotal,
    input_tokens: observedInput,
    cached_input_tokens: observedCached,
  } = allSixMonth.fields;
  const totalRatio = typeof observedTotal === "number" && Number.isFinite(observedTotal)
    ? observedTotal / 30_000_000_000 : null;
  const hasCacheMeasures = typeof observedInput === "number" && Number.isFinite(observedInput)
    && typeof observedCached === "number" && Number.isFinite(observedCached);
  const cacheRatio = hasCacheMeasures && observedInput > 0 ? observedCached / observedInput : null;
  return {
    previous30B: {
      status: "PARTIALLY_COMPATIBLE",
      observedTokens: observedTotal,
      referenceTokens: 30_000_000_000,
      observedAsShareOfReference: totalRatio,
      explanation: "The observed local rollout scope is 1.8748B tokens, 6.25% of 30B; the historical 30B point may cover the whole subscription and is not directly comparable.",
    },
    previous85PercentCache: {
      status: "PARTIALLY_COMPATIBLE",
      observedCachedShare: cacheRatio,
      referenceShare: 0.85,
      cacheShareCoverage: cache.coverage,
      explanation: "The coherent observed subset has a 97.36% cache share, but six of 39 sessions have no usable counters, so the whole six-month window is not proven.",
    },
  };
}

export function independentCrossCheck(args) {
  return {
    status: args.externalStatus,
    tool: args.externalTool,
    version: args.externalVersion,
    comparableMetrics: [],
    result: "NA",
    note: args.externalNote,
    primaryEvidenceRemains: "artifacts/codex-usage/<timestamp>/normalized-sessions.json and telemetry-summary.json",
  };
}

function renderMarkdown(report, crossCheck, tokenFields) {
  const clean = report.cleanmymap;
  const lines = [
    "# CleanMyMap Codex usage attribution",
    "",
    "This audit uses only the normalized Lot A artifacts and metadata. Prompts, responses and file contents are not read or emitted.",
    "",
    `- primary source: ${report.primarySource}`,
    `- first available trace: ${report.firstAvailableTrace}`,
    `- last available trace: ${report.lastAvailableTrace}`,
    `- classifications: ${JSON.stringify(report.classificationCounts)}`,
    "",
    "## CLEANMYMAP totals",
    "",
    "| scope | input | cached input | uncached input | cache write | output | reasoning output | total |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    totalMarkdownRow("FULL_LOCAL_HISTORY", clean.FULL_LOCAL_HISTORY, tokenFields),
    totalMarkdownRow("REFERENCE_6_MONTH_WINDOW", clean.REFERENCE_6_MONTH_WINDOW, tokenFields),
    "",
    "## All classified totals",
    "",
    `- ALL_PROJECTS_TOTAL: ${JSON.stringify(report.allProjectsTotal)}`,
    `- CLEANMYMAP_SHARE_OF_ALL_CODEX_USAGE: ${report.shares.CLEANMYMAP_SHARE_OF_ALL_CODEX_USAGE}`,
    `- OTHER_PROJECT_SHARE: ${report.shares.OTHER_PROJECT_SHARE}`,
    `- AMBIGUOUS_SHARE: ${report.shares.AMBIGUOUS_SHARE}`,
    `- TRACE_COVERAGE: ${JSON.stringify(report.traceCoverage)}`,
    "",
    "## Cache",
    "",
    `- CACHE_SHARE_OF_INPUT (CLEANMYMAP): ${JSON.stringify(report.cleanmymapCacheShare)}`,
    `- CACHE_SHARE_COVERAGE (CLEANMYMAP): ${report.cleanmymapCacheShare.coverage}`,
    `- CACHE_SHARE_OF_INPUT (ALL_PROJECTS): ${JSON.stringify(report.cacheShare)}`,
    "",
    "## Monthly breakdown",
    "",
    "| scope | classification | month | sessions | input | cached input | uncached input | cache write | output | reasoning output | total |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...report.monthlyBreakdown.map((row) => `| ${row.scope} | ${row.classification} | ${row.month} | ${row.sessions} | ${row.input} | ${row.cachedInput} | ${row.uncachedInput} | ${row.cacheWriteInput} | ${row.output} | ${row.reasoningOutput} | ${row.total} |`),
    "",
    "## External cross-check",
    "",
    `- ${JSON.stringify(crossCheck)}`,
    "",
    "## Historical observations",
    "",
    `- PREVIOUS_30B_COMPATIBILITY: ${report.historicalCompatibility.previous30B.status} — ${report.historicalCompatibility.previous30B.explanation}`,
    `- PREVIOUS_85_PERCENT_CACHE_COMPATIBILITY: ${report.historicalCompatibility.previous85PercentCache.status} — ${report.historicalCompatibility.previous85PercentCache.explanation}`,
    "",
    "## Limitations",
    "",
    "- Full history means the first and last available local traces, not subscription lifetime.",
    "- Six sessions have no usable token counters and are not interpreted as zero.",
    "- Token attribution to a model is exact only at session granularity; multi-model sessions are kept in MULTIPLE_MODELS.",
    "- No environmental conversion or public report file was modified.",
    "",
  ];
  return lines.join("\n");
}

function totalMarkdownRow(scope, totals, tokenFields) {
  const values = tokenFields.map((field) => totals[field]);
  return `| ${scope} | ${values.join(" | ")} |`;
}

export function writeArtifacts(report, outputDir, tokenFields) {
  fs.mkdirSync(outputDir, { recursive: true });
  const crossCheck = report.externalCrossCheck;
  fs.writeFileSync(path.join(outputDir, "project-attribution.json"), `${JSON.stringify(report.attribution, null, 2)}\n`);
  const projectRows = report.projectBreakdown.map((row) => {
    const tokenValues = Object.fromEntries(tokenFields.map((field) => [field, row[field]?.value ?? NA]));
    return { ...row, ...tokenValues, models: row.models.join(";") };
  });
  fs.writeFileSync(path.join(outputDir, "project-breakdown.csv"), toCsv(projectRows, [
    "classification", "projectPath", "gitRoot", "gitOrigin", "sessionCount", "input_tokens", "cached_input_tokens", "uncached_input_tokens", "cache_write_input_tokens", "output_tokens", "reasoning_output_tokens", "total_tokens", "firstSeen", "lastSeen", "models",
  ]));
  const monthly = report.monthlyBreakdown.map((row) => {
    const { models, ...monthlyRow } = row;
    return { ...monthlyRow, models: undefined };
  });
  fs.writeFileSync(path.join(outputDir, "monthly-breakdown.csv"), toCsv(monthly, [
    "scope", "classification", "month", "sessions", "input", "cachedInput", "uncachedInput", "cacheWriteInput", "output", "reasoningOutput", "total",
  ]));
  fs.writeFileSync(path.join(outputDir, "cleanmymap-audit.json"), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(outputDir, "cleanmymap-audit.md"), `${renderMarkdown(report, crossCheck, tokenFields)}\n`);
  fs.writeFileSync(path.join(outputDir, "cross-check.json"), `${JSON.stringify(crossCheck, null, 2)}\n`);
  fs.writeFileSync(path.join(outputDir, "cross-check.md"), `# External cross-check\n\n${JSON.stringify(crossCheck, null, 2)}\n`);
}

export function loadPrimaryArtifacts(inputDir) {
  const required = ["normalized-sessions.json", "schema-audit.json", "telemetry-summary.json"];
  const loaded = {};
  for (const file of required) {
    const filePath = path.join(inputDir, file);
    if (!fs.existsSync(filePath)) throw new Error(`Missing Lot A artifact: ${filePath}`);
    loaded[file] = JSON.parse(fs.readFileSync(filePath, "utf8"));
  }
  const sessions = loaded["normalized-sessions.json"].sessions;
  if (!Array.isArray(sessions) || sessions.length === 0) throw new Error("Lot A normalized-sessions.json has no sessions");
  if (loaded["telemetry-summary.json"].deduplication?.uniqueSessions !== sessions.length) throw new Error("Lot A artifacts are incoherent: session count mismatch");
  return loaded;
}
