import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { assertSafeDirectoryRoot } from "./safe-paths.mjs";
import { withArtifactLifecycleLock } from "./candidate-lifecycle.mjs";

export const HEAVY_VALIDATION_CAMPAIGN_LOCK_TIMEOUT_MS = 3 * 60 * 60 * 1_000;
export const HEAVY_VALIDATION_CAMPAIGN_POLL_INTERVAL_MS = 250;
const ORPHAN_MIN_AGE_MS = 1_000;

function campaignLockPath(repositoryRoot) {
  const artifactsRoot = path.join(path.resolve(repositoryRoot), "artifacts");
  fs.mkdirSync(artifactsRoot, { recursive: true });
  assertSafeDirectoryRoot(artifactsRoot, { label: "artifacts root" });
  return path.join(artifactsRoot, ".validation-campaign.lock");
}

function readCampaignLock(lockPath) {
  let stat;
  let bytes;
  let owner;
  try {
    stat = fs.lstatSync(lockPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024) {
      throw new Error(`VALIDATION_CAMPAIGN_LOCK_AMBIGUOUS: ${lockPath}`);
    }
    bytes = fs.readFileSync(lockPath);
    owner = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    if (String(error?.message ?? "").startsWith("VALIDATION_CAMPAIGN_LOCK_AMBIGUOUS:")) throw error;
    throw new Error(`VALIDATION_CAMPAIGN_LOCK_AMBIGUOUS: ${lockPath}`);
  }
  if (owner?.schemaVersion !== 1 || typeof owner.token !== "string" || owner.token.length < 16
    || !Number.isInteger(owner.pid) || owner.pid <= 0 || owner.hostname !== os.hostname()
    || typeof owner.campaign !== "string" || !owner.campaign
    || !Number.isFinite(Date.parse(owner.startedAt))) {
    throw new Error(`VALIDATION_CAMPAIGN_LOCK_AMBIGUOUS: ${lockPath}`);
  }
  return { stat, bytes, owner };
}

function isSameLock(lockPath, snapshot) {
  const current = readCampaignLock(lockPath);
  return Boolean(current && current.stat.dev === snapshot.stat.dev
    && current.stat.ino === snapshot.stat.ino
    && current.bytes.equals(snapshot.bytes));
}

function ownerIsAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if (error?.code === "ESRCH" || error?.code === "ENOENT") return false;
    throw new Error(`VALIDATION_CAMPAIGN_LOCK_AMBIGUOUS: cannot verify owner process ${pid}.`);
  }
}

function inspectOrAcquire(repositoryRoot, lockPath, owner) {
  return withArtifactLifecycleLock(repositoryRoot, () => {
    try {
      fs.writeFileSync(lockPath, `${JSON.stringify(owner)}\n`, { flag: "wx" });
      return { acquired: true };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
    }

    const snapshot = readCampaignLock(lockPath);
    if (!snapshot) return { retry: true };
    if (ownerIsAlive(snapshot.owner.pid)) return { waitingFor: snapshot.owner };

    const orphanAgeMs = Date.now() - snapshot.stat.mtimeMs;
    if (orphanAgeMs < ORPHAN_MIN_AGE_MS) {
      return { waitingFor: snapshot.owner, orphanGraceMs: ORPHAN_MIN_AGE_MS - orphanAgeMs };
    }
    if (!isSameLock(lockPath, snapshot)) return { retry: true };
    if (ownerIsAlive(snapshot.owner.pid)) {
      throw new Error(`VALIDATION_CAMPAIGN_LOCK_AMBIGUOUS: owner process ${snapshot.owner.pid} changed during recovery.`);
    }
    if (Date.now() - snapshot.stat.mtimeMs < ORPHAN_MIN_AGE_MS) {
      return { waitingFor: snapshot.owner, orphanGraceMs: ORPHAN_MIN_AGE_MS - (Date.now() - snapshot.stat.mtimeMs) };
    }
    fs.unlinkSync(lockPath);
    return { retry: true, recoveredOrphan: true };
  });
}

