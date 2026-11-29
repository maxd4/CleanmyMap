import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";
import { createRepositoryView } from "./repository-view.mjs";

export const CANONICAL_CANDIDATE_SCHEMA_VERSION = 2;
const CANONICAL_NAME = "CANDIDATE.manifest.json";
const LEGACY_NAMES = new Set(["MANIFEST.json"]);
const HASH = /^[a-f0-9]{64}$/i;
const GIT_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
const PARSE_ERROR = Symbol("candidate manifest parse error");

function safeRelative(value) {
  return typeof value === "string" && value.length > 0 && !path.posix.isAbsolute(value)
    && !value.includes("\\") && !value.includes(":")
    && !value.split("/").some((part) => part === ".." || part === "" || part === ".");
}

function digest(value) { return crypto.createHash("sha256").update(value).digest("hex"); }
function sorted(values) { return [...values].sort((a, b) => Buffer.from(a).compare(Buffer.from(b))); }
function isHash(value) { return typeof value === "string" && HASH.test(value); }
function isGitSha(value) { return typeof value === "string" && GIT_SHA.test(value); }

function patchTargets(content) {
  const targets = new Set();
  for (const line of content.toString("utf8").split(/\r?\n/)) {
    const match = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (match) targets.add(match[2]);
  }
  return sorted(targets);
}

function hasSymlinkInPath(root, relative) {
  let current = root;
  for (const part of relative.split("/")) {
    current = path.join(current, part);
    try { if (fs.lstatSync(current).isSymbolicLink()) return true; }
    catch (error) { if (error?.code === "ENOENT") return false; throw error; }
  }
  return false;
}

