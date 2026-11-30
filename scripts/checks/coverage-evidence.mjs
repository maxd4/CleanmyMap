#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  COVERAGE_SCOPE_FINGERPRINT,
  MOBILE_COVERAGE_SCOPE_FINGERPRINT,
} from "./coverage-policy.mjs";
import {
  createCandidateFingerprint,
  getWorktreeCandidateFiles,
} from "../ci/validation-evidence.mjs";
import { assertSafeGitRef, gitExecutable } from "../ci/git-executable.mjs";
import { assertSafeDirectoryRoot, resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { normalizeCoverageSummarySources } from "./coverage-source-paths.mjs";

const COVERAGE_EVIDENCE_VERSION = 4;
const COVERAGE_SOURCE_PATH_CONTRACT = "repository-relative-v1";
export const COVERAGE_SUMMARY_RELATIVE_PATH = path.join("apps", "web", "coverage", "coverage-summary.json");
export const COVERAGE_LCOV_RELATIVE_PATH = path.join("apps", "web", "coverage", "lcov.info");
export const COVERAGE_FINAL_RELATIVE_PATH = path.join("apps", "web", "coverage", "coverage-final.json");
export const MOBILE_COVERAGE_SUMMARY_RELATIVE_PATH = path.join("apps", "mobile", "coverage", "coverage-summary.json");
export const MOBILE_COVERAGE_LCOV_RELATIVE_PATH = path.join("apps", "mobile", "coverage", "lcov.info");
export const MOBILE_COVERAGE_FINAL_RELATIVE_PATH = path.join("apps", "mobile", "coverage", "coverage-final.json");
export const MOBILE_COVERAGE_EVIDENCE_RELATIVE_PATH = path.join("apps", "mobile", "coverage", "coverage-evidence.json");

const LEGACY_SCOPE_CONFIGURATION_FILES = Object.freeze({
  web: Object.freeze([
    "apps/web/vitest.config.mts",
    "apps/web/package.json",
    "package.json",
    "package-lock.json",
    "scripts/checks/coverage-policy.mjs",
    "scripts/checks/check-coverage.mjs",
    "scripts/checks/coverage-evidence.mjs",
  ]),
  mobile: Object.freeze([
    "apps/mobile/vitest.config.ts",
    "apps/mobile/package.json",
    "package.json",
    "package-lock.json",
    "scripts/checks/coverage-policy.mjs",
    "scripts/checks/check-coverage.mjs",
    "scripts/checks/coverage-evidence.mjs",
  ]),
});

const SCOPE_CONFIGURATION_FILES = Object.freeze(Object.fromEntries(Object.entries(LEGACY_SCOPE_CONFIGURATION_FILES).map(([scope, files]) => [
  scope,
  Object.freeze([...files, "scripts/checks/coverage-source-paths.mjs"]),
])));

const SCOPE_REPORTS = Object.freeze({
  web: Object.freeze({
    kind: "cleanmymap-web-coverage",
    scopeFingerprint: COVERAGE_SCOPE_FINGERPRINT,
    summaryPath: COVERAGE_SUMMARY_RELATIVE_PATH,
    lcovPath: COVERAGE_LCOV_RELATIVE_PATH,
    coverageFinalPath: COVERAGE_FINAL_RELATIVE_PATH,
    evidencePath: path.join("apps", "web", "coverage", "coverage-evidence.json"),
  }),
  mobile: Object.freeze({
    kind: "cleanmymap-mobile-coverage",
    scopeFingerprint: MOBILE_COVERAGE_SCOPE_FINGERPRINT,
    summaryPath: MOBILE_COVERAGE_SUMMARY_RELATIVE_PATH,
    lcovPath: MOBILE_COVERAGE_LCOV_RELATIVE_PATH,
    coverageFinalPath: MOBILE_COVERAGE_FINAL_RELATIVE_PATH,
    evidencePath: MOBILE_COVERAGE_EVIDENCE_RELATIVE_PATH,
  }),
});

const RELEVANT_ENVIRONMENT_KEYS = Object.freeze([
  "CI",
  "NODE_ENV",
  "TZ",
  "LANG",
  "LC_ALL",
  "NODE_OPTIONS",
  "VITEST_POOL_SIZE",
  "VITEST_MAX_THREADS",
  "VITEST_MIN_THREADS",
]);

function repositoryPath(repositoryRoot, relativePath) {
  return resolvePathWithinRoot(repositoryRoot, relativePath, { label: "coverage evidence" });
}

function scopeReport(scope) {
  const report = SCOPE_REPORTS[scope];
  if (!report) throw new Error(`Coverage evidence is not implemented for scope: ${scope}.`);
  return report;
}

function gitHead(repositoryRoot) {
  try {
    return execFileSync(gitExecutable(), ["rev-parse", "HEAD"], {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "NO_GIT_HEAD";
  }
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort((left, right) => left.localeCompare(right, "en")).map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

function hashJson(value) {
  return createHash("sha256").update(JSON.stringify(stableValue(value))).digest("hex");
}

function readCandidateFile(repositoryRoot, relativePath, candidateRef = null) {
  if (candidateRef) {
    const safeRef = assertSafeGitRef(candidateRef, "coverage candidate ref");
    return execFileSync(gitExecutable(), ["show", `${safeRef}:${relativePath}`], {
      cwd: repositoryRoot,
      encoding: "buffer",
      stdio: ["ignore", "pipe", "ignore"],
    });
  }
  return fs.readFileSync(repositoryPath(repositoryRoot, relativePath));
}

export function computeConfigurationFingerprint({ repositoryRoot = process.cwd(), candidateRef = null, scope = "web", contractVersion = COVERAGE_EVIDENCE_VERSION } = {}) {
  assertSafeDirectoryRoot(repositoryRoot, { label: "coverage repository root" });
  const configurationFiles = (contractVersion === 2 ? LEGACY_SCOPE_CONFIGURATION_FILES : SCOPE_CONFIGURATION_FILES)[scope];
  if (!configurationFiles) throw new Error(`Coverage evidence is not implemented for scope: ${scope}.`);
  const hash = createHash("sha256");
  for (const relativePath of configurationFiles) {
    hash.update(`FILE:${relativePath}\n`);
    hash.update(readCandidateFile(repositoryRoot, relativePath, candidateRef));
  }
  return hash.digest("hex");
}

function environmentDescriptor({
  nodeVersion = process.version,
  platform = process.platform,
  arch = process.arch,
  environment = process.env,
} = {}) {
  return {
    node: nodeVersion,
    platform,
    arch,
    values: Object.fromEntries(
      RELEVANT_ENVIRONMENT_KEYS
        .filter((key) => environment[key] !== undefined)
        .map((key) => [key, createHash("sha256").update(String(environment[key])).digest("hex")]),
    ),
  };
}

export function computeCoverageEnvironmentFingerprint(options = {}) {
  return hashJson(environmentDescriptor(options));
}

function canonicalSummary(summary, repositoryRoot, scope = "web") {
  const report = scopeReport(scope);
  const sourceRoot = path.posix.dirname(path.posix.dirname(report.summaryPath.replaceAll("\\", "/")));
  const absoluteRoot = path.resolve(repositoryRoot).replaceAll("\\", "/");
  const replaceRoot = (value) => typeof value === "string"
    ? value.replaceAll("\\", "/").replaceAll(absoluteRoot, "<repository>")
    : value;
  const normalize = (value) => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort((left, right) => left.localeCompare(right, "en")).map((key) => [key, normalize(value[key])]));
    }
    return replaceRoot(value);
  };
  const normalizedSources = normalizeCoverageSummarySources(summary, { repositoryRoot, sourceRoot });
  return normalize(normalizedSources);
}

function canonicalSummaryLegacy(summary, repositoryRoot) {
  const absoluteRoot = path.resolve(repositoryRoot).replaceAll("\\", "/");
  const replaceRoot = (value) => typeof value === "string"
    ? value.replaceAll("\\", "/").replaceAll(absoluteRoot, "<repository>")
    : value;
  const normalize = (value) => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort((left, right) => left.localeCompare(right, "en")).map((key) => [key, normalize(value[key])]));
    }
    return replaceRoot(value);
  };
  return normalize(summary);
}

