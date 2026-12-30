import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { gitExecutable } from "../ci/git-executable.mjs";
import { classifyRepositoryFile } from "./quality-scope.mjs";
import { DUPLICATION_SCOPES, DUPLICATION_PATH_PREFIXES, KNOWN_ROOT_PREFIXES } from "./duplication-policy-config.mjs";

export function normalizeOccurrencePath(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//i.test(raw) && !/^file:\/\//i.test(raw)) return null;
  const withoutFileScheme = raw.replace(/^file:\/{2,3}(?=[A-Za-z]:)/i, "").replace(/^file:\/\//i, "");
  if (/^[A-Za-z]:(?![\\/])/.test(withoutFileScheme)) return null;
  return withoutFileScheme.replace(/^\\\\\?\\/, "").replaceAll("\\", "/").replace(/^\.\//, "");
}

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

export function listGitUntrackedFilesForScope(repositoryRoot, scopeName) {
  if (!repositoryRoot || !DUPLICATION_SCOPES[scopeName]) {
    throw new Error(`listGitUntrackedFilesForScope requires a repositoryRoot and known scope (got ${scopeName ?? "<missing>"}).`);
  }
  const output = execFileSync(gitExecutable(), ["ls-files", "--others", "--exclude-standard", "-z"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
  return output.split("\0")
    .map((file) => file.replaceAll("\\", "/").replace(/^\.\//, "").trim())
    .filter((file) => file && isPathAdmissibleForDuplicationScope(file, scopeName));
}

export function isPathAdmissibleForDuplicationScope(filePath, scopeName) {
  const scope = DUPLICATION_SCOPES[scopeName];
  if (!scope || typeof filePath !== "string" || filePath.length === 0) return false;
  const normalized = filePath.replaceAll("\\", "/").replace(/^\.\//, "");
  if (!isCanonicalRelativePath(normalized) || !isWithinDuplicationScope(normalized, scope)) return false;
  if (!hasScopeSourceExtension(normalized, scopeName)) return false;

  const segments = normalized.split("/");
  const { nature, runtimeDataModule } = classifyRepositoryFile(normalized);
  if (isExcludedDuplicationPath(normalized, segments, nature)) return false;
  const base = path.posix.basename(normalized);
  const isTestFile = isDuplicationTestFile(nature, base);

  return isScopeNatureAdmissible({ normalized, segments, base, nature, runtimeDataModule, isTestFile, scopeName });
}

const EXCLUDED_DUPLICATION_SEGMENTS = new Set([
  "node_modules", ".next", ".expo", ".turbo", "dist", "build", "generated", "vendor",
  "coverage", "__snapshots__", ".venv", "venv", "__pycache__", ".pytest_cache", "artifacts",
  "documentation", "candidates",
]);

function isCanonicalRelativePath(normalized) {
  if (normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized)) return false;
  if (hasTraversalSegments(normalized)) return false;
  return path.posix.normalize(normalized) === normalized;
}

function isWithinDuplicationScope(normalized, scope) {
  return scope.paths.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`));
}

function hasScopeSourceExtension(normalized, scopeName) {
  return scopeName === "sql-tests"
    ? /\.sql$/i.test(normalized)
    : /\.(?:[cm]?[jt]sx?|py)$/i.test(normalized);
}

function isExcludedDuplicationPath(normalized, segments, nature) {
  for (const segment of segments) {
    if (EXCLUDED_DUPLICATION_SEGMENTS.has(segment)) return true;
    if (segment.startsWith("CANDIDATS_LOT_")) return true;
  }
  if (normalized.endsWith(".snap")) return true;
  return ["generated", "documentation", "migration", "type-declaration"].includes(nature);
}

function isDuplicationTestFile(nature, base) {
  if (nature === "test") return true;
  if (/\.(?:test|spec)\.[^.]+$/i.test(base)) return true;
  if (/^test_.*\.py$/i.test(base) || /_test\.py$/i.test(base)) return true;
  return base === "conftest.py";
}

function isRuntimeScopeAdmissible(normalized, segments, base, nature, runtimeDataModule) {
  const scannedE2eSupport = nature === "test-support" && normalized.startsWith("e2e/")
    && !segments.some((segment) => ["__tests__", "tests", "mocks", "fixtures", "snapshots", "data"].includes(segment))
    && !/\.(?:fixtures|test-fixtures|mocks)\./i.test(base);
  if ((nature === "test-support" && !scannedE2eSupport) || nature === "fixture") return false;
  if (nature === "static-data" && !runtimeDataModule) return false;
  return !segments.some((segment) => ["__tests__", "tests", "mocks", "snapshots"].includes(segment));
}

function isScopeNatureAdmissible({ normalized, segments, base, nature, runtimeDataModule, isTestFile, scopeName }) {
  if (scopeName === "sql-tests") return normalized.endsWith(".sql");
  if (scopeName === "tests") return isTestFile;
  if (isTestFile) return false;
  if (scopeName === "fixtures/data") return nature !== "executable" && !runtimeDataModule;
  if (scopeName === "runtime") {
    return isRuntimeScopeAdmissible(normalized, segments, base, nature, runtimeDataModule);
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
  if (normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized)) {
    const stripped = stripRepositoryRootPrefix(normalized, repositoryRoot);
    if (!stripped.matchedRoot) return null;
    rel = stripped.path;
  } else {
    rel = normalized;
  }

  if (!rel || hasTraversalSegments(rel) || rel.startsWith("/") || /^[A-Za-z]:\//.test(rel)) return null;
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

function normalizedRepositoryPath(filePath, repositoryRoot) {
  const normalizedInput = normalizeOccurrencePath(String(filePath ?? ""));
  if (!normalizedInput) return null;
  const normalized = stripRepositoryRootPrefix(normalizedInput, repositoryRoot).path;
  return normalized || null;
}

export function resolveDuplicationPath(filePath, repositoryRoot = process.cwd()) {
  const normalized = normalizedRepositoryPath(filePath, repositoryRoot);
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
  const normalized = normalizedRepositoryPath(filePath, repositoryRoot);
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
