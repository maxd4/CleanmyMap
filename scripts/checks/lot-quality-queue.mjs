import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { gitExecutable } from "../ci/git-executable.mjs";

const DEFAULT_TIMEOUT_MS = 1_200_000;
const MAX_TIMEOUT_MS = 3_600_000;
const LOCK_ENV_VAR = "CMM_LOT_QUALITY_LOCK_TOKEN";

function defaultLockPath(repositoryRoot) {
  const commonDir = execFileSync(
    gitExecutable(),
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
  return path.join(commonDir, "cleanmymap-lot-quality.lock");
}

function readOwner(file) {
  try {
    const owner = JSON.parse(fs.readFileSync(file, "utf8"));
    if (
      owner.version !== 1 ||
      !Number.isSafeInteger(owner.pid) || owner.pid < 1 ||
      typeof owner.token !== "string" || owner.token.length < 16 ||
      typeof owner.host !== "string" || owner.host.length === 0 ||
      !Number.isFinite(Date.parse(owner.startedAt))
    ) {
      return null;
    }
    return owner;
  } catch {
    return null;
  }
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function resolveTimeoutMs(explicit) {
  if (explicit !== undefined) return explicit;
  const raw = process.env.LOT_QUALITY_QUEUE_TIMEOUT_MS;
  if (!raw) return DEFAULT_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_TIMEOUT_MS) {
    throw new Error(`LOT_QUALITY_QUEUE_TIMEOUT_INVALID: expected 0..${MAX_TIMEOUT_MS} ms.`);
  }
  return parsed;
}

function tryCreateLockFile(file, owner) {
  const temporary = `${file}.${process.pid}-${owner.token}.tmp`;
  try {
    const descriptor = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(descriptor, `${JSON.stringify(owner, null, 2)}\n`, "utf8");
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.linkSync(temporary, file);
    fs.unlinkSync(temporary);
    return true;
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch { /* only this unique attempt's temp file */ }
    if (error?.code === "EEXIST") return false;
    throw error;
  }
}

function recoverStaleLock(file, existing) {
  const recovery = `${file}.${process.pid}-${randomUUID()}.stale`;
  try {
    fs.renameSync(file, recovery);
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
  const claimed = readOwner(recovery);
  if (
    !claimed ||
    claimed.token !== existing.token ||
    claimed.pid !== existing.pid ||
    claimed.host !== existing.host
  ) {
    try { fs.linkSync(recovery, file); fs.unlinkSync(recovery); } catch { /* preserve for inspection */ }
    return;
  }
  if (claimed.host !== os.hostname() || processAlive(claimed.pid)) {
    try { fs.renameSync(recovery, file); } catch { /* preserve for inspection */ }
    return;
  }
  fs.unlinkSync(recovery);
}

export function releaseLotQualityLock({ file, token } = {}) {
  if (typeof file !== "string" || typeof token !== "string") {
    throw new Error("LOT_QUALITY_QUEUE_RELEASE_REFUSED: lock identity is incomplete.");
  }
  const claimed = `${file}.${process.pid}-${randomUUID()}.release`;
  try {
    fs.renameSync(file, claimed);
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
  const current = readOwner(claimed);
  if (!current || current.token !== token) {
    try { fs.linkSync(claimed, file); fs.unlinkSync(claimed); } catch { /* preserve for inspection */ }
    throw new Error("LOT_QUALITY_QUEUE_RELEASE_REFUSED: owner token mismatch.");
  }
  fs.unlinkSync(claimed);
  return true;
}

function resolveExistingLock({ file, state, deadline, onWait, effectiveTimeout }) {
  const existing = readOwner(file);
  if (!existing) {
    if (Date.now() >= deadline) {
      throw new Error("LOT_QUALITY_QUEUE_INVALID: lock exists but its owner cannot be verified.");
    }
    pause(Math.min(state.waitMs, Math.max(1, deadline - Date.now())));
    return null;
  }

  const inheritedToken = process.env[LOCK_ENV_VAR];
  if (inheritedToken && existing.token === inheritedToken) {
    return { token: inheritedToken, file, owner: existing, nested: true, release: () => true };
  }

  if (existing.host !== os.hostname() || processAlive(existing.pid)) {
    const now = Date.now();
    if (now - state.lastReportAt >= 15_000 || state.lastReportAt === 0) {
      onWait?.({
        ownerPid: existing.pid,
        ownerFileCount: existing.fileCount ?? 0,
        waitedSeconds: Math.floor((now - state.startedWaitingAt) / 1000),
        timeoutMs: effectiveTimeout,
      });
      state.lastReportAt = now;
    }
    if (now >= deadline) {
      throw new Error(`LOT_QUALITY_QUEUE_BUSY: pid=${existing.pid} startedAt=${existing.startedAt}.`);
    }
    pause(Math.min(state.waitMs, Math.max(1, deadline - now)));
    state.waitMs = Math.min(1000, Math.ceil(state.waitMs * 1.5));
    return null;
  }

  recoverStaleLock(file, existing);
  return null;
}

export function acquireLotQualityLock({
  repositoryRoot = process.cwd(),
  lockFile = null,
  ownerPid = process.pid,
  fileCount = 0,
  timeoutMs = undefined,
  onWait = null,
} = {}) {
  if (!Number.isSafeInteger(ownerPid) || ownerPid < 1) {
    throw new Error("LOT_QUALITY_QUEUE_OWNER_INVALID: owner PID must be a positive integer.");
  }
  const effectiveTimeout = resolveTimeoutMs(timeoutMs);
  if (!Number.isSafeInteger(effectiveTimeout) || effectiveTimeout < 0 || effectiveTimeout > MAX_TIMEOUT_MS) {
    throw new Error(`LOT_QUALITY_QUEUE_TIMEOUT_INVALID: timeout must be between 0 and ${MAX_TIMEOUT_MS} ms.`);
  }
  const file = lockFile ?? defaultLockPath(repositoryRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const token = randomUUID();
  const owner = {
    version: 1,
    pid: ownerPid,
    host: os.hostname(),
    token,
    fileCount,
    startedAt: new Date().toISOString(),
  };
  const deadline = Date.now() + effectiveTimeout;
  const state = { startedWaitingAt: Date.now(), waitMs: 100, lastReportAt: 0 };

  while (true) {
    if (tryCreateLockFile(file, owner)) {
      return {
        token,
        file,
        owner,
        nested: false,
        release: () => releaseLotQualityLock({ file, token }),
      };
    }
    const nested = resolveExistingLock({ file, state, deadline, onWait, effectiveTimeout });
    if (nested) return nested;
  }
}

export async function withLotQualityLock(options, work) {
  const lock = acquireLotQualityLock(options);
  const previousToken = process.env[LOCK_ENV_VAR];
  if (!lock.nested) process.env[LOCK_ENV_VAR] = lock.token;
  let released = false;
  const safeRelease = () => {
    if (released) return;
    released = true;
    if (!lock.nested) {
      if (previousToken === undefined) delete process.env[LOCK_ENV_VAR];
      else process.env[LOCK_ENV_VAR] = previousToken;
    }
    try { lock.release(); } catch { /* best-effort cleanup on exit */ }
  };
  const onSignal = (signal) => {
    safeRelease();
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  if (!lock.nested) {
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
  }
  try {
    return await work(lock);
  } finally {
    if (!lock.nested) {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
    }
    safeRelease();
  }
}
