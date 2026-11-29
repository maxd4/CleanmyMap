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

function safeRelative(value) {
  return typeof value === "string" && value.length > 0 && !path.posix.isAbsolute(value)
    && !value.includes("\\") && !value.includes(":")
    && !value.split("/").some((part) => part === ".." || part === "" || part === ".");
}

function digest(value) { return crypto.createHash("sha256").update(value).digest("hex"); }
function sorted(values) { return [...values].sort((a, b) => Buffer.from(a).compare(Buffer.from(b))); }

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

function readManifest(view, relative) {
  try { return JSON.parse(view.readText(relative)); }
  catch (error) { return { __parseError: error.message }; }
}

function canonicalDiagnostics(view, relative, manifest, filesystemRoot, repositoryRoot) {
  const errors = [];
  const label = relative;
  if (manifest.__parseError) return [`${label}: invalid JSON.`];
  if (manifest.schemaVersion !== CANONICAL_CANDIDATE_SCHEMA_VERSION) errors.push(`${label}: schemaVersion must be ${CANONICAL_CANDIDATE_SCHEMA_VERSION}.`);
  if (typeof manifest.candidateId !== "string" || !/^[a-z0-9][a-z0-9._-]*$/i.test(manifest.candidateId)) errors.push(`${label}: candidateId is required.`);
  if (!GIT_SHA.test(manifest.baseSha ?? "")) errors.push(`${label}: baseSha must be a full Git SHA.`);
  else if (repositoryRoot && fs.existsSync(path.join(repositoryRoot, ".git"))) {
    try { execFileSync(gitExecutable(), ["cat-file", "-e", `${manifest.baseSha}^{commit}`], { cwd: repositoryRoot, env: trustedCommandEnvironment(), stdio: "ignore" }); }
    catch { errors.push(`${label}: baseSha does not resolve to a commit in this repository.`); }
  }
  if (!Array.isArray(manifest.dependencies) || manifest.dependencies.some((id) => typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/i.test(id))) errors.push(`${label}: dependencies must be candidate IDs.`);
  if (!Array.isArray(manifest.artifacts) || manifest.artifacts.length === 0) errors.push(`${label}: artifacts must be non-empty.`);
  const candidateDirectory = path.posix.dirname(relative);
  for (const [index, artifact] of (manifest.artifacts ?? []).entries()) {
    const item = `${label}: artifacts[${index}]`;
    const validArtifactPath = safeRelative(artifact?.file);
    if (!validArtifactPath) errors.push(`${item}: artifact file must be a safe path.`);
    if (!Array.isArray(artifact.targetPaths) || artifact.targetPaths.length === 0 || artifact.targetPaths.some((target) => !safeRelative(target))) {
      errors.push(`${item}: targetPaths must map to safe repository-relative paths.`);
    }
    if (!validArtifactPath) continue;
    const artifactPath = path.posix.join(candidateDirectory, artifact.file);
    if (filesystemRoot && hasSymlinkInPath(filesystemRoot, artifactPath)) { errors.push(`${item}: symlink in artifact path.`); continue; }
    if (!view.isFile(artifactPath)) { errors.push(`${item}: artifact is absent.`); continue; }
    const bytes = view.readBinary(artifactPath);
    if (!HASH.test(artifact.sha256 ?? "") || digest(bytes) !== artifact.sha256?.toLowerCase()) errors.push(`${item}: SHA-256 mismatch.`);
    if (!new Set(["file", "patch", "sql", "test"]).has(artifact.kind)) errors.push(`${item}: unsupported kind.`);
    if (Array.isArray(artifact.targetPaths) && artifact.targetPaths.length && artifact.targetPaths.every(safeRelative) && artifact.kind === "patch" && JSON.stringify(sorted(artifact.targetPaths)) !== JSON.stringify(patchTargets(bytes))) {
      errors.push(`${item}: targetPaths do not exactly match patch paths.`);
    }
    if (!artifact.sourceFingerprints || typeof artifact.sourceFingerprints !== "object" || Array.isArray(artifact.sourceFingerprints)) {
      errors.push(`${item}: sourceFingerprints are required.`);
    } else {
      for (const [source, sha] of Object.entries(artifact.sourceFingerprints)) {
        if (!safeRelative(source) || !HASH.test(sha)) errors.push(`${item}: invalid source fingerprint.`);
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
  return canonicalDiagnostics(createRepositoryView({ root }), relative, manifest, root, root);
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
  for (const file of sorted(paths)) {
    const manifest = readManifest(repositoryView, file);
    if (path.posix.basename(file) !== CANONICAL_NAME) {
      candidates.push({ file, status: "LEGACY_READ_ONLY", details: manifest.__parseError ? "historical metadata retained" : "historical format retained" });
      continue;
    }
    const errors = canonicalDiagnostics(repositoryView, file, manifest, repositoryView.mode === "filesystem" ? root : null, root);
    if (errors.length) {
      blocking.push(...errors);
      candidates.push({ file, candidateId: manifest.candidateId ?? null, status: "INTEGRITY_INVALID", details: errors });
    } else {
      candidates.push({ file, candidateId: manifest.candidateId, status: "INTACT", details: [] });
    }
  }
  const ids = new Map();
  for (const candidate of candidates.filter((item) => item.candidateId)) {
    if (ids.has(candidate.candidateId)) blocking.push(`${candidate.file}: duplicate candidateId ${candidate.candidateId}.`);
    ids.set(candidate.candidateId, candidate.file);
  }
  for (const candidate of candidates.filter((item) => item.status !== "LEGACY_READ_ONLY")) {
    const manifest = readManifest(repositoryView, candidate.file);
    if (Array.isArray(manifest.dependencies)) for (const dependency of manifest.dependencies) {
      if (!ids.has(dependency)) blocking.push(`${candidate.file}: undeclared dependency ${dependency}.`);
    }
    if (!manifest.__parseError) {
      let currentSha = GIT_SHA.test(repositoryView.ref ?? "") ? repositoryView.ref : null;
      if (!currentSha && repositoryView.mode === "git" && repositoryView.ref) {
        try { currentSha = execFileSync(gitExecutable(), ["rev-parse", "--verify", `${repositoryView.ref}^{commit}`], { cwd: root, env: trustedCommandEnvironment(), encoding: "utf8" }).trim(); }
        catch { currentSha = null; }
      }
      if (currentSha && manifest.baseSha?.toLowerCase() !== currentSha.toLowerCase()) {
        candidate.details.push(`Reference snapshot differs from baseSha ${manifest.baseSha}.`);
        if (candidate.status === "INTACT") candidate.status = "BASE_EVOLVED";
      }
      const changedSources = [];
      const allTargets = [];
      let targetsMatchExpected = true;
      for (const artifact of manifest.artifacts ?? []) {
        allTargets.push(...(artifact.targetPaths ?? []));
        for (const [source, expected] of Object.entries(artifact.sourceFingerprints ?? {})) {
          if (!repositoryView.isFile(source) || digest(repositoryView.readBinary(source)) !== expected.toLowerCase()) changedSources.push(source);
        }
        for (const [target, expected] of Object.entries(artifact.targetFingerprints ?? {})) {
          if (!repositoryView.isFile(target) || digest(repositoryView.readBinary(target)) !== expected.toLowerCase()) targetsMatchExpected = false;
        }
      }
      if (changedSources.length) {
        candidate.status = "SOURCE_MODIFIED";
        candidate.details.push(`Source files changed since fingerprinting: ${sorted([...new Set(changedSources)]).join(", ")}`);
      }
      const overlaps = candidates.filter((other) => other !== candidate && other.status !== "LEGACY_READ_ONLY").flatMap((other) => {
        const otherManifest = readManifest(repositoryView, other.file);
        const otherTargets = (otherManifest.artifacts ?? []).flatMap((artifact) => artifact.targetPaths ?? []);
        return allTargets.filter((target) => otherTargets.includes(target)).map((target) => `${target} (${other.candidateId ?? other.file})`);
      });
      if (overlaps.length) {
        candidate.status = "POTENTIAL_COLLISION";
        candidate.details.push(`Informative target overlap: ${sorted([...new Set(overlaps)]).join(", ")}`);
      }
      if (targetsMatchExpected && allTargets.length && Object.values(manifest.artifacts ?? {}).some((artifact) => Object.keys(artifact.targetFingerprints ?? {}).length)) {
        candidate.status = "POTENTIALLY_CONSUMED";
        candidate.details.push("Current target fingerprints match the declared candidate result.");
      }
    }
  }
  return { candidates, findings: sorted([...new Set(blocking)]) };
}

export function validateCandidateArtifactManifests(repositoryRoot, options = {}) {
  return inspectCandidateArtifactManifests(repositoryRoot, options).findings;
}