function releaseCampaignLock(repositoryRoot, lockPath, token) {
  return withArtifactLifecycleLock(repositoryRoot, () => {
    const current = readCampaignLock(lockPath);
    if (!current || current.owner.token !== token || current.owner.pid !== process.pid
      || current.owner.hostname !== os.hostname()) {
      throw new Error(`VALIDATION_CAMPAIGN_LOCK_RELEASE_REFUSED: ${lockPath}`);
    }
    fs.unlinkSync(lockPath);
  });
}

export function isHeavyValidationCommand(command, commandArguments = []) {
  const normalized = [command, ...commandArguments].join(" ").replaceAll("\\", "/");
  return /(?:^|[\s/])playwright(?:\.cmd)?\s+test(?:\s|$)/i.test(normalized)
    || /(?:^|[\s/])vitest(?:\.mjs)?\s+(?:run|related)(?:\s|$)/i.test(normalized)
    || /scripts\/ci\/run-targeted-web-coverage\.mjs/i.test(normalized)
    || /scripts\/checks\/validation-policy\.mjs[^\n]*--run-vitest/i.test(normalized)
    || /\brun\s+(?:test|test:coverage)(?:\s|$)/i.test(normalized)
    || /\bexec\s+--\s+playwright\s+test(?:\s|$)/i.test(normalized);
}

export async function withHeavyValidationCampaign(repositoryRoot, {
  candidateSha = "unknown",
  campaign,
  waitTimeoutMs = HEAVY_VALIDATION_CAMPAIGN_LOCK_TIMEOUT_MS,
  pollIntervalMs = HEAVY_VALIDATION_CAMPAIGN_POLL_INTERVAL_MS,
  onWait,
} = {}, action) {
  if (typeof action !== "function") throw new Error("VALIDATION_CAMPAIGN_ACTION_REQUIRED");
  if (!Number.isSafeInteger(waitTimeoutMs) || waitTimeoutMs < 0 || waitTimeoutMs > 6 * 60 * 60 * 1_000) {
    throw new Error("VALIDATION_CAMPAIGN_LOCK_TIMEOUT_INVALID");
  }
  if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 1 || pollIntervalMs > 10_000) {
    throw new Error("VALIDATION_CAMPAIGN_LOCK_POLL_INTERVAL_INVALID");
  }
  const normalizedCampaign = String(campaign ?? "").trim();
  if (!normalizedCampaign) throw new Error("VALIDATION_CAMPAIGN_NAME_REQUIRED");

  const root = path.resolve(repositoryRoot);
  const lockPath = campaignLockPath(root);
  const token = randomUUID();
  const owner = {
    schemaVersion: 1,
    token,
    pid: process.pid,
    hostname: os.hostname(),
    candidateSha: String(candidateSha),
    campaign: normalizedCampaign,
    startedAt: new Date().toISOString(),
  };
  const deadline = Date.now() + waitTimeoutMs;
  const waitStartedAt = Date.now();
  let didWait = false;

  while (true) {
    const result = inspectOrAcquire(root, lockPath, owner);
    if (result.acquired) break;
    if (result.waitingFor) {
      if (!didWait) {
        didWait = true;
        onWait?.(result.waitingFor);
      }
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        throw new Error(`VALIDATION_CAMPAIGN_LOCK_TIMEOUT: ${lockPath} ownerPid=${result.waitingFor.pid} campaign=${result.waitingFor.campaign}`);
      }
      await delay(Math.min(pollIntervalMs, remainingMs, result.orphanGraceMs ?? pollIntervalMs));
      continue;
    }
  }

  try {
    return await action({ waitedMs: Date.now() - waitStartedAt, owner: { ...owner } });
  } finally {
    releaseCampaignLock(root, lockPath, token);
  }
}
