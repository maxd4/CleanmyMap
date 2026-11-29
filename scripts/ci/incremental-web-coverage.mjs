import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { classifyCoverageFile, isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { normalizeCoverageSummarySources, normalizeCoverageSourcePath } from "../checks/coverage-source-paths.mjs";
import { gitExecutable } from "./git-executable.mjs";

const SMALL_DIFF_LINE_LIMIT = 100;
const METRICS = Object.freeze(["statements", "branches", "functions", "lines"]);
const HASH_PATTERN = /^[a-f0-9]{64}$/i;

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function git(repositoryRoot, args, options = {}) {
  return execFileSync(gitExecutable(), args, { cwd: repositoryRoot, ...options });
}

function normalizePath(value) {
  return String(value ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
}

function parseNumstat(output, commitSha) {
  const text = String(output ?? "");
  const rows = text.split(/\r?\n/).filter(Boolean);
  let added = 0;
  let deleted = 0;
  let binaryFiles = 0;
  const files = [];
  for (const row of rows) {
    const match = row.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!match) throw new Error(`Cannot parse cumulative Git numstat row for ${commitSha}: ${row}`);
    const file = normalizePath(match[3]);
    const isBinary = match[1] === "-" || match[2] === "-";
    if (isBinary) binaryFiles += 1;
    else {
      added += Number(match[1]);
      deleted += Number(match[2]);
    }
    files.push({ path: file, added: isBinary ? null : Number(match[1]), deleted: isBinary ? null : Number(match[2]), binary: isBinary });
  }
  return { added, deleted, binaryFiles, files };
}

export function getCumulativeGitDiffStats({ repositoryRoot = process.cwd(), baseRef, candidateSha, runGit = git } = {}) {
  if (!/^[a-f0-9]{40}$/i.test(String(baseRef ?? "")) || !/^[a-f0-9]{40}$/i.test(String(candidateSha ?? ""))) {
    throw new Error("Cumulative coverage diff requires exact base and candidate SHAs.");
  }
  runGit(repositoryRoot, ["merge-base", "--is-ancestor", baseRef, candidateSha], { stdio: "ignore" });
  const commits = String(runGit(repositoryRoot, ["rev-list", "--reverse", `${baseRef}..${candidateSha}`], { encoding: "utf8" }))
    .split(/\r?\n/).filter(Boolean);
  const perCommit = commits.map((commitSha) => parseNumstat(runGit(repositoryRoot, [
    "diff-tree", "--root", "-m", "--no-commit-id", "--numstat", "--no-renames", "-r", commitSha,
  ], { encoding: "utf8" }), commitSha));
  const files = perCommit.flatMap((entry) => entry.files);
  const added = perCommit.reduce((total, entry) => total + entry.added, 0);
  const deleted = perCommit.reduce((total, entry) => total + entry.deleted, 0);
  const binaryFiles = perCommit.reduce((total, entry) => total + entry.binaryFiles, 0);
  const generatedOrLockfiles = files.filter(({ path: file }) => /(^|\/)(?:dist|build|\.next|coverage|test-results|playwright-report)\/|(^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/i.test(file)).length;
  return Object.freeze({
    baseSha: baseRef.toLowerCase(),
    candidateSha: candidateSha.toLowerCase(),
    commitCount: commits.length,
    added,
    deleted,
    total: added + deleted,
    binaryFiles,
    generatedOrLockfiles,
    files,
  });
}

export function hasPriorCoverageDeficit({ repositoryRoot = process.cwd(), baseSha, candidateSha, publicationRoot = null, runGit = git } = {}) {
  if (!/^[a-f0-9]{40}$/i.test(String(baseSha ?? "")) || !/^[a-f0-9]{40}$/i.test(String(candidateSha ?? ""))) return false;
  const root = publicationRoot ?? path.join(repositoryRoot, "artifacts/coverage-publication");
  const commits = String(runGit(repositoryRoot, ["rev-list", `${baseSha}..${candidateSha}`], { encoding: "utf8" })).split(/\r?\n/).filter(Boolean);
  return commits.some((sha) => {
    const diagnosticPath = path.join(root, sha, "web/coverage-diagnostics.json");
    try {
      const diagnostic = JSON.parse(fs.readFileSync(diagnosticPath, "utf8"));
      return diagnostic.candidate?.sha === sha
        && diagnostic.candidate?.baseSha === baseSha
        && diagnostic.outcome?.coverage === "DEFICIT";
    } catch { return false; }
  });
}

export function isCriticalCoveragePath(file) {
  const normalized = normalizePath(file);
  if (normalized.startsWith("apps/web/supabase/")) return true;
  if (normalized.startsWith("apps/web/src/")) {
    const classification = classifyCoverageFile(normalized.slice("apps/web/".length), { scope: "web" });
    return ["security", "api-persistence", "business"].includes(classification.domain);
  }
  return /(^|\/)(?:auth|authz|security|permissions?|persistence|storage|supabase|rls)(?:\/|\.|-)/i.test(normalized);
}

export function evaluateSmallDiffExemption({ diffStats, changedFiles = [], existingDeficit = false } = {}) {
  if (!diffStats || !Number.isInteger(diffStats.total) || diffStats.total < 0) {
    return { eligible: false, reason: "DIFF_NOT_MEASURED" };
  }
  const criticalFiles = [...new Set(changedFiles.filter(isCriticalCoveragePath))].sort();
  if (existingDeficit) return { eligible: false, reason: "ACTIVE_DEFICIT_REMAINS_MANDATORY", criticalFiles };
  if (criticalFiles.length > 0) return { eligible: false, reason: "CRITICAL_CHANGE_REQUIRES_COVERAGE", criticalFiles };
  if (diffStats.binaryFiles > 0) return { eligible: false, reason: "BINARY_DIFF_NOT_EXEMPT", criticalFiles };
  if (diffStats.generatedOrLockfiles > 0) return { eligible: false, reason: "GENERATED_OR_LOCKFILE_CHANGE_NOT_EXEMPT", criticalFiles };
  if (diffStats.total >= SMALL_DIFF_LINE_LIMIT) return { eligible: false, reason: "DIFF_AT_OR_ABOVE_100_LINES", criticalFiles };
  return {
    eligible: true,
    status: "EXEMPT_SMALL_DIFF",
    reason: "CUMULATIVE_DIFF_BELOW_100_ADDED_AND_DELETED_LINES",
    criticalFiles,
  };
}

function addMetricTotals(rows) {
  const totals = Object.fromEntries(METRICS.map((name) => [name, { total: 0, covered: 0, skipped: 0, pct: 100 }]));
  for (const row of rows) {
    for (const name of METRICS) {
      const metric = row[name];
      if (!Number.isInteger(metric?.total) || !Number.isInteger(metric?.covered)
        || metric.total < 0 || metric.covered < 0 || metric.covered > metric.total) {
        throw new Error(`Cannot compose incremental coverage: invalid ${name} denominator.`);
      }
      totals[name].total += metric.total;
      totals[name].covered += metric.covered;
      totals[name].skipped += Number.isInteger(metric.skipped) ? metric.skipped : 0;
    }
  }
  for (const metric of Object.values(totals)) metric.pct = metric.total === 0 ? 100 : metric.covered / metric.total * 100;
  return totals;
}

function parseLcovRecords(content, { repositoryRoot, sourceRoot }) {
  const records = new Map();
  let lines = [];
  let source = null;
  const finish = () => {
    if (source === null) return;
    const canonical = normalizeCoverageSourcePath(source, { repositoryRoot, sourceRoot });
    if (records.has(canonical)) throw new Error(`LCOV sources collide after normalization: ${canonical}.`);
    records.set(canonical, lines.join("\n"));
    lines = [];
    source = null;
  };
  for (const line of String(content ?? "").split(/\r?\n/)) {
    if (line.startsWith("SF:")) {
      if (source !== null) throw new Error("LCOV record is missing end_of_record.");
      source = line.slice(3);
      lines = [line];
    } else if (source !== null) {
      lines.push(line);
      if (line === "end_of_record") finish();
    }
  }
  if (source !== null) throw new Error("LCOV record is missing end_of_record.");
  return records;
}

export function composeIncrementalCoverageReports({ repositoryRoot = process.cwd(), sourceRoot = "apps/web", measurements = [] } = {}) {
  const rowsByPath = new Map();
  const recordsByPath = new Map();
  const fileProvenance = [];
  let testCount = 0;
  const testsByPath = new Map();
  for (const measurement of measurements) {
    if (!HASH_PATTERN.test(String(measurement.summarySha256 ?? "")) || !HASH_PATTERN.test(String(measurement.lcovSha256 ?? ""))
      || !HASH_PATTERN.test(String(measurement.configurationFingerprint ?? ""))
      || !HASH_PATTERN.test(String(measurement.policyFingerprint ?? ""))
      || !Array.isArray(measurement.files) || measurement.files.length === 0) {
      throw new Error("Incremental coverage measurement has incomplete provenance.");
    }
    const summary = JSON.parse(fs.readFileSync(measurement.summaryPath, "utf8"));
    const normalized = normalizeCoverageSummarySources(summary, { repositoryRoot, sourceRoot });
    const lcovRecords = parseLcovRecords(fs.readFileSync(measurement.lcovPath, "utf8"), { repositoryRoot, sourceRoot });
    if (sha256(fs.readFileSync(measurement.summaryPath)) !== measurement.summarySha256
      || sha256(fs.readFileSync(measurement.lcovPath)) !== measurement.lcovSha256) {
      throw new Error("Incremental coverage report changed after measurement.");
    }
    testCount += Number.isInteger(measurement.testCount) ? measurement.testCount : 0;
    for (const test of measurement.testFiles ?? []) testsByPath.set(test.path, test);
    for (const entry of measurement.files) {
      const relative = normalizePath(entry.path).replace(/^apps\/web\//, "");
      if (!isInstrumentableCoveragePath(relative, { scope: "web" })) throw new Error(`Incremental proof contains a non-instrumentable file: ${entry.path}`);
      if (rowsByPath.has(entry.path)) throw new Error(`Incremental coverage repeats a source file: ${entry.path}`);
      const sourceRow = normalized[entry.path];
      if (!sourceRow) throw new Error(`Incremental source report omits ${entry.path}.`);
      if (!HASH_PATTERN.test(String(entry.sourceSha256 ?? ""))) throw new Error(`Incremental source hash is missing for ${entry.path}.`);
      for (const metricName of METRICS) {
        const measurement = entry.metrics?.[metricName];
        const actual = sourceRow[metricName];
        if (!Number.isInteger(measurement?.covered) || !Number.isInteger(measurement?.total)
          || measurement.covered !== actual.covered || measurement.total !== actual.total) {
          throw new Error(`Incremental denominator provenance does not match ${entry.path}.${metricName}.`);
        }
      }
      const lcovRecord = lcovRecords.get(entry.path);
      if (!lcovRecord) throw new Error(`Incremental LCOV omits ${entry.path}.`);
      const rowHash = sha256(JSON.stringify(sourceRow));
      if (entry.rowSha256 && entry.rowSha256 !== rowHash) throw new Error(`Incremental summary row changed for ${entry.path}.`);
      const recordHash = sha256(lcovRecord);
      if (entry.lcovRecordSha256 && entry.lcovRecordSha256 !== recordHash) throw new Error(`Incremental LCOV record changed for ${entry.path}.`);
      rowsByPath.set(entry.path, sourceRow);
      recordsByPath.set(entry.path, lcovRecord.replace(/^SF:.+$/m, `SF:${entry.path}`));
      fileProvenance.push({ ...entry, rowSha256: rowHash, lcovRecordSha256: recordHash });
    }
  }
  const entries = [...rowsByPath.entries()].sort(([left], [right]) => left.localeCompare(right, "en"));
  if (entries.length === 0) throw new Error("Cannot compose an empty incremental coverage proof.");
  const summary = Object.fromEntries(entries.map(([file, row]) => [file, row]));
  summary.total = addMetricTotals(entries.map(([, row]) => row));
  const lcov = [...recordsByPath.entries()].sort(([left], [right]) => left.localeCompare(right, "en"))
    .map(([, record]) => record).join("\n") + "\n";
  return {
    summary,
    lcov,
    files: fileProvenance.sort((left, right) => left.path.localeCompare(right.path, "en")),
    measurements: measurements.map(({ candidateSha, baseSha, files, testFiles, configurationFingerprint, policyFingerprint }) => {
      const selectedFiles = files.map((entry) => fileProvenance.find((provenance) => provenance.path === entry.path))
        .filter(Boolean).sort((left, right) => left.path.localeCompare(right.path, "en"));
      return {
        candidateSha,
        baseSha,
        files: selectedFiles.map(({ path: file, rowSha256, lcovRecordSha256 }) => ({ path: file, rowSha256, lcovRecordSha256 })),
        testFiles,
        summarySha256: sha256(JSON.stringify(selectedFiles.map(({ path: file, rowSha256 }) => ({ path: file, sha256: rowSha256 })))),
        lcovSha256: sha256(JSON.stringify(selectedFiles.map(({ path: file, lcovRecordSha256 }) => ({ path: file, sha256: lcovRecordSha256 })))),
        configurationFingerprint,
        policyFingerprint,
      };
    }),
    testFiles: [...testsByPath.values()].sort((left, right) => left.path.localeCompare(right.path, "en")),
    testCount,
  };
}

export function writeIncrementalCoverageReports({ repositoryRoot = process.cwd(), composite } = {}) {
  const coverageRoot = path.join(repositoryRoot, "apps/web/coverage");
  fs.mkdirSync(coverageRoot, { recursive: true });
  const summaryPath = path.join(coverageRoot, "coverage-summary.json");
  const lcovPath = path.join(coverageRoot, "lcov.info");
  const testManifestPath = path.join(coverageRoot, "coverage-targeted-tests.json");
  fs.writeFileSync(summaryPath, `${JSON.stringify(composite.summary, null, 2)}\n`, "utf8");
  fs.writeFileSync(lcovPath, composite.lcov, "utf8");
  const uniqueTests = new Map(composite.testFiles.map((entry) => [entry.path, entry]));
  const manifest = {
    schemaVersion: 1,
    method: "vitest-related",
    candidateSha: composite.candidateSha,
    baseSha: composite.baseSha,
    candidateSha: composite.candidateSha,
    baseSha: composite.baseSha,
    success: true,
    testCount: composite.testCount,
    testFileCount: uniqueTests.size,
    testFiles: [...uniqueTests.values()],
    fileMeasurements: composite.files,
    measurements: composite.measurements,
    method: composite.method ?? "vitest-related",
    measurements: composite.measurements.map((entry) => ({
      candidateSha: entry.candidateSha,
      baseSha: entry.baseSha,
      files: entry.files.map((file) => file.path),
      testFiles: entry.testFiles.map((file) => file.path),
      summarySha256: entry.summarySha256,
      lcovSha256: entry.lcovSha256,
      configurationFingerprint: entry.configurationFingerprint,
      policyFingerprint: entry.policyFingerprint,
    })),
    fileMeasurements: composite.files,
  };
  fs.writeFileSync(testManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { summaryPath, lcovPath, testManifestPath, manifest };
}
