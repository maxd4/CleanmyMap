import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import * as safePathTools from "./safe-paths.mjs";
import * as gitTools from "./git-executable.mjs";
import {
  ARTIFACT_FAMILY_POLICIES,
  ARTIFACT_STORAGE_LIMITS,
  CANDIDATE_FAMILIES,
  CANDIDATE_MARKER,
} from "./artifact-storage-policy.mjs";
import { resolveReferencedArtifacts } from "./artifact-references.mjs";
import { withArtifactLifecycleLock } from "./candidate-artifact-lock.mjs";
import { isWithin, samePath } from "./candidate-artifact-path-utils.mjs";

const assertSafeDirectoryRoot = safePathTools.assertSafeDirectoryRoot ?? safePathTools.default?.assertSafeDirectoryRoot;
const readFileNoFollowSync = safePathTools.readFileNoFollowSync ?? safePathTools.default?.readFileNoFollowSync;
const removeDirectoryIfUnchangedSync = safePathTools.removeDirectoryIfUnchangedSync ?? safePathTools.default?.removeDirectoryIfUnchangedSync;
const resolveLexicalPathWithinRoot = safePathTools.resolveLexicalPathWithinRoot ?? safePathTools.default?.resolveLexicalPathWithinRoot;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;
const unlinkIfUnchangedSync = safePathTools.unlinkIfUnchangedSync ?? safePathTools.default?.unlinkIfUnchangedSync;
const gitExecutable = gitTools.gitExecutable ?? gitTools.default?.gitExecutable;

export {
  ARTIFACT_FAMILY_POLICIES,
  ARTIFACT_STORAGE_LIMITS,
  CANDIDATE_FAMILIES,
  CANDIDATE_MARKER,
};
const ARTIFACT_RESERVATION_DIRECTORY = ".artifact-reservations";
const ARTIFACT_LIFECYCLE_LOCK_WAIT_TIMEOUT_MS = 120_000;
const ARTIFACT_LIFECYCLE_LOCK_POLL_INTERVAL_MS = 50;
const VALIDATION_ROOT = ["artifacts", "validation"];
const heldLifecycleLocks = new Set();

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

export function getProcessCreationTime(pid) {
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
  for (const [index, pid] of [owner.pid, ...(owner.childPids ?? [])].entries()) {
    try { process.kill(pid, 0); }
    catch (error) {
      if (error?.code === "ESRCH" || error?.code === "ENOENT") continue;
      return { known: false, active: true };
    }
    if (index === 0 && Number.isFinite(markerCreatedAt)) {
      const startedAt = processCreationTime(pid);
      if (Number.isFinite(startedAt) && startedAt > markerCreatedAt + 1_000) continue;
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
export function reserveArtifactFamily({ repositoryRoot, family, type, runId, outputPath, accountingPath = outputPath, maximumBytes }) {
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
  const accountingRoot = path.resolve(root, accountingPath);
  if (!isWithin(path.join(familyRoot, type), accountingRoot)
    || (accountingRoot !== absoluteOutput && !isWithin(accountingRoot, absoluteOutput))) {
    throw new Error("ARTIFACT_ACCOUNTING_PATH_NOT_CANONICAL");
  }
  resolvePathWithinRoot(root, path.relative(root, accountingRoot), { label: "artifact accounting path" });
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
      const measured = measureArtifactRunBytes(accountingRoot, { limitBytes: maximumBytes });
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
