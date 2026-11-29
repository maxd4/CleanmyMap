import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { gitExecutable } from "./git-executable.mjs";

function lockPath(repositoryRoot) {
  const commonDir = execFileSync(gitExecutable(), ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  return path.join(commonDir, "cleanmymap-finalization.lock");
}

function readOwner(file) {
  try {
    const owner = JSON.parse(fs.readFileSync(file, "utf8"));
    if (owner.version !== 1 || !Number.isSafeInteger(owner.pid) || owner.pid < 1
      || typeof owner.token !== "string" || typeof owner.host !== "string") return null;
    return owner;
  } catch { return null; }
}

function processAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; }
}

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function acquirePublicationFinalizationLock({ repositoryRoot = process.cwd(), candidateSha = "unknown", ownerPid = process.pid, timeoutMs = 120_000 } = {}) {
  const file = lockPath(repositoryRoot);
  const token = randomUUID();
  const owner = { version: 1, pid: ownerPid, host: os.hostname(), token, candidateSha, startedAt: new Date().toISOString() };
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      const descriptor = fs.openSync(file, "wx");
      try { fs.writeFileSync(descriptor, `${JSON.stringify(owner, null, 2)}\n`, "utf8"); }
      finally { fs.closeSync(descriptor); }
      return { token, file, owner, release: () => releasePublicationFinalizationLock({ file, token }) };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
    }

    const existing = readOwner(file);
    if (!existing) throw new Error("FINALIZATION_LOCK_INVALID: lock exists but its owner cannot be verified.");
    const inheritedToken = process.env.CMM_FINALIZATION_LOCK_TOKEN;
    if (inheritedToken && existing.token === inheritedToken) {
      return { token: inheritedToken, file, owner: existing, nested: true, release: () => true };
    }
    if (existing.host !== os.hostname() || processAlive(existing.pid)) {
      if (Date.now() >= deadline) throw new Error(`FINALIZATION_LOCK_BUSY: pid=${existing.pid} candidate=${existing.candidateSha}.`);
      pause(100);
      continue;
    }

    const recovery = `${file}.${process.pid}-${randomUUID()}.stale`;
    try { fs.renameSync(file, recovery); }
    catch (renameError) { if (renameError?.code === "ENOENT") continue; throw renameError; }
    const claimed = readOwner(recovery);
    if (!claimed || claimed.token !== existing.token || claimed.pid !== existing.pid || claimed.host !== existing.host) {
      throw new Error("FINALIZATION_LOCK_RECOVERY_UNCERTAIN: moved lock identity changed; preserving it.");
    }
    if (claimed.host !== os.hostname() || processAlive(claimed.pid)) {
      try { fs.renameSync(recovery, file); } catch { /* preserve the recovery file for inspection */ }
      continue;
    }
    fs.unlinkSync(recovery);
  }
}

export function releasePublicationFinalizationLock({ file, token } = {}) {
  const current = readOwner(file);
  if (!current || current.token !== token) throw new Error("FINALIZATION_LOCK_RELEASE_REFUSED: owner token mismatch.");
  fs.unlinkSync(file);
  return true;
}

export function releasePublicationFinalizationLockForProcess({ repositoryRoot = process.cwd(), ownerPid } = {}) {
  const file = lockPath(repositoryRoot);
  const current = readOwner(file);
  if (!current) return false;
  if (current.pid !== ownerPid || current.host !== os.hostname()) {
    throw new Error("FINALIZATION_LOCK_RELEASE_REFUSED: process does not own the finalization lock.");
  }
  return releasePublicationFinalizationLock({ file, token: current.token });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const [command, ...args] = process.argv.slice(2);
  const ownerPid = Number(args.find((value) => value.startsWith("--owner-pid="))?.slice("--owner-pid=".length));
  try {
    if (command === "acquire") {
      const candidateSha = args.find((value) => value.startsWith("--candidate-sha="))?.slice("--candidate-sha=".length) ?? "unknown";
      const acquired = acquirePublicationFinalizationLock({ ownerPid, candidateSha });
      console.log(JSON.stringify({ acquired: true, nested: acquired.nested === true, token: acquired.token }));
    } else if (command === "release") {
      console.log(JSON.stringify({ released: releasePublicationFinalizationLockForProcess({ ownerPid }) }));
    } else {
      throw new Error("Usage: publication-finalization-lock.mjs <acquire|release> --owner-pid=<pid>");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
