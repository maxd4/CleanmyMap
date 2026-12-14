import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import * as safePathTools from "./safe-paths.mjs";
import * as gitTools from "./git-executable.mjs";
import * as artifactRetention from "../dev/artifact-retention.mjs";

const assertSafeDirectoryRoot = safePathTools.assertSafeDirectoryRoot ?? safePathTools.default?.assertSafeDirectoryRoot;
const readFileNoFollowSync = safePathTools.readFileNoFollowSync ?? safePathTools.default?.readFileNoFollowSync;
const removeDirectoryIfUnchangedSync = safePathTools.removeDirectoryIfUnchangedSync ?? safePathTools.default?.removeDirectoryIfUnchangedSync;
const resolveLexicalPathWithinRoot = safePathTools.resolveLexicalPathWithinRoot ?? safePathTools.default?.resolveLexicalPathWithinRoot;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;
const unlinkIfUnchangedSync = safePathTools.unlinkIfUnchangedSync ?? safePathTools.default?.unlinkIfUnchangedSync;
const gitExecutable = gitTools.gitExecutable ?? gitTools.default?.gitExecutable;
const resolveReferencedArtifacts = artifactRetention.resolveReferencedArtifacts
  ?? artifactRetention.default?.resolveReferencedArtifacts;

export const CANDIDATE_MARKER = ".cleanmymap-candidate.json";
export const ARTIFACT_STORAGE_LIMITS = Object.freeze({
  targetInactiveBytes: 2 * 1024 ** 3,
  blockInactiveBytes: 5 * 1024 ** 3,
  minimumFreeBytesBeforeHeavyRun: 15 * 1024 ** 3,
  maximumTemporaryRunBytes: 10 * 1024 ** 3,
  stopRunBelowFreeBytes: 3 * 1024 ** 3,
});
const MIB = 1024 ** 2;
export const ARTIFACT_FAMILY_POLICIES = Object.freeze({
  validation: { maximumRetainedBytes: 1024 * MIB, maximumActiveRunBytes: 10 * 1024 ** 3, retentionDays: 1, maximumRunsPerType: 1 },
  ci: { maximumRetainedBytes: 768 * MIB, retentionDays: 7, maximumRunsPerType: 2, typeRules: { diagnostics: { retentionDays: 30, maximumRuns: 10 }, "quality-evidence": { maximumRuns: 32 }, "security-evidence": { maximumRuns: 32 } } },
  playwright: { maximumRetainedBytes: 512 * MIB, retentionDays: 7, maximumRunsPerType: 2 },
  "quality-audits": { maximumRetainedBytes: 512 * MIB, retentionDays: null, maximumRunsPerType: 2, retainRecentShaCount: 3, retainLatestComplete: true },
  "coverage-publication": { maximumRetainedBytes: 768 * MIB, retentionDays: 30, maximumRunsPerType: 2, retainCurrentSha: true, retainRecentShaCount: 3 },
  "duplication-publication": { maximumRetainedBytes: 256 * MIB, retentionDays: 30, maximumRunsPerType: 2 },
  reports: { maximumRetainedBytes: 768 * MIB, retentionDays: 30, maximumRunsPerType: 3 },
  logs: { maximumRetainedBytes: 512 * MIB, retentionDays: 7, maximumRunsPerType: null, maximumFileBytes: 32 * MIB, maximumTypeBytes: 128 * MIB },
  backups: { maximumRetainedBytes: 1024 * MIB, retentionDays: null, protected: true },
  exports: { maximumRetainedBytes: 1024 * MIB, retentionDays: 30, maximumRunsPerType: 3 },
});
const ARTIFACT_RESERVATION_DIRECTORY = ".artifact-reservations";
const ARTIFACT_LIFECYCLE_LOCK_WAIT_TIMEOUT_MS = 120_000;
const ARTIFACT_LIFECYCLE_LOCK_POLL_INTERVAL_MS = 50;
const VALIDATION_ROOT = ["artifacts", "validation"];
const heldLifecycleLocks = new Set();
export const CANDIDATE_FAMILIES = Object.freeze({
  PREPUSH: "prepush-candidate",
  PLAYWRIGHT_NEXT: "playwright-next",
  SUPABASE_INSPECTION: "supabase-inspection",
});

export function getArtifactFreeBytes(root) {
  try {
    const stats = fs.statfsSync(root);
    const availableBlocks = Number(stats.bavail ?? stats.bfree);
    const blockSize = Number(stats.bsize ?? stats.frsize);
    if (!Number.isFinite(availableBlocks) || availableBlocks < 0 || !Number.isFinite(blockSize) || blockSize <= 0) {
      throw new Error("FILESYSTEM_SPACE_UNAVAILABLE");
    }
    return availableBlocks * blockSize;
  } catch (error) {
    const wrapped = new Error(`ARTIFACT_DISK_SPACE_UNKNOWN: ${error instanceof Error ? error.message : String(error)}`);
    wrapped.code = "ARTIFACT_DISK_SPACE_UNKNOWN";
    throw wrapped;
  }
}

