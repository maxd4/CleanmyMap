import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import * as safePathTools from "./safe-paths.mjs";
import { CANDIDATE_FAMILIES } from "./artifact-storage-policy.mjs";

const assertSafeDirectoryRoot = safePathTools.assertSafeDirectoryRoot ?? safePathTools.default?.assertSafeDirectoryRoot;
const readFileNoFollowSync = safePathTools.readFileNoFollowSync ?? safePathTools.default?.readFileNoFollowSync;
const unlinkIfUnchangedSync = safePathTools.unlinkIfUnchangedSync ?? safePathTools.default?.unlinkIfUnchangedSync;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;
const ARTIFACT_LIFECYCLE_LOCK_WAIT_TIMEOUT_MS = 120_000;
const ARTIFACT_LIFECYCLE_LOCK_POLL_INTERVAL_MS = 50;
const VALIDATION_ROOT = ["artifacts", "validation"];
const heldLifecycleLocks = new Set();
export function assertCandidateKey(family, key) {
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

export function getCandidateFamilyRoot(repositoryRoot, family) {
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
    let failure;
    try {
      if (isSameLifecycleLock(lockPath, snapshot)) {
        if (isProcessAlive(snapshot.owner.pid)) {
          throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: owner process ${snapshot.owner.pid} changed during recovery.`);
        }
        if (Date.now() - snapshot.stat.mtimeMs < 1_000) {
          throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: ${lockPath}`);
        }
        unlinkIfUnchangedSync(lockPath, snapshot.stat, { label: "orphan artifact lifecycle lock", expectedBytes: snapshot.bytes });
      }
    } catch (error) { failure = { error }; }
    try {
      try {
        const { bytes, stat } = readFileNoFollowSync(recoveryPath, { maxBytes: 128, label: "artifact lock recovery marker" });
        if (bytes.toString("utf8") === `${recoveryToken}\n`) {
          unlinkIfUnchangedSync(recoveryPath, stat, { label: "artifact lock recovery marker", expectedBytes: bytes });
        }
      } catch (error) { if (error?.code !== "ENOENT") throw error; }
    } catch (error) {
      if (failure) throw new AggregateError([failure.error, error], "Lock recovery and cleanup failed");
      throw error;
    }
    if (failure) throw failure.error;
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
  let result;
  let failure;
  try { result = action(); } catch (error) { failure = { error }; }
  try {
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
    }
  } catch (error) {
    if (failure) throw new AggregateError([failure.error, error], "Locked action and release failed");
    throw error;
  } finally {
    heldLifecycleLocks.delete(lockIdentity);
  }
  if (failure) throw failure.error;
  return result;
}
