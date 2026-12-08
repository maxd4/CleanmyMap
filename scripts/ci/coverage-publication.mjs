#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
  COVERAGE_SCOPE_FINGERPRINT,
  MOBILE_COVERAGE_SCOPE_FINGERPRINT,
  classifyCoverageFile,
  getDefaultCoveragePaths,
  isInstrumentableCoveragePath,
  validateCoverageEnforcementPolicy,
} from "../checks/coverage-policy.mjs";
import { runCoverageCheck } from "../checks/check-coverage.mjs";
import {
  computeConfigurationFingerprint,
  validateCoverageEvidence,
} from "../checks/coverage-evidence.mjs";
import {
  assertCoverageCandidateIdentity,
  getCoverageCandidateTreeSha,
  getCandidateSha,
  getWorktreeCandidateFiles,
} from "./validation-evidence.mjs";
import { assertSafeGitRef, gitExecutable } from "./git-executable.mjs";
import { assertSafeDirectoryRoot, assertSafeExternalPath, resolvePathWithinRoot } from "./safe-paths.mjs";
import { normalizeCoverageSummarySources } from "../checks/coverage-source-paths.mjs";
import { normalizeCoverageSourcePath } from "../checks/coverage-source-paths.mjs";
import {
  evaluateSmallDiffExemption,
  getCumulativeGitDiffStats,
  hasPriorCoverageDeficit,
} from "./incremental-web-coverage.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const HASH_PATTERN = /^[0-9a-f]{64}$/i;
const PROOF_SCHEMA_VERSION = 1;
const PUBLICATION_ROOT = path.join("artifacts", "coverage-publication");

function timed(label, action) {
  const startedAt = performance.now();
  try { return action(); }
  finally { console.log(`${label}: ${((performance.now() - startedAt) / 1000).toFixed(3)}`); }
}

function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

function normalizeFiles(files = []) {
  return [...new Set(files.map(normalizePath).filter(Boolean))].sort((a, b) => a.localeCompare(b, "en"));
}

function isDocumentationFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("documentation/") || /\.(md|mdx)$/i.test(normalized);
}

function isWebFile(file) {
  const normalized = normalizePath(file);
  return normalized.startsWith("apps/web/")
    && !normalized.startsWith("apps/web/supabase/")
    && !isDocumentationFile(normalized);
}

const WEB_COVERAGE_CONTROL_FILES = Object.freeze(new Set([
  "apps/web/vitest.config.mts",
  "apps/web/package.json",
  "package.json",
  "package-lock.json",
  ".github/workflows/ci.yml",
  "scripts/ci/detect-scope.mjs",
  "scripts/ci/github-push-authorization.mjs",
  "scripts/ci/publish-commit-attribution.mjs",
  "scripts/ci/publish-main.mjs",
  "scripts/ci/pre_push_guard.ps1",
]));

function isWebCoverageControlFile(file) {
  const normalized = normalizePath(file);
  return WEB_COVERAGE_CONTROL_FILES.has(normalized)
    || normalized.startsWith("scripts/ci/coverage-")
    || normalized.startsWith("scripts/checks/coverage-")
    || normalized.startsWith("scripts/checks/check-coverage")
    || normalized.startsWith("scripts/checks/write-coverage");
}

export function isWebCoverageRelevantFile(file) {
  return isWebFile(file) || isWebCoverageControlFile(file);
}