function getProcessCreationTime(pid) {
  if (process.platform !== "win32") return null;
  try {
    const command = "$p=Get-CimInstance Win32_Process -Filter 'ProcessId = " + pid + "'; if($p){$p.CreationDate.ToUniversalTime().ToString('o')}";
    const output = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command],
      { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
    const time = Date.parse(output);
    return Number.isFinite(time) ? time : null;
  } catch { return null; }
}

export function candidateOwnerStatus(owner, {
  hostname = os.hostname(),
  createdAt = null,
  processCreationTime = getProcessCreationTime,
} = {}) {
  if (!owner || owner.hostname !== hostname || !Number.isInteger(owner.pid) || owner.pid <= 0
    || (owner.childPids !== undefined && (!Array.isArray(owner.childPids) || owner.childPids.some((pid) => !Number.isInteger(pid) || pid <= 0)))) {
    return { known: false, active: true };
  }
  const markerCreatedAt = Date.parse(createdAt ?? "");
  let absent = false;
  for (const [index, pid] of [owner.pid, ...(owner.childPids ?? [])].entries()) {
    try { process.kill(pid, 0); }
    catch (error) {
      if (error?.code === "ESRCH" || error?.code === "ENOENT") { absent = true; continue; }
      return { known: false, active: true };
    }
    if (index === 0 && Number.isFinite(markerCreatedAt)) {
      const startedAt = processCreationTime(pid);
      if (Number.isFinite(startedAt) && startedAt > markerCreatedAt + 1_000) { absent = true; continue; }
    }
    return { known: true, active: true };
  }
  return { known: true, active: false };
}

export function assertMinimumArtifactFreeBytes(root, minimumBytes = ARTIFACT_STORAGE_LIMITS.minimumFreeBytesBeforeHeavyRun) {
  if (!Number.isSafeInteger(minimumBytes) || minimumBytes < 0) throw new Error("ARTIFACT_MINIMUM_FREE_BYTES_INVALID");
  const freeBytes = getArtifactFreeBytes(root);
  if (freeBytes < minimumBytes) {
    const error = new Error(`ARTIFACT_DISK_BUDGET_EXCEEDED: free=${freeBytes} minimum=${minimumBytes}`);
    error.code = "ARTIFACT_DISK_BUDGET_EXCEEDED";
    error.freeBytes = freeBytes;
    error.minimumBytes = minimumBytes;
    throw error;
  }
  return freeBytes;
}

export function measureArtifactRunBytes(runRoot, { limitBytes = ARTIFACT_STORAGE_LIMITS.maximumTemporaryRunBytes, maxEntries = 1_000_000 } = {}) {
  let bytes = 0;
  let entries = 0;
  let error = null;
  let exceeded = false;
  const visit = (target) => {
    if (error || exceeded) return;
    if (++entries > maxEntries) { error = "ARTIFACT_RUN_ENTRY_LIMIT"; return; }
    let stat;
    try { stat = fs.lstatSync(target); } catch (cause) { error = `ARTIFACT_RUN_SCAN_ERROR:${cause.code ?? "UNKNOWN"}`; return; }
    if (stat.isSymbolicLink()) {
      bytes += stat.size;
      exceeded = bytes > limitBytes;
      return;
    }
    if (stat.isFile()) {
      bytes += stat.size;
      exceeded = bytes > limitBytes;
      return;
    }
    if (!stat.isDirectory()) { error = "ARTIFACT_RUN_SPECIAL_ENTRY"; return; }
    let children;
    try { children = fs.readdirSync(target, { withFileTypes: true }); }
    catch (cause) { error = `ARTIFACT_RUN_SCAN_ERROR:${cause.code ?? "UNKNOWN"}`; return; }
    for (const child of children) visit(path.join(target, child.name));
  };
  visit(runRoot);
  return { bytes, entries, exceeded, error };
}

