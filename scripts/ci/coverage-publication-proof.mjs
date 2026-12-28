import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT, COVERAGE_SCOPE_FINGERPRINT, MOBILE_COVERAGE_SCOPE_FINGERPRINT } from "../checks/coverage-policy.mjs";
import { validateCoverageEvidence } from "../checks/coverage-evidence.mjs";
import { assertCoverageCandidateIdentity, getCoverageCandidateTreeSha, getCandidateSha, getWorktreeCandidateFiles } from "./validation-evidence.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { assertSafeDirectoryRoot, assertSafeExternalPath, resolvePathWithinRoot } from "./safe-paths.mjs";
import { buildTargetedWebScope, getCandidateDiffFiles, gitSha, normalizePath } from "./coverage-publication-scope.mjs";

const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const HASH_PATTERN = /^[0-9a-f]{64}$/i;
const PROOF_SCHEMA_VERSION = 1;
const PUBLICATION_ROOT = path.join("artifacts", "coverage-publication");
const snapshotIdentityCacheByRoot = new Map();
const reusableProofIndexByRoot = new Map();
const negativeReusableProofScanCache = new Map();

function timed(label, action) {
  const startedAt = performance.now();
  try { return action(); }
  finally { console.log(`${label}: ${((performance.now() - startedAt) / 1000).toFixed(3)}`); }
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
  const rootKey = path.resolve(repositoryRoot).toLocaleLowerCase("en-US");
  let identities = snapshotIdentityCacheByRoot.get(rootKey);
  if (!identities) {
    identities = new Map();
    snapshotIdentityCacheByRoot.set(rootKey, identities);
  }
  const uniqueShas = [...new Set(candidateShas)];
  const missingShas = uniqueShas.filter((sha) => !identities.has(sha.toLowerCase()));
  const chunkSize = 200;
  for (let offset = 0; offset < missingShas.length; offset += chunkSize) {
    const shas = missingShas.slice(offset, offset + chunkSize);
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
        identities.set(sha.toLowerCase(), Object.freeze({ baseSha: parents[0].toLowerCase(), treeSha: treeRows[index].toLowerCase() }));
      }
    });
  }
  return new Map(uniqueShas.flatMap((sha) => {
    const identity = identities.get(sha.toLowerCase());
    return identity ? [[sha.toLowerCase(), identity]] : [];
  }));
}

function reusableProofIndex(publicationRoot) {
  const root = path.resolve(publicationRoot);
  const rootStat = fs.statSync(root);
  const cached = reusableProofIndexByRoot.get(root);
  if (cached?.mtimeMs === rootStat.mtimeMs && cached?.ctimeMs === rootStat.ctimeMs) return { ...cached.index, cacheHit: true };
  const candidates = [];
  const fingerprintRows = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !SHA_PATTERN.test(entry.name)) continue;
    const candidatePath = path.join(root, entry.name, "web", "coverage-publication-proof.json");
    candidates.push({ path: candidatePath, root: path.dirname(candidatePath), sha: entry.name });
    try {
      const stat = fs.statSync(candidatePath);
      fingerprintRows.push(`${entry.name}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`);
    } catch (error) {
      if (error?.code === "ENOENT") fingerprintRows.push(`${entry.name}:MISSING`);
      else throw error;
    }
  }
  const fingerprint = createHash("sha256").update(fingerprintRows.sort().join("\n")).digest("hex");
  const index = { candidates, fingerprint };
  reusableProofIndexByRoot.set(root, { mtimeMs: rootStat.mtimeMs, ctimeMs: rootStat.ctimeMs, index });
  return { ...index, cacheHit: false };
}

function sharedNegativeScanEntry(key, fingerprint) {
  // This cache can only skip a reuse attempt. It never authorizes or validates
  // a proof, so stale or malformed cache data cannot turn into a coverage PASS.
  const local = negativeReusableProofScanCache.get(key);
  if (local?.fingerprint === fingerprint) return true;
  const configured = process.env.CMM_COVERAGE_REUSE_SCAN_CACHE;
  if (!configured || !path.isAbsolute(configured)) return false;
  const temporaryPrefix = `${path.resolve(os.tmpdir())}${path.sep}cleanmymap-coverage-reuse-`;
  const file = path.resolve(configured);
  if (!file.startsWith(temporaryPrefix)) return false;
  try {
    const cache = JSON.parse(fs.readFileSync(file, "utf8"));
    return cache?.schemaVersion === 1 && cache.entries?.[key]?.fingerprint === fingerprint
      && cache.entries[key].status === "NOT_FOUND";
  } catch {
    return false;
  }
}

