import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gitExecutable } from "../ci/git-executable.mjs";
import { normalizeCoverageSourcePath } from "./coverage-source-paths.mjs";
import { COVERAGE_CHANGED_LINE_POLICY, thresholdReached } from "./coverage-policy-config.mjs";
import { COVERAGE_DOMAINS, COVERAGE_UNCLASSIFIED_RISK_DOMAIN } from "./coverage-policy-rules.mjs";
import { classifyCoverageFile, getCoverageScope, isInstrumentableCoveragePath, normalizeCoveragePath } from "./coverage-policy-classification.mjs";

export function stripGitDiffPrefix(value) {
  const normalized = String(value).trim();
  if (normalized === "/dev/null") return null;
  if (normalized.startsWith("a/") || normalized.startsWith("b/")) return normalized.slice(2);
  return normalized;
}

export function parseChangedLinesFromDiff(diffText) {
  const files = new Map();
  let currentPath = null;
  let currentLine = null;
  for (const rawLine of String(diffText ?? "").split(/\r?\n/)) {
    if (rawLine.startsWith("+++ ")) {
      currentPath = stripGitDiffPrefix(rawLine.slice(4));
      currentLine = null;
      continue;
    }
    const hunk = rawLine.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      currentLine = Number(hunk[1]);
      continue;
    }
    if (!currentPath || !Number.isInteger(currentLine)) continue;
    if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
      const lines = files.get(currentPath) ?? new Set();
      lines.add(currentLine);
      files.set(currentPath, lines);
      currentLine += 1;
    } else if (rawLine.startsWith("-")) {
      continue;
    } else if (!rawLine.startsWith("\\")) {
      currentLine += 1;
    }
  }
  return files;
}