export function measureArtifactRunRootsBytes(runRoots, options = {}) {
  if (!Array.isArray(runRoots) || runRoots.length === 0) throw new Error("ARTIFACT_RUN_ROOTS_REQUIRED");
  const resolved = [...new Set(runRoots.map((root) => path.resolve(root)))];
  const roots = resolved.filter((candidate) => !resolved.some((parent) => parent !== candidate
    && candidate.startsWith(`${parent}${path.sep}`)));
  const limitBytes = options.limitBytes ?? ARTIFACT_STORAGE_LIMITS.maximumTemporaryRunBytes;
  let bytes = 0;
  let entries = 0;
  for (const root of roots) {
    const remaining = Math.max(0, (options.maxEntries ?? 1_000_000) - entries);
    const result = measureArtifactRunBytes(root, { ...options, limitBytes: Math.max(0, limitBytes - bytes), maxEntries: remaining });
    bytes += result.bytes;
    entries += result.entries;
    if (result.error) return { bytes, entries, exceeded: result.exceeded, error: result.error };
    if (bytes > limitBytes) return { bytes, entries, exceeded: true, error: null };
  }
  return { bytes, entries, exceeded: false, error: null };
}

function measureFamilyRetainedBytes(familyRoot, { maxEntries = 250_000 } = {}) {
  if (!fs.existsSync(familyRoot)) return { bytes: 0, entries: 0, error: null };
  let bytes = 0;
  let entries = 0;
  const hardLinks = new Set();
  const visit = (target, isRoot = false) => {
    if (++entries > maxEntries) throw new Error("ARTIFACT_FAMILY_ENTRY_LIMIT");
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) { bytes += stat.size; return; }
    if (stat.isFile()) {
      const identity = stat.nlink > 1 ? `${stat.dev}:${stat.ino}` : null;
      if (!identity || !hardLinks.has(identity)) bytes += stat.size;
      if (identity) hardLinks.add(identity);
      return;
    }
    if (!stat.isDirectory()) throw new Error("ARTIFACT_FAMILY_SPECIAL_ENTRY");
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
      if (isRoot && entry.name === ARTIFACT_RESERVATION_DIRECTORY) continue;
      visit(path.join(target, entry.name));
    }
  };
  try { visit(familyRoot, true); return { bytes, entries, error: null }; }
  catch (error) { return { bytes, entries, error: error instanceof Error ? error.message : String(error) }; }
}

function reservationRecords(repositoryRoot, familyRoot, now = Date.now(), { pruneDead = false } = {}) {
  const directory = path.join(familyRoot, ARTIFACT_RESERVATION_DIRECTORY);
  if (!fs.existsSync(directory)) return { bytes: 0, records: [], error: null };
  assertSafeDirectoryRoot(directory, { label: "artifact reservation directory" });
  const records = [];
  for (const name of fs.readdirSync(directory)) {
    const file = path.join(directory, name);
    const { bytes } = readFileNoFollowSync(file, { maxBytes: 4096, label: "artifact reservation" });
    const value = JSON.parse(bytes.toString("utf8"));
    if (value?.version !== 1 || !Number.isSafeInteger(value.reservedBytes) || value.reservedBytes < 0
      || !Number.isInteger(value.pid) || value.pid <= 0 || typeof value.hostname !== "string"
      || typeof value.token !== "string" || value.family !== path.basename(familyRoot)
      || typeof value.type !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(value.type)
      || typeof value.runId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(value.runId)
      || typeof value.outputPath !== "string" || !Number.isFinite(Date.parse(value.createdAt))) {
      throw new Error(`ARTIFACT_RESERVATION_INVALID:${name}`);
    }
    const output = path.resolve(repositoryRoot, value.outputPath);
    const expectedRoot = path.join(familyRoot, value.type, value.runId);
    if (!isWithin(familyRoot, output) || !isWithin(expectedRoot, output)) {
      throw new Error(`ARTIFACT_RESERVATION_INVALID_PATH:${name}`);
    }
    if (value.hostname === os.hostname()) {
      try { process.kill(value.pid, 0); }
      catch (error) {
        if (error?.code === "ESRCH" || error?.code === "ENOENT") {
          if (pruneDead) { fs.unlinkSync(file); continue; }
        } else {
          throw new Error(`ARTIFACT_RESERVATION_OWNER_UNKNOWN:${name}`);
        }
      }
    }
    // Foreign-host reservations are retained indefinitely until their owner releases them.
    records.push({ ...value, path: file, ageMs: Math.max(0, now - Date.parse(value.createdAt)) });
  }
  return { bytes: records.reduce((sum, record) => sum + record.reservedBytes, 0), records, error: null };
}

