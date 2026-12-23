import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gitExecutable } from "../ci/git-executable.mjs";
import { classifyRepositoryFile } from "./quality-scope.mjs";

export const DUPLICATION_POLICY_VERSION = 4;
export const DUPLICATION_TOOL = "jscpd";
export const DUPLICATION_TOOL_VERSION = "5.4.3";
export const DUPLICATION_MIN_LINES = 5;
export const DUPLICATION_MIN_TOKENS = 50;
export const DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING = true;
export const DUPLICATION_TARGET_PERCENTAGE = 0.03;
const DUPLICATION_JUSTIFICATIONS_SCHEMA_VERSION = 1;
const DUPLICATION_DURABLE_CLASSIFICATIONS = Object.freeze([
  "KEEP_INTENTIONAL",
  "NO_ACTION_NOISE",
]);

export const DUPLICATION_GRACE = Object.freeze({
  runtime: Object.freeze({
    maxLinePercentagePointIncrease: 0.05,
    maxTokenPercentagePointIncrease: 0.05,
    maxDuplicatedLinesIncrease: 80,
    maxDuplicatedTokensIncrease: 800,
  }),
  tests: Object.freeze({
    maxLinePercentagePointIncrease: 0.15,
    maxTokenPercentagePointIncrease: 0.15,
    maxDuplicatedLinesIncrease: 150,
    maxDuplicatedTokensIncrease: 1500,
  }),
  "fixtures/data": Object.freeze({
    maxLinePercentagePointIncrease: 0,
    maxTokenPercentagePointIncrease: 0,
    maxDuplicatedLinesIncrease: 0,
    maxDuplicatedTokensIncrease: 0,
  }),
  "sql-tests": Object.freeze({
    maxLinePercentagePointIncrease: 0.15,
    maxTokenPercentagePointIncrease: 0.15,
    maxDuplicatedLinesIncrease: 150,
    maxDuplicatedTokensIncrease: 1500,
  }),
});

const COMMON_IGNORES = [
  "**/node_modules/**",
  "**/.next/**",
  "**/.expo/**",
  "**/.turbo/**",
  "**/dist/**",
  "**/build/**",
  "**/generated/**",
  "**/vendor/**",
  "**/coverage/**",
  "**/*.snap",
  "**/__snapshots__/**",
  "**/.venv/**",
  "**/venv/**",
  "**/__pycache__/**",
  "**/.pytest_cache/**",
  "**/artifacts/**",
  "**/documentation/**",
  "**/CANDIDATS_LOT_*/**",
  "**/candidates/**",
];

const TEST_FILE_IGNORES = [
  "**/*.test.*",
  "**/*.spec.*",
  "**/test_*.py",
  "**/*_test.py",
  "**/conftest.py",
];

const TEST_DIR_IGNORES = [
  "**/__tests__/**",
  "**/tests/**",
];

const FIXTURE_DATA_IGNORES = [
  "**/fixtures/**",
  "**/*.fixtures.*",
  "**/*.test-fixtures.*",
  "**/test-fixtures.*",
  "**/mocks/**",
  "**/*.mocks.*",
  "**/snapshots/**",
  "**/data/**",
];

export const DUPLICATION_SCOPES = Object.freeze({
  runtime: Object.freeze({
    paths: ["apps/web/src", "apps/web/data", "apps/web/instrumentation.ts", "apps/web/instrumentation-client.ts", "apps/mobile", "scripts", "apps/web/scripts", "maintenance/python", "e2e"],
    pattern: "**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,py}",
    ignores: [
      ...COMMON_IGNORES,
      ...TEST_FILE_IGNORES,
      ...TEST_DIR_IGNORES,
      ...FIXTURE_DATA_IGNORES.filter((pattern) => pattern !== "**/data/**"),
    ],
  }),
  tests: Object.freeze({
    paths: ["apps/web/src", "apps/web/supabase/migration-contracts", "apps/mobile", "scripts", "apps/web/scripts", "maintenance/python", "e2e"],
    pattern: "**/{*.{test,spec}.{ts,tsx,js,jsx,mjs,cjs,mts,cts},test_*.py,*_test.py,conftest.py}",
    ignores: COMMON_IGNORES,
  }),
  "fixtures/data": Object.freeze({
    paths: [
      "apps/web/src/data",
      "apps/web/src/fixtures",
      "maintenance/python/src/fixtures",
      "apps/web/src/__tests__/support",
      "apps/mobile/tests/support",
    ],
    pattern: "**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,py}",
    ignores: [
      ...COMMON_IGNORES,
      ...TEST_FILE_IGNORES,
      "**/apps/web/src/data/content/**",
    ],
  }),
  "sql-tests": Object.freeze({
    paths: ["apps/web/supabase/tests", "e2e"],
    pattern: "**/*.sql",
    ignores: COMMON_IGNORES,
  }),
});

export const DUPLICATION_PATH_PREFIXES = Object.freeze([
  "apps/web/src/",
  "apps/web/scripts/",
  "apps/web/data/",
  "apps/web/supabase/tests/",
  "apps/mobile/",
  "scripts/",
  "maintenance/python/",
  "e2e/",
  "apps/web/src/data/",
  "apps/web/src/fixtures/",
  "maintenance/python/src/fixtures/",
  "apps/web/src/__tests__/support/",
  "apps/mobile/tests/support/",
]);

