import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { assertSafeDirectoryRoot, resolvePathWithinRoot } from "./safe-paths.mjs";

export const CANDIDATE_MARKER = ".cleanmymap-candidate.json";
const VALIDATION_ROOT = ["artifacts", "validation"];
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

export function withArtifactLifecycleLock(repositoryRoot, action) {
  const root = path.resolve(repositoryRoot);
  const artifactsRoot = path.join(root, "artifacts");
  fs.mkdirSync(artifactsRoot, { recursive: true });
  assertSafeDirectoryRoot(artifactsRoot, { label: "artifacts root" });
  const lockPath = path.join(artifactsRoot, ".lifecycle.lock");
  const token = randomUUID();
  const owner = { schemaVersion: 1, token, pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() };
  try {
    fs.writeFileSync(lockPath, `${JSON.stringify(owner)}\n`, { flag: "wx" });
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const recoveryPath = `${lockPath}.recovery`;
    const recoveryToken = randomUUID();
    try { fs.writeFileSync(recoveryPath, `${recoveryToken}\n`, { flag: "wx" }); }
    catch (recoveryError) {
      if (recoveryError?.code === "EEXIST") throw new Error(`ARTIFACT_LIFECYCLE_LOCK_RECOVERY_ACTIVE: ${lockPath}`);
      throw recoveryError;
    }
    try {
      let existing;
      let originalStat;
      let originalBytes;
      try {
        originalStat = fs.lstatSync(lockPath);
        originalBytes = fs.readFileSync(lockPath);
        existing = JSON.parse(originalBytes.toString("utf8"));
      } catch { throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: ${lockPath}`); }
      if (existing?.schemaVersion !== 1 || existing.hostname !== os.hostname() || !Number.isInteger(existing.pid) || existing.pid <= 0 || typeof existing.token !== "string") {
        throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: ${lockPath}`);
      }
      try { process.kill(existing.pid, 0); throw new Error(`ARTIFACT_LIFECYCLE_LOCK_ACTIVE: ${lockPath}`); }
      catch (probeError) {
        if (probeError?.code !== "ESRCH" && probeError?.code !== "ENOENT") throw probeError;
      }
      if (Date.now() - originalStat.mtimeMs < 1_000) throw new Error(`ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS: ${lockPath}`);
      const currentStat = fs.lstatSync(lockPath);
      const currentBytes = fs.readFileSync(lockPath);
      if (currentStat.dev !== originalStat.dev || currentStat.ino !== originalStat.ino || !currentBytes.equals(originalBytes)) {
        throw new Error(`ARTIFACT_LIFECYCLE_LOCK_CHANGED_DURING_RECOVERY: ${lockPath}`);
      }
      fs.unlinkSync(lockPath);
    } finally {
      try {
        if (fs.readFileSync(recoveryPath, "utf8") === `${recoveryToken}\n`) fs.unlinkSync(recoveryPath);
      } catch (recoveryError) { if (recoveryError?.code !== "ENOENT") throw recoveryError; }
    }
    return withArtifactLifecycleLock(root, action);
  }
  try { return action(); }
  finally {
    try {
      const current = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      if (current.token === token) fs.unlinkSync(lockPath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
}

function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function readMarker(markerPath, expected) {
  const markerStat = fs.lstatSync(markerPath);
  if (!markerStat.isFile() || markerStat.isSymbolicLink() || markerStat.size > 16 * 1024) {
    throw new Error(`Invalid candidate marker: ${markerPath}`);
  }
  const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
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
  fs.unlinkSync(linkedPath);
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
    fs.rmSync(materializedRoot, { recursive: true, force: true });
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
      fs.rmSync(materializedRoot, { recursive: true, force: true });
      if (fs.existsSync(materializedRoot)) {
        throw new Error(`Candidate cleanup failed: ${materializedRoot}`);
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
  const generated = [];
  const unknown = [];
  const adHoc = [];

  if (!fs.existsSync(validationRoot)) {
    return { validationRoot, generated, unknown, adHoc };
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

  return { validationRoot, generated, unknown, adHoc };
}