export function getArtifactReservationSummary(repositoryRoot, family) {
  const policy = ARTIFACT_FAMILY_POLICIES[family];
  if (!policy) throw new Error(`ARTIFACT_FAMILY_NOT_ALLOWED:${family}`);
  const root = path.resolve(repositoryRoot);
  const summary = reservationRecords(root, path.join(root, "artifacts", family), Date.now(), { pruneDead: false });
  return { reservedBytes: summary.bytes, reservations: summary.records.length,
    reservationRecords: summary.records.map(({ type, runId, outputPath, reservedBytes, pid, hostname }) => ({ type, runId, outputPath, reservedBytes, pid, hostname })),
    byType: Object.fromEntries([...new Set(summary.records.map((record) => record.type))].map((type) => [type,
      summary.records.filter((record) => record.type === type).reduce((sum, record) => sum + record.reservedBytes, 0)])) };
}

/** Reserve family quota under the canonical lifecycle lock before creating output. */
export function reserveArtifactFamily({ repositoryRoot, family, type, runId, outputPath, maximumBytes }) {
  const root = path.resolve(repositoryRoot);
  const policy = ARTIFACT_FAMILY_POLICIES[family];
  if (!policy) throw new Error(`ARTIFACT_FAMILY_NOT_ALLOWED:${family}`);
  if (typeof type !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(type)
    || typeof runId !== "string" || !/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(runId)) throw new Error("ARTIFACT_OUTPUT_TYPE_OR_RUN_INVALID");
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes <= 0) throw new Error("ARTIFACT_RESERVATION_SIZE_INVALID");
  const maximumReservationBytes = policy.maximumActiveRunBytes ?? policy.maximumRetainedBytes;
  if (maximumBytes > maximumReservationBytes || (policy.maximumFileBytes && maximumBytes > policy.maximumFileBytes)) {
    throw new Error(`ARTIFACT_RESERVATION_EXCEEDS_POLICY:${family}:${maximumBytes}`);
  }
  const familyRoot = path.join(root, "artifacts", family);
  const absoluteOutput = path.resolve(root, outputPath);
  if (!isWithin(familyRoot, absoluteOutput) || absoluteOutput === familyRoot) throw new Error("ARTIFACT_OUTPUT_PATH_OUTSIDE_FAMILY");
  const expectedRunRoot = path.join(familyRoot, type, runId);
  if (!isWithin(expectedRunRoot, absoluteOutput)) throw new Error("ARTIFACT_OUTPUT_PATH_NOT_CANONICAL");
  resolvePathWithinRoot(root, path.relative(root, absoluteOutput), { label: "artifact output path" });
  const runByteLimit = policy.maximumActiveRunBytes ?? policy.maximumFileBytes ?? policy.maximumRetainedBytes;
  if (maximumBytes > runByteLimit) throw new Error(`ARTIFACT_RESERVATION_EXCEEDS_RUN_BUDGET:${family}:${maximumBytes}:${runByteLimit}`);
  const token = randomUUID();
  const reservationPath = path.join(familyRoot, ARTIFACT_RESERVATION_DIRECTORY, `${token}.json`);
  withArtifactLifecycleLock(root, () => {
    assertMinimumArtifactFreeBytes(root, ARTIFACT_STORAGE_LIMITS.stopRunBelowFreeBytes);
    // Recheck every existing path component while holding the shared lifecycle lock.
    resolvePathWithinRoot(root, path.relative(root, absoluteOutput), { label: "artifact output path" });
    fs.mkdirSync(familyRoot, { recursive: true });
    assertSafeDirectoryRoot(familyRoot, { label: `artifact family ${family}` });
    resolvePathWithinRoot(root, path.relative(root, absoluteOutput), { label: "artifact output path" });
    const measured = measureFamilyRetainedBytes(familyRoot);
    if (measured.error) throw new Error(`ARTIFACT_FAMILY_MEASUREMENT_FAILED:${family}:${measured.error}`);
    const active = reservationRecords(root, familyRoot, Date.now(), { pruneDead: true });
    const conflictingReservation = active.records.find((record) => record.type === type
      && (samePath(record.runId, runId) || samePath(path.resolve(root, record.outputPath), absoluteOutput)));
    if (conflictingReservation) {
      throw new Error(`ARTIFACT_OUTPUT_ALREADY_RESERVED:${family}:${type}:${runId}`);
    }
    const projectedBytes = measured.bytes + active.bytes + maximumBytes;
    if (projectedBytes > policy.maximumRetainedBytes) {
      if (family === "validation" && maximumBytes <= policy.maximumActiveRunBytes
        && measured.bytes <= policy.maximumRetainedBytes && active.bytes === 0) {
        // The 1 GiB limit is the inactive validation ceiling. A single active
        // temporary run has its own 10 GiB limit and is always monitored.
      } else {
      const error = new Error(`ARTIFACT_FAMILY_BUDGET_EXCEEDED:${family}:retained=${measured.bytes}:reserved=${active.bytes}:request=${maximumBytes}:limit=${policy.maximumRetainedBytes}`);
      error.code = "ARTIFACT_FAMILY_BUDGET_EXCEEDED";
      throw error;
      }
    }
    if (policy.maximumTypeBytes) {
      const typeUsage = measureFamilyRetainedBytes(path.join(familyRoot, type));
      const reservedForType = active.records.filter((record) => record.type === type).reduce((sum, record) => sum + record.reservedBytes, 0);
      if (typeUsage.error || typeUsage.bytes + reservedForType + maximumBytes > policy.maximumTypeBytes) {
        throw new Error(`ARTIFACT_TYPE_BUDGET_EXCEEDED:${family}:${type}:retained=${typeUsage.bytes}:reserved=${reservedForType}:request=${maximumBytes}:limit=${policy.maximumTypeBytes}`);
      }
    }
    const runsRoot = path.join(familyRoot, type);
    const diskRuns = fs.existsSync(runsRoot) ? fs.readdirSync(runsRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name) : [];
    const reservedRuns = active.records.filter((record) => record.type === type).map((record) => record.runId);
    const knownRuns = new Set([...diskRuns, ...reservedRuns]).size;
    const isExistingRun = fs.existsSync(path.join(runsRoot, runId));
    const runLimit = policy.typeRules?.[type]?.maximumRuns ?? policy.maximumRunsPerType;
    if (!isExistingRun && runLimit && knownRuns >= runLimit) {
      throw new Error(`ARTIFACT_FAMILY_RUN_LIMIT_REACHED:${family}:${type}:${knownRuns}`);
    }
    fs.mkdirSync(path.dirname(reservationPath), { recursive: true });
    fs.writeFileSync(reservationPath, `${JSON.stringify({ version: 1, token, family, type, runId, outputPath: path.relative(root, absoluteOutput), reservedBytes: maximumBytes, pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() })}\n`, { flag: "wx" });
  });
  let released = false;
  return {
    token,
    outputPath: absoluteOutput,
    check() {
      const measured = measureArtifactRunBytes(absoluteOutput, { limitBytes: maximumBytes });
      if (measured.error || measured.exceeded) throw new Error(`ARTIFACT_OUTPUT_RESERVATION_EXCEEDED:${family}:${measured.error ?? measured.bytes}`);
      return measured;
    },
    release() {
      if (released) return;
      withArtifactLifecycleLock(root, () => {
        const { bytes } = readFileNoFollowSync(reservationPath, { maxBytes: 4096, label: "artifact reservation release" });
        const record = JSON.parse(bytes.toString("utf8"));
        if (record.token !== token || record.pid !== process.pid || record.hostname !== os.hostname()) throw new Error("ARTIFACT_RESERVATION_RELEASE_REFUSED");
        fs.unlinkSync(reservationPath);
      });
      released = true;
    },
  };
}

