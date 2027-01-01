import fs from 'node:fs';
import path from 'node:path';
import { assertSafeDirectoryRoot, resolvePathWithinRoot } from '../ci/safe-paths.mjs';
import { normalizeCoverageSourcePath } from './coverage-source-paths.mjs';

export const REPORT_DEFINITIONS = Object.freeze([
  Object.freeze({
    scope: "web",
    lcovPath: "apps/web/coverage/lcov.info",
    summaryPath: "apps/web/coverage/coverage-summary.json",
    coverageFinalPath: "apps/web/coverage/coverage-final.json",
    sourceRoot: "apps/web",
  }),
  Object.freeze({
    scope: "mobile",
    lcovPath: "apps/mobile/coverage/lcov.info",
    summaryPath: "apps/mobile/coverage/coverage-summary.json",
    coverageFinalPath: "apps/mobile/coverage/coverage-final.json",
    sourceRoot: "apps/mobile",
  }),
  Object.freeze({
    scope: "node",
    format: "lcov",
    lcovPath: "scripts/coverage/lcov.info",
    summaryPath: "scripts/coverage/coverage-summary.json",
    sourceRoot: ".",
  }),
  Object.freeze({
    scope: "python",
    format: "cobertura",
    coveragePath: "maintenance/python/coverage.xml",
    sourceRoot: "maintenance/python",
  }),
]);

export function repositoryFile(root, relativePath) {
  try {
    return resolvePathWithinRoot(root, relativePath, { label: "repository" });
  } catch (error) {
    if (error instanceof Error && error.message.includes("escapes its repository root")) {
      throw new Error(`Coverage path escapes the repository root: ${relativePath}`);
    }
    throw error;
  }
}

export function reportDefinition(scope, reports = REPORT_DEFINITIONS) {
  const definition = reports.find((candidate) => candidate.scope === scope);
  if (!definition) throw new Error(`Unknown SonarQube coverage scope: ${scope}`);
  return definition;
}

function normalizeSourcePath(rawPath, { root, sourceRoot, sourceRootDirectory = root, sourceFsApi = fs }) {
  let normalized;
  try {
    normalized = normalizeCoverageSourcePath(rawPath, { repositoryRoot: root, sourceRoot });
  } catch (error) {
    if (error instanceof Error && /escapes (?:the repository|apps\/|maintenance\/|scripts\/)/.test(error.message)) {
      throw new Error(`LCOV SF path escapes the checked-out source root: ${rawPath}`);
    }
    throw error;
  }
  const scopePrefix = sourceRoot === "." ? "" : `${sourceRoot}/`;
  const scopeRelative = sourceRoot === "." ? normalized : normalized.slice(scopePrefix.length);
  const sourceDirectory = path.resolve(sourceRootDirectory);
  const scopeDirectory = sourceRoot === "." ? path.resolve(root) : path.resolve(root, ...sourceRoot.split("/"));
  const targetRelative = sourceDirectory === scopeDirectory ? scopeRelative : normalized;
  const target = repositoryFile(sourceDirectory, targetRelative);
  let targetStat;
  try {
    targetStat = sourceFsApi.statSync(target, { throwIfNoEntry: false });
  } catch (error) {
    const code = error?.code;
    if (code === "EACCES" || code === "EPERM") {
      throw new Error(`LCOV SF path cannot be accessed in the checkout: ${normalized}`);
    }
    if (code === "ENOENT" || code === "ENOTDIR") {
      throw new Error(`LCOV SF path does not resolve in the checkout: ${normalized}`);
    }
    throw new Error(`LCOV SF path could not be inspected in the checkout: ${normalized}`);
  }
  if (!targetStat?.isFile()) {
    throw new Error(`LCOV SF path does not resolve in the checkout: ${normalized}`);
  }
  return normalized;
}