function rememberNegativeScan(key, fingerprint) {
  negativeReusableProofScanCache.set(key, { fingerprint });
  const configured = process.env.CMM_COVERAGE_REUSE_SCAN_CACHE;
  if (!configured || !path.isAbsolute(configured)) return;
  const temporaryPrefix = `${path.resolve(os.tmpdir())}${path.sep}cleanmymap-coverage-reuse-`;
  const file = path.resolve(configured);
  if (!file.startsWith(temporaryPrefix)) return;
  let cache = { schemaVersion: 1, entries: {} };
  try {
    const previous = JSON.parse(fs.readFileSync(file, "utf8"));
    if (previous?.schemaVersion === 1 && previous.entries && typeof previous.entries === "object") cache = previous;
  } catch { /* Start a fresh per-run hint cache after missing or malformed state. */ }
  cache.entries[key] = { fingerprint, status: "NOT_FOUND" };
  const temporaryFile = `${file}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    fs.writeFileSync(temporaryFile, JSON.stringify(cache), { flag: "wx" });
    fs.renameSync(temporaryFile, file);
  } catch {
    try { fs.rmSync(temporaryFile, { force: true }); } catch { /* Ignore an unavailable optimization cache. */ }
  }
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

export function findReusableWebCoverageProof(repositoryRoot, candidateSha, publicationRoot = null, { reuseScan = process.env.CMM_COVERAGE_REUSE_SCAN !== "false" } = {}) {
  const scanStartedAt = performance.now();
  if (!reuseScan) {
    console.log("COVERAGE_REUSABLE_PROOF_SCAN_SECONDS: 0.000 status=SKIPPED reason=NO_REUSE_SCAN");
    return null;
  }
  const configured = publicationRoot ?? process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  const root = configured
    ? assertSafeExternalPath(configured, { label: "coverage publication root" })
    : path.join(repositoryRoot, PUBLICATION_ROOT);
  if (!SHA_PATTERN.test(String(candidateSha ?? ""))) {
    console.log("COVERAGE_REUSABLE_PROOF_SCAN_SECONDS: 0.000 status=SKIPPED reason=INVALID_CANDIDATE_SHA");
    return null;
  }
  const targetIdentity = commitSnapshotIdentities(repositoryRoot, [candidateSha]).get(candidateSha.toLowerCase());
  if (!targetIdentity) {
    console.log("COVERAGE_REUSABLE_PROOF_SNAPSHOT_INDEX_SECONDS: 0.000 candidates=0 cache=MISS");
    console.log("COVERAGE_REUSABLE_PROOF_SCAN_SECONDS: 0.000 status=SKIPPED reason=UNRESOLVED_CANDIDATE_SHA");
    return null;
  }
  if (!fs.existsSync(root)) return null;
  const { candidates: indexedCandidates, fingerprint, cacheHit } = reusableProofIndex(root);
  const candidateDirectories = indexedCandidates.filter((candidate) => candidate.sha !== candidateSha);
  const negativeKey = createHash("sha256").update([
    path.resolve(repositoryRoot), path.resolve(root), targetIdentity.baseSha, targetIdentity.treeSha,
  ].join("\0")).digest("hex");
  const snapshotStartedAt = performance.now();
  const rootKey = path.resolve(repositoryRoot).toLocaleLowerCase("en-US");
  const cache = snapshotIdentityCacheByRoot.get(rootKey);
  const allCached = Boolean(cache) && candidateDirectories.map((candidate) => candidate.sha)
    .every((sha) => cache.has(sha.toLowerCase()));
  const identities = commitSnapshotIdentities(repositoryRoot, candidateDirectories.map((candidate) => candidate.sha));
  console.log(`COVERAGE_REUSABLE_PROOF_SNAPSHOT_INDEX_SECONDS: ${((performance.now() - snapshotStartedAt) / 1000).toFixed(3)} candidates=${candidateDirectories.length} cache=${cacheHit ? "RUN_INDEX_HIT" : allCached ? "HIT" : "MISS"}`);
  const matchingSnapshotCandidates = candidateDirectories.filter((candidate) => {
    const identity = identities.get(candidate.sha.toLowerCase());
    return identity?.baseSha === targetIdentity.baseSha && identity?.treeSha === targetIdentity.treeSha;
  });
  if (matchingSnapshotCandidates.length === 0 && sharedNegativeScanEntry(negativeKey, fingerprint)) {
    console.log("COVERAGE_REUSABLE_PROOF_SCAN_SECONDS: 0.000 status=NOT_FOUND cache=RUN_NEGATIVE_HIT");
    return null;
  }
  const reusable = matchingSnapshotCandidates.find((candidate) => {
    const sourceIdentity = identities.get(candidate.sha.toLowerCase());
    if (!(sourceIdentity
      && sourceIdentity.baseSha === targetIdentity.baseSha
      && sourceIdentity.treeSha === targetIdentity.treeSha)) return false;
    try {
      const proof = JSON.parse(fs.readFileSync(candidate.path, "utf8"));
      if (proof.scope === "web" && proof.candidateSha === candidate.sha) {
        candidate.proof = proof;
        return true;
      }
    } catch {
      // An unrelated or malformed proof is not reusable. Continue looking for
      // a complete proof bound to the exact same parent and Git tree.
    }
    return false;
  });
  console.log(`COVERAGE_REUSABLE_PROOF_SCAN_SECONDS: ${((performance.now() - scanStartedAt) / 1000).toFixed(3)} status=${reusable ? "FOUND" : "NOT_FOUND"}`);
  if (!reusable && matchingSnapshotCandidates.length === 0) rememberNegativeScan(negativeKey, fingerprint);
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

export function reportPath(proof, root, source) {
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