export function startArtifactBudgetMonitor({
  root,
  runRoot = null,
  runRoots = null,
  intervalMs = 5_000,
  minimumFreeBytes = ARTIFACT_STORAGE_LIMITS.stopRunBelowFreeBytes,
  maximumRunBytes = ARTIFACT_STORAGE_LIMITS.maximumTemporaryRunBytes,
  stop,
  onLimit = () => {},
  getFreeBytes = getArtifactFreeBytes,
  measureRun = measureArtifactRunBytes,
} = {}) {
  if (typeof stop !== "function") throw new Error("ARTIFACT_BUDGET_STOP_CALLBACK_REQUIRED");
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 250 || intervalMs > 60_000) throw new Error("ARTIFACT_BUDGET_MONITOR_INTERVAL_INVALID");
  let stopped = false;
  let checking = false;
  const trip = (reason, details = {}) => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    try { onLimit({ reason, ...details }); } finally { stop({ reason, ...details }); }
  };
  const check = () => {
    if (checking || stopped) return;
    checking = true;
    try {
      const freeBytes = getFreeBytes(root);
      if (freeBytes < minimumFreeBytes) { trip("FREE_SPACE_FLOOR", { freeBytes, minimumFreeBytes }); return; }
      const monitoredRoots = runRoots ?? (runRoot ? [runRoot] : []);
      if (monitoredRoots.length) {
        const run = monitoredRoots.length === 1
          ? measureRun(monitoredRoots[0], { limitBytes: maximumRunBytes })
          : measureArtifactRunRootsBytes(monitoredRoots, { limitBytes: maximumRunBytes });
        if (run.error) { trip("RUN_SIZE_UNVERIFIABLE", { error: run.error }); return; }
        if (run.exceeded) { trip("RUN_SIZE_LIMIT", { runBytes: run.bytes, maximumRunBytes }); return; }
      }
    } catch (error) {
      trip("BUDGET_CHECK_FAILED", { error: error instanceof Error ? error.message : String(error) });
    } finally { checking = false; }
  };
  const timer = setInterval(check, intervalMs);
  timer.unref?.();
  return {
    check,
    stop() { stopped = true; clearInterval(timer); },
    get stopped() { return stopped; },
  };
}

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