function decodeXmlAttribute(value) {
  return String(value)
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function xmlAttribute(attributes, name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = attributes.match(new RegExp(`${escapedName}\\s*=\\s*["']([^"']*)["']`));
  return match ? decodeXmlAttribute(match[1]) : null;
}

export function parseCobertura(content, definition, root, validationContext = {}) {
  const text = String(content);
  const classRecords = [];
  let offset = 0;
  while (true) {
    const candidate = text.indexOf("<class", offset);
    if (candidate < 0) break;
    const markerEnd = candidate + "<class".length;
    const marker = text[markerEnd] ?? "";
    if (!/\s|>/.test(marker)) {
      offset = markerEnd;
      continue;
    }
    const openEnd = text.indexOf(">", markerEnd);
    if (openEnd < 0) throw new Error(`${definition.scope} coverage XML contains an unterminated class element.`);
    const closeStart = text.indexOf("</class>", openEnd + 1);
    if (closeStart < 0) throw new Error(`${definition.scope} coverage XML contains an unterminated class element.`);
    const classRecord = parseCoberturaClass(text.slice(markerEnd, openEnd), text.slice(openEnd + 1, closeStart), definition, root, validationContext);
    if (classRecord.lines.length > 0) classRecords.push(classRecord);
    offset = closeStart + "</class>".length;
  }
  if (classRecords.length === 0) throw new Error(`${definition.scope} coverage XML has no instrumented classes with line measurements.`);
  const uniqueSources = new Set(classRecords.map((record) => record.source));
  const totals = classRecords.reduce((result, record) => {
    result.lines.total += record.lines.length;
    result.lines.covered += record.lines.filter((line) => line.hits > 0).length;
    return result;
  }, { lines: { total: 0, covered: 0 } });
  if (totals.lines.total === 0) throw new Error(`${definition.scope} coverage XML contains no line measurements.`);
  return { files: uniqueSources.size, records: classRecords, totals };
}

function parseCoberturaClass(attributes, body, definition, root, validationContext) {
  const filename = xmlAttribute(attributes, "filename");
  if (!filename) throw new Error(`${definition.scope} coverage XML contains a class without filename.`);
  return {
    source: normalizeSourcePath(filename, { root, sourceRoot: definition.sourceRoot, ...validationContext }),
    lines: parseCoberturaLines(body, definition.scope),
  };
}

function parseCoberturaLines(body, scope) {
  const lines = [];
  let lineCursor = 0;
  while (true) {
    const lineStart = body.indexOf("<line", lineCursor);
    if (lineStart < 0) return lines;
    const afterName = body[lineStart + 5] ?? "";
    if (!/[\s>]/.test(afterName)) {
      lineCursor = lineStart + 5;
      continue;
    }
    const lineEnd = body.indexOf(">", lineStart + 5);
    if (lineEnd < 0) throw new Error(`${scope} coverage XML contains an unterminated line element.`);
    const attributes = body.slice(lineStart + 5, lineEnd);
    const number = Number(xmlAttribute(attributes, "number"));
    const hits = Number(xmlAttribute(attributes, "hits"));
    if (!Number.isInteger(number) || number < 1 || !Number.isInteger(hits) || hits < 0) {
      throw new Error(`${scope} coverage XML contains an invalid line metric.`);
    }
    lines.push({ number, hits });
    lineCursor = lineEnd + 1;
  }
}

function parseMetric(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`Invalid LCOV ${label}: ${value}`);
  return parsed;
}

function parseBranchHitCount(value) {
  // V8 emits both "-" and "-1" for an unexecuted branch. Neither sentinel
  // contributes to the covered count; every other counter keeps the strict
  // non-negative integer contract used by the remaining LCOV metrics.
  if (value === "-" || value === "-1") return 0;
  if (!/^\d+$/.test(value ?? "")) throw new Error(`Invalid LCOV branch hit count: ${value}`);
  return parseMetric(value, "branch hit count");
}

function parseLcov(content, definition, root, validationContext = {}) {
  const lines = String(content).split(/\r?\n/);
  const records = [];
  const seenSources = new Set();
  let current = null;
  const normalizedLines = [];
  const finish = () => {
    if (!current) return;
    records.push(current);
    current = null;
  };

  for (const line of lines) {
    if (line.startsWith("SF:")) {
      finish();
      const source = normalizeSourcePath(line.slice(3), { root, sourceRoot: definition.sourceRoot, ...validationContext });
      if (seenSources.has(source)) throw new Error(`${definition.scope} LCOV sources collide after normalization: ${source}.`);
      seenSources.add(source);
      current = { source, lines: { total: 0, covered: 0 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 }, hasMetric: false };
      normalizedLines.push(`SF:${source}`);
      continue;
    }
    if (line === "end_of_record") {
      finish();
      normalizedLines.push(line);
      continue;
    }
    normalizedLines.push(line);
    if (!current) continue;
    if (line.startsWith("DA:")) {
      const [lineNumber, hits] = line.slice(3).split(",");
      parseMetric(lineNumber, "line number");
      const covered = parseMetric(hits, "line hit count");
      current.lines.total += 1;
      current.lines.covered += covered > 0 ? 1 : 0;
      current.hasMetric = true;
    } else if (line.startsWith("BRDA:")) {
      const taken = line.slice(5).split(",")[3];
      const covered = parseBranchHitCount(taken);
      current.branches.total += 1;
      current.branches.covered += covered > 0 ? 1 : 0;
      current.hasMetric = true;
    } else if (line.startsWith("FN:")) {
      current.functions.total += 1;
      current.hasMetric = true;
    } else if (line.startsWith("FNDA:")) {
      const covered = parseMetric(line.slice(5).split(",")[0], "function hit count");
      current.functions.covered += covered > 0 ? 1 : 0;
    }
  }
  finish();
  if (records.length === 0 || !records.some((record) => record.hasMetric)) throw new Error(`${definition.scope} LCOV is empty.`);
  const normalized = normalizedLines.join("\n");
  let contentEnd = normalized.length;
  while (contentEnd > 0 && normalized[contentEnd - 1] === "\n") contentEnd -= 1;
  return { records, normalizedContent: `${normalized.slice(0, contentEnd)}\n` };
}

