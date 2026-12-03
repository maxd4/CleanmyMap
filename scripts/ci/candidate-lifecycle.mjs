import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { assertSafeDirectoryRoot, readFileNoFollowSync, removeDirectoryIfUnchangedSync, resolvePathWithinRoot, unlinkIfUnchangedSync } from "./safe-paths.mjs";

export const CANDIDATE_MARKER = ".cleanmymap-candidate.json";
export const ARTIFACT_LIFECYCLE_LOCK_WAIT_TIMEOUT_MS = 120_000;
export const ARTIFACT_LIFECYCLE_LOCK_POLL_INTERVAL_MS = 50;
const VALIDATION_ROOT = ["artifacts", "validation"];
const heldLifecycleLocks = new Set();
export const CANDIDATE_FAMILIES = Object.freeze({
  PREPUSH: "prepush-candidate",
  PLAYWRIGHT_NEXT: "playwright-next",
  SUPABASE_INSPECTION: "supabase-inspection",
});

function assertCandidateKey(family, key) {
  if (family === CANDIDATE_FAMILIES.PREPUSH) {
    if (!/^[0-9a-f]{40}$/i.test(key)) {
      throw new Error("prepush-candidate key must be a 40-character commit SHA.");
    }
    return;
  }

  if (family === CANDIDATE_FAMILIES.PLAYWRIGHT_NEXT) {
    if (!/^[a-f0-9-]{36}$/i.test(key)) {
      throw new Error("playwright-next key must be a UUID run ID.");
    }
    return;
  }

  if (family === CANDIDATE_FAMILIES.SUPABASE_INSPECTION) {
    if (!/^[a-f0-9-]{36}$/i.test(key)) throw new Error("supabase-inspection key must be a UUID run ID.");
    return;
  }

  throw new Error(`Unsupported candidate family: ${family}`);
}

function getCandidateFamilyRoot(repositoryRoot, family) {
  if (!Object.values(CANDIDATE_FAMILIES).includes(family)) {
    throw new Error(`Unsupported candidate family: ${family}`);
  }
  return resolvePathWithinRoot(repositoryRoot, [...VALIDATION_ROOT, family].join("/"), { label: "candidate family path" });
}

function pause(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function readLifecycleLock(lockPath) {
  let stat;
  let bytes;
  let owner;
  try {
    ({ stat, bytes } = readFileNoFollowSync(lockPath, { maxBytes: 16 * 1024, label: "artifact lifecycle lock" }));
    owner = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    if (error instanceof SyntaxError && stat && Date.now() - stat.mtimeMs < 1_000) return { initializing: true, stat, bytes: null };
    if (String(error?.message ?? "").startsWith("ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS:")) throw error;
    throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: ${lockPath}`);
  }
  if (owner?.schemaVersion !== 1 || typeof owner.token !== "string" || owner.token.length < 16
    || !Number.isInteger(owner.pid) || owner.pid <= 0 || owner.hostname !== os.hostname()
    || !Number.isFinite(Date.parse(owner.createdAt))) {
    if (Date.now() - stat.mtimeMs < 1_000) return { initializing: true, stat, bytes };
    throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: ${lockPath}`);
  }
  return { stat, bytes, owner };
}

function isSameLifecycleLock(lockPath, snapshot) {
  const current = readLifecycleLock(lockPath);
  return Boolean(current && !current.initializing
    && current.stat.dev === snapshot.stat.dev
    && current.stat.ino === snapshot.stat.ino
    && current.bytes.equals(snapshot.bytes));
}

function isProcessAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if (error?.code === "ESRCH" || error?.code === "ENOENT") return false;
    throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: could not verify owner process ${pid}.`);
  }
}

function acquireArtifactLifecycleLock(lockPath, owner, { deadline, pollIntervalMs }) {
  const recoveryPath = `${lockPath}.recovery`;
  while (true) {
    try {
      fs.writeFileSync(lockPath, `${JSON.stringify(owner)}\n`, { flag: "wx" });
      return;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
    }

    const snapshot = readLifecycleLock(lockPath);
    if (!snapshot) continue;
    if (snapshot.initializing) {
      if (Date.now() >= deadline) throw new Error(`ARTIFACT_LIFECYCLE_LOCK_TIMEOUT: ${lockPath} owner=initializing`);
      pause(Math.min(pollIntervalMs, Math.max(1, deadline - Date.now())));
      continue;
    }

    if (isProcessAlive(snapshot.owner.pid)) {
      if (Date.now() >= deadline) {
        throw new Error(`ARTIFACT_LIFECYCLE_LOCK_TIMEOUT: ${lockPath} ownerPid=${snapshot.owner.pid}`);
      }
      // Re-read and probe the owner on every poll; a lock replacement restarts
      // acquisition against the new identity instead of inheriting stale state.
      pause(Math.min(pollIntervalMs, Math.max(1, deadline - Date.now())));
      if (!isSameLifecycleLock(lockPath, snapshot)) continue;
      continue;
    }

    const orphanAgeMs = Date.now() - snapshot.stat.mtimeMs;
    if (orphanAgeMs < 1_000) {
      const remainingGraceMs = 1_000 - orphanAgeMs;
      if (Date.now() >= deadline || remainingGraceMs > deadline - Date.now()) {
        throw new Error(`ARTIFACT_LIFECYCLE_LOCK_TIMEOUT: ${lockPath} ownerPid=${snapshot.owner.pid} orphanGraceMs=${remainingGraceMs}`);
      }
      pause(Math.min(pollIntervalMs, remainingGraceMs));
      if (!isSameLifecycleLock(lockPath, snapshot)) continue;
      if (isProcessAlive(snapshot.owner.pid)) {
        throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: owner process ${snapshot.owner.pid} changed during orphan verification.`);
      }
      if (Date.now() - snapshot.stat.mtimeMs < 1_000) continue;
    }
    const recoveryToken = randomUUID();
    try {
      fs.writeFileSync(recoveryPath, `${recoveryToken}\n`, { flag: "wx" });
    } catch (error) {
      if (error?.code === "EEXIST") throw new Error(`ARTIFACT_LIFECYCLE_LOCK_RECOVERY_ACTIVE: ${lockPath}`);
      throw error;
    }
    try {
      if (!isSameLifecycleLock(lockPath, snapshot)) continue;
      if (isProcessAlive(snapshot.owner.pid)) {
        throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: owner process ${snapshot.owner.pid} changed during recovery.`);
      }
      if (Date.now() - snapshot.stat.mtimeMs < 1_000) {
        throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: ${lockPath}`);
      }
      unlinkIfUnchangedSync(lockPath, snapshot.stat, { label: "orphan artifact lifecycle lock", expectedBytes: snapshot.bytes });
    } finally {
      try {
        const { bytes, stat } = readFileNoFollowSync(recoveryPath, { maxBytes: 128, label: "artifact lock recovery marker" });
        if (bytes.toString("utf8") === `${recoveryToken}\n`) {
          unlinkIfUnchangedSync(recoveryPath, stat, { label: "artifact lock recovery marker", expectedBytes: bytes });
        }
      } catch (error) { if (error?.code !== "ENOENT") throw error; }
    }
  }
}

export function withArtifactLifecycleLock(repositoryRoot, action, {
  waitTimeoutMs = ARTIFACT_LIFECYCLE_LOCK_WAIT_TIMEOUT_MS,
  pollIntervalMs = ARTIFACT_LIFECYCLE_LOCK_POLL_INTERVAL_MS,
} = {}) {
  if (!Number.isSafeInteger(waitTimeoutMs) || waitTimeoutMs < 0 || waitTimeoutMs > 300_000) {
    throw new Error("ARTIFACT_LIFECYCLE_LOCK_TIMEOUT_INVALID");
  }
  if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 1 || pollIntervalMs > 10_000) {
    throw new Error("ARTIFACT_LIFECYCLE_LOCK_POLL_INTERVAL_INVALID");
  }
  const root = path.resolve(repositoryRoot);
  const artifactsRoot = path.join(root, "artifacts");
  fs.mkdirSync(artifactsRoot, { recursive: true });
  assertSafeDirectoryRoot(artifactsRoot, { label: "artifacts root" });
  const lockPath = path.join(artifactsRoot, ".lifecycle.lock");
  const lockIdentity = process.platform === "win32" ? lockPath.toLowerCase() : lockPath;
  if (heldLifecycleLocks.has(lockIdentity)) throw new Error(`ARTIFACT_LIFECYCLE_LOCK_ACTIVE: ${lockPath}`);
  const token = randomUUID();
  const owner = { schemaVersion: 1, token, pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() };
  acquireArtifactLifecycleLock(lockPath, owner, { deadline: Date.now() + waitTimeoutMs, pollIntervalMs });
  heldLifecycleLocks.add(lockIdentity);
  try { return action(); }
  finally {
    try {
      const { bytes, stat } = readFileNoFollowSync(lockPath, { label: "artifact lifecycle lock" });
      const current = JSON.parse(bytes.toString("utf8"));
      if (current.token === token) {
        if (!unlinkIfUnchangedSync(lockPath, stat, { label: "artifact lifecycle lock", expectedBytes: bytes })) {
          throw new Error(`ARTIFACT_LIFECYCLE_LOCK_RELEASE_REFUSED: ${lockPath}`);
        }
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    } finally {
      heldLifecycleLocks.delete(lockIdentity);
    }
  }
}