const KNOWN_ROOT_PREFIXES = [
  "apps/web/scripts/",
  "apps/web/supabase/",
  "apps/web/src/",
  "apps/web/data/",
  "apps/web/",
  "apps/mobile/",
  "scripts/",
  "maintenance/python/",
  "e2e/",
];

function stripRepositoryRootPrefix(normalized, repositoryRoot) {
  if (!repositoryRoot) return { path: normalized, matchedRoot: false, root: null };
  const normalizedRoot = normalizeOccurrencePath(repositoryRoot);
  if (!normalizedRoot) return { path: normalized, matchedRoot: false, root: null };
  const cleanRoot = normalizedRoot.replace(/\/+$/, "");
  if (!cleanRoot) return { path: normalized, matchedRoot: false, root: null };
  const rootPrefix = `${cleanRoot}/`;
  if (normalized.startsWith(rootPrefix)) {
    return { path: normalized.slice(rootPrefix.length), matchedRoot: true, root: cleanRoot };
  }
  const isWindowsRoot = process.platform === "win32" || /^[A-Za-z]:\//.test(cleanRoot);
  if (isWindowsRoot && normalized.toLowerCase().startsWith(rootPrefix.toLowerCase())) {
    return { path: normalized.slice(rootPrefix.length), matchedRoot: true, root: cleanRoot.toLowerCase() };
  }
  return { path: normalized, matchedRoot: false, root: null };
}

function isAbsoluteNormalizedPath(normalized) {
  return normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized);
}

function hasTraversalSegments(normalized) {
  return normalized.split("/").some((segment) => segment === "..");
}