function samePath(left, right) {
  const normalize = (value) => process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value);
  return normalize(left) === normalize(right);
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
    || (marker.ownedLinks !== undefined && (!Array.isArray(marker.ownedLinks)
      || marker.ownedLinks.length > 10_000
      || marker.ownedLinks.some((link) => !link || typeof link.path !== "string" || typeof link.target !== "string"
        || link.path.replaceAll("\\", "/").split("/").includes("..") || path.isAbsolute(link.path))))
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

function normalizedTarget(value) {
  const resolved = path.resolve(value).replace(/^\\\\\?\\/, "");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function recordOwnedLinkUnlocked(materializedRoot, marker, markerPath, linkedPath, targetPath) {
  if (!isWithin(materializedRoot, linkedPath)) throw new Error("Candidate link is outside its materialization.");
  assertSafeDirectoryRoot(path.dirname(linkedPath), { label: "candidate link parent" });
  const relativePath = path.relative(materializedRoot, linkedPath).replaceAll("\\", "/");
  const links = Array.isArray(marker.ownedLinks) ? marker.ownedLinks : [];
  const existing = links.find((item) => item.path === relativePath);
  const record = { path: relativePath, target: path.resolve(targetPath) };
  if (existing && normalizedTarget(existing.target) !== normalizedTarget(record.target)) throw new Error(`Candidate link provenance conflicts: ${relativePath}`);
  if (!existing) links.push(record);
  marker.ownedLinks = links;
  fs.writeFileSync(markerPath, `${JSON.stringify(marker, null, 2)}\n`, "utf8");
}

function verifyOwnedLink(linkedPath, targetPath) {
  const stat = fs.lstatSync(linkedPath);
  if (!stat.isSymbolicLink()) throw new Error(`Candidate link is not a link: ${linkedPath}`);
  const actualTarget = path.resolve(path.dirname(linkedPath), fs.readlinkSync(linkedPath));
  if (normalizedTarget(actualTarget) !== normalizedTarget(targetPath)) throw new Error(`Candidate link target changed: ${linkedPath}`);
}

function detachRecordedLinks(marker, materializedRoot) {
  const links = marker.ownedLinks;
  if (!Array.isArray(links)) return false;
  const seen = new Set();
  for (const link of [...links].reverse()) {
    if (!link || typeof link.path !== "string" || typeof link.target !== "string" || seen.has(link.path)) return false;
    seen.add(link.path);
    let absolute;
    try { absolute = resolveLexicalPathWithinRoot(materializedRoot, link.path, { label: "recorded candidate link" }); }
    catch { return false; }
    try { assertSafeDirectoryRoot(path.dirname(absolute), { label: "recorded candidate link parent" }); }
    catch { return false; }
    let stat;
    try { stat = fs.lstatSync(absolute); }
    catch (error) { if (error?.code === "ENOENT") continue; return false; }
    if (!stat.isSymbolicLink()) return false;
    const actualTarget = path.resolve(path.dirname(absolute), fs.readlinkSync(absolute));
    if (normalizedTarget(actualTarget) !== normalizedTarget(link.target)) return false;
    if (!unlinkIfUnchangedSync(absolute, stat, { label: "recorded candidate dependency link", allowSymlink: true })) return false;
  }
  return true;
}

function inspectAbandonedTree(materializedRoot) {
  const hash = createHash("sha256");
  const links = [];
  let files = 0;
  let errors = 0;
  const visit = (absolute, relative = "", depth = 0) => {
    if (depth > 64 || files > 1_000_000) { errors += 1; return; }
    let stat;
    try { stat = fs.lstatSync(absolute); } catch { errors += 1; return; }
    if (stat.isSymbolicLink()) {
      const target = path.resolve(path.dirname(absolute), fs.readlinkSync(absolute));
      links.push({ path: relative.replaceAll("\\", "/"), target });
      hash.update(`L\0${relative}\0${target}\n`);
      return;
    }
    if (stat.isFile()) { files += 1; hash.update(`F\0${relative}\0${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}\n`); return; }
    if (!stat.isDirectory()) { errors += 1; return; }
    hash.update(`D\0${relative}\0${stat.dev}:${stat.ino}\n`);
    let entries;
    try { entries = fs.readdirSync(absolute, { withFileTypes: true }); } catch { errors += 1; return; }
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) visit(path.join(absolute, entry.name), relative ? `${relative}/${entry.name}` : entry.name, depth + 1);
  };
  visit(materializedRoot);
  return { fingerprint: hash.digest("hex"), links, files, errors };
}