export function isWebRuntimeCoverageRelevantFile(file) {
  const normalized = normalizePath(file).replace(/^apps\/web\//, "");
  return isWebFile(file) && isInstrumentableCoveragePath(normalized, { scope: "web" });
}

function isMobileFile(file) {
  return normalizePath(file).startsWith("apps/mobile/") && !isDocumentationFile(file);
}

function isNodeFile(file) {
  const normalized = normalizePath(file);
  return (normalized.startsWith("scripts/") || normalized.startsWith("apps/web/scripts/")) && !isDocumentationFile(file);
}

function isPythonFile(file) {
  return /^maintenance\/python\/(src|scripts)\/.*\.py$/i.test(normalizePath(file));
}

function isSqlFile(file) {
  return normalizePath(file).startsWith("apps/web/supabase/");
}

function stateFor(policy, scope) {
  if (scope !== "web") return policy?.scopes?.[scope]?.state ?? "OBSERVE";
  const web = policy?.scopes?.web;
  return [
    ...Object.values(web?.domains ?? {}).map((entry) => entry?.state),
    web?.historical?.state,
    web?.changedLines?.state,
    web?.candidateFiles?.state,
  ].includes("ENFORCE") ? "ENFORCE" : "OBSERVE";
}

function hasEnforcedWebRequirement(policy) {
  return stateFor(policy, "web") === "ENFORCE";
}

function getCandidateDiffFilesImpl({ repositoryRoot, baseRef, candidateSha }) {
  if (!baseRef) throw new Error("Coverage publication requires a Git baseRef; changed-file allowlists are not accepted.");
  const base = gitSha(repositoryRoot, baseRef);
  const candidate = gitSha(repositoryRoot, candidateSha);
  try {
    execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", base, candidate], { cwd: repositoryRoot, stdio: "ignore" });
  } catch {
    throw new Error("Coverage publication base must be an ancestor of the exact candidate commit.");
  }
  const commits = execFileSync(gitExecutable(), ["rev-list", "--reverse", `${base}..${candidate}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
  }).split(/\r?\n/).filter(Boolean);
  const files = new Set();
  for (const commit of commits) {
    const changed = execFileSync(gitExecutable(), [
      "diff-tree", "-m", "--no-commit-id", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", "-r", commit,
    ], { cwd: repositoryRoot, encoding: "utf8" });
    for (const file of changed.split(/\r?\n/).map(normalizePath).filter(Boolean)) files.add(file);
  }
  return [...files].sort((left, right) => left.localeCompare(right, "en"));
}

export function getCandidateDiffFiles(options) {
  return timed("COVERAGE_CUMULATIVE_GIT_SCOPE_SECONDS", () => getCandidateDiffFilesImpl(options));
}

function getCandidateInstrumentableWebFilesImpl({ repositoryRoot = process.cwd(), baseRef, candidateSha, changedFiles = null } = {}) {
  const exactChangedFiles = changedFiles ?? getCandidateDiffFiles({ repositoryRoot, baseRef, candidateSha });
  return exactChangedFiles
    .filter((file) => isWebFile(file))
    .map((file) => normalizePath(file).replace(/^apps\/web\//, ""))
    .filter((file) => isInstrumentableCoveragePath(file, { scope: "web" }))
    .filter((file) => gitBlobHash(repositoryRoot, candidateSha, `apps/web/${file}`) !== null)
    .sort((left, right) => left.localeCompare(right, "en"));
}

export function getCandidateInstrumentableWebFiles(options = {}) {
  return timed("COVERAGE_WEB_RUNTIME_SELECTION_SECONDS", () => getCandidateInstrumentableWebFilesImpl(options));
}

function gitBlobHash(repositoryRoot, candidateSha, relativePath) {
  try {
    const content = execFileSync(gitExecutable(), ["show", `${candidateSha}:${relativePath}`], {
      cwd: repositoryRoot,
      encoding: "buffer",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return createHash("sha256").update(content).digest("hex");
  } catch {
    return null;
  }
}

function readTargetedTestManifest(repositoryRoot, reportRoot, candidateSha, baseSha) {
  const manifestPath = path.join(reportRoot, "apps/web/coverage/coverage-targeted-tests.json");
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    throw new Error(`Targeted Web coverage test manifest is missing or unreadable: ${error instanceof Error ? error.message : String(error)}.`);
  }
  if (manifest.schemaVersion !== 1 || manifest.candidateSha !== candidateSha || manifest.baseSha !== baseSha) {
    throw new Error("Targeted Web coverage test manifest is stale or belongs to another candidate/base.");
  }
  if (!['vitest-related', 'vitest-full'].includes(manifest.method) || manifest.success !== true
    || !Number.isInteger(manifest.testCount) || manifest.testCount < 1
    || !Array.isArray(manifest.testFiles) || manifest.testFiles.length === 0
    || manifest.testFileCount !== manifest.testFiles.length) {
    throw new Error("Targeted Web coverage test manifest is incomplete or unsuccessful.");
  }
  const testFiles = normalizeFiles(manifest.testFiles.map((entry) => entry?.path));
  if (testFiles.length !== manifest.testFiles.length || testFiles.some((file) => !/^apps\/web\/src\/.*\.test\.tsx?$/i.test(file))) {
    throw new Error("Targeted Web coverage test manifest contains an invalid test path.");
  }
  for (const entry of manifest.testFiles) {
    if (!HASH_PATTERN.test(String(entry.sha256 ?? "")) || gitBlobHash(repositoryRoot, candidateSha, entry.path) !== entry.sha256) {
      throw new Error(`Targeted Web coverage test source is missing or does not match the candidate: ${entry.path}.`);
    }
  }
  if (manifest.fileMeasurements !== undefined || manifest.measurements !== undefined) {
    if (!Array.isArray(manifest.fileMeasurements) || !Array.isArray(manifest.measurements)) {
      throw new Error("Incremental Web coverage manifest is missing per-file or iteration provenance.");
    }
    const configurationFingerprint = computeConfigurationFingerprint({ repositoryRoot, candidateRef: candidateSha, scope: "web" });
    const measuredPaths = new Set();
    for (const measurement of manifest.measurements) {
      if (measurement.candidateSha !== candidateSha || measurement.baseSha !== baseSha
        || !HASH_PATTERN.test(String(measurement.summarySha256 ?? ""))
        || !HASH_PATTERN.test(String(measurement.lcovSha256 ?? ""))
        || measurement.configurationFingerprint !== configurationFingerprint
        || measurement.policyFingerprint !== COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT
        || !Array.isArray(measurement.files) || measurement.files.length === 0
        || !Array.isArray(measurement.testFiles)) {
        throw new Error("Incremental Web measurement has stale or incomplete candidate provenance.");
      }
      for (const file of measurement.files) {
        if (!file?.path || !HASH_PATTERN.test(String(file.rowSha256 ?? ""))
          || !HASH_PATTERN.test(String(file.lcovRecordSha256 ?? "")) || measuredPaths.has(file.path)) {
          throw new Error("Incremental Web measurement contains a duplicate or invalid source.");
        }
        measuredPaths.add(file.path);
      }
      if (createHash("sha256").update(JSON.stringify(measurement.files.map(({ path: file, rowSha256 }) => ({ path: file, sha256: rowSha256 })))).digest("hex") !== measurement.summarySha256
        || createHash("sha256").update(JSON.stringify(measurement.files.map(({ path: file, lcovRecordSha256 }) => ({ path: file, sha256: lcovRecordSha256 })))).digest("hex") !== measurement.lcovSha256) {
        throw new Error("Incremental Web measurement report hashes do not match the per-file provenance.");
      }
      for (const test of measurement.testFiles) {
        if (!HASH_PATTERN.test(String(test.sha256 ?? "")) || gitBlobHash(repositoryRoot, candidateSha, test.path) !== test.sha256) {
          throw new Error(`Incremental Web test source is stale: ${test.path}.`);
        }
      }
    }
    const filePaths = manifest.fileMeasurements.map((entry) => entry?.path);
    if (new Set(filePaths).size !== filePaths.length || filePaths.some((file) => !measuredPaths.has(file))) {
      throw new Error("Incremental Web file provenance does not match its measurement iterations.");
    }
  }
  return { manifest, manifestPath };
}

function buildTargetedWebScopeImpl({ repositoryRoot, reportRoot = repositoryRoot, candidateSha, baseSha, exactChangedFiles, summary }) {
  const normalizedSummary = normalizeCoverageSummarySources(summary, { repositoryRoot: reportRoot, sourceRoot: "apps/web" });
  const instrumentedFiles = exactChangedFiles
    .filter((file) => isWebFile(file))
    .map((file) => normalizePath(file).replace(/^apps\/web\//, ""))
    .filter((file) => isInstrumentableCoveragePath(file, { scope: "web" }))
    .filter((file) => gitBlobHash(repositoryRoot, candidateSha, `apps/web/${file}`))
    .sort((left, right) => left.localeCompare(right, "en"));
  const { manifest, manifestPath } = readTargetedTestManifest(repositoryRoot, reportRoot, candidateSha, baseSha);
  const lcovPath = path.join(reportRoot, "apps/web/coverage/lcov.info");
  const lcovRecords = new Map();
  let lcovLines = [];
  let lcovSource = null;
  for (const line of fs.readFileSync(lcovPath, "utf8").split(/\r?\n/)) {
    if (line.startsWith("SF:")) {
      if (lcovSource !== null) throw new Error("Targeted LCOV contains a record without end_of_record.");
      lcovSource = normalizeCoverageSourcePath(line.slice(3), { repositoryRoot: reportRoot, sourceRoot: "apps/web" });
      lcovLines = [line];
    } else if (lcovSource !== null) {
      lcovLines.push(line);
      if (line === "end_of_record") {
        if (lcovRecords.has(lcovSource)) throw new Error(`Targeted LCOV source collision: ${lcovSource}.`);
        lcovRecords.set(lcovSource, createHash("sha256").update(lcovLines.join("\n")).digest("hex"));
        lcovSource = null;
        lcovLines = [];
      }
    }
  }
  if (lcovSource !== null) throw new Error("Targeted LCOV contains a record without end_of_record.");
  const files = instrumentedFiles.map((file) => {
    const row = normalizedSummary[`apps/web/${file}`] ?? null;
    if (!row) throw new Error(`Targeted V8 report omits a changed instrumentable file: ${file}.`);
    const metrics = {};
    for (const metric of ["statements", "branches", "functions", "lines"]) {
      const record = row[metric];
      if (!Number.isInteger(record?.total) || record.total < 0 || !Number.isInteger(record?.covered)
        || record.covered < 0 || record.covered > record.total) {
        throw new Error(`Targeted V8 denominator is invalid for ${file}.${metric}.`);
      }
      metrics[metric] = { covered: record.covered, total: record.total };
    }
    return {
      path: `apps/web/${file}`,
      sourceSha256: gitBlobHash(repositoryRoot, candidateSha, `apps/web/${file}`),
      metrics,
      ...(manifest.fileMeasurements ? {
        measurement: manifest.fileMeasurements.find((entry) => entry.path === `apps/web/${file}`) ?? null,
      } : {}),
    };
  });
  if (manifest.fileMeasurements) {
    const provenancePaths = manifest.fileMeasurements.map((entry) => entry?.path);
    if (provenancePaths.length !== instrumentedFiles.length
      || new Set(provenancePaths).size !== provenancePaths.length
      || files.some((entry) => !entry.measurement
        || entry.measurement.sourceSha256 !== entry.sourceSha256
        || JSON.stringify(entry.measurement.metrics) !== JSON.stringify(entry.metrics)
        || entry.measurement.rowSha256 !== createHash("sha256").update(JSON.stringify(normalizedSummary[entry.path])).digest("hex")
        || entry.measurement.lcovRecordSha256 !== lcovRecords.get(entry.path))) {
      throw new Error("Incremental per-file provenance is incomplete or inconsistent with the candidate and V8 summary.");
    }
  }
  const configurationFingerprint = computeConfigurationFingerprint({ repositoryRoot, candidateRef: candidateSha, scope: "web" });
  const scope = {
    version: manifest.fileMeasurements ? 2 : 1,
    method: manifest.method,
    baseSha,
    candidateSha,
    scopeFingerprint: COVERAGE_SCOPE_FINGERPRINT,
    policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
    configurationFingerprint,
    instrumentedFiles: files,
    testCount: manifest.testCount,
    testFiles: manifest.testFiles,
    testManifestSha256: sha256(manifestPath),
    ...(manifest.fileMeasurements ? { measurements: manifest.measurements } : {}),
  };
  scope.fingerprint = createHash("sha256").update(JSON.stringify(scope)).digest("hex");
  return scope;
}

export function buildTargetedWebScope(options) {
  return timed("COVERAGE_TARGETED_SCOPE_FINGERPRINT_SECONDS", () => buildTargetedWebScopeImpl(options));
}

function webRiskDomains(files) {
  const domains = new Set();
  for (const file of files) {
    if (!isWebFile(file)) continue;
    const relative = normalizePath(file).replace(/^apps\/web\//, "");
    const classification = classifyCoverageFile(relative, { scope: "web" });
    if (classification.domain) domains.add(classification.domain);
  }
  return [...domains].sort((a, b) => a.localeCompare(b, "en"));
}

export function getCoveragePublicationRequirements({
  changedFiles = [],
  policy = COVERAGE_ENFORCEMENT_POLICY,
  diffStats = null,
  existingDeficit = false,
  forceFullWeb = false,
} = {}) {
  const files = normalizeFiles(changedFiles);
  const fullWebEnforcement = forceFullWeb && policy?.suspension?.active !== true && hasEnforcedWebRequirement(policy);
  if (!fullWebEnforcement && (files.length === 0 || files.every(isDocumentationFile))) {
    return Object.freeze({ files, requirements: [], reason: "DOCUMENTATION_ONLY_OR_EMPTY" });
  }

  const requirements = [];
  const domains = webRiskDomains(files);
  if (policy?.suspension?.active === true) {
    return Object.freeze({
      files,
      requirements: Object.freeze([]),
      observeScopes: Object.freeze([
        files.some(isWebFile) ? "web" : null,
        files.some(isMobileFile) ? "mobile" : null,
        files.some(isNodeFile) ? "node" : null,
        files.some(isPythonFile) ? "python" : null,
      ].filter(Boolean)),
      sqlRequiresPostgresProof: files.some(isSqlFile),
      riskDomains: domains,
      reason: "ENFORCEMENT_SUSPENDED",
    });
  }
  if ((forceFullWeb || files.some(isWebRuntimeCoverageRelevantFile)) && hasEnforcedWebRequirement(policy)) {
    const enforceDomains = forceFullWeb
      ? Object.entries(policy?.scopes?.web?.domains ?? {}).filter(([, entry]) => entry?.state === "ENFORCE").map(([domain]) => domain).sort()
      : domains.filter((domain) => policy?.scopes?.web?.domains?.[domain]?.state === "ENFORCE");
    requirements.push({ scope: "web", state: "ENFORCE", domains: enforceDomains });
  }
  if (files.some(isMobileFile) && stateFor(policy, "mobile") === "ENFORCE") {
    requirements.push({ scope: "mobile", state: "ENFORCE", domains: [] });
  }
  if (files.some(isNodeFile) && stateFor(policy, "node") === "ENFORCE") {
    requirements.push({ scope: "node", state: "ENFORCE", domains: [] });
  }
  if (files.some(isPythonFile) && stateFor(policy, "python") === "ENFORCE") {
    requirements.push({ scope: "python", state: "ENFORCE", domains: [] });
  }

  const hasRuntimeCoverageRequirement = forceFullWeb || files.some((file) => isWebRuntimeCoverageRelevantFile(file)
    || isMobileFile(file) || isNodeFile(file) || isPythonFile(file));
  const smallDiffExemption = !forceFullWeb && hasRuntimeCoverageRequirement && requirements.length > 0
    ? evaluateSmallDiffExemption({ diffStats, changedFiles: files, existingDeficit })
    : { eligible: false, reason: "NO_ENFORCED_RUNTIME_SCOPE" };
  if (smallDiffExemption.eligible) {
    return Object.freeze({
      files,
      requirements: Object.freeze([]),
      observeScopes: Object.freeze(["web", "mobile", "node", "python"].filter((scope) => files.some((file) => scope === "web"
        ? isWebFile(file) : scope === "mobile" ? isMobileFile(file) : scope === "node" ? isNodeFile(file) : isPythonFile(file)))),
      sqlRequiresPostgresProof: files.some(isSqlFile),
      riskDomains: domains,
      reason: "EXEMPT_SMALL_DIFF",
      coverageStatus: "EXEMPT_SMALL_DIFF",
      exemption: {
        reason: smallDiffExemption.reason,
        diffAddedLines: diffStats.added,
        diffDeletedLines: diffStats.deleted,
        diffTotalLines: diffStats.total,
        binaryFiles: diffStats.binaryFiles,
        generatedOrLockfiles: diffStats.generatedOrLockfiles,
      },
    });
  }

  return Object.freeze({
    files,
    requirements: Object.freeze(requirements),
    observeScopes: Object.freeze([
      files.some(isWebFile) ? "web" : null,
      files.some(isMobileFile) ? "mobile" : null,
      files.some(isNodeFile) ? "node" : null,
      files.some(isPythonFile) ? "python" : null,
    ].filter(Boolean)),
    sqlRequiresPostgresProof: files.some(isSqlFile),
    riskDomains: domains,
    reason: requirements.length > 0 ? "ENFORCED_SCOPE" : "NO_ACTIVE_ENFORCEMENT",
    ...(hasRuntimeCoverageRequirement ? {
      coverageDiff: diffStats ? {
        added: diffStats.added,
        deleted: diffStats.deleted,
        total: diffStats.total,
        binaryFiles: diffStats.binaryFiles,
        generatedOrLockfiles: diffStats.generatedOrLockfiles,
      } : null,
      coverageExemptionReason: smallDiffExemption.reason,
    } : {}),
  });
}

function gitSha(repositoryRoot, ref) {
  const normalizedRef = assertSafeGitRef(ref, "coverage Git ref");
  if (normalizedRef !== "HEAD" && !SHA_PATTERN.test(normalizedRef)) {
    throw new Error("Unsafe coverage Git ref: only HEAD or a full commit SHA is accepted");
  }
  return execFileSync(gitExecutable(), ["rev-parse", "--verify", "--end-of-options", `${normalizedRef}^{commit}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function resolveCoverageCandidate({ repositoryRoot = process.cwd(), environment = process.env } = {}) {
  assertSafeDirectoryRoot(repositoryRoot, { label: "coverage repository root" });
  const dynamicSha = String(environment.CMM_DYNAMIC_CANDIDATE_SHA ?? "").trim();
  const ciSha = String(environment.CANDIDATE_SHA ?? "").trim();
  const candidateSha = dynamicSha || ciSha || getCandidateSha(repositoryRoot);
  if (!SHA_PATTERN.test(candidateSha)) {
    throw new Error(`Cannot create coverage proof without a full candidate SHA: ${candidateSha || "<missing>"}.`);
  }
  if (dynamicSha || ciSha) {
    const checkedOutSha = getCandidateSha(repositoryRoot);
    if (checkedOutSha !== candidateSha) {
      throw new Error(`Coverage candidate SHA does not match checked-out HEAD: ${candidateSha} !== ${checkedOutSha}.`);
    }
  }
  return {
    candidateSha,
    candidateScope: dynamicSha ? "DYNAMIC_CANDIDATE" : ciSha ? "CI_CANDIDATE" : "WORKTREE",
  };
}

function sha256(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function proofRoot(repositoryRoot, candidateSha, scope, publicationRoot = null) {
  if (!SHA_PATTERN.test(String(candidateSha ?? ""))) throw new Error(`Invalid coverage candidate SHA: ${candidateSha ?? "<missing>"}.`);
  if (!["web", "mobile", "node", "python"].includes(scope)) throw new Error(`Unsupported coverage publication scope: ${scope}.`);
  const configured = publicationRoot ?? process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  const root = configured
    ? assertSafeExternalPath(configured, { label: "coverage publication root" })
    : path.join(repositoryRoot, PUBLICATION_ROOT);
  const candidateRoot = resolvePathWithinRoot(root, candidateSha, { label: "coverage candidate" });
  return resolvePathWithinRoot(candidateRoot, scope, { label: "coverage scope" });
}

function proofPath(repositoryRoot, candidateSha, scope, publicationRoot = null) {
  return path.join(proofRoot(repositoryRoot, candidateSha, scope, publicationRoot), "coverage-publication-proof.json");
}

function commitSnapshotIdentities(repositoryRoot, candidateShas) {
  const identities = new Map();
  const uniqueShas = [...new Set(candidateShas)];
  const chunkSize = 200;
  for (let offset = 0; offset < uniqueShas.length; offset += chunkSize) {
    const shas = uniqueShas.slice(offset, offset + chunkSize);
    const objectRows = execFileSync(gitExecutable(), ["cat-file", "--batch-check=%(objectname) %(objecttype)"], {
      cwd: repositoryRoot,
      encoding: "utf8",
      input: `${shas.join("\n")}\n`,
      maxBuffer: 8 * 1024 * 1024,
    }).split(/\r?\n/).filter(Boolean);
    const validShas = objectRows.map((row) => row.trim().split(/\s+/))
      .filter(([, type]) => type === "commit").map(([sha]) => sha);
    if (validShas.length === 0) continue;
    const parentRows = execFileSync(gitExecutable(), ["rev-list", "--no-walk", "--parents", ...validShas], {
      cwd: repositoryRoot, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    }).split(/\r?\n/).filter(Boolean);
    const parentsBySha = new Map(parentRows.map((row) => {
      const [sha, ...parents] = row.trim().split(/\s+/);
      return [sha, parents];
    }));
    const treeRows = execFileSync(gitExecutable(), ["rev-parse", ...validShas.map((sha) => `${sha}^{tree}`)], {
      cwd: repositoryRoot, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    }).split(/\r?\n/).filter(Boolean);
    validShas.forEach((sha, index) => {
      const parents = parentsBySha.get(sha) ?? [];
      if (parents.length === 1 && SHA_PATTERN.test(parents[0]) && SHA_PATTERN.test(treeRows[index] ?? "")) {
        identities.set(sha.toLowerCase(), { baseSha: parents[0].toLowerCase(), treeSha: treeRows[index].toLowerCase() });
      }
    });
  }
  return identities;
}

export function hasSameCoverageCandidateSnapshot(repositoryRoot, proofSha, candidateSha) {
  if (!SHA_PATTERN.test(String(proofSha ?? "")) || !SHA_PATTERN.test(String(candidateSha ?? ""))) return false;
  try {
    const identities = commitSnapshotIdentities(repositoryRoot, [proofSha, candidateSha]);
    const proofIdentity = identities.get(proofSha.toLowerCase());
    const candidateIdentity = identities.get(candidateSha.toLowerCase());
    return Boolean(proofIdentity && candidateIdentity
      && proofIdentity.baseSha === candidateIdentity.baseSha
      && proofIdentity.treeSha === candidateIdentity.treeSha);
  } catch {
    return false;
  }
}

export function findReusableWebCoverageProof(repositoryRoot, candidateSha, publicationRoot = null) {
  const scanStartedAt = performance.now();
  const configured = publicationRoot ?? process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  const root = configured
    ? assertSafeExternalPath(configured, { label: "coverage publication root" })
    : path.join(repositoryRoot, PUBLICATION_ROOT);
  if (!fs.existsSync(root)) return null;
  const candidates = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !SHA_PATTERN.test(entry.name) || entry.name === candidateSha) continue;
    const candidatePath = path.join(root, entry.name, "web", "coverage-publication-proof.json");
    if (!fs.existsSync(candidatePath)) continue;
    try {
      const proof = JSON.parse(fs.readFileSync(candidatePath, "utf8"));
      if (proof.scope === "web" && proof.candidateSha === entry.name) candidates.push({ proof, root: path.dirname(candidatePath), sha: entry.name });
    } catch {
      // An unrelated or malformed proof is not reusable. Continue looking for
      // a complete proof bound to the exact same parent and Git tree.
    }
  }
  const snapshotStartedAt = performance.now();
  const identities = commitSnapshotIdentities(repositoryRoot, [candidateSha, ...candidates.map((candidate) => candidate.sha)]);
  console.log(`COVERAGE_REUSABLE_PROOF_SNAPSHOT_INDEX_SECONDS: ${((performance.now() - snapshotStartedAt) / 1000).toFixed(3)} candidates=${candidates.length}`);
  const targetIdentity = identities.get(candidateSha.toLowerCase());
  const reusable = candidates.find((candidate) => {
    const sourceIdentity = identities.get(candidate.sha.toLowerCase());
    return sourceIdentity && targetIdentity
      && sourceIdentity.baseSha === targetIdentity.baseSha
      && sourceIdentity.treeSha === targetIdentity.treeSha;
  });
  console.log(`COVERAGE_REUSABLE_PROOF_SCAN_SECONDS: ${((performance.now() - scanStartedAt) / 1000).toFixed(3)} status=${reusable ? "FOUND" : "NOT_FOUND"}`);
  return reusable ? { proof: reusable.proof, root: reusable.root, attestedCandidateSha: reusable.sha } : null;
}

function assertSafeRelativePath(value) {
  const normalized = normalizePath(value);
  if (!normalized || path.isAbsolute(normalized) || path.win32.isAbsolute(normalized) || normalized.split("/").includes("..")) {
    throw new Error(`Coverage publication proof contains an unsafe report path: ${value}`);
  }
  return normalized;
}

function readProof(repositoryRoot, candidateSha, scope, publicationRoot = null) {
  const file = proofPath(repositoryRoot, candidateSha, scope, publicationRoot);
  let proof;
  let root = proofRoot(repositoryRoot, candidateSha, scope, publicationRoot);
  let attestedCandidateSha = candidateSha;
  try {
    proof = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    const reusable = scope === "web" ? findReusableWebCoverageProof(repositoryRoot, candidateSha, publicationRoot) : null;
    if (!reusable) throw new Error(`Coverage proof is missing or unreadable for ${scope}/${candidateSha}: ${error instanceof Error ? error.message : String(error)}`);
    ({ proof, root, attestedCandidateSha } = reusable);
  }
  if (proof.schemaVersion !== PROOF_SCHEMA_VERSION || proof.kind !== "cleanmymap-coverage-publication-proof") {
    throw new Error(`Coverage proof is incompatible for ${scope}/${candidateSha}.`);
  }
  if (proof.candidateSha !== attestedCandidateSha || proof.scope !== scope || !SHA_PATTERN.test(proof.candidateSha)
    || (attestedCandidateSha !== candidateSha && !hasSameCoverageCandidateSnapshot(repositoryRoot, attestedCandidateSha, candidateSha))) {
    throw new Error(`Coverage proof candidate mismatch for ${scope}: expected ${candidateSha}.`);
  }
  if (!Array.isArray(proof.reports) || proof.reports.length === 0) {
    throw new Error(`Coverage proof has no reports for ${scope}/${candidateSha}.`);
  }
  const coverageFinalRel = scope === "web"
    ? "apps/web/coverage/coverage-final.json"
    : scope === "mobile"
      ? "apps/mobile/coverage/coverage-final.json"
      : null;
  const includeCoverageFinal =
    coverageFinalRel !== null &&
    Array.isArray(proof.reports) &&
    proof.reports.some((report) => report?.source === coverageFinalRel);
  const expectedSources = sourceReports(scope, { includeCoverageFinal });
  const proofSources = proof.reports.map((report) => report?.source);
  if (proof.reports.length !== expectedSources.length || new Set(proofSources).size !== expectedSources.length) {
    throw new Error(`Coverage proof report manifest is incomplete or ambiguous for ${scope}/${candidateSha}.`);
  }
  for (const source of expectedSources) {
    const report = proof.reports.find((entry) => entry?.source === source);
    if (!report || report.path !== source || !HASH_PATTERN.test(String(report.sha256 ?? ""))) {
      throw new Error(`Coverage proof does not attest the required report: ${source}.`);
    }
  }
  if (scope === "web") {
    const targeted = proof.targetedScope;
    if (!targeted || ![1, 2].includes(targeted.version) || targeted.candidateSha !== attestedCandidateSha
      || targeted.scopeFingerprint !== COVERAGE_SCOPE_FINGERPRINT
      || targeted.policyFingerprint !== COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT
      || !SHA_PATTERN.test(String(targeted.baseSha ?? ""))
      || !HASH_PATTERN.test(String(targeted.configurationFingerprint ?? ""))
      || !HASH_PATTERN.test(String(targeted.testManifestSha256 ?? ""))
      || !HASH_PATTERN.test(String(targeted.fingerprint ?? ""))) {
      throw new Error(`Web coverage proof has incomplete targeted provenance for ${candidateSha}.`);
    }
    const manifestPath = resolvePathWithinRoot(root, "apps/web/coverage/coverage-targeted-tests.json", { label: "targeted coverage manifest" });
    if (sha256(manifestPath) !== targeted.testManifestSha256) throw new Error("Web targeted coverage test manifest was changed after proof generation.");
    const fingerprintPayload = { ...targeted };
    delete fingerprintPayload.fingerprint;
    if (createHash("sha256").update(JSON.stringify(fingerprintPayload)).digest("hex") !== targeted.fingerprint) {
      throw new Error("Web targeted coverage scope fingerprint is invalid.");
    }
  }
  return { proof, root, attestedCandidateSha };
}

function validateReportHashes(root, proof) {
  for (const report of proof.reports) {
    const relativePath = assertSafeRelativePath(report.path);
    const absolutePath = resolvePathWithinRoot(root, relativePath, { label: "coverage report" });
    if (!fs.existsSync(absolutePath) || sha256(absolutePath) !== report.sha256) {
      throw new Error(`Coverage report is missing, changed, or falsified: ${relativePath}.`);
    }
  }
}

function reportPath(proof, root, source) {
  const report = proof.reports.find((entry) => entry.source === source);
  if (!report) throw new Error(`Coverage proof does not contain ${source}.`);
  return resolvePathWithinRoot(root, assertSafeRelativePath(report.path), { label: "coverage report" });
}

function validateCoveragePublicationProofImpl({
  repositoryRoot = process.cwd(),
  candidateSha,
  scope,
  publicationRoot = null,
} = {}) {
  assertSafeDirectoryRoot(repositoryRoot, { label: "coverage repository root" });
  if (!SHA_PATTERN.test(String(candidateSha ?? ""))) throw new Error(`Invalid coverage candidate SHA: ${candidateSha ?? "<missing>"}.`);
  if (gitSha(repositoryRoot, candidateSha) !== candidateSha) throw new Error(`Coverage candidate SHA cannot be resolved: ${candidateSha}.`);
  const { proof, root } = readProof(repositoryRoot, candidateSha, scope, publicationRoot);
  validateReportHashes(root, proof);
  if (!["WORKTREE", "DYNAMIC_CANDIDATE", "CI_CANDIDATE"].includes(proof.candidateScope)) {
    throw new Error(`Coverage proof has an unsupported candidate scope: ${proof.candidateScope}.`);
  }
  if (proof.candidateScope === "WORKTREE") {
    if (getCandidateSha(repositoryRoot) !== candidateSha || getWorktreeCandidateFiles(repositoryRoot).length > 0) {
      throw new Error("Coverage WORKTREE proof does not match a clean exact candidate tree.");
    }
  }
  if (["node", "python", "mobile"].includes(scope)) {
    const identity = proof.candidateIdentity;
    if (
      !identity
      || identity.version !== 1
      || identity.method !== "git-tree-v1"
      || identity.candidateSha !== candidateSha
      || identity.candidateScope !== proof.candidateScope
      || identity.scope !== scope
      || identity.verified !== (proof.candidateScope !== "WORKTREE")
      || !/^[0-9a-f]{40}$/i.test(String(identity.sourceTreeSha ?? ""))
    ) {
      throw new Error(`Coverage ${scope} proof has no verified candidate identity.`);
    }
    if (proof.candidateScope === "CI_CANDIDATE") {
      assertCoverageCandidateIdentity({
        repositoryRoot,
        candidateSha,
        candidateScope: proof.candidateScope,
        scope,
        expectedIdentity: identity,
      });
    } else if (proof.candidateScope === "DYNAMIC_CANDIDATE") {
      if (getCoverageCandidateTreeSha(repositoryRoot, candidateSha) !== identity.sourceTreeSha) {
        throw new Error(`Coverage ${scope} proof candidate tree identity is incompatible.`);
      }
    }
  }
  if (scope === "web") {
    const evidencePath = reportPath(proof, root, "apps/web/coverage/coverage-evidence.json");
    if (!fs.existsSync(evidencePath)) throw new Error("Web coverage evidence is missing from the publication proof.");
    validateCoverageEvidence({
      repositoryRoot,
      expectedCandidateSha: proof.candidateSha,
      reportRoot: root,
      candidateRef: proof.candidateSha,
      // A DYNAMIC_CANDIDATE is materialized elsewhere; its candidate
      // fingerprint cannot be recomputed from the publishing checkout.
      // The proof SHA, Git-bound evidence, configuration hash and report
      // hashes remain mandatory and are checked above and here.
      validateCandidateFingerprint: false,
    });
  }
  if (scope === "mobile") {
    if (proof.scopeFingerprint !== MOBILE_COVERAGE_SCOPE_FINGERPRINT) throw new Error("Mobile coverage scope fingerprint is incompatible.");
    const evidencePath = reportPath(proof, root, "apps/mobile/coverage/coverage-evidence.json");
    if (!fs.existsSync(evidencePath)) throw new Error("Mobile coverage evidence is missing from the publication proof.");
    validateCoverageEvidence({
      repositoryRoot,
      scope: "mobile",
      expectedCandidateSha: candidateSha,
      reportRoot: root,
      candidateRef: candidateSha,
      // A DYNAMIC_CANDIDATE is materialized elsewhere; its candidate
      // fingerprint cannot be recomputed from the publishing checkout.
      // The proof SHA, Git-bound evidence, configuration hash and report
      // hashes remain mandatory and are checked above and here.
      validateCandidateFingerprint: false,
    });
  }
  if (proof.policyFingerprint !== COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT) {
    throw new Error("Coverage proof policy fingerprint is incompatible with the current policy.");
  }
  return { proof, root };
}

export function validateCoveragePublicationProof(options) {
  return timed("COVERAGE_PROOF_VERIFICATION_SECONDS", () => validateCoveragePublicationProofImpl(options));
}

function sourceReports(scope, { includeCoverageFinal = false } = {}) {
  if (scope === "web") {
    const reports = [
      "apps/web/coverage/coverage-summary.json",
      "apps/web/coverage/lcov.info",
      "apps/web/coverage/coverage-evidence.json",
      "apps/web/coverage/coverage-targeted-tests.json",
    ];
    if (includeCoverageFinal) {
      reports.push("apps/web/coverage/coverage-final.json");
    }
    return reports;
  }
  if (scope === "mobile") {
    const reports = [
      "apps/mobile/coverage/coverage-summary.json",
      "apps/mobile/coverage/lcov.info",
      "apps/mobile/coverage/coverage-evidence.json",
    ];
    if (includeCoverageFinal) {
      reports.push("apps/mobile/coverage/coverage-final.json");
    }
    return reports;
  }
  if (scope === "node") return ["scripts/coverage/coverage-summary.json", "scripts/coverage/lcov.info"];
  if (scope === "python") return ["maintenance/python/coverage.xml"];
  throw new Error(`Unsupported coverage publication scope: ${scope}.`);
}

function copyReports(repositoryRoot, targetRoot, sources) {
  const reports = [];
  for (const source of sources) {
    const sourcePath = resolvePathWithinRoot(repositoryRoot, source, { label: "coverage source" });
    if (!fs.existsSync(sourcePath)) throw new Error(`Coverage report is missing: ${source}.`);
    const targetPath = resolvePathWithinRoot(targetRoot, source, { label: "coverage publication" });
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.copyFileSync(sourcePath, targetPath);
    reports.push({ source, path: source, sha256: sha256(targetPath) });
  }
  return reports;
}

export function writeCoveragePublicationProof({ repositoryRoot = process.cwd(), scope } = {}) {
  const proofStartedAt = performance.now();
  assertSafeDirectoryRoot(repositoryRoot, { label: "coverage repository root" });
  const candidate = resolveCoverageCandidate({ repositoryRoot });
  const { candidateSha } = candidate;
  const baseRef = process.env.CMM_COVERAGE_BASE_SHA ?? null;
  const baseSha = scope === "web" && baseRef ? gitSha(repositoryRoot, baseRef) : null;
  if (scope === "web" && !baseSha) throw new Error("Web coverage publication proof requires CMM_COVERAGE_BASE_SHA.");
  const candidateIdentity = ["node", "python", "mobile"].includes(scope)
    ? assertCoverageCandidateIdentity({
      repositoryRoot,
      candidateSha,
      candidateScope: candidate.candidateScope,
      scope,
      expectedIdentity: process.env.CMM_COVERAGE_CANDIDATE_IDENTITY ?? null,
    })
    : null;
  const targetRoot = proofRoot(repositoryRoot, candidateSha, scope);
  fs.mkdirSync(targetRoot, { recursive: true });
  const reportsStartedAt = performance.now();
  const coverageFinalRel = scope === "web"
    ? "apps/web/coverage/coverage-final.json"
    : scope === "mobile"
      ? "apps/mobile/coverage/coverage-final.json"
      : null;
  const includeCoverageFinal =
    coverageFinalRel !== null &&
    fs.existsSync(path.join(repositoryRoot, coverageFinalRel));
  const reports = copyReports(
    repositoryRoot,
    targetRoot,
    sourceReports(scope, { includeCoverageFinal }),
  );
  console.log(`COVERAGE_REPORT_COPY_SECONDS: ${((performance.now() - reportsStartedAt) / 1000).toFixed(3)} scope=${scope}`);
  let targetedScope = null;
  if (scope === "web") {
    const exactChangedFiles = getCandidateDiffFiles({ repositoryRoot, baseRef: baseSha, candidateSha });
    const summary = JSON.parse(fs.readFileSync(path.join(targetRoot, "apps/web/coverage/coverage-summary.json"), "utf8"));
    targetedScope = buildTargetedWebScope({ repositoryRoot, reportRoot: targetRoot, candidateSha, baseSha, exactChangedFiles, summary });
  }
  const proof = {
    schemaVersion: PROOF_SCHEMA_VERSION,
    kind: "cleanmymap-coverage-publication-proof",
    candidateSha,
    candidateScope: candidate.candidateScope,
    scope,
    scopeFingerprint: scope === "web" ? COVERAGE_SCOPE_FINGERPRINT : scope === "mobile" ? MOBILE_COVERAGE_SCOPE_FINGERPRINT : null,
    policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
    ...(targetedScope ? { targetedScope } : {}),
    ...(candidateIdentity ? { candidateIdentity } : {}),
    reports,
    generatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(targetRoot, "coverage-publication-proof.json"), `${JSON.stringify(proof, null, 2)}\n`, "utf8");
  console.log(`COVERAGE_PROOF_GENERATION_TOTAL_SECONDS: ${((performance.now() - proofStartedAt) / 1000).toFixed(3)} scope=${scope}`);
  console.log(`COVERAGE_PUBLICATION_PROOF_WRITTEN: ${path.join(targetRoot, "coverage-publication-proof.json")}`);
  return proof;
}

function runCoveragePublicationGateImpl({
  repositoryRoot = process.cwd(),
  candidateSha,
  baseRef = null,
  currentRef = candidateSha,
  policy = COVERAGE_ENFORCEMENT_POLICY,
  coverageCheck = runCoverageCheck,
  candidateDiffResolver = getCandidateDiffFiles,
  onCoverageResult = null,
  diffStatsResolver = getCumulativeGitDiffStats,
  priorDeficitResolver = hasPriorCoverageDeficit,
  forceFullWeb = false,
} = {}) {
  validateCoverageEnforcementPolicy(policy);
  const exactCandidateSha = gitSha(repositoryRoot, candidateSha);
  if (exactCandidateSha.toLowerCase() !== String(candidateSha).toLowerCase()) {
    throw new Error(`Coverage candidate identity mismatch: expected ${candidateSha}, resolved ${exactCandidateSha}.`);
  }
  const exactChangedFiles = candidateDiffResolver({ repositoryRoot, baseRef, candidateSha: exactCandidateSha });
  const exactBaseSha = baseRef ? gitSha(repositoryRoot, baseRef) : null;
  if (policy.suspension?.active === true) {
    const selection = getCoveragePublicationRequirements({ changedFiles: exactChangedFiles, policy });
    console.log("COVERAGE_PUBLICATION_GATE: OBSERVE (enforcement suspended)");
    if (selection.sqlRequiresPostgresProof) console.log("COVERAGE_SQL_STATUS: DEFERRED_TO_POSTGRESQL_PROOF");
    return { status: "OBSERVE", selection, results: [] };
  }
  const diffStats = exactBaseSha ? diffStatsResolver({ repositoryRoot, baseRef: exactBaseSha, candidateSha }) : null;
  const existingDeficit = exactBaseSha ? priorDeficitResolver({ repositoryRoot, baseSha: exactBaseSha, candidateSha }) : false;
  const candidateFiles = getCandidateInstrumentableWebFiles({ repositoryRoot, baseRef, candidateSha, changedFiles: exactChangedFiles })
    .map((file) => `apps/web/${file}`);
  const selection = getCoveragePublicationRequirements({ changedFiles: exactChangedFiles, policy, diffStats, existingDeficit, forceFullWeb });
  if (selection.reason === "EXEMPT_SMALL_DIFF") {
    console.log(`COVERAGE_STATUS: EXEMPT_SMALL_DIFF`);
    console.log(`DIFF_ADDED_LINES: ${selection.exemption.diffAddedLines}`);
    console.log(`DIFF_DELETED_LINES: ${selection.exemption.diffDeletedLines}`);
    console.log(`DIFF_TOTAL_LINES: ${selection.exemption.diffTotalLines}`);
    console.log(`EXEMPTION_REASON: ${selection.exemption.reason}`);
    if (selection.sqlRequiresPostgresProof) console.log("COVERAGE_SQL_STATUS: DEFERRED_TO_POSTGRESQL_PROOF");
    return { status: "EXEMPT_SMALL_DIFF", selection, results: [] };
  }
  if (selection.requirements.length === 0) {
    const status = selection.files.length === 0 || selection.files.every(isDocumentationFile) ? "NOT_REQUIRED" : "OBSERVE";
    console.log(`COVERAGE_PUBLICATION_GATE: ${status}`);
    if (selection.sqlRequiresPostgresProof) console.log("COVERAGE_SQL_STATUS: DEFERRED_TO_POSTGRESQL_PROOF");
    return { status, selection, results: [] };
  }

  const results = [];
  for (const requirement of selection.requirements) {
    const proof = validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope: requirement.scope });
    if (requirement.scope === "web") {
      const expectedBaseSha = gitSha(repositoryRoot, baseRef);
      const expectedFiles = candidateFiles.map((file) => normalizePath(file).replace(/^apps\/web\//, "")).sort((left, right) => left.localeCompare(right, "en"));
      const attestedCandidateSha = proof.proof.candidateSha;
      const expectedScope = buildTargetedWebScope({
        repositoryRoot,
        reportRoot: proof.root,
        candidateSha: attestedCandidateSha,
        baseSha: expectedBaseSha,
        exactChangedFiles,
        summary: JSON.parse(fs.readFileSync(reportPath(proof.proof, proof.root, "apps/web/coverage/coverage-summary.json"), "utf8")),
      });
      const proofFiles = proof.proof.targetedScope.instrumentedFiles.map((entry) => entry.path.replace(/^apps\/web\//, ""));
      if (proof.proof.targetedScope.baseSha !== expectedBaseSha
        || JSON.stringify(proofFiles) !== JSON.stringify(expectedFiles)
        || proof.proof.targetedScope.fingerprint !== expectedScope.fingerprint) {
        throw new Error(`Targeted Web coverage proof does not match the exact candidate diff for ${candidateSha}.`);
      }
      const summary = reportPath(proof.proof, proof.root, "apps/web/coverage/coverage-summary.json");
      const lcov = reportPath(proof.proof, proof.root, "apps/web/coverage/lcov.info");
      const result = coverageCheck({
        scope: "web",
        repositoryRoot,
        paths: { ...getDefaultCoveragePaths(repositoryRoot, "web"), summary, lcov },
        currentCommit: candidateSha,
        baseRef,
        currentRef,
        candidateFiles,
        candidateFilesRequired: true,
        enforcementPolicy: policy,
        validateEvidence: ({ repositoryRoot: evidenceRepositoryRoot, expectedCandidateSha }) => validateCoverageEvidence({
          repositoryRoot: evidenceRepositoryRoot,
          expectedCandidateSha,
          reportRoot: proof.root,
          candidateRef: candidateSha,
          validateCandidateFingerprint: false,
        }),
        setProcessExitCode: false,
      });
      if (typeof onCoverageResult === "function") onCoverageResult({ scope: "web", result });
      const enforcementStatus = result.enforcementStatus ?? result.policyStatus;
      if (enforcementStatus !== "PASS") throw new Error(`Coverage ENFORCE failed for web/${candidateSha}: ${enforcementStatus ?? "NOT_MEASURED"}.`);
      results.push({ scope: "web", status: enforcementStatus });
    } else {
      if (requirement.scope === "mobile") {
        const summary = reportPath(proof.proof, proof.root, "apps/mobile/coverage/coverage-summary.json");
        const result = coverageCheck({
          scope: "mobile",
          repositoryRoot,
          paths: { ...getDefaultCoveragePaths(repositoryRoot, "mobile"), summary },
          currentCommit: candidateSha,
          enforcementPolicy: policy,
          validateScopeEvidence: ({ repositoryRoot: evidenceRepositoryRoot, expectedCandidateSha }) => validateCoverageEvidence({
            repositoryRoot: evidenceRepositoryRoot,
            scope: "mobile",
            expectedCandidateSha,
            reportRoot: proof.root,
            candidateRef: candidateSha,
            validateCandidateFingerprint: false,
          }),
          setProcessExitCode: false,
        });
        if (typeof onCoverageResult === "function") onCoverageResult({ scope: "mobile", result });
        if (result.enforcementStatus !== "PASS") throw new Error(`Coverage ENFORCE failed for mobile/${candidateSha}: ${result.enforcementStatus}.`);
        results.push({ scope: "mobile", status: result.enforcementStatus, proof: proof.proof });
      } else {
        throw new Error(`Coverage ENFORCE is not implemented for ${requirement.scope}; activation was rejected before publication.`);
      }
    }
  }
  console.log(`COVERAGE_PUBLICATION_GATE: PASS (${results.map((result) => result.scope).join(", ")})`);
  return { status: "PASS", selection, results };
}

export function runCoveragePublicationGate(options) {
  return timed("COVERAGE_GATE_TOTAL_SECONDS", () => runCoveragePublicationGateImpl(options));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const candidateRef = process.argv.find((argument) => argument.startsWith("--candidate-ref="))?.slice("--candidate-ref=".length) ?? "HEAD";
  const baseRef = process.argv.find((argument) => argument.startsWith("--base-ref="))?.slice("--base-ref=".length) ?? null;
  const candidateSha = gitSha(process.cwd(), candidateRef);
  try {
    if (process.argv.includes("--print-web-runtime-files")) {
      const files = getCandidateInstrumentableWebFiles({ repositoryRoot: process.cwd(), candidateSha, baseRef });
      console.log(JSON.stringify(files));
      process.exit(0);
    }
    if (process.argv.includes("--check-only")) {
      runCoveragePublicationGate({ repositoryRoot: process.cwd(), candidateSha, baseRef, currentRef: candidateSha });
      console.log(`COVERAGE_PROOF_REUSE: VALID candidate=${candidateSha}`);
      process.exit(0);
    }
    runCoveragePublicationGate({ repositoryRoot: process.cwd(), candidateSha, baseRef, currentRef: candidateSha });
  } catch (error) {
    const diagnostic = `COVERAGE_PUBLICATION_GATE_BLOCKED: ${error instanceof Error ? error.message : String(error)}`;
    if (process.argv.includes("--check-only")) {
      console.log(diagnostic);
      process.exitCode = 3;
    } else {
      console.error(diagnostic);
      process.exitCode = 1;
    }
  }
}