export function computeCoverageSummaryHash(summary, repositoryRoot, scope = "web", contractVersion = COVERAGE_EVIDENCE_VERSION) {
  if (contractVersion === 2) {
    const report = scopeReport(scope);
    const sourceRoot = path.posix.dirname(path.posix.dirname(report.summaryPath.replaceAll("\\", "/")));
    normalizeCoverageSummarySources(summary, { repositoryRoot, sourceRoot });
    return computeLegacyCoverageSummaryHash(summary, repositoryRoot);
  }
  if (![3, COVERAGE_EVIDENCE_VERSION].includes(contractVersion)) throw new Error(`Coverage summary hash contract is unsupported: ${contractVersion}.`);
  return hashJson(canonicalSummary(summary, repositoryRoot, scope));
}

function computeLegacyCoverageSummaryHash(summary, repositoryRoot) {
  return hashJson(canonicalSummaryLegacy(summary, repositoryRoot));
}

export function computeCoverageFileHash(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function expectedEvidence(
  repositoryRoot,
  summary,
  {
    scope = "web",
    reportRoot = repositoryRoot,
    candidateRef = null,
    validateCandidateFingerprint = true,
    contractVersion = COVERAGE_EVIDENCE_VERSION,
  } = {},
) {
  const report = scopeReport(scope);
  const candidateFingerprint = createCandidateFingerprint({
    repositoryRoot,
    candidateScope: "WORKTREE",
    changedFiles: getWorktreeCandidateFiles(repositoryRoot),
  });
  const environment = environmentDescriptor();
  const lcovPath = repositoryPath(reportRoot, report.lcovPath.replaceAll("\\", "/"));
  const coverageFinalPath = repositoryPath(reportRoot, report.coverageFinalPath.replaceAll("\\", "/"));
  return {
    schemaVersion: contractVersion,
    kind: report.kind,
    ...(contractVersion >= 3 ? { sourcePathContract: COVERAGE_SOURCE_PATH_CONTRACT } : {}),
    ...(validateCandidateFingerprint ? { candidateFingerprint } : {}),
    gitHead: candidateRef ?? gitHead(repositoryRoot),
    scope,
    scopeFingerprint: report.scopeFingerprint,
    configurationFingerprint: computeConfigurationFingerprint({ repositoryRoot, candidateRef, scope, contractVersion }),
    environmentFingerprint: hashJson(environment),
    summarySha256: contractVersion >= 3
      ? computeCoverageSummaryHash(summary, reportRoot, scope)
      : computeLegacyCoverageSummaryHash(summary, reportRoot),
    ...(contractVersion >= 3 ? { summaryRawSha256: computeCoverageFileHash(repositoryPath(reportRoot, report.summaryPath.replaceAll("\\", "/"))) } : {}),
    summaryPath: report.summaryPath.replaceAll("\\", "/"),
    lcovSha256: computeCoverageFileHash(lcovPath),
    lcovPath: report.lcovPath.replaceAll("\\", "/"),
    ...(contractVersion >= 4 ? {
      coverageFinalSha256: fs.existsSync(coverageFinalPath) ? computeCoverageFileHash(coverageFinalPath) : null,
      coverageFinalPath: report.coverageFinalPath.replaceAll("\\", "/"),
    } : {}),
  };
}

export function writeCoverageEvidence({ repositoryRoot = process.cwd(), scope = "web" } = {}) {
  assertSafeDirectoryRoot(repositoryRoot, { label: "coverage repository root" });
  const report = scopeReport(scope);
  const summaryPath = repositoryPath(repositoryRoot, report.summaryPath.replaceAll("\\", "/"));
  const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
  const evidence = {
    ...expectedEvidence(repositoryRoot, summary, { scope }),
    createdAt: new Date().toISOString(),
  };
  const evidencePath = repositoryPath(repositoryRoot, report.evidencePath.replaceAll("\\", "/"));
  fs.writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  console.log(`COVERAGE_EVIDENCE_WRITTEN: ${evidencePath}`);
  console.log(`COVERAGE_CANDIDATE: ${evidence.candidateFingerprint}`);
  return evidence;
}
export function validateCoverageEvidence({
  repositoryRoot = process.cwd(),
  scope = "web",
  expectedCandidateSha = null,
  requireCleanWorktree = false,
  reportRoot = repositoryRoot,
  candidateRef = null,
  validateCandidateFingerprint = true,
} = {}) {
  assertSafeDirectoryRoot(repositoryRoot, { label: "coverage repository root" });
  assertSafeDirectoryRoot(reportRoot, { label: "coverage report root" });
  const report = scopeReport(scope);
  const summaryPath = repositoryPath(reportRoot, report.summaryPath.replaceAll("\\", "/"));
  const evidencePath = repositoryPath(reportRoot, report.evidencePath.replaceAll("\\", "/"));
  let evidence;
  let summary;
  try {
    evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
    summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
  } catch (error) {
    throw new Error(`Coverage evidence incomplete or unreadable: ${error instanceof Error ? error.message : String(error)}`);
  }
  const evidenceVersion = evidence?.schemaVersion;
  if (![2, 3, COVERAGE_EVIDENCE_VERSION].includes(evidenceVersion)) {
    throw new Error(`Coverage evidence schema is unsupported: ${evidenceVersion ?? "missing"}.`);
  }
  const sourceRoot = path.posix.dirname(path.posix.dirname(report.summaryPath.replaceAll("\\", "/")));
  normalizeCoverageSummarySources(summary, { repositoryRoot: reportRoot, sourceRoot });
  const expected = expectedEvidence(repositoryRoot, summary, {
    scope,
    reportRoot,
    candidateRef,
    validateCandidateFingerprint,
    contractVersion: evidenceVersion,
  });
  for (const field of [
    "schemaVersion",
    "kind",
    ...(evidenceVersion >= 3 ? ["sourcePathContract", "summaryRawSha256"] : []),
    "gitHead",
    "scope",
    "scopeFingerprint",
    "configurationFingerprint",
    "environmentFingerprint",
    "summarySha256",
    "summaryPath",
    "lcovSha256",
    "lcovPath",
    ...(evidenceVersion >= 4 ? ["coverageFinalSha256", "coverageFinalPath"] : []),
    ...(validateCandidateFingerprint ? ["candidateFingerprint"] : []),
  ]) {
    if (evidence[field] !== expected[field]) {
      throw new Error(`Coverage evidence mismatch: ${field}. Re-run npm run test:coverage for this candidate/configuration.`);
    }
  }
  if (expectedCandidateSha && evidence.gitHead !== expectedCandidateSha) {
    throw new Error(`Coverage evidence candidate mismatch: ${evidence.gitHead} !== ${expectedCandidateSha}.`);
  }
  if (requireCleanWorktree && getWorktreeCandidateFiles(repositoryRoot).length > 0) {
    throw new Error("Coverage evidence is tied to a dirty worktree and cannot prove the exact candidate tree.");
  }
  if (!summary?.total || typeof summary.total !== "object") {
    throw new Error("Coverage evidence summary is incomplete: total metrics are missing.");
  }
  return evidence;
}