function abandonedTreeLinksMatchMarker(tree, marker) {
  if (tree.links.length === 0) return true;
  if (!Array.isArray(marker?.ownedLinks)) return false;
  const expected = tree.links.map((link) => `${link.path}\0${normalizedTarget(link.target)}`).sort();
  const recorded = marker.ownedLinks.map((link) => `${String(link?.path ?? "").replaceAll("\\", "/")}\0${normalizedTarget(String(link?.target ?? ""))}`).sort();
  return JSON.stringify(expected) === JSON.stringify(recorded);
}

function ownerIsAbsent(owner, createdAt = null) {
  if (!owner || owner.hostname !== os.hostname() || !Number.isInteger(owner.pid) || owner.pid <= 0) return false;
  if (owner.childPids !== undefined && (!Array.isArray(owner.childPids) || owner.childPids.some((pid) => !Number.isInteger(pid) || pid <= 0))) return false;
  const markerCreatedAt = Date.parse(createdAt ?? "");
  for (const [index, pid] of [owner.pid, ...(owner.childPids ?? [])].entries()) {
    try { process.kill(pid, 0); }
    catch (error) {
      if (error?.code !== "ESRCH" && error?.code !== "ENOENT") return false;
      continue;
    }
    if (index === 0 && Number.isFinite(markerCreatedAt)) {
      const startedAt = getProcessCreationTime(pid);
      if (Number.isFinite(startedAt) && startedAt > markerCreatedAt + 1_000) continue;
    }
    return false;
  }
  return true;
}