function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function readMarker(markerPath, expected) {
  const { bytes } = readFileNoFollowSync(markerPath, { maxBytes: 16 * 1024, label: "candidate marker" });
  const marker = JSON.parse(bytes.toString("utf8"));
  const repositoryRoot = path.resolve(expected.repositoryRoot);
  if (marker?.version !== 1 || marker.generated !== true || marker.cleanupRequired !== true
    || marker.family !== expected.family || marker.key !== expected.key
    || typeof marker.purpose !== "string" || !marker.purpose
    || !marker.owner || !Number.isInteger(marker.owner.pid) || marker.owner.pid <= 0
    || typeof marker.owner.hostname !== "string" || !marker.owner.hostname
    || marker.owner.pid !== expected.ownerPid || marker.owner.hostname !== expected.hostname
    || (marker.owner.childPids !== undefined && (!Array.isArray(marker.owner.childPids)
      || marker.owner.childPids.some((pid) => !Number.isInteger(pid) || pid <= 0)))
    || path.resolve(marker.repositoryRoot ?? "") !== repositoryRoot
    || path.resolve(marker.materializedRoot ?? "") !== path.resolve(expected.materializedRoot)
    || !Number.isFinite(Date.parse(marker.createdAt))) {
    throw new Error(`Invalid candidate marker: ${markerPath}`);
  }
  return marker;
}

function assertCandidateChildrenStopped(marker, markerPath) {
  for (const pid of marker.owner.childPids ?? []) {
    try { process.kill(pid, 0); throw new Error(`Candidate child process is still active (${pid}): ${markerPath}`); }
    catch (error) {
      if (error?.code === "ESRCH" || error?.code === "ENOENT") continue;
      throw error;
    }
  }
}

