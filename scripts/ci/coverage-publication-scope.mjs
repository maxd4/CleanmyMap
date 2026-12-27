import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
  COVERAGE_SCOPE_FINGERPRINT,
  MOBILE_COVERAGE_SCOPE_FINGERPRINT,
  classifyCoverageFile,
  isInstrumentableCoveragePath,
} from "../checks/coverage-policy.mjs";
import { computeConfigurationFingerprint } from "../checks/coverage-evidence.mjs";
import { assertSafeGitRef, gitExecutable } from "./git-executable.mjs";
import { normalizeCoverageSummarySources, normalizeCoverageSourcePath } from "../checks/coverage-source-paths.mjs";
import { evaluateSmallDiffExemption, getCumulativeGitDiffStats, hasPriorCoverageDeficit } from "./incremental-web-coverage.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const HASH_PATTERN = /^[0-9a-f]{64}$/i;
const PROOF_SCHEMA_VERSION = 1;
const PUBLICATION_ROOT = path.join("artifacts", "coverage-publication");

function sha256(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

export function gitSha(repositoryRoot, ref) {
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

function timed(label, action) {
  const startedAt = performance.now();
  try { return action(); }
  finally { console.log(`${label}: ${((performance.now() - startedAt) / 1000).toFixed(3)}`); }
}

export function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

function normalizeFiles(files = []) {
  return [...new Set(files.map(normalizePath).filter(Boolean))].sort((a, b) => a.localeCompare(b, "en"));
}

export function isDocumentationFile(file) {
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