export function verifyGitRevision(repositoryRoot, revision, label) {
  if (!revision || typeof revision !== "string") throw new Error(`${label} is required for changed-line coverage.`);
  try {
    return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${revision}^{commit}`], {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    throw new Error(`${label} is not a valid Git commit: ${revision}.`);
  }
}

export function getChangedLinesFromGit({ repositoryRoot = process.cwd(), baseRef, currentRef = "HEAD", scope = "web" } = {}) {
  const baseCommit = verifyGitRevision(repositoryRoot, baseRef, "baseRef");
  const currentCommit = verifyGitRevision(repositoryRoot, currentRef, "currentRef");
  const scopeRoot = getCoverageScope(scope).root;
  const diffText = execFileSync(gitExecutable(), [
    "diff",
    "--no-ext-diff",
    "--no-renames",
    "--unified=0",
    `${baseCommit}...${currentCommit}`,
    "--",
    `${scopeRoot}/src`,
  ], { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  return {
    baseRef: baseCommit,
    currentRef: currentCommit,
    files: parseChangedLinesFromDiff(diffText),
  };
}

export function getChangedInstrumentableCoverageFiles({ repositoryRoot = process.cwd(), baseRef, currentRef = "HEAD", scope = "web" } = {}) {
  const baseCommit = verifyGitRevision(repositoryRoot, baseRef, "baseRef");
  const currentCommit = verifyGitRevision(repositoryRoot, currentRef, "currentRef");
  const scopeRoot = getCoverageScope(scope).root;
  const changedFiles = execFileSync(gitExecutable(), [
    "diff", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", baseCommit, currentCommit,
    "--", `${scopeRoot}/src`,
  ], { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  return [...new Set(changedFiles.split(/\r?\n/).filter(Boolean)
    .map((file) => normalizeCoveragePath(file, scope))
    .filter((file) => isInstrumentableCoveragePath(file, { scope })))].sort((left, right) => left.localeCompare(right, "en"));
}

export function parseLcovLineCoverage(content, { scope = "web", repositoryRoot = process.cwd() } = {}) {
  const records = new Map();
  let currentPath = null;
  for (const rawLine of String(content ?? "").split(/\r?\n/)) {
    if (rawLine.startsWith("SF:")) {
      const sourceRoot = getCoverageScope(scope).root;
      const sourceId = normalizeCoverageSourcePath(rawLine.slice(3), { repositoryRoot, sourceRoot });
      currentPath = sourceRoot === "." ? sourceId : sourceId.slice(sourceRoot.length + 1);
      if (records.has(currentPath)) {
        throw new Error(`${scope} LCOV sources collide after normalization: ${rawLine.slice(3)} -> ${sourceId}`);
      }
      records.set(currentPath, new Map());
    } else if (rawLine.startsWith("DA:") && currentPath) {
      const [lineValue, hitsValue] = rawLine.slice(3).split(",");
      const line = Number(lineValue);
      const hits = Number(hitsValue);
      if (!Number.isInteger(line) || line < 1 || !Number.isInteger(hits) || hits < 0) {
        throw new Error(`${scope} LCOV line metric is invalid.`);
      }
      records.get(currentPath).set(line, hits);
    } else if (rawLine === "end_of_record") {
      currentPath = null;
    }
  }
  if (records.size === 0) throw new Error(`${scope} LCOV is empty.`);
  return records;
}

export function changedLineTarget(domain, policyEntry = COVERAGE_CHANGED_LINE_POLICY) {
  const targets = policyEntry?.targets ?? COVERAGE_CHANGED_LINE_POLICY.targets;
  if (["security", "business", "api-persistence"].includes(domain)) return targets.critical;
  if (domain === "ui-presentational") return policyEntry?.uiPresentationalTarget ?? null;
  if (domain === "new-code-non-critical") return targets.nonCritical;
  return null;
}

export function sourceLinesForCandidate({ repositoryRoot, file, currentRef, scope }) {
  const normalized = normalizeCoveragePath(file, scope);
  const repositoryRelativePath = `${getCoverageScope(scope).root}/${normalized}`;
  if (currentRef) {
    try {
      return execFileSync(gitExecutable(), ["show", `${currentRef}:${repositoryRelativePath}`], {
        cwd: repositoryRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).split(/\r?\n/);
    } catch {
      // Manual fixtures and WORKTREE-only callers may not have a Git blob.
    }
  }
  try {
    return readFileSync(path.join(repositoryRoot, ...repositoryRelativePath.split("/")), "utf8").split(/\r?\n/);
  } catch {
    return null;
  }
}

export function sourceLineKinds(sourceLines) {
  let inBlockComment = false;
  return sourceLines.map((line) => {
    let remaining = String(line ?? "").trim();
    if (!remaining) return "non-executable";
    while (remaining.startsWith("/*")) {
      const close = remaining.indexOf("*/", 2);
      if (close < 0) {
        inBlockComment = true;
        return "non-executable";
      }
      remaining = remaining.slice(close + 2).trim();
      if (!remaining) return "non-executable";
    }
    if (inBlockComment) {
      const close = remaining.indexOf("*/");
      if (close < 0) return "non-executable";
      inBlockComment = false;
      remaining = remaining.slice(close + 2).trim();
      if (!remaining) return "non-executable";
    }
    if (/^\/\//.test(remaining) || /^\*/.test(remaining) || /^\*\//.test(remaining)) return "non-executable";
    if (/^[{}()[\],;]+$/.test(remaining) || /^[{}()[\],;]+\s*;?$/.test(remaining)) return "non-executable";
    if (/^(?:import\b|export\s+(?:type|interface)\b|type\s+[A-Za-z_$]|interface\s+[A-Za-z_$]|declare\b|namespace\s+[A-Za-z_$])/.test(remaining)) return "non-executable";
    return "executable";
  });
}

export function getChangedLineKind(sourceKinds, line) {
  if (!sourceKinds || line > sourceKinds.length) return "unknown";
  return sourceKinds[line - 1];
}

export function changedLineEntries(changedLines, scope) {
  const source = changedLines instanceof Map
    ? [...changedLines.entries()]
    : (changedLines ?? []).map((entry) => [entry.path, new Set(entry.lines ?? [])]);
  return source.map(([file, lines]) => ({
    path: normalizeCoveragePath(file, scope),
    lines: [...lines].filter((line) => Number.isInteger(line) && line > 0).sort((left, right) => left - right),
  }));
}

export function measureChangedLineCoverage({
  repositoryRoot = process.cwd(),
  baseRef = null,
  currentRef = "HEAD",
  changedLines = null,
  lcovContent = null,
  lcovPath = null,
  scope = "web",
  policyEntry = COVERAGE_CHANGED_LINE_POLICY,
} = {}) {
  let changed = changedLines;
  let provenance = { baseRef: null, currentRef: null };
  try {
    if (changed === null) {
      if (!baseRef) return { status: "NOT_MEASURED", reason: "BASE_REF_REQUIRED", files: [], lines: null, provenance };
      provenance = getChangedLinesFromGit({ repositoryRoot, baseRef, currentRef, scope });
      changed = provenance.files;
    }
    const entries = changedLineEntries(changed, scope)
      .map((entry) => ({ ...entry, lines: entry.lines.filter(() => isInstrumentableCoveragePath(entry.path, { scope })) }))
      .filter((entry) => entry.lines.length > 0);
    if (entries.length === 0) {
      return { status: "NOT_MEASURED", reason: "NO_INSTRUMENTABLE_LINES", files: [], lines: null, provenance };
    }

    const lcov = lcovContent ?? (lcovPath ? readFileSync(lcovPath, "utf8") : null);
    if (lcov === null) return { status: "NOT_MEASURED", reason: "LCOV_REQUIRED", files: [], lines: null, provenance };
    const records = parseLcovLineCoverage(lcov, { scope, repositoryRoot });
    const files = [];
    const byDomain = new Map();
    let covered = 0;
    let total = 0;
    const missing = [];
    for (const entry of entries) {
      const record = records.get(entry.path);
      const sourceLines = sourceLinesForCandidate({ repositoryRoot, file: entry.path, currentRef, scope });
      const sourceKinds = sourceLines ? sourceLineKinds(sourceLines) : null;
      const classification = classifyCoverageFile(entry.path, { scope });
      const domain = classification.domain;
      const domainEntry = byDomain.get(domain) ?? {
        domain,
        target: changedLineTarget(domain, policyEntry),
        covered: 0,
        total: 0,
        missing: [],
        nonExecutable: [],
        classificationStatus: classification.classificationStatus,
      };
      let fileCovered = 0;
      let fileMeasured = 0;
      const fileNonExecutable = [];
      const fileMissing = [];
      for (const line of entry.lines) {
        const hits = record?.get(line);
        if (hits === undefined) {
          if (getChangedLineKind(sourceKinds, line) === "non-executable") {
            fileNonExecutable.push(line);
            domainEntry.nonExecutable.push(line);
            continue;
          }
          missing.push({ path: entry.path, line });
          domainEntry.missing.push(line);
          fileMissing.push(line);
          continue;
        }
        if (hits > 0) {
          covered += 1;
          fileCovered += 1;
          domainEntry.covered += 1;
        }
        total += 1;
        fileMeasured += 1;
        domainEntry.total += 1;
      }
      files.push({
        path: entry.path,
        lines: entry.lines.length,
        covered: fileCovered,
        measured: fileMeasured,
        nonExecutable: fileNonExecutable,
        missing: fileMissing,
        target: domainEntry.target,
        domain,
        classificationStatus: classification.classificationStatus,
      });
      byDomain.set(domain, domainEntry);
    }
    if (missing.length > 0) {
      return {
        status: "NOT_MEASURED",
        reason: "LCOV_INCOMPLETE",
        files,
        lines: { covered, total, pct: null },
        missing,
        byDomain: Object.fromEntries([...byDomain].map(([domain, value]) => [domain, value])),
        provenance,
      };
    }
    if (total === 0) {
      return {
        status: "NOT_MEASURED",
        reason: "NO_EXECUTABLE_CHANGED_LINES",
        files,
        lines: null,
        observations: [],
        failures: [],
        byDomain: Object.fromEntries([...byDomain].map(([domain, value]) => [domain, value])),
        provenance,
        policyVersion: policyEntry.policyVersion,
      };
    }
    const unclassified = [...byDomain.values()].filter(({ domain }) => domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN);
    if (unclassified.length > 0) {
      return {
        status: "NOT_MEASURED",
        reason: "RISK_CLASSIFICATION_REQUIRED",
        files,
        lines: { covered, total, pct: Number(((covered / total) * 100).toFixed(2)) },
        observations: [],
        failures: [],
        unclassified,
        byDomain: Object.fromEntries([...byDomain].map(([domain, value]) => [domain, value])),
        provenance,
        policyVersion: policyEntry.policyVersion,
      };
    }
    const observations = [...byDomain.values()]
      .filter((entry) => entry.target !== null && entry.total > 0)
      .map((entry) => ({
        domain: entry.domain,
        covered: entry.covered,
        total: entry.total,
        pct: Number(((entry.covered / entry.total) * 100).toFixed(2)),
        target: entry.target,
        gapPp: Number((((entry.covered / entry.total) * 100) - entry.target).toFixed(2)),
      }));
    const failures = policyEntry.state === "ENFORCE"
      ? observations.filter((entry) => !thresholdReached(entry.covered, entry.total, entry.target))
      : [];
    return {
      status: failures.length > 0 ? "FAIL" : policyEntry.state === "ENFORCE" ? "PASS" : "OBSERVE",
      measurementStatus: "MEASURED",
      files,
      lines: { covered, total, pct: Number(((covered / total) * 100).toFixed(2)) },
      observations,
      failures,
      byDomain: Object.fromEntries([...byDomain].map(([domain, value]) => [domain, value])),
      provenance,
      policyVersion: policyEntry.policyVersion,
    };
  } catch (error) {
    return { status: "NOT_MEASURED", reason: "MEASUREMENT_FAILED", message: error instanceof Error ? error.message : String(error), files: [], lines: null, provenance };
  }
}

\n