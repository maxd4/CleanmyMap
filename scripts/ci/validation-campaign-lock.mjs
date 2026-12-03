import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { assertSafeDirectoryRoot, readFileNoFollowSync, unlinkIfUnchangedSync } from "./safe-paths.mjs";
import { withArtifactLifecycleLock } from "./candidate-lifecycle.mjs";

// Serialize resource-heavy campaigns, but let a competing invocation return
// control quickly so unrelated work can continue in another process.
export const HEAVY_VALIDATION_CAMPAIGN_LOCK_TIMEOUT_MS = 60 * 1_000;
export const HEAVY_VALIDATION_CAMPAIGN_POLL_INTERVAL_MS = 250;
const ORPHAN_MIN_AGE_MS = 1_000;
const MAX_NPM_SCRIPT_ALIAS_DEPTH = 12;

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
    ({ bytes, stat } = readFileNoFollowSync(lockPath, { maxBytes: 16 * 1024, label: "validation campaign lock" }));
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
    if (!unlinkIfUnchangedSync(lockPath, snapshot.stat, { label: "orphan validation campaign lock", expectedBytes: snapshot.bytes })) {
      return { retry: true };
    }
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
    if (!unlinkIfUnchangedSync(lockPath, current.stat, { label: "validation campaign lock", expectedBytes: current.bytes })) {
      throw new Error(`VALIDATION_CAMPAIGN_LOCK_RELEASE_REFUSED: ${lockPath}`);
    }
  });
}

function normalizedCommand(command, commandArguments) {
  return [command, ...commandArguments].join(" ").replaceAll("\\", "/");
}

function isHeavyCommandText(normalized) {
  const playwrightTest = /(?:^|[\s/])playwright(?:\.cmd)?\s+test(?:\s|$)/i.test(normalized);
  const playwrightListOnly = playwrightTest && /(?:^|\s)--list(?:\s|$)/i.test(normalized);
  if (playwrightTest && !playwrightListOnly) return true;

  return /(?:^|[\s/])vitest(?:\.mjs)?\s+(?:run|related)(?:\s|$)/i.test(normalized)
    || /scripts\/ci\/run-targeted-web-coverage\.mjs/i.test(normalized)
    || /scripts\/checks\/validation-policy\.mjs[^\n]*--run-vitest/i.test(normalized)
    || /\brun\s+(?:test|test:coverage)(?:\s|$)/i.test(normalized)
    || /\bexec\s+--\s+playwright\s+test(?:\s|$)/i.test(normalized)
    || /e2e\/run-github-actions-persistent\.mjs/i.test(normalized)
    || /scripts\/ci\/run_validation_mode\.mjs[^\n]*--mode\s+(?:FULL|DEPLOY)(?:\s|$)/i.test(normalized)
    || /scripts\/ci\/run_checks2\.ps1[^\n]*-IncludeE2E(?:\s|$)/i.test(normalized);
}

function npmRunScriptName(command, commandArguments) {
  if (!/(?:^|[\\/])npm(?:\.cmd|\.exe)?$/i.test(String(command).replaceAll("\\", "/"))) return null;
  const runIndex = commandArguments.findIndex((argument) => argument === "run" || argument === "run-script");
  if (runIndex < 0) return null;
  return commandArguments.slice(runIndex + 1).find((argument) => !String(argument).startsWith("-")) ?? null;
}

function isHeavyNpmScript(scriptName, repositoryRoot, seen = new Set(), depth = 0) {
  if (!scriptName || seen.has(scriptName) || depth >= MAX_NPM_SCRIPT_ALIAS_DEPTH) return false;
  seen.add(scriptName);
  let scripts;
  try {
    scripts = JSON.parse(fs.readFileSync(path.join(repositoryRoot, "package.json"), "utf8")).scripts;
  } catch {
    return false;
  }
  const script = scripts?.[scriptName];
  if (typeof script !== "string") return false;
  const normalized = script.replaceAll("\\", "/");
  if (isHeavyCommandText(normalized)) return true;

  const aliases = [...normalized.matchAll(/\bnpm(?:\.cmd)?\s+run\s+([^\s;&|]+)/gi)].map((match) => match[1]);
  return aliases.some((alias) => isHeavyNpmScript(alias, repositoryRoot, seen, depth + 1));
}

export function isHeavyValidationCommand(command, commandArguments = [], repositoryRoot = process.cwd()) {
  const normalized = normalizedCommand(command, commandArguments);
  const npmScript = npmRunScriptName(command, commandArguments);
  if (npmScript && isHeavyNpmScript(npmScript, path.resolve(repositoryRoot))) return true;
  return isHeavyCommandText(normalized);
}

export async function withHeavyValidationCampaign(repositoryRoot, {
  candidateSha = "unknown",
  campaign,
  waitTimeoutMs = HEAVY_VALIDATION_CAMPAIGN_LOCK_TIMEOUT_MS,
  pollIntervalMs = HEAVY_VALIDATION_CAMPAIGN_POLL_INTERVAL_MS,
  onWait,
} = {}, action) {
  if (typeof action !== "function") throw new Error("VALIDATION_CAMPAIGN_ACTION_REQUIRED");
  if (!Number.isSafeInteger(waitTimeoutMs) || waitTimeoutMs < 0 || waitTimeoutMs > 10 * 60 * 1_000) {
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