function removeOwnedLink(linkedPath, materializedRoot) {
  if (!isWithin(materializedRoot, linkedPath)) {
    return;
  }
  const relative = path.relative(materializedRoot, linkedPath);
  const parentPath = path.dirname(relative);
  if (parentPath !== ".") resolvePathWithinRoot(materializedRoot, parentPath, { label: "candidate dependency parent" });
  let stat;
  try {
    stat = fs.lstatSync(linkedPath);
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
  if (!stat.isSymbolicLink()) {
    throw new Error(`Refusing to remove a non-link candidate dependency: ${linkedPath}`);
  }
  if (!unlinkIfUnchangedSync(linkedPath, stat, { label: "candidate dependency link", allowSymlink: true })) {
    throw new Error(`Refusing to remove a changed candidate dependency: ${linkedPath}`);
  }
}

function createCandidateMaterializationUnlocked({
  repositoryRoot,
  family = CANDIDATE_FAMILIES.PREPUSH,
  key,
  purpose,
}) {
  const normalizedRepositoryRoot = path.resolve(repositoryRoot);
  const normalizedKey = String(key ?? "");
  assertCandidateKey(family, normalizedKey);

  const familyRoot = getCandidateFamilyRoot(normalizedRepositoryRoot, family);
  fs.mkdirSync(familyRoot, { recursive: true });
  assertSafeDirectoryRoot(familyRoot, { label: "candidate family root" });
  const candidateRoot = path.join(familyRoot, normalizedKey);
  fs.mkdirSync(candidateRoot, { recursive: true });
  assertSafeDirectoryRoot(candidateRoot, { label: "candidate key root" });
  const materializedRoot = fs.mkdtempSync(path.join(candidateRoot, ".run-"));
  assertSafeDirectoryRoot(materializedRoot, { label: "candidate materialization" });
  const markerPath = path.join(materializedRoot, CANDIDATE_MARKER);
  const marker = {
    version: 1,
    generated: true,
    cleanupRequired: true,
    family,
    key: normalizedKey,
    purpose: purpose ?? "candidate-validation",
    owner: { pid: process.pid, hostname: os.hostname(), childPids: [] },
    repositoryRoot: normalizedRepositoryRoot,
    materializedRoot,
    createdAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(markerPath, `${JSON.stringify(marker, null, 2)}\n`, "utf8");
  } catch (error) {
    try {
      const materializedStat = fs.lstatSync(materializedRoot);
      removeDirectoryIfUnchangedSync(materializedRoot, materializedStat, { label: "candidate materialization" });
    } catch { /* Preserve an ambiguous path rather than deleting an unverified replacement. */ }
    if (fs.existsSync(candidateRoot) && fs.readdirSync(candidateRoot).length === 0) {
      fs.rmdirSync(candidateRoot);
    }
    if (fs.existsSync(familyRoot) && fs.readdirSync(familyRoot).length === 0) {
      fs.rmdirSync(familyRoot);
    }
    throw error;
  }

  let cleaned = false;
  return {
    family,
    key: normalizedKey,
    familyRoot,
    candidateRoot,
    materializedRoot,
    markerPath,
    setChildProcess(pid, active = true) {
      if (!Number.isInteger(pid) || pid <= 0) throw new Error("Candidate child process ID must be a positive integer.");
      return withArtifactLifecycleLock(normalizedRepositoryRoot, () => {
        assertSafeDirectoryRoot(materializedRoot, { label: "candidate materialization" });
        const persistedMarker = readMarker(markerPath, { repositoryRoot: normalizedRepositoryRoot, family, key: normalizedKey, materializedRoot, ownerPid: process.pid, hostname: os.hostname() });
        const childPids = new Set(Array.isArray(persistedMarker.owner?.childPids) ? persistedMarker.owner.childPids : []);
        if (active) childPids.add(pid); else childPids.delete(pid);
        persistedMarker.owner = { ...(persistedMarker.owner ?? {}), childPids: [...childPids] };
        fs.writeFileSync(markerPath, `${JSON.stringify(persistedMarker, null, 2)}\n`, "utf8");
      });
    },
    cleanup(linkedPaths = []) {
      if (cleaned) return;
      return withArtifactLifecycleLock(normalizedRepositoryRoot, () => {
      assertSafeDirectoryRoot(materializedRoot, { label: "candidate materialization" });
      const persistedMarker = readMarker(markerPath, { repositoryRoot: normalizedRepositoryRoot, family, key: normalizedKey, materializedRoot, ownerPid: process.pid, hostname: os.hostname() });
      assertCandidateChildrenStopped(persistedMarker, markerPath);

      for (const linkedPath of [...linkedPaths].reverse()) {
        removeOwnedLink(linkedPath, materializedRoot);
      }
      const materializedStat = fs.lstatSync(materializedRoot);
      if (!removeDirectoryIfUnchangedSync(materializedRoot, materializedStat, { label: "candidate materialization" })) {
        throw new Error(`Candidate cleanup refused a changed target: ${materializedRoot}`);
      }
      cleaned = true;

      if (fs.existsSync(candidateRoot) && fs.readdirSync(candidateRoot).length === 0) {
        fs.rmdirSync(candidateRoot);
      }
      if (fs.existsSync(familyRoot) && fs.readdirSync(familyRoot).length === 0) {
        fs.rmdirSync(familyRoot);
      }
      const validationRoot = path.dirname(familyRoot);
      if (fs.existsSync(validationRoot) && fs.readdirSync(validationRoot).length === 0) {
        fs.rmdirSync(validationRoot);
      }
      });
    },
  };
}

export function createCandidateMaterialization(options) {
  return withArtifactLifecycleLock(options.repositoryRoot, () => createCandidateMaterializationUnlocked(options));
}

export function installCandidateSignalCleanup(materialization, exit = process.exit) {
  let handlingSignal = false;
  const handlers = new Map();
  for (const signal of ["SIGINT", "SIGTERM"]) {
    const handler = () => {
      if (handlingSignal) return;
      handlingSignal = true;
      try {
        materialization.cleanup(materialization.linkedPaths ?? []);
      } finally {
        exit(signal === "SIGINT" ? 130 : 143);
      }
    };
    handlers.set(signal, handler);
    process.once(signal, handler);
  }

  return () => {
    for (const [signal, handler] of handlers) {
      process.removeListener(signal, handler);
    }
  };
}

export function findCandidateResidues(repositoryRoot) {
  const normalizedRepositoryRoot = path.resolve(repositoryRoot);
  const validationRoot = path.join(normalizedRepositoryRoot, ...VALIDATION_ROOT);
  const repositoryParent = path.dirname(normalizedRepositoryRoot);
  const repositoryNamePattern = /^cleanmymap(?:$|[-_.\s])/i;
  const generated = [];
  const unknown = [];
  const adHoc = [];
  const externalCopies = [];

  // Inspect only immediate siblings. Never recurse into external directories.
  for (const entry of fs.readdirSync(repositoryParent, { withFileTypes: true })) {
    const entryPath = path.join(repositoryParent, entry.name);
    const resolvedEntryPath = path.resolve(entryPath);
    const isCanonicalEntry = process.platform === "win32"
      ? resolvedEntryPath.toLowerCase() === normalizedRepositoryRoot.toLowerCase()
      : resolvedEntryPath === normalizedRepositoryRoot;
    if (isCanonicalEntry || !repositoryNamePattern.test(entry.name)) continue;
    if (entry.isSymbolicLink()) {
      externalCopies.push(entryPath);
      continue;
    }
    if (!entry.isDirectory()) continue;

    const topLevelNames = new Set(fs.readdirSync(entryPath).map((name) => String(name)));
    const hasGitMetadata = topLevelNames.has(".git");
    const hasRepositoryShape = ["package.json", "apps", "scripts"].every((name) => topLevelNames.has(name));
    if (hasGitMetadata || hasRepositoryShape) externalCopies.push(entryPath);
  }

  if (!fs.existsSync(validationRoot)) {
    return { validationRoot, generated, unknown, adHoc, externalCopies };
  }
  assertSafeDirectoryRoot(validationRoot, { label: "validation root" });

  const knownFamilies = new Set(Object.values(CANDIDATE_FAMILIES));
  for (const entry of fs.readdirSync(validationRoot, { withFileTypes: true })) {
    const entryPath = path.join(validationRoot, entry.name);
    if (!knownFamilies.has(entry.name)) {
      if (/(candidate|sandbox|temp|publication)/i.test(entry.name)) {
        adHoc.push(entryPath);
      }
      continue;
    }
    if (!entry.isDirectory()) {
      unknown.push(entryPath);
      continue;
    }
    assertSafeDirectoryRoot(entryPath, { label: "candidate family root" });

    for (const keyEntry of fs.readdirSync(entryPath, { withFileTypes: true })) {
      const keyPath = path.join(entryPath, keyEntry.name);
      if (!keyEntry.isDirectory()) {
        unknown.push(keyPath);
        continue;
      }
      assertSafeDirectoryRoot(keyPath, { label: "candidate key root" });
      const runEntries = fs.readdirSync(keyPath, { withFileTypes: true });
      if (runEntries.length === 0) {
        unknown.push(keyPath);
        continue;
      }
      for (const runEntry of runEntries) {
        const runPath = path.join(keyPath, runEntry.name);
        if (!runEntry.isDirectory()) {
          unknown.push(runPath);
          continue;
        }
        assertSafeDirectoryRoot(runPath, { label: "candidate run root" });
        const markerPath = path.join(runPath, CANDIDATE_MARKER);
        if (fs.existsSync(markerPath)) {
          generated.push(runPath);
        } else {
          unknown.push(runPath);
        }
      }
    }
  }

  return { validationRoot, generated, unknown, adHoc, externalCopies };
}