function cleanupAbandonedFamilyCandidates(repositoryRoot, family) {
  const familyRoot = getCandidateFamilyRoot(repositoryRoot, family);
  let keys;
  try { keys = fs.readdirSync(familyRoot, { withFileTypes: true }); } catch { return; }
  let references;
  try { references = resolveReferencedArtifacts(repositoryRoot); }
  catch { return; }
  if (references.ambiguous || typeof references.includes !== "function") return;
  for (const keyEntry of keys) {
    if (!keyEntry.isDirectory() || keyEntry.isSymbolicLink()) continue;
    const key = keyEntry.name;
    try { assertCandidateKey(family, key); } catch { continue; }
    const candidateRoot = path.join(familyRoot, key);
    let runs;
    try { assertSafeDirectoryRoot(candidateRoot, { label: "candidate key root" }); runs = fs.readdirSync(candidateRoot, { withFileTypes: true }); } catch { continue; }
    for (const run of runs) {
    if (!run.isDirectory() || run.isSymbolicLink() || !run.name.startsWith(".run-")) continue;
    const materializedRoot = path.join(candidateRoot, run.name);
    try { assertSafeDirectoryRoot(materializedRoot, { label: "abandoned candidate" }); } catch { continue; }
    let marker;
    try {
      const { bytes } = readFileNoFollowSync(path.join(materializedRoot, CANDIDATE_MARKER), { maxBytes: 16 * 1024, label: "candidate marker" });
      marker = JSON.parse(bytes.toString("utf8"));
    } catch { continue; }
    if (marker?.version !== 1 || marker.generated !== true || marker.cleanupRequired !== true
      || marker.family !== family || marker.key !== key || marker.owner?.hostname !== os.hostname()
      || (marker.owner.childPids !== undefined && (!Array.isArray(marker.owner.childPids) || marker.owner.childPids.some((pid) => !Number.isInteger(pid) || pid <= 0)))
      || path.resolve(marker.repositoryRoot ?? "") !== path.resolve(repositoryRoot)
      || path.resolve(marker.materializedRoot ?? "") !== path.resolve(materializedRoot)
      || !Number.isFinite(Date.parse(marker.createdAt)) || Date.now() - Date.parse(marker.createdAt) < 24 * 60 * 60 * 1000
      || !ownerIsAbsent(marker.owner, marker.createdAt)) continue;
    const relative = path.relative(repositoryRoot, materializedRoot).replaceAll("\\", "/");
    if (references.includes(relative)) continue;
    let tracked;
    try {
      const output = execFileSync(gitExecutable(), ["ls-files", "-z", "--", relative], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      tracked = output.length > 0;
    } catch { continue; }
    if (tracked) continue;
    const before = inspectAbandonedTree(materializedRoot);
    if (before.errors || !abandonedTreeLinksMatchMarker(before, marker)) continue;
    // Historical links require an existing exact path/target record. The
    // recursive removal still unlinks entries without following their targets.
    const after = inspectAbandonedTree(materializedRoot);
    if (after.errors || after.fingerprint !== before.fingerprint) continue;
    const stat = fs.lstatSync(materializedRoot);
    removeDirectoryIfUnchangedSync(materializedRoot, stat, { label: "abandoned candidate" });
    }
  }
}

function createCandidateMaterializationUnlocked({
  repositoryRoot,
  family = CANDIDATE_FAMILIES.PREPUSH,
  key,
  purpose,
  maxRunBytes = ARTIFACT_STORAGE_LIMITS.maximumTemporaryRunBytes,
}) {
  const normalizedRepositoryRoot = path.resolve(repositoryRoot);
  const normalizedKey = String(key ?? "");
  assertCandidateKey(family, normalizedKey);
  if (!Number.isSafeInteger(maxRunBytes) || maxRunBytes <= 0 || maxRunBytes > ARTIFACT_STORAGE_LIMITS.maximumTemporaryRunBytes) {
    throw new Error("ARTIFACT_RUN_SIZE_LIMIT_INVALID");
  }

  const familyRoot = getCandidateFamilyRoot(normalizedRepositoryRoot, family);
  fs.mkdirSync(familyRoot, { recursive: true });
  assertSafeDirectoryRoot(familyRoot, { label: "candidate family root" });
  const candidateRoot = path.join(familyRoot, normalizedKey);
  fs.mkdirSync(candidateRoot, { recursive: true });
  assertSafeDirectoryRoot(candidateRoot, { label: "candidate key root" });
  cleanupAbandonedFamilyCandidates(normalizedRepositoryRoot, family);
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
    ownedLinks: [],
    storageBudget: { maximumRunBytes: maxRunBytes, stopBelowFreeBytes: ARTIFACT_STORAGE_LIMITS.stopRunBelowFreeBytes },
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
    recordOwnedLink(linkedPath, targetPath) {
      return withArtifactLifecycleLock(normalizedRepositoryRoot, () => {
        assertSafeDirectoryRoot(materializedRoot, { label: "candidate materialization" });
        const persistedMarker = readMarker(markerPath, { repositoryRoot: normalizedRepositoryRoot, family, key: normalizedKey, materializedRoot, ownerPid: process.pid, hostname: os.hostname() });
        recordOwnedLinkUnlocked(materializedRoot, persistedMarker, markerPath, linkedPath, targetPath);
      });
    },
    verifyOwnedLink(linkedPath, targetPath) { verifyOwnedLink(linkedPath, targetPath); },
    registerOwnedLink(linkedPath, targetPath) {
      return withArtifactLifecycleLock(normalizedRepositoryRoot, () => {
        assertSafeDirectoryRoot(materializedRoot, { label: "candidate materialization" });
        const persistedMarker = readMarker(markerPath, { repositoryRoot: normalizedRepositoryRoot, family, key: normalizedKey, materializedRoot, ownerPid: process.pid, hostname: os.hostname() });
        recordOwnedLinkUnlocked(materializedRoot, persistedMarker, markerPath, linkedPath, targetPath);
        verifyOwnedLink(linkedPath, targetPath);
      });
    },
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

      const recordedLinks = new Set((persistedMarker.ownedLinks ?? []).map((link) => path.resolve(materializedRoot, ...link.path.split("/"))));
      for (const linkedPath of [...new Set([...linkedPaths, ...recordedLinks])].reverse()) {
        if (recordedLinks.has(path.resolve(linkedPath))) {
          if (!detachRecordedLinks({ ownedLinks: [persistedMarker.ownedLinks.find((link) => path.resolve(materializedRoot, ...link.path.split("/")) === path.resolve(linkedPath))] }, materializedRoot)) throw new Error(`Refusing to remove a changed recorded candidate link: ${linkedPath}`);
        } else removeOwnedLink(linkedPath, materializedRoot);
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
  const minimumFreeBytes = options.heavy === false
    ? 0
    : options.minimumFreeBytes ?? ARTIFACT_STORAGE_LIMITS.minimumFreeBytesBeforeHeavyRun;
  assertMinimumArtifactFreeBytes(options.repositoryRoot, minimumFreeBytes);
  return withArtifactLifecycleLock(options.repositoryRoot, () => {
    // Recheck under the lifecycle lock immediately before creating a new run.
    assertMinimumArtifactFreeBytes(options.repositoryRoot, minimumFreeBytes);
    return createCandidateMaterializationUnlocked(options);
  });
}

export function detachCandidateOwnedLinks(materializedRoot, marker) {
  assertSafeDirectoryRoot(materializedRoot, { label: "candidate link cleanup root" });
  return detachRecordedLinks(marker, materializedRoot);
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