function summarySources(summary, definition, root, validationContext = {}) {
  if (!summary?.total || typeof summary.total !== "object") throw new Error(`${definition.scope} coverage summary has no total metrics.`);
  const sources = new Map();
  for (const key of Object.keys(summary).filter((entry) => entry !== "total")) {
    const source = normalizeSourcePath(key, { root, sourceRoot: definition.sourceRoot, ...validationContext });
    const previous = sources.get(source);
    if (previous) throw new Error(`${definition.scope} coverage summary paths collide after normalization: ${previous} and ${key} -> ${source}.`);
    sources.set(source, key);
  }
  return new Set(sources.keys());
}

function assertMetricsMatchSummary(records, summary, definition, root, validationContext = {}) {
  const lcovSources = new Set(records.map((record) => record.source));
  const summarySourceSet = summarySources(summary, definition, root, validationContext);
  if (lcovSources.size !== summarySourceSet.size || [...lcovSources].some((source) => !summarySourceSet.has(source))) {
    throw new Error(`${definition.scope} LCOV sources do not match coverage-summary.json.`);
  }
  const totals = records.reduce((result, record) => {
    for (const metric of ["lines", "branches", "functions"]) {
      result[metric].total += record[metric].total;
      result[metric].covered += record[metric].covered;
    }
    return result;
  }, { lines: { total: 0, covered: 0 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 } });
  for (const metric of Object.keys(totals)) {
    const expected = summary.total[metric];
    if (!expected || expected.total !== totals[metric].total || expected.covered !== totals[metric].covered) {
      throw new Error(`${definition.scope} LCOV ${metric} totals do not match coverage-summary.json.`);
    }
  }
  return totals;
}