export function listGitCandidateFiles(repositoryRoot, candidateSha) {
  if (!repositoryRoot || !candidateSha || !/^[0-9a-f]{40}$/i.test(candidateSha)) {
    throw new Error(`listGitCandidateFiles requires a repositoryRoot and full candidateSha (got ${candidateSha ?? "<missing>"}).`);
  }
  const output = execFileSync(gitExecutable(), ["ls-tree", "-r", "--name-only", candidateSha], {
    cwd: repositoryRoot,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
  return new Set(
    output
      .split(/\r?\n/)
      .map((line) => line.replaceAll("\\", "/").replace(/^\.\//, "").trim())
      .filter(Boolean),
  );
}

export function isPathAdmissibleForDuplicationScope(filePath, scopeName) {
  const scope = DUPLICATION_SCOPES[scopeName];
  if (!scope || typeof filePath !== "string" || filePath.length === 0) return false;
  const normalized = filePath.replaceAll("\\", "/").replace(/^\.\//, "");
  if (isAbsoluteNormalizedPath(normalized) || hasTraversalSegments(normalized)
    || path.posix.normalize(normalized) !== normalized) return false;
  if (!scope.paths.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`))) return false;
  if (scopeName === "sql-tests" ? !/\.sql$/i.test(normalized) : !/\.(?:[cm]?[jt]sx?|py)$/i.test(normalized)) return false;

  const segments = normalized.split("/");
  if (segments.some((seg) => ["node_modules", ".next", ".expo", ".turbo", "dist", "build", "generated", "vendor", "coverage", "__snapshots__", ".venv", "venv", "__pycache__", ".pytest_cache", "artifacts", "documentation", "candidates"].includes(seg) || seg.startsWith("CANDIDATS_LOT_"))) {
    return false;
  }
  if (normalized.endsWith(".snap")) return false;

  const { nature, runtimeDataModule } = classifyRepositoryFile(normalized);
  if (nature === "generated" || nature === "documentation" || nature === "migration" || nature === "type-declaration") {
    return false;
  }
  const base = path.posix.basename(normalized);
  const isTestFile = nature === "test"
    || /\.(?:test|spec)\.[^.]+$/i.test(base)
    || /^test_.*\.py$/i.test(base)
    || /_test\.py$/i.test(base)
    || base === "conftest.py";

  if (scopeName === "sql-tests") return normalized.endsWith(".sql");
  if (scopeName === "tests") return isTestFile;
  if (isTestFile) return false;

  if (scopeName === "fixtures/data") return nature !== "executable" && !runtimeDataModule;
  if (scopeName === "runtime") {
    // Executable modules under data directories can run in production (for
    // example quiz banks); static data remains admissible only to fixtures/data.
    // JSCPD scans standalone e2e support scripts under its runtime glob.
    // Keep their occurrences, while preserving the detector's fixture/test exclusions.
    const scannedE2eSupport = nature === "test-support" && normalized.startsWith("e2e/")
      && !segments.some((seg) => ["__tests__", "tests", "mocks", "fixtures", "snapshots", "data"].includes(seg))
      && !/\.(?:fixtures|test-fixtures|mocks)\./i.test(base);
    if ((nature === "test-support" && !scannedE2eSupport) || nature === "fixture"
      || (nature === "static-data" && !runtimeDataModule)) return false;
    if (segments.some((seg) => ["__tests__", "tests", "mocks", "snapshots"].includes(seg))) return false;
    return true;
  }
  return false;
}

export function canonicalizeJscpdOccurrencePath(
  sourcePath,
  repositoryRoot = null,
  { candidateFiles = null, scopeName = null } = {},
) {
  const normalized = normalizeOccurrencePath(sourcePath);
  if (!normalized || hasTraversalSegments(normalized)) return null;

  let rel;
  if (isAbsoluteNormalizedPath(normalized)) {
    const stripped = stripRepositoryRootPrefix(normalized, repositoryRoot);
    if (!stripped.matchedRoot) return null;
    rel = stripped.path;
  } else {
    rel = normalized;
  }

  if (!rel || hasTraversalSegments(rel) || isAbsoluteNormalizedPath(rel)) return null;
  if (!KNOWN_ROOT_PREFIXES.some((prefix) => rel.startsWith(prefix)) && repositoryRoot && !candidateFiles) {
    const matches = findDuplicationPathMatches(rel, repositoryRoot);
    if (matches.length > 1) return null;
  }
  if (candidateFiles) {
    if (!candidateFiles.has(rel)) return null;
    if (scopeName && !isPathAdmissibleForDuplicationScope(rel, scopeName)) return null;
  }
  return rel;
}

export function findDuplicationPathMatches(filePath, repositoryRoot = process.cwd()) {
  const normalizedInput = normalizeOccurrencePath(String(filePath ?? ""));
  if (!normalizedInput) return [];
  const stripped = stripRepositoryRootPrefix(normalizedInput, repositoryRoot);
  const normalized = stripped.path;
  if (!normalized) return [];
  if (KNOWN_ROOT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return [normalized];
  }
  if (!repositoryRoot) return [];
  const matches = [];
  for (const prefix of DUPLICATION_PATH_PREFIXES) {
    const candidate = `${prefix}${normalized}`;
    if (fs.existsSync(path.join(repositoryRoot, ...candidate.split("/")))) {
      matches.push(candidate);
    }
  }
  if (matches.length === 0 && fs.existsSync(path.join(repositoryRoot, ...normalized.split("/")))) {
    matches.push(normalized);
  }
  return [...new Set(matches)];
}

export function resolveDuplicationPath(filePath, repositoryRoot = process.cwd()) {
  const normalizedInput = normalizeOccurrencePath(String(filePath ?? ""));
  if (!normalizedInput) return "";
  const normalized = stripRepositoryRootPrefix(normalizedInput, repositoryRoot).path;
  if (!normalized) return "";
  if (KNOWN_ROOT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return normalized;
  }
  const matches = findDuplicationPathMatches(normalized, repositoryRoot);
  if (matches.length === 1) return matches[0];
  return normalized;
}

function runtimeForKnownPath(normalized) {
  const runtime = classifyRepositoryFile(normalized).runtime;
  return runtime === "postgresql" ? "sql" : runtime;
}

export function duplicationRuntimeForPath(filePath, repositoryRoot = process.cwd()) {
  const normalizedInput = normalizeOccurrencePath(String(filePath ?? ""));
  if (!normalizedInput) return "unknown";
  const normalized = stripRepositoryRootPrefix(normalizedInput, repositoryRoot).path;
  if (!normalized) return "unknown";
  if (KNOWN_ROOT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return runtimeForKnownPath(normalized);
  }
  const matches = findDuplicationPathMatches(normalized, repositoryRoot);
  if (matches.length > 1) {
    const runtimes = new Set(matches.map(runtimeForKnownPath));
    if (runtimes.size > 1) return "ambiguous";
    return [...runtimes][0];
  }
  if (matches.length === 1) {
    return runtimeForKnownPath(matches[0]);
  }
  return runtimeForKnownPath(normalized);
}

export function classifyCloneRuntimeAttribution(occurrenceA, occurrenceB, repositoryRoot = process.cwd()) {
  const runtimeA = duplicationRuntimeForPath(occurrenceA?.path, repositoryRoot);
  const runtimeB = duplicationRuntimeForPath(occurrenceB?.path, repositoryRoot);
  const isCrossRuntime = runtimeA !== runtimeB;
  const runtimes = isCrossRuntime ? [runtimeA, runtimeB].sort() : [runtimeA];
  return {
    runtimeA,
    runtimeB,
    isCrossRuntime,
    runtimes,
    attribution: isCrossRuntime ? "transversal" : runtimeA,
    pairKey: isCrossRuntime ? runtimes.join("+") : runtimeA,
  };
}

export function summarizeDuplicationByRuntime(occurrences = [], repositoryRoot = process.cwd()) {
  const byRuntime = {};
  const transversalPairs = {};
  for (const occurrence of occurrences) {
    const info = classifyCloneRuntimeAttribution(occurrence.occurrenceA, occurrence.occurrenceB, repositoryRoot);
    const linesA = Math.max(0, (occurrence.occurrenceA?.endLine ?? 0) - (occurrence.occurrenceA?.startLine ?? 1) + 1);
    const linesB = Math.max(0, (occurrence.occurrenceB?.endLine ?? 0) - (occurrence.occurrenceB?.startLine ?? 1) + 1);
    const recordRuntime = (runtimeName, lines) => {
      const entry = byRuntime[runtimeName] ?? { clonePairs: 0, intraRuntimeClones: 0, crossRuntimeClones: 0, pairedLines: 0, fingerprints: new Set() };
      entry.clonePairs += 1;
      if (info.isCrossRuntime) entry.crossRuntimeClones += 1;
      else entry.intraRuntimeClones += 1;
      entry.pairedLines += lines;
      if (occurrence.fingerprint) entry.fingerprints.add(occurrence.fingerprint);
      byRuntime[runtimeName] = entry;
    };
    if (info.isCrossRuntime) {
      recordRuntime(info.runtimeA, linesA);
      recordRuntime(info.runtimeB, linesB);
      const pairEntry = transversalPairs[info.pairKey] ?? { clonePairs: 0, pairedLines: 0, fingerprints: new Set() };
      pairEntry.clonePairs += 1;
      pairEntry.pairedLines += linesA + linesB;
      if (occurrence.fingerprint) pairEntry.fingerprints.add(occurrence.fingerprint);
      transversalPairs[info.pairKey] = pairEntry;
    } else {
      recordRuntime(info.runtimeA, linesA + linesB);
    }
  }
  const finalize = (map) => Object.fromEntries(
    Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, { ...entry, fingerprints: entry.fingerprints.size }]),
  );
  return {
    byRuntime: finalize(byRuntime),
    transversalPairs: finalize(transversalPairs),
  };
}

export function computeDuplicationPolicyFingerprint(policyDescriptor) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(policyDescriptor))
    .digest("hex");
}

const DUPLICATION_POLICY_DESCRIPTOR = {
  version: DUPLICATION_POLICY_VERSION,
  tool: DUPLICATION_TOOL,
  toolVersion: DUPLICATION_TOOL_VERSION,
  minLines: DUPLICATION_MIN_LINES,
  minTokens: DUPLICATION_MIN_TOKENS,
  newCloneFingerprintsBlocking: DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
  scopes: DUPLICATION_SCOPES,
  grace: DUPLICATION_GRACE,
};

export const DUPLICATION_POLICY_FINGERPRINT = computeDuplicationPolicyFingerprint(DUPLICATION_POLICY_DESCRIPTOR);

const DUPLICATION_METRICS_POLICY_FINGERPRINT = computeDuplicationPolicyFingerprint({
  tool: DUPLICATION_TOOL,
  toolVersion: DUPLICATION_TOOL_VERSION,
  minLines: DUPLICATION_MIN_LINES,
  minTokens: DUPLICATION_MIN_TOKENS,
  newCloneFingerprintsBlocking: DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
  grace: DUPLICATION_GRACE,
});

// The checked-in metrics baseline predates corpus membership corrections. It
// remains the historical ratchet anchor when all measurement policy inputs
// still match; detector version/threshold, blocking, or grace changes still invalidate it.
const COMPATIBLE_METRICS_BASELINE_FINGERPRINTS = new Map([
  ["0fc22738430e4a2c38f01ad69ec8ae18bba9683c30487a0c1d7d7da7f89057da", "8e55c8799492b608960a488fd95c2fe6a8681cbbda71d602fd5db6101663105b"],
]);

const DUPLICATION_METRICS_BASELINE_SCHEMA_VERSION = 2;

export function buildJscpdArguments(scopeName, baselinePath, outputDirectory, reporters = "json", repositoryRoot = null) {
  const scope = DUPLICATION_SCOPES[scopeName];
  if (!scope) throw new Error(`Unknown duplication scope: ${scopeName}`);
  if (typeof reporters !== "string" || reporters.trim().length === 0) {
    throw new Error("Duplication reporters must be a non-empty string.");
  }
  // Canonical baselines live in <repository>/scripts/checks. Callers using a
  // standalone baseline can supply the root explicitly.
  const baselineDirectory = path.dirname(path.resolve(baselinePath));
  const canonicalBaseline = path.basename(baselineDirectory) === "checks"
    && path.basename(path.dirname(baselineDirectory)) === "scripts";
  const root = path.resolve(repositoryRoot ?? (canonicalBaseline ? path.resolve(baselineDirectory, "../..") : process.cwd()))
    .replaceAll("\\", "/");
  if (/[,\[\]{}*?]/.test(root)) {
    throw new Error("Duplication repository root cannot contain jscpd glob or list delimiters.");
  }
  return [
    ...scope.paths,
    "--pattern", scope.pattern,
    "--min-lines", String(DUPLICATION_MIN_LINES),
    "--min-tokens", String(DUPLICATION_MIN_TOKENS),
    // JSCPD 5 matches ignores against absolute paths. Anchor this one to the
    // scanned root so an artifacts directory above the repository cannot hide it.
    "--ignore", scope.ignores.map((ignore) => ignore === "**/artifacts/**"
      ? `${root}/**/artifacts/**` : ignore).join(","),
    "--baseline", baselinePath,
    "--reporters", reporters,
    "--output", outputDirectory,
    "--absolute",
    "--silent",
    "--no-colors",
    "--no-tips",
  ];
}

export function validateDuplicationMetricsBaseline(baseline) {
  if (!baseline || baseline.schemaVersion !== DUPLICATION_METRICS_BASELINE_SCHEMA_VERSION) {
    throw new Error("duplication metrics baseline malformed: schemaVersion 2 required.");
  }
  if (typeof baseline.sourceCommit !== "string" || !/^[0-9a-f]{40}$/i.test(baseline.sourceCommit)) {
    throw new Error("duplication metrics baseline malformed: full sourceCommit required.");
  }
  if (baseline.tool !== DUPLICATION_TOOL || baseline.toolVersion !== DUPLICATION_TOOL_VERSION) {
    throw new Error("duplication metrics baseline stale: tool version mismatch.");
  }
  if (baseline.minLines !== DUPLICATION_MIN_LINES || baseline.minTokens !== DUPLICATION_MIN_TOKENS) {
    throw new Error("duplication metrics baseline stale: detector thresholds mismatch.");
  }
  if (typeof baseline.policyFingerprint !== "string" || !/^[0-9a-f]{64}$/i.test(baseline.policyFingerprint)) {
    throw new Error("duplication metrics baseline malformed: policy fingerprint must be a SHA-256 hex string.");
  }
  const compatibleMetricsFingerprint = COMPATIBLE_METRICS_BASELINE_FINGERPRINTS.get(baseline.policyFingerprint);
  if (baseline.policyFingerprint !== DUPLICATION_POLICY_FINGERPRINT
    && compatibleMetricsFingerprint !== DUPLICATION_METRICS_POLICY_FINGERPRINT) {
    throw new Error("duplication metrics baseline stale: policy fingerprint mismatch.");
  }
  for (const scopeName of Object.keys(DUPLICATION_SCOPES)) {
    const scope = baseline.scopes?.[scopeName];
    if (!scope || !Number.isInteger(scope.files) || !Number.isInteger(scope.lines) || !Number.isInteger(scope.tokens)) {
      throw new Error(`duplication metrics baseline malformed: missing ${scopeName} scope.`);
    }
    for (const field of ["clones", "fingerprints", "duplicatedLines", "duplicatedTokens"]) {
      if (!Number.isInteger(scope[field]) || scope[field] < 0) {
        throw new Error(`duplication metrics baseline malformed: invalid ${scopeName}.${field}.`);
      }
    }
  }
  return baseline;
}

function percentagePointDelta(currentValue, currentTotal, baselineValue, baselineTotal) {
  return (currentValue / currentTotal - baselineValue / baselineTotal) * 100;
}

export function compareDuplicationMetrics(current, baseline, scopeName = "runtime") {
  const grace = DUPLICATION_GRACE[scopeName];
  if (!grace) throw new Error(`Unknown duplication scope: ${scopeName}`);

  const deltas = {
    duplicatedLines: current.duplicatedLines - baseline.duplicatedLines,
    duplicatedTokens: current.duplicatedTokens - baseline.duplicatedTokens,
    linePercentagePoints: percentagePointDelta(
      current.duplicatedLines,
      current.lines,
      baseline.duplicatedLines,
      baseline.lines,
    ),
    tokenPercentagePoints: percentagePointDelta(
      current.duplicatedTokens,
      current.tokens,
      baseline.duplicatedTokens,
      baseline.tokens,
    ),
  };
  const hasRegression = Object.values(deltas).some((delta) => delta > 0);
  const failures = [];
  if (DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING && (current.newClones ?? 0) > 0) {
    failures.push(`new clone fingerprints detected (${current.newClones})`);
  }
  const epsilon = 1e-9;
  const limits = [
    ["duplicatedLines", grace.maxDuplicatedLinesIncrease],
    ["duplicatedTokens", grace.maxDuplicatedTokensIncrease],
    ["linePercentagePoints", grace.maxLinePercentagePointIncrease],
    ["tokenPercentagePoints", grace.maxTokenPercentagePointIncrease],
  ];
  for (const [field, limit] of limits) {
    if (deltas[field] > limit + epsilon) {
      failures.push(`${field} exceeded grace (${deltas[field]} > ${limit})`);
    }
  }

  return {
    status: failures.length > 0 ? "FAIL" : hasRegression ? "PASS_WITH_GRACE" : "PASS",
    failures,
    deltas,
  };
}

export function evaluateDuplicationTarget(metrics, target = DUPLICATION_TARGET_PERCENTAGE) {
  const lines = Number(metrics?.lines);
  const tokens = Number(metrics?.tokens);
  const duplicatedLines = Number(metrics?.duplicatedLines);
  const duplicatedTokens = Number(metrics?.duplicatedTokens);
  if (![lines, tokens, duplicatedLines, duplicatedTokens].every((value) => Number.isInteger(value) && value >= 0)) {
    throw new Error("duplication target evaluation requires non-negative integer metrics.");
  }
  if (lines === 0 || tokens === 0 || duplicatedLines > lines || duplicatedTokens > tokens) {
    throw new Error("duplication target evaluation requires positive totals and valid duplicated counts.");
  }
  const lineRatio = duplicatedLines / lines;
  const tokenRatio = duplicatedTokens / tokens;
  return {
    targetPercentage: target * 100,
    lineRatio,
    tokenRatio,
    lineStatus: lineRatio <= target ? "TARGET_MET" : "NOT_READY_FOR_3_PERCENT_ENFORCEMENT",
    tokenStatus: tokenRatio <= target ? "TARGET_MET" : "NOT_READY_FOR_3_PERCENT_ENFORCEMENT",
    status: lineRatio <= target && tokenRatio <= target ? "TARGET_MET" : "NOT_READY_FOR_3_PERCENT_ENFORCEMENT",
  };
}

export function readJscpdMetrics(report) {
  const total = report?.statistics?.total;
  if (!total || !Number.isInteger(total.sources) || !Number.isInteger(total.lines) || !Number.isInteger(total.tokens)) {
    throw new Error("jscpd report malformed: statistics.total is required.");
  }
  return {
    files: total.sources,
    lines: total.lines,
    tokens: total.tokens,
    clones: total.clones,
    duplicatedLines: total.duplicatedLines,
    duplicatedTokens: total.duplicatedTokens,
    percentage: total.percentage,
    percentageTokens: total.percentageTokens,
    newClones: total.newClones ?? 0,
  };
}

export function nativeBaselineFingerprintCount(baseline) {
  if (!baseline || baseline.version !== 1 || !baseline.fingerprints || typeof baseline.fingerprints !== "object") {
    throw new Error("jscpd baseline malformed: version 1 fingerprints are required.");
  }
  return Object.keys(baseline.fingerprints).length;
}

export function readJscpdFingerprints(sarifReport) {
  const results = sarifReport?.runs?.[0]?.results;
  if (!Array.isArray(results)) {
    throw new Error("jscpd SARIF report malformed: runs[0].results is required.");
  }

  const fingerprints = new Set();
  for (const result of results) {
    const fingerprint = result?.partialFingerprints?.["jscpdCloneHash/v1"];
    if (typeof fingerprint !== "string" || fingerprint.length === 0) {
      throw new Error("jscpd SARIF report malformed: jscpdCloneHash/v1 is required.");
    }
    fingerprints.add(fingerprint);
  }
  return fingerprints;
}

function firstString(...values) {
  return values.find((value) => typeof value === "string" && value.length > 0) ?? null;
}

function firstInteger(...values) {
  return values.find((value) => Number.isInteger(value)) ?? null;
}

function normalizeOccurrencePath(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//i.test(raw) && !/^file:\/\//i.test(raw)) {
    return null;
  }
  const withoutFileScheme = raw
    .replace(/^file:\/{2,3}(?=[A-Za-z]:)/i, "")
    .replace(/^file:\/\//i, "");
  if (/^[A-Za-z]:(?![\\/])/.test(withoutFileScheme)) {
    return null;
  }
  return withoutFileScheme
    .replace(/^\\\\\?\\/, "")
    .replaceAll("\\", "/")
    .replace(/^\.\//, "");
}

function canonicalizeReportPathOrThrow(sourcePath, repositoryRoot, context) {
  const canonical = canonicalizeJscpdOccurrencePath(sourcePath, repositoryRoot);
  if (!canonical) {
    throw new Error(`jscpd report contains an external or ambiguous path (${context}): ${sourcePath}`);
  }
  return canonical;
}

export function canonicalizeJscpdReports(report, sarifReport, repositoryRoot = process.cwd()) {
  const nextReport = structuredClone(report);
  if (Array.isArray(nextReport?.duplicates)) {
    for (const [index, duplicate] of nextReport.duplicates.entries()) {
      for (const side of ["firstFile", "secondFile"]) {
        const location = duplicate?.[side];
        if (!location || typeof location !== "object") continue;
        for (const key of ["name", "path", "file", "fileName", "uri"]) {
          if (typeof location[key] === "string" && location[key].length > 0) {
            location[key] = canonicalizeReportPathOrThrow(location[key], repositoryRoot, `JSON duplicate ${index + 1} ${side}.${key}`);
          }
        }
      }
    }
  }
  const nextSarif = structuredClone(sarifReport);
  if (Array.isArray(nextSarif?.runs)) {
    for (const run of nextSarif.runs) {
      if (Array.isArray(run?.artifacts)) {
        for (const [index, artifact] of run.artifacts.entries()) {
          if (typeof artifact?.location?.uri === "string" && artifact.location.uri.length > 0) {
            artifact.location.uri = canonicalizeReportPathOrThrow(artifact.location.uri, repositoryRoot, `SARIF artifact ${index + 1}`);
          }
        }
      }
      if (Array.isArray(run?.results)) {
        for (const [index, result] of run.results.entries()) {
          for (const loc of result?.locations ?? []) {
            if (typeof loc?.physicalLocation?.artifactLocation?.uri === "string" && loc.physicalLocation.artifactLocation.uri.length > 0) {
              const rawUri = loc.physicalLocation.artifactLocation.uri;
              const canonicalUri = canonicalizeReportPathOrThrow(rawUri, repositoryRoot, `SARIF result ${index + 1} location`);
              loc.physicalLocation.artifactLocation.uri = canonicalUri;
              if (typeof result?.message?.text === "string") {
                result.message.text = result.message.text.replaceAll(rawUri, canonicalUri);
              }
            }
          }
          for (const rel of result?.relatedLocations ?? []) {
            if (typeof rel?.physicalLocation?.artifactLocation?.uri === "string" && rel.physicalLocation.artifactLocation.uri.length > 0) {
              const rawUri = rel.physicalLocation.artifactLocation.uri;
              const canonicalUri = canonicalizeReportPathOrThrow(rawUri, repositoryRoot, `SARIF result ${index + 1} relatedLocation`);
              rel.physicalLocation.artifactLocation.uri = canonicalUri;
              if (typeof rel?.message?.text === "string") {
                rel.message.text = rel.message.text.replaceAll(rawUri, canonicalUri);
              }
              if (typeof result?.message?.text === "string") {
                result.message.text = result.message.text.replaceAll(rawUri, canonicalUri);
              }
            }
          }
        }
      }
    }
  }
  return { report: nextReport, sarifReport: nextSarif };
}

function readJscpdOccurrence(location, repositoryRoot = null, options = {}) {
  if (!location || typeof location !== "object") return null;
  const sourcePath = firstString(location.name, location.path, location.file, location.fileName, location.uri);
  const startLine = firstInteger(location.start, location.startLine, location.startLoc?.line, location.region?.startLine);
  const endLine = firstInteger(location.end, location.endLine, location.endLoc?.line, location.region?.endLine);
  if (!sourcePath || startLine === null || endLine === null || startLine < 1 || endLine < startLine) return null;
  const canonicalPath = canonicalizeJscpdOccurrencePath(sourcePath, repositoryRoot, options);
  if (!canonicalPath) return null;
  return { path: canonicalPath, startLine, endLine };
}

function readSarifOccurrence(result, index, repositoryRoot = null, options = {}) {
  const locationEntry = index === 0
    ? result?.locations?.[0]
    : result?.relatedLocations?.[0] ?? result?.locations?.[1];
  const location = locationEntry?.physicalLocation;
  if (!location) return null;
  return readJscpdOccurrence({
    uri: location.artifactLocation?.uri,
    region: location.region,
  }, repositoryRoot, options);
}

function hasSarifOccurrence(result, index) {
  return index === 0
    ? Array.isArray(result?.locations) && result.locations.length > 0
    : (Array.isArray(result?.relatedLocations) && result.relatedLocations.length > 0)
      || (Array.isArray(result?.locations) && result.locations.length > 1);
}

export function readJscpdOccurrences(
  report,
  sarifReport,
  scopeName,
  { repositoryRoot = process.cwd(), candidateFiles = null } = {},
) {
  if (typeof scopeName !== "string" || scopeName.length === 0) {
    throw new Error("jscpd occurrence projection requires a scope name.");
  }
  const duplicates = report?.duplicates;
  const results = sarifReport?.runs?.[0]?.results;
  if (!Array.isArray(duplicates)) {
    throw new Error("jscpd report malformed: duplicates is required for occurrence projection.");
  }
  if (!Array.isArray(results)) {
    throw new Error("jscpd SARIF report malformed: runs[0].results is required for occurrence projection.");
  }
  if (duplicates.length !== results.length) {
    throw new Error(`jscpd occurrence projection mismatch: ${duplicates.length} JSON clones versus ${results.length} SARIF results.`);
  }

  const occurrenceOptions = { candidateFiles, scopeName: candidateFiles ? scopeName : null };

  return duplicates.map((duplicate, index) => {
    const fingerprint = results[index]?.partialFingerprints?.["jscpdCloneHash/v1"];
    if (typeof fingerprint !== "string" || fingerprint.length === 0) {
      throw new Error("jscpd SARIF report malformed: jscpdCloneHash/v1 is required for occurrence projection.");
    }
    const jsonOccurrenceA = readJscpdOccurrence(duplicate?.firstFile, repositoryRoot, occurrenceOptions);
    const jsonOccurrenceB = readJscpdOccurrence(duplicate?.secondFile, repositoryRoot, occurrenceOptions);
    const sarifOccurrenceA = readSarifOccurrence(results[index], 0, repositoryRoot, occurrenceOptions);
    const sarifOccurrenceB = readSarifOccurrence(results[index], 1, repositoryRoot, occurrenceOptions);
    if ((duplicate?.firstFile && !jsonOccurrenceA) || (duplicate?.secondFile && !jsonOccurrenceB)) {
      throw new Error(`jscpd occurrence projection malformed at clone ${index + 1}: invalid JSON source location.`);
    }
    if ((hasSarifOccurrence(results[index], 0) && !sarifOccurrenceA)
      || (hasSarifOccurrence(results[index], 1) && !sarifOccurrenceB)) {
      throw new Error(`jscpd occurrence projection malformed at clone ${index + 1}: invalid SARIF source location.`);
    }
    if (jsonOccurrenceA && sarifOccurrenceA && JSON.stringify(jsonOccurrenceA) !== JSON.stringify(sarifOccurrenceA)) {
      throw new Error(`jscpd occurrence projection incoherent at clone ${index + 1}: first source location differs between JSON and SARIF.`);
    }
    if (jsonOccurrenceB && sarifOccurrenceB && JSON.stringify(jsonOccurrenceB) !== JSON.stringify(sarifOccurrenceB)) {
      throw new Error(`jscpd occurrence projection incoherent at clone ${index + 1}: second source location differs between JSON and SARIF.`);
    }
    const occurrenceA = jsonOccurrenceA ?? sarifOccurrenceA;
    const occurrenceB = jsonOccurrenceB ?? sarifOccurrenceB;
    if (!occurrenceA || !occurrenceB) {
      throw new Error(`jscpd occurrence projection malformed at clone ${index + 1}: two source locations are required.`);
    }
    return {
      scope: scopeName,
      fingerprint,
      occurrenceA,
      occurrenceB,
    };
  });
}

function justificationError(message) {
  throw new Error(`duplication justifications malformed: ${message}`);
}

function evidenceCoversOccurrence(evidence, occurrence) {
  const normalizedEvidence = evidence.replaceAll("\\", "/");
  const normalizedPath = normalizeOccurrencePath(occurrence.path);
  if (normalizedEvidence.includes(normalizedPath)) return true;
  return DUPLICATION_PATH_PREFIXES.some((prefix) => {
    if (!normalizedPath.startsWith(prefix)) return false;
    const relativePath = normalizedPath.slice(prefix.length);
    return normalizedEvidence.split(/\s+/).some((token) => {
      const reference = token.replace(/^[([{`"']+/, "").replace(/[)\]},;.!?`"']+$/, "");
      return reference === relativePath || reference.startsWith(relativePath + ":");
    });
  });
}

function evidenceCoversCurrentPair(evidence, occurrences) {
  return occurrences.some((occurrence) => (
    evidenceCoversOccurrence(evidence, occurrence.occurrenceA)
    && evidenceCoversOccurrence(evidence, occurrence.occurrenceB)
  ));
}

export function validateDuplicationJustificationsRegistry(
  registry,
  {
    nativeBaselines = {},
    currentFingerprintsByScope = null,
    currentOccurrencesByScope = null,
    reviewedRefValidation = null,
  } = {},
) {
  if (!registry || registry.schemaVersion !== DUPLICATION_JUSTIFICATIONS_SCHEMA_VERSION) {
    justificationError(`schemaVersion ${DUPLICATION_JUSTIFICATIONS_SCHEMA_VERSION} required.`);
  }
  if (!Array.isArray(registry.justifications)) {
    justificationError("justifications array is required.");
  }

  const seen = new Set();
  const counts = Object.fromEntries(Object.keys(DUPLICATION_SCOPES).map((scopeName) => [scopeName, 0]));
  const classificationCounts = Object.fromEntries(DUPLICATION_DURABLE_CLASSIFICATIONS.map((classification) => [classification, 0]));
  const classifications = Object.fromEntries(DUPLICATION_DURABLE_CLASSIFICATIONS.map((classification) => [classification, []]));
  const stale = [];
  const staleByClassification = Object.fromEntries(DUPLICATION_DURABLE_CLASSIFICATIONS.map((classification) => [classification, []]));
  const reviewedRefChecks = new Map();
  for (const [index, justification] of registry.justifications.entries()) {
    if (!justification || typeof justification !== "object") {
      justificationError(`entry ${index} must be an object.`);
    }
    const { scope, fingerprint, classification, reason, evidence, reviewedRef } = justification;
    if (!Object.hasOwn(DUPLICATION_SCOPES, scope)) {
      justificationError(`entry ${index} has an unknown scope.`);
    }
    if (typeof fingerprint !== "string" || !/^[0-9a-f]{16}$/i.test(fingerprint)) {
      justificationError(`entry ${index} has an invalid fingerprint.`);
    }
    const identity = `${scope}:${fingerprint}`;
    if (seen.has(identity)) {
      justificationError(`duplicate entry for ${identity}.`);
    }
    seen.add(identity);
    if (!DUPLICATION_DURABLE_CLASSIFICATIONS.includes(classification)) {
      justificationError(`entry ${index} must use KEEP_INTENTIONAL or NO_ACTION_NOISE.`);
    }
    if (typeof reason !== "string" || reason.trim().length === 0) {
      justificationError(`entry ${index} requires a non-empty reason.`);
    }
    if (typeof evidence !== "string" || evidence.trim().length === 0) {
      justificationError(`entry ${index} requires non-empty evidence.`);
    }
    if (typeof reviewedRef !== "string" || !/^[0-9a-f]{40}$/i.test(reviewedRef)) {
      justificationError(`entry ${index} requires a full reviewedRef SHA.`);
    }
    if (reviewedRefValidation) {
      const { auditedSha, gitRunner } = reviewedRefValidation;
      if (typeof auditedSha !== "string" || !/^[0-9a-f]{40}$/i.test(auditedSha)) {
        justificationError("reviewedRef validation requires a full audited SHA.");
      }
      if (typeof gitRunner !== "function") {
        justificationError("reviewedRef validation requires a Git runner.");
      }
      const cacheKey = `${reviewedRef}:${auditedSha}`;
      let reviewedRefCheck = reviewedRefChecks.get(cacheKey);
      if (reviewedRefCheck === undefined) {
        try {
          gitRunner(["cat-file", "-e", `${reviewedRef}^{commit}`]);
        } catch {
          reviewedRefCheck = "missing";
        }
        if (reviewedRefCheck === undefined) {
          try {
            gitRunner(["merge-base", "--is-ancestor", reviewedRef, auditedSha]);
          } catch {
            reviewedRefCheck = "not-ancestor";
          }
        }
        if (reviewedRefCheck === undefined) reviewedRefCheck = "valid";
        reviewedRefChecks.set(cacheKey, reviewedRefCheck);
      }
      if (reviewedRefCheck === "missing") {
        justificationError(`entry ${index} reviewedRef does not resolve to a Git commit.`);
      }
      if (reviewedRefCheck === "not-ancestor") {
        justificationError(`entry ${index} reviewedRef ${reviewedRef} is not an ancestor of audited SHA ${auditedSha}.`);
      }
    }

    const currentFingerprints = currentFingerprintsByScope?.[scope];
    const baseline = nativeBaselines[scope];
    nativeBaselineFingerprintCount(baseline);
    if (!Object.hasOwn(baseline.fingerprints, fingerprint) && !currentFingerprints?.has(fingerprint)) {
      justificationError(`entry ${index} targets an unknown native fingerprint or CURRENT fingerprint.`);
    }

    if (currentFingerprints && !currentFingerprints.has(fingerprint)) {
      stale.push(identity);
      staleByClassification[classification].push(identity);
    }
    const currentOccurrences = currentOccurrencesByScope?.[scope];
    if (currentOccurrences && currentFingerprints?.has(fingerprint)) {
      const matchingOccurrences = currentOccurrences.filter((occurrence) => occurrence.fingerprint === fingerprint);
      if (!evidenceCoversCurrentPair(evidence, matchingOccurrences)) {
        justificationError(`entry ${index} evidence does not cover the CURRENT occurrence pair.`);
      }
    }
    counts[scope] += 1;
    classificationCounts[classification] += 1;
    classifications[classification].push(identity);
  }

  return {
    counts,
    classificationCounts,
    classifications,
    keepIntentional: classificationCounts.KEEP_INTENTIONAL,
    noActionNoise: classificationCounts.NO_ACTION_NOISE,
    stale,
    staleKeepIntentional: staleByClassification.KEEP_INTENTIONAL,
    staleNoActionNoise: staleByClassification.NO_ACTION_NOISE,
  };
}