function hasSymlinkInView(view, root, relative) {
  const parts = relative.split("/");
  for (let index = 1; index <= parts.length; index += 1) {
    const current = parts.slice(0, index).join("/");
    if (view.isSymlink?.(current) || (root && hasSymlinkInPath(root, current))) return true;
  }
  return false;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sourceMatches(view, relative, expected, filesystemRoot = null) {
  const symlink = hasSymlinkInView(view, filesystemRoot, relative);
  if (expected === null) return !view.exists(relative) && !symlink;
  return isHash(expected) && view.isFile(relative) && !symlink
    && digest(view.readBinary(relative)) === expected.toLowerCase();
}

function resolveViewSha(view, root) {
  if (isGitSha(view.ref)) return view.ref.toLowerCase();
  const reference = view.mode === "git" ? view.ref : "HEAD";
  if (!reference) return null;
  try {
    return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${reference}^{commit}`], {
      cwd: root, env: trustedCommandEnvironment(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim().toLowerCase();
  } catch {
    return null;
  }
}

function createCommitView(root, sha) {
  execFileSync(gitExecutable(), ["cat-file", "-e", `${sha}^{commit}`], {
    cwd: root, env: trustedCommandEnvironment(), stdio: "ignore",
  });
  return createRepositoryView({ root, ref: sha });
}

function readManifest(view, relative) {
  try { return JSON.parse(view.readText(relative)); }
  catch (error) { return { [PARSE_ERROR]: error.message }; }
}

function canonicalDiagnostics(view, relative, manifest, filesystemRoot, baseView) {
  const errors = [];
  const label = relative;
  if (isObject(manifest) && manifest[PARSE_ERROR]) return [`${label}: invalid JSON.`];
  if (!isObject(manifest)) return [`${label}: manifest must be a JSON object.`];
  if (manifest.schemaVersion !== CANONICAL_CANDIDATE_SCHEMA_VERSION) errors.push(`${label}: schemaVersion must be ${CANONICAL_CANDIDATE_SCHEMA_VERSION}.`);
  if (typeof manifest.candidateId !== "string" || !/^[a-z0-9][a-z0-9._-]*$/i.test(manifest.candidateId)) errors.push(`${label}: candidateId is required.`);
  if (!isGitSha(manifest.baseSha)) errors.push(`${label}: baseSha must be a full Git SHA.`);
  else if (!baseView) errors.push(`${label}: baseSha does not resolve to a commit in this repository.`);
  if (!Array.isArray(manifest.dependencies) || manifest.dependencies.some((id) => typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/i.test(id))) errors.push(`${label}: dependencies must be candidate IDs.`);
  if (!Array.isArray(manifest.artifacts) || manifest.artifacts.length === 0) errors.push(`${label}: artifacts must be non-empty.`);
  const candidateDirectory = path.posix.dirname(relative);
  const artifacts = Array.isArray(manifest.artifacts) ? manifest.artifacts : [];
  for (const [index, artifact] of artifacts.entries()) {
    const item = `${label}: artifacts[${index}]`;
    if (!isObject(artifact)) { errors.push(`${item}: artifact must be a JSON object.`); continue; }
    const validArtifactPath = safeRelative(artifact?.file);
    if (!validArtifactPath) errors.push(`${item}: artifact file must be a safe path.`);
    if (!Array.isArray(artifact.targetPaths) || artifact.targetPaths.length === 0 || artifact.targetPaths.some((target) => !safeRelative(target))) {
      errors.push(`${item}: targetPaths must map to safe repository-relative paths.`);
    }
    if (!validArtifactPath) continue;
    const artifactPath = path.posix.join(candidateDirectory, artifact.file);
    if (hasSymlinkInView(view, filesystemRoot, artifactPath)) { errors.push(`${item}: symlink in artifact path.`); continue; }
    if (!view.isFile(artifactPath)) { errors.push(`${item}: artifact is absent.`); continue; }
    const bytes = view.readBinary(artifactPath);
    if (!isHash(artifact.sha256) || digest(bytes) !== artifact.sha256.toLowerCase()) errors.push(`${item}: SHA-256 mismatch.`);
    if (!new Set(["file", "patch", "sql", "test"]).has(artifact.kind)) errors.push(`${item}: unsupported kind.`);
    if (Array.isArray(artifact.targetPaths) && artifact.targetPaths.length && artifact.targetPaths.every(safeRelative) && artifact.kind === "patch" && JSON.stringify(sorted(artifact.targetPaths)) !== JSON.stringify(patchTargets(bytes))) {
      errors.push(`${item}: targetPaths do not exactly match patch paths.`);
    }
    if (!artifact.sourceFingerprints || typeof artifact.sourceFingerprints !== "object" || Array.isArray(artifact.sourceFingerprints)) {
      errors.push(`${item}: sourceFingerprints are required.`);
    } else {
      for (const [source, sha] of Object.entries(artifact.sourceFingerprints)) {
        if (!safeRelative(source) || (sha !== null && !isHash(sha))) errors.push(`${item}: invalid source fingerprint.`);
        else if (baseView && !sourceMatches(baseView, source, sha)) errors.push(`${item}: source fingerprint does not match baseSha for ${source}.`);
      }
    }
    if (artifact.targetFingerprints !== undefined) {
      if (!isObject(artifact.targetFingerprints)) errors.push(`${item}: targetFingerprints must be a path-to-fingerprint object.`);
      else for (const [target, fingerprint] of Object.entries(artifact.targetFingerprints)) {
        if (!safeRelative(target) || (fingerprint !== null && !isHash(fingerprint))) errors.push(`${item}: invalid target fingerprint.`);
      }
    }
  }
  return errors;
}

export function validateCandidateManifestFile(repositoryRoot, manifestPath) {
  const root = path.resolve(repositoryRoot);
  const relative = path.relative(root, manifestPath).split(path.sep).join("/");
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")); }
  catch { return [`${relative}: invalid JSON.`]; }
  const view = createRepositoryView({ root });
  let baseView = null;
  if (isObject(manifest) && isGitSha(manifest.baseSha)) {
    try { baseView = createCommitView(root, manifest.baseSha); } catch { /* Reported as invalid baseSha below. */ }
  }
  return canonicalDiagnostics(view, relative, manifest, root, baseView);
}

export function inspectCandidateArtifactManifests(repositoryRoot, { view = null } = {}) {
  const root = path.resolve(repositoryRoot);
  const repositoryView = view ?? createRepositoryView({ root });
  const paths = repositoryView.listFiles("documentation/specs").filter((file) => {
    const name = path.posix.basename(file);
    return name === CANONICAL_NAME || LEGACY_NAMES.has(name);
  });
  const candidates = [];
  const blocking = [];
  const manifests = new Map(paths.map((file) => [file, readManifest(repositoryView, file)]));
  const baseViews = new Map();
  const baseViewFor = (baseSha) => {
    if (!isGitSha(baseSha)) return null;
    if (!baseViews.has(baseSha)) {
      try { baseViews.set(baseSha, createCommitView(root, baseSha)); }
      catch { baseViews.set(baseSha, null); }
    }
    return baseViews.get(baseSha);
  };
  const currentSha = resolveViewSha(repositoryView, root);
  for (const file of sorted(paths)) {
    const manifest = manifests.get(file);
    if (path.posix.basename(file) !== CANONICAL_NAME) {
      candidates.push({ file, status: "LEGACY_READ_ONLY", details: isObject(manifest) && manifest[PARSE_ERROR] ? "historical metadata retained" : "historical format retained" });
      continue;
    }
    const errors = canonicalDiagnostics(
      repositoryView, file, manifest, repositoryView.mode === "filesystem" ? root : null,
      isObject(manifest) ? baseViewFor(manifest.baseSha) : null,
    );
    if (errors.length) {
      blocking.push(...errors);
      candidates.push({ file, candidateId: isObject(manifest) ? manifest.candidateId ?? null : null, status: "INTEGRITY_INVALID", details: errors });
    } else {
      candidates.push({ file, candidateId: manifest.candidateId, status: "INTACT", details: [] });
    }
  }
  const ids = new Map();
  for (const candidate of candidates.filter((item) => item.candidateId)) {
    const existing = ids.get(candidate.candidateId);
    if (existing) {
      const finding = `${candidate.file}: duplicate candidateId ${candidate.candidateId}.`;
      blocking.push(finding);
      for (const duplicate of [existing, candidate]) {
        duplicate.status = "INTEGRITY_INVALID";
        duplicate.details.push(finding);
      }
    } else ids.set(candidate.candidateId, candidate);
  }
  for (const candidate of candidates.filter((item) => item.status !== "LEGACY_READ_ONLY")) {
    const manifest = manifests.get(candidate.file);
    if (candidate.status === "INTEGRITY_INVALID") continue;
    if (Array.isArray(manifest.dependencies)) for (const dependency of manifest.dependencies) {
      if (!ids.has(dependency)) {
        const finding = `${candidate.file}: undeclared dependency ${dependency}.`;
        blocking.push(finding);
        candidate.status = "INTEGRITY_INVALID";
        candidate.details.push(finding);
      }
    }
    if (candidate.status === "INTEGRITY_INVALID") continue;
    if (isObject(manifest)) {
      if (currentSha && manifest.baseSha?.toLowerCase() !== currentSha) {
        candidate.details.push(`Reference snapshot differs from baseSha ${manifest.baseSha}.`);
      }
      const changedSources = [];
      const allTargets = [];
      let allTargetsHaveFingerprints = true;
      let targetsMatchExpected = true;
      for (const artifact of Array.isArray(manifest.artifacts) ? manifest.artifacts : []) {
        if (!isObject(artifact)) continue;
        allTargets.push(...(artifact.targetPaths ?? []));
        for (const [source, expected] of Object.entries(artifact.sourceFingerprints ?? {})) {
          if (!sourceMatches(repositoryView, source, expected, repositoryView.mode === "filesystem" ? root : null)) changedSources.push(source);
        }
        const fingerprints = isObject(artifact.targetFingerprints) ? artifact.targetFingerprints : {};
        for (const target of artifact.targetPaths ?? []) {
          if (!Object.hasOwn(fingerprints, target)) {
            allTargetsHaveFingerprints = false;
            targetsMatchExpected = false;
            continue;
          }
          if (!sourceMatches(repositoryView, target, fingerprints[target], repositoryView.mode === "filesystem" ? root : null)) targetsMatchExpected = false;
        }
      }
      if (changedSources.length) {
        candidate.status = "SOURCE_MODIFIED";
        candidate.details.push(`Source files changed since fingerprinting: ${sorted([...new Set(changedSources)]).join(", ")}`);
      }
      const overlaps = candidates.filter((other) => other !== candidate && other.status !== "LEGACY_READ_ONLY" && other.status !== "INTEGRITY_INVALID").flatMap((other) => {
        const otherManifest = manifests.get(other.file);
        const otherTargets = isObject(otherManifest) && Array.isArray(otherManifest.artifacts)
          ? otherManifest.artifacts.filter(isObject).flatMap((artifact) => artifact.targetPaths ?? []) : [];
        return allTargets.filter((target) => otherTargets.includes(target)).map((target) => `${target} (${other.candidateId ?? other.file})`);
      });
      if (overlaps.length) {
        candidate.status = "POTENTIAL_COLLISION";
        candidate.details.push(`Informative target overlap: ${sorted([...new Set(overlaps)]).join(", ")}`);
      }
      if (targetsMatchExpected && allTargetsHaveFingerprints && allTargets.length) {
        candidate.status = "POTENTIALLY_CONSUMED";
        candidate.details.push("Current target fingerprints match the declared candidate result.");
      } else if (candidate.status === "INTACT" && currentSha && manifest.baseSha?.toLowerCase() !== currentSha) {
        candidate.status = "BASE_EVOLVED";
      } else if (candidate.status === "INTACT" && changedSources.length) {
        candidate.status = "SOURCE_MODIFIED";
      } else if (candidate.status === "INTACT" && overlaps.length) {
        candidate.status = "POTENTIAL_COLLISION";
      }
    }
  }
  return { candidates, findings: sorted([...new Set(blocking)]) };
}

export function validateCandidateArtifactManifests(repositoryRoot, options = {}) {
  return inspectCandidateArtifactManifests(repositoryRoot, options).findings;
}