export function validateReport({ definition, root, write, fsApi = fs, sourceFsApi = fs, sourceRootDirectory = root }) {
  if (definition.format === "cobertura") {
    const coverageFile = repositoryFile(root, definition.coveragePath);
    let content;
    try {
      content = fsApi.readFileSync(coverageFile, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") throw new Error(`${definition.scope} coverage report is missing: ${definition.coveragePath}`);
      throw error;
    }
    if (content.length === 0) throw new Error(`${definition.scope} coverage report is empty: ${definition.coveragePath}`);
    const parsed = parseCobertura(content, definition, root, { sourceRootDirectory, sourceFsApi });
    return { scope: definition.scope, path: definition.coveragePath, files: parsed.files, totals: parsed.totals, normalized: false };
  }
  const lcovFile = repositoryFile(root, definition.lcovPath);
  const summaryFile = repositoryFile(root, definition.summaryPath);
  let lcovDescriptor = null;
  let content;
  try {
    if (write) {
      lcovDescriptor = fs.openSync(lcovFile, "r+");
      content = fs.readFileSync(lcovDescriptor, "utf8");
    } else {
      content = fsApi.readFileSync(lcovFile, "utf8");
    }
  } catch (error) {
    if (error?.code === "ENOENT") throw new Error(`${definition.scope} LCOV report is missing: ${definition.lcovPath}`);
    throw error;
  }
  try {
    if (content.length === 0) throw new Error(`${definition.scope} LCOV report is empty: ${definition.lcovPath}`);
    let summaryContent;
    try {
      summaryContent = fsApi.readFileSync(summaryFile, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") throw new Error(`${definition.scope} coverage summary is missing: ${definition.summaryPath}`);
      throw error;
    }
    const summary = JSON.parse(summaryContent);
    const validationContext = { sourceRootDirectory, sourceFsApi };
    const parsed = parseLcov(content, definition, root, validationContext);
    const totals = assertMetricsMatchSummary(parsed.records, summary, definition, root, validationContext);
    if (write && parsed.normalizedContent !== content) {
      const normalized = Buffer.from(parsed.normalizedContent, "utf8");
      fs.writeSync(lcovDescriptor, normalized, 0, normalized.length, 0);
      fs.ftruncateSync(lcovDescriptor, normalized.length);
    }
    return { scope: definition.scope, path: definition.lcovPath, files: parsed.records.length, totals, normalized: parsed.normalizedContent !== content };
  } finally {
    if (lcovDescriptor !== null) fs.closeSync(lcovDescriptor);
  }
}

export function validateSonarCoverageReports({ root = process.cwd(), reports = REPORT_DEFINITIONS, write = true, mode = "STRICT", fsApi = fs, sourceFsApi = fs, sourceRootDirectory = root } = {}) {
  assertSafeDirectoryRoot(root, { label: "Sonar repository root" });
  if (mode === "STRICT") return reports.map((definition) => validateReport({ definition, root, write, fsApi, sourceFsApi, sourceRootDirectory }));
  if (mode !== "SONAR_PARTIAL") throw new Error(`Unknown SonarQube coverage validation mode: ${mode}`);
  return reports.map((definition) => {
    try {
      return { ...validateReport({ definition, root, write, fsApi, sourceFsApi, sourceRootDirectory }), status: "VALID", imported: true, reason: null };
    } catch (error) {
      return {
        scope: definition.scope,
        path: definition.format === "cobertura" ? definition.coveragePath : definition.lcovPath,
        status: "OMITTED",
        imported: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  });
}

function safeOutputPath(outputRoot, relativePath) {
  try {
    return resolvePathWithinRoot(outputRoot, relativePath, { label: "artifact" });
  } catch (error) {
    if (error instanceof Error && error.message.includes("escapes its artifact root")) {
      throw new Error(`SonarQube coverage output escapes its artifact root: ${relativePath}`);
    }
    throw error;
  }
}

export function stageSonarCoverageReport({ root = process.cwd(), scope, outputRoot, reports = REPORT_DEFINITIONS } = {}) {
  assertSafeDirectoryRoot(root, { label: "Sonar repository root" });
  const definition = reportDefinition(scope, reports);
  const relativePaths = definition.format === "cobertura"
    ? [definition.coveragePath]
    : [definition.lcovPath, definition.summaryPath];
  for (const relativePath of relativePaths) safeOutputPath(outputRoot, relativePath);
  const validated = validateReport({ definition, root, write: true });
  for (const relativePath of relativePaths) {
    const source = repositoryFile(root, relativePath);
    const destination = safeOutputPath(outputRoot, relativePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
  }
  return { ...validated, status: "VALID", imported: true, reason: null };
}

function outcomeStatus(outcome) {
  if (outcome === "success") return "PASS";
  if (outcome === "skipped" || !outcome) return "NOT_RUN";
  return "FAIL";
}

export function createSonarProducerResult({ scope, analyzedSha, runId, producerOutcome, validatorOutcome, producerStartedAt = null, coverageMode = "STRICT", reusedFromRunId = null, reason = null } = {}) {
  const producerStatus = outcomeStatus(producerOutcome);
  const validatorStatus = outcomeStatus(validatorOutcome);
  const resolvedReason = reason ?? (
    producerStatus !== "PASS"
      ? `Coverage producer did not succeed (${producerOutcome || "not-run"}).`
      : validatorStatus !== "PASS"
        ? `Coverage validator did not succeed (${validatorOutcome || "not-run"}).`
        : null
  );
  return {
    schemaVersion: 1,
    scope,
    analyzedSha,
    runId: String(runId),
    producer: { status: producerStatus, outcome: producerOutcome || "not-run" },
    validator: { status: validatorStatus, outcome: validatorOutcome || "not-run" },
    producerStartedAt,
    coverageMode,
    reusedFromRunId: reusedFromRunId === null ? null : String(reusedFromRunId),
    reason: resolvedReason,
  };
}

export function knownScope(value) {
  return typeof value === "string" && REPORT_DEFINITIONS.some((definition) => definition.scope === value) ? value : null;
}

export function resultScopeFromFile(fileName) {
  const basename = path.basename(fileName, ".json");
  return knownScope(basename);
}

export function resultStatus(result, key) {
  const status = result?.[key]?.status;
  return status === "PASS" || status === "FAIL" || status === "NOT_RUN" ? status : "NOT_RUN";
}

export function hasValidResultStatus(result, key) {
  const status = result?.[key]?.status;
  return status === "PASS" || status === "FAIL" || status === "NOT_RUN";
}
