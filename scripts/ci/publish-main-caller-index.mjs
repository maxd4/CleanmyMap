import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readFileNoFollowSync } from "./safe-paths.mjs";
import { CALLER_INDEX_LOCK_TIMEOUT_MS, candidateFingerprint, createTemporaryIndex, gitTextAt, normalizePath, runGitAt, sortedUnique, waitSynchronously } from "./publish-main-shared.mjs";

function resolveCallerIndexPath(repositoryRoot, candidate) {
  const configuredIndex = candidate.callerIndexEnv.GIT_INDEX_FILE;
  return configuredIndex
    ? path.resolve(repositoryRoot, configuredIndex)
    : path.resolve(repositoryRoot, gitTextAt(repositoryRoot, ["rev-parse", "--git-path", "index"], { env: candidate.callerIndexEnv }));
}

function sha256(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function assertPlainFile(filePath, label) {
  const stat = fs.lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("DEPLOY_PUBLICATION_RECOVERY_FILE_UNSAFE: " + label);
  return stat;
}

function ensureDirectoryWithin(root, target) {
  const relative = path.relative(root, target);
  if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
    throw new Error("DEPLOY_PUBLICATION_RECOVERY_PATH_ESCAPE");
  }
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    try {
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("DEPLOY_PUBLICATION_RECOVERY_DIRECTORY_UNSAFE: " + current);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      try { fs.mkdirSync(current); }
      catch (mkdirError) { if (mkdirError?.code !== "EEXIST") throw mkdirError; }
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("DEPLOY_PUBLICATION_RECOVERY_DIRECTORY_UNSAFE: " + current);
    }
  }
  return target;
}

function writeImmutableFile(filePath, bytes) {
  const fd = fs.openSync(filePath, "wx", 0o600);
  try {
    const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(String(bytes), "utf8");
    let offset = 0;
    while (offset < buffer.length) offset += fs.writeSync(fd, buffer, offset, buffer.length - offset);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}

function readWorktreeRecoveryEntry(repositoryRoot, file) {
  const normalized = normalizePath(file);
  if (!normalized || path.isAbsolute(normalized) || normalized === ".." || normalized.startsWith("../")) {
    throw new Error("DEPLOY_PUBLICATION_RECOVERY_PATH_INVALID: " + file);
  }
  const absolute = path.resolve(repositoryRoot, ...normalized.split("/"));
  const relative = path.relative(repositoryRoot, absolute);
  if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
    throw new Error("DEPLOY_PUBLICATION_RECOVERY_PATH_INVALID: " + file);
  }
  let stat;
  try { stat = fs.lstatSync(absolute); }
  catch (error) {
    if (error?.code === "ENOENT") return { entry: { path: normalized, state: "absent" }, bytes: null };
    throw error;
  }
  if (stat.isSymbolicLink()) {
    const bytes = Buffer.from(fs.readlinkSync(absolute), "utf8");
    return { entry: { path: normalized, state: "symlink", mode: stat.mode & 0o7777, size: bytes.length, sha256: sha256(bytes) }, bytes };
  }
  if (!stat.isFile()) throw new Error("DEPLOY_PUBLICATION_RECOVERY_FILE_UNSUPPORTED: " + normalized);
  const opened = readFileNoFollowSync(absolute, { maxBytes: Number.MAX_SAFE_INTEGER, label: "publication recovery entry" });
  const bytes = opened.bytes;
  const after = fs.lstatSync(absolute);
  if (
    !after.isFile()
    || after.isSymbolicLink()
    || opened.stat.dev !== stat.dev
    || opened.stat.ino !== stat.ino
    || after.dev !== stat.dev
    || after.size !== stat.size
    || after.mtimeMs !== stat.mtimeMs
    || after.ino !== stat.ino
  ) {
    throw new Error("DEPLOY_PUBLICATION_RECOVERY_WORKTREE_CHANGED: " + normalized);
  }
  return { entry: { path: normalized, state: "file", mode: stat.mode & 0o7777, size: bytes.length, sha256: sha256(bytes) }, bytes };
}

export function verifyCallerIndexRecoverySnapshot(snapshotDirectory) {
  const directory = path.resolve(snapshotDirectory);
  const directoryStat = fs.lstatSync(directory);
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) throw new Error("DEPLOY_PUBLICATION_RECOVERY_DIRECTORY_UNSAFE");
  const manifestPath = path.join(directory, "manifest.json");
  assertPlainFile(manifestPath, "manifest");
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  if (manifest.schemaVersion !== 1 || manifest.kind !== "shared-index-recovery-snapshot" || manifest.ownerAttribution !== "UNKNOWN_PREEXISTING") {
    throw new Error("DEPLOY_PUBLICATION_RECOVERY_MANIFEST_INVALID");
  }
  const payloads = [manifest.indexSnapshot, manifest.stagedPatch, ...manifest.worktreeSnapshots.filter((item) => item.snapshot)];
  for (const payload of payloads) {
    const relative = payload.snapshot;
    if (typeof relative !== "string" || path.isAbsolute(relative) || relative === ".." || relative.startsWith("../")) {
      throw new Error("DEPLOY_PUBLICATION_RECOVERY_PAYLOAD_PATH_INVALID");
    }
    const filePath = path.resolve(directory, ...relative.split("/"));
    const resolvedRelative = path.relative(directory, filePath);
    if (!resolvedRelative || resolvedRelative === ".." || resolvedRelative.startsWith(".." + path.sep) || path.isAbsolute(resolvedRelative)) {
      throw new Error("DEPLOY_PUBLICATION_RECOVERY_PAYLOAD_PATH_INVALID");
    }
    const stat = assertPlainFile(filePath, relative);
    const bytes = fs.readFileSync(filePath);
    if (stat.size !== payload.size || sha256(bytes) !== payload.sha256) {
      throw new Error("DEPLOY_PUBLICATION_RECOVERY_PAYLOAD_DIGEST_MISMATCH: " + relative);
    }
  }
  return { valid: true, manifest, manifestSha256: sha256(manifestBytes) };
}

export function preserveCallerIndexBeforeRecovery({ repositoryRoot = process.cwd(), candidate, phase = "preflight" } = {}) {
  if (!candidate?.candidateFiles?.length) throw new Error("DEPLOY_PUBLICATION_RECOVERY_CANDIDATE_REQUIRED");
  const candidateFiles = sortedUnique(candidate.candidateFiles);
  const callerEnv = candidate.callerIndexEnv ?? process.env;
  const stagedPaths = sortedUnique(gitTextAt(repositoryRoot, ["diff", "--cached", "--name-only", "--no-renames", "-z", candidate.baseSha, "--", ...candidateFiles], { env: callerEnv }).split("\0"));
  if (stagedPaths.length === 0) return null;

  const worktreeFingerprintBefore = candidateFingerprint(repositoryRoot, candidateFiles);
  const indexPath = resolveCallerIndexPath(repositoryRoot, candidate);
  const indexStatBefore = assertPlainFile(indexPath, "shared index");
  const indexBytes = fs.readFileSync(indexPath);
  const indexStatAfter = assertPlainFile(indexPath, "shared index");
  if (indexStatBefore.size !== indexStatAfter.size || indexStatBefore.mtimeMs !== indexStatAfter.mtimeMs
    || indexStatBefore.ino !== indexStatAfter.ino || indexBytes.length !== indexStatAfter.size) {
    throw new Error("DEPLOY_PUBLICATION_RECOVERY_INDEX_CHANGED: shared index changed while taking its preservation snapshot.");
  }
  const stagedPatch = Buffer.from(runGitAt(repositoryRoot, ["diff", "--cached", "--binary", "--full-index", "--no-textconv", candidate.baseSha, "--", ...candidateFiles], { env: callerEnv }).stdout, "utf8");
  const worktreeRecovery = candidateFiles.map((file) => readWorktreeRecoveryEntry(repositoryRoot, file));
  const worktreeFingerprintAfter = candidateFingerprint(repositoryRoot, candidateFiles);
  if (worktreeFingerprintBefore !== worktreeFingerprintAfter) throw new Error("DEPLOY_PUBLICATION_RECOVERY_WORKTREE_CHANGED");
  const indexStatFinal = assertPlainFile(indexPath, "shared index");
  const indexBytesFinal = fs.readFileSync(indexPath);
  if (indexStatBefore.size !== indexStatFinal.size || indexStatBefore.mtimeMs !== indexStatFinal.mtimeMs
    || indexStatBefore.ino !== indexStatFinal.ino || !indexBytes.equals(indexBytesFinal)) {
    throw new Error("DEPLOY_PUBLICATION_RECOVERY_INDEX_CHANGED: shared index changed while taking its preservation snapshot.");
  }

  const commonDirectory = path.resolve(repositoryRoot, gitTextAt(repositoryRoot, ["rev-parse", "--git-common-dir"], { env: callerEnv }));
  const registry = path.join(commonDirectory, "cleanmymap-commit-attribution");
  const recoveryRoot = path.join(registry, "caller-index-recoveries");
  ensureDirectoryWithin(commonDirectory, registry);
  ensureDirectoryWithin(commonDirectory, recoveryRoot);
  const recoveryId = crypto.randomUUID();
  const snapshotDirectory = path.join(recoveryRoot, recoveryId);
  fs.mkdirSync(snapshotDirectory);
  const indexSnapshot = { snapshot: "index.snapshot", size: indexBytes.length, sha256: sha256(indexBytes) };
  const stagedPatchSnapshot = { snapshot: "staged.patch", size: stagedPatch.length, sha256: sha256(stagedPatch) };
  writeImmutableFile(path.join(snapshotDirectory, indexSnapshot.snapshot), indexBytes);
  writeImmutableFile(path.join(snapshotDirectory, stagedPatchSnapshot.snapshot), stagedPatch);
  const worktreeSnapshots = worktreeRecovery.map(({ entry, bytes }) => {
    if (bytes === null) return entry;
    const snapshot = "worktree/" + sha256(Buffer.from(entry.path, "utf8")) + ".blob";
    const directory = path.join(snapshotDirectory, "worktree");
    try { fs.mkdirSync(directory); }
    catch (error) { if (error?.code !== "EEXIST") throw error; }
    const directoryStat = fs.lstatSync(directory);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) throw new Error("DEPLOY_PUBLICATION_RECOVERY_DIRECTORY_UNSAFE");
    writeImmutableFile(path.join(snapshotDirectory, ...snapshot.split("/")), bytes);
    return { ...entry, snapshot };
  });
  const manifest = {
    schemaVersion: 1,
    kind: "shared-index-recovery-snapshot",
    recoveryId,
    phase,
    createdAt: new Date().toISOString(),
    ownerAttribution: "UNKNOWN_PREEXISTING",
    baseSha: candidate.baseSha,
    candidateTreeSha: candidate.candidateTreeSha,
    candidateFiles,
    stagedPaths,
    indexSnapshot,
    stagedPatch: stagedPatchSnapshot,
    worktreeFingerprint: worktreeFingerprintAfter,
    worktreeSnapshots,
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8");
  writeImmutableFile(path.join(snapshotDirectory, "manifest.json"), manifestBytes);
  const verified = verifyCallerIndexRecoverySnapshot(snapshotDirectory);
  return { ...verified, recoveryId, snapshotDirectory };
}

export function acquireCallerIndexLock(repositoryRoot, candidate, { timeoutMs = CALLER_INDEX_LOCK_TIMEOUT_MS, sleep = waitSynchronously } = {}) {
  const indexPath = resolveCallerIndexPath(repositoryRoot, candidate);
  const lockPath = `${indexPath}.lock`;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > CALLER_INDEX_LOCK_TIMEOUT_MS) {
    throw new Error("DEPLOY_PUBLICATION_CALLER_INDEX_TIMEOUT_INVALID: timeout must be between 0 and 120000 ms.");
  }
  const startedAt = performance.now();
  let delayMs = 40;
  let lastContention = null;
  while (true) {
    try {
      const fd = fs.openSync(lockPath, "wx", 0o600);
      return { indexPath, lockPath, fd, consumed: false };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      lastContention = error;
    }
    const elapsedMs = performance.now() - startedAt;
    if (elapsedMs >= timeoutMs) {
      let observed = "missing-after-contention";
      try {
        const stat = fs.lstatSync(lockPath);
        observed = `size=${stat.size},mtimeMs=${Math.floor(stat.mtimeMs)},inode=${String(stat.ino)}`;
      } catch (error) {
        if (error?.code !== "ENOENT") observed = `metadata-unreadable=${error?.code ?? "unknown"}`;
      }
      const timedOut = new Error(
        `DEPLOY_PUBLICATION_CALLER_INDEX_TIMEOUT: contention=persistent; owner=unknown; path=${lockPath}; `
          + `${observed}; elapsedMs=${Math.floor(elapsedMs)}; original=${lastContention?.code ?? "EEXIST"}. Foreign lock preserved.`,
      );
      timedOut.code = "DEPLOY_PUBLICATION_CALLER_INDEX_TIMEOUT";
      timedOut.retryable = true;
      timedOut.ownerKnown = false;
      throw timedOut;
    }
    sleep(Math.min(delayMs, Math.max(1, timeoutMs - elapsedMs)));
    delayMs = Math.min(500, Math.ceil(delayMs * 1.6));
  }
}

export function releaseCallerIndexLock(lock) {
  if (lock.consumed) return;
  try { fs.closeSync(lock.fd); } catch { /* Close is best effort during cleanup. */ }
  try { fs.unlinkSync(lock.lockPath); } catch (error) { if (error?.code !== "ENOENT") throw error; }
  lock.consumed = true;
}

export function callerIndexConflict(candidate, file, error, phase) {
  const conflict = new Error(
    `DEPLOY_PUBLICATION_CALLER_INDEX_REBASE_CONFLICT: ${phase}; staged foreign changes to ${file} `
      + `do not apply cleanly to the committed candidate. ${error instanceof Error ? error.message : String(error)}`,
  );
  conflict.code = "DEPLOY_PUBLICATION_CALLER_INDEX_REBASE_CONFLICT";
  conflict.conflictPaths = [file];
  conflict.baseSha = candidate.baseSha;
  conflict.candidateTreeSha = candidate.candidateTreeSha;
  conflict.candidateFiles = [...candidate.candidateFiles];
  conflict.candidateIsolated = true;
  conflict.preservedSharedIndex = true;
  conflict.retryable = false;
  return conflict;
}

function callerIndexStatus(repositoryRoot, candidate, file) {
  return gitTextAt(repositoryRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", file], { env: candidate.callerIndexEnv })
    .split("\0")
    .filter(Boolean)
    .map((record) => ({ status: record.slice(0, 2), path: record.slice(3) }))
    .filter((record) => record.path === file);
}

function treeBlobEntry(repositoryRoot, candidate, treeish, file) {
  const entries = gitTextAt(repositoryRoot, ["ls-tree", "-z", treeish, "--", file], { env: candidate.callerIndexEnv })
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf("\t");
      if (tab < 0) return null;
      const [mode, type, objectSha] = record.slice(0, tab).split(" ");
      return { mode, type, objectSha, path: record.slice(tab + 1) };
    })
    .filter((entry) => entry?.path === file);
  return entries.length === 1 && entries[0].type === "blob" ? entries[0] : null;
}

function matchingStaleDeleteEntry(repositoryRoot, candidate, file, candidateTreeSha) {
  const statuses = callerIndexStatus(repositoryRoot, candidate, file);
  if (!statuses.some((record) => record.status === "D ") || !statuses.some((record) => record.status === "??")) return null;

  const baseEntry = treeBlobEntry(repositoryRoot, candidate, candidate.baseSha, file);
  const candidateEntry = treeBlobEntry(repositoryRoot, candidate, candidateTreeSha, file);
  if (!baseEntry || !candidateEntry
    || baseEntry.mode !== candidateEntry.mode
    || baseEntry.objectSha !== candidateEntry.objectSha) return null;

  try {
    const absolutePath = path.resolve(repositoryRoot, ...file.split("/"));
    const { bytes, stat } = readFileNoFollowSync(absolutePath, { maxBytes: Number.MAX_SAFE_INTEGER, label: "stale caller-index file" });
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    if (process.platform !== "win32") {
      const fileIsExecutable = Boolean(stat.mode & 0o111);
      if (fileIsExecutable !== (baseEntry.mode === "100755")) return null;
    } else if (baseEntry.mode !== "100644" && baseEntry.mode !== "100755") {
      return null;
    }
    const objectSha = gitTextAt(repositoryRoot, ["hash-object", "--stdin"], {
      env: candidate.callerIndexEnv,
      input: bytes,
    });
    return objectSha === baseEntry.objectSha ? baseEntry : null;
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ELOOP"].includes(error?.code)) return null;
    if (/Refusing symbolic-link|not a regular file|unsafe|File changed while opening|File changed while reading/i.test(String(error?.message))) return null;
    throw error;
  }
}

function isStaleCallerRevert(repositoryRoot, candidate, candidateTreeSha, file, statuses) {
  if (!statuses.some((record) => record.status === "MM")) return false;
  const matchesBase = runGitAt(repositoryRoot, ["diff", "--quiet", candidate.baseSha, "--", file], { env: candidate.callerIndexEnv, allowFailure: true });
  if (matchesBase.status !== 0) return false;
  const matchesCandidate = runGitAt(repositoryRoot, ["diff", "--quiet", candidateTreeSha, "--", file], { env: candidate.callerIndexEnv, allowFailure: true });
  return matchesCandidate.status === 0;
}

export function findStaleNoopCallerIndexPaths(repositoryRoot, candidate, candidateTreeSha) {
  const stagedPaths = gitTextAt(repositoryRoot, ["diff", "--cached", "--name-only", "--no-renames", "-z", candidate.baseSha, "--"], { env: candidate.callerIndexEnv })
    .split("\0").filter(Boolean);
  const staleNoopPaths = new Set();
  for (const file of stagedPaths) {
    const statuses = callerIndexStatus(repositoryRoot, candidate, file);
    const stagedDeleteWithHomonym = statuses.some((record) => record.status === "D ")
      && statuses.some((record) => record.status === "??");
    const matchesStaleDelete = stagedDeleteWithHomonym
      && matchingStaleDeleteEntry(repositoryRoot, candidate, file, candidateTreeSha) !== null;
    if (matchesStaleDelete || isStaleCallerRevert(repositoryRoot, candidate, candidateTreeSha, file, statuses)) staleNoopPaths.add(file);
  }
  return staleNoopPaths;
}

function resynchronizeStaleCallerDelete(repositoryRoot, candidate, commitSha, file, isolatedIndexEnv, statuses) {
  if (!statuses.some((record) => record.status === "D ") || !statuses.some((record) => record.status === "??")) return false;
  const entry = matchingStaleDeleteEntry(repositoryRoot, candidate, file, candidate.candidateTreeSha);
  const committedEntry = treeBlobEntry(repositoryRoot, candidate, commitSha, file);
  if (!entry || !committedEntry
    || committedEntry.mode !== entry.mode
    || committedEntry.objectSha !== entry.objectSha) {
    const reason = "the staged deletion, untracked worktree file, base, and committed candidate no longer have one identical regular blob and mode.";
    throw callerIndexConflict(candidate, file, new Error(reason), "stale delete revalidation");
  }
  runGitAt(repositoryRoot, ["update-index", "--add", "--cacheinfo", entry.mode, entry.objectSha, file], { env: isolatedIndexEnv });
  console.log(`PUBLISH_CALLER_INDEX_STALE_DELETE_RESYNC: ${file} matched base and candidate; restored the exact index entry.`);
  return true;
}

function resynchronizeStaleCallerRevert(repositoryRoot, candidate, commitSha, file, isolatedIndexEnv, statuses) {
  const matchesBase = runGitAt(repositoryRoot, ["diff", "--quiet", candidate.baseSha, "--", file], { env: candidate.callerIndexEnv, allowFailure: true });
  const matchesCommit = runGitAt(repositoryRoot, ["diff", "--quiet", commitSha, "--", file], { env: candidate.callerIndexEnv, allowFailure: true });
  if (!statuses.some((record) => record.status === "MM") || matchesBase.status !== 0 || matchesCommit.status !== 0) {
    throw callerIndexConflict(candidate, file, new Error("the worktree no longer matches both the base and committed candidate."), "stale no-op revalidation");
  }
  const committedNoopEntry = runGitAt(repositoryRoot, ["ls-tree", "-z", commitSha, "--", file], { env: isolatedIndexEnv }).stdout.split("\0").filter(Boolean)[0];
  if (!committedNoopEntry) throw callerIndexConflict(candidate, file, new Error("stale no-op path is absent from the committed candidate."), "stale no-op revalidation");
  const tab = committedNoopEntry.indexOf("\t");
  const [mode, objectType, objectSha] = committedNoopEntry.slice(0, tab).split(" ");
  if (tab < 0 || (objectType !== "blob" && objectType !== "commit")) throw new Error(`DEPLOY_PUBLICATION_CALLER_INDEX_ENTRY_INVALID: ${file}`);
  runGitAt(repositoryRoot, ["update-index", "--add", "--cacheinfo", mode, objectSha, file], { env: isolatedIndexEnv });
  console.log(`PUBLISH_CALLER_INDEX_STALE_NOOP_RESYNC: ${file} matched base and candidate; removed the staged revert.`);
}

export function synchronizeCallerIndex(repositoryRoot, candidate, commitSha, callerIndexLock, reconciledPaths = new Set(), staleNoopPaths = new Set()) {
  const indexPath = resolveCallerIndexPath(repositoryRoot, candidate);
  if (!callerIndexLock || callerIndexLock.indexPath !== indexPath || callerIndexLock.consumed) {
    throw new Error("DEPLOY_PUBLICATION_CALLER_INDEX_LOCK_REQUIRED: synchronization must use the lock held across final preflight and commit.");
  }
  const lockPath = callerIndexLock.lockPath;
  let lockFd = callerIndexLock.fd;
  let temporaryDirectory;
  try {
    temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-caller-index-"));
    const temporaryIndexPath = path.join(temporaryDirectory, "index");
    fs.copyFileSync(indexPath, temporaryIndexPath);
    const isolatedIndexEnv = { ...candidate.callerIndexEnv, GIT_INDEX_FILE: temporaryIndexPath };
    const filesToSynchronize = sortedUnique([...candidate.candidateFiles, ...staleNoopPaths]);
    for (const file of filesToSynchronize) {
      const stagedPatch = runGitAt(repositoryRoot, ["diff", "--cached", "--binary", "--full-index", "--no-textconv", candidate.baseSha, "--", file], { env: isolatedIndexEnv }).stdout;
      if (staleNoopPaths.has(file)) {
        const statuses = callerIndexStatus(repositoryRoot, candidate, file);
        if (resynchronizeStaleCallerDelete(repositoryRoot, candidate, commitSha, file, isolatedIndexEnv, statuses)) continue;
        resynchronizeStaleCallerRevert(repositoryRoot, candidate, commitSha, file, isolatedIndexEnv, statuses);
        continue;
      }
      const committedEntry = runGitAt(repositoryRoot, ["ls-tree", "-z", commitSha, "--", file], { env: isolatedIndexEnv });
      const entry = committedEntry.stdout.split("\0").filter(Boolean)[0];
      if (!entry) {
        runGitAt(repositoryRoot, ["update-index", "--force-remove", "--", file], { env: isolatedIndexEnv });
      } else {
        const tab = entry.indexOf("\t");
        const [mode, objectType, objectSha] = entry.slice(0, tab).split(" ");
        if (tab < 0 || (objectType !== "blob" && objectType !== "commit")) throw new Error(`DEPLOY_PUBLICATION_CALLER_INDEX_ENTRY_INVALID: ${file}`);
        runGitAt(repositoryRoot, ["update-index", "--add", "--cacheinfo", mode, objectSha, file], { env: isolatedIndexEnv });
      }
      if (stagedPatch && !reconciledPaths.has(file)) {
        try { runGitAt(repositoryRoot, ["apply", "--cached", "--3way", "--binary", "--whitespace=nowarn", "-"], { env: isolatedIndexEnv, input: stagedPatch }); }
        catch (error) { throw callerIndexConflict(candidate, file, error, "post-commit synchronization"); }
      }
    }
    const updatedIndex = fs.readFileSync(temporaryIndexPath);
    fs.ftruncateSync(lockFd, 0);
    let offset = 0;
    while (offset < updatedIndex.length) offset += fs.writeSync(lockFd, updatedIndex, offset, updatedIndex.length - offset);
    fs.fsyncSync(lockFd);
    fs.closeSync(lockFd);
    lockFd = undefined;
    fs.renameSync(lockPath, indexPath);
    callerIndexLock.consumed = true;
  } finally {
    // commitCandidate releases this lock unless the atomic index swap consumed it.
    if (temporaryDirectory) fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

export function preflightCallerIndexSynchronization(repositoryRoot, candidate, phase = "preflight", reconciledPaths = new Set()) {
  const index = createTemporaryIndex(repositoryRoot, candidate.candidateTreeSha);
  const callerIndexDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-caller-preflight-"));
  const callerIndexPath = path.join(callerIndexDirectory, "index");
  const sourceIndexPath = candidate.callerIndexEnv.GIT_INDEX_FILE
    ? path.resolve(repositoryRoot, candidate.callerIndexEnv.GIT_INDEX_FILE)
    : path.resolve(repositoryRoot, gitTextAt(repositoryRoot, ["rev-parse", "--git-path", "index"], { env: candidate.callerIndexEnv }));
  try {
    fs.copyFileSync(sourceIndexPath, callerIndexPath);
    const callerEnv = { ...candidate.callerIndexEnv, GIT_INDEX_FILE: callerIndexPath };
    const staleNoopPaths = findStaleNoopCallerIndexPaths(repositoryRoot, candidate, candidate.candidateTreeSha);
    for (const file of candidate.candidateFiles) {
      if (staleNoopPaths.has(file)) continue;
      const patch = runGitAt(repositoryRoot, ["diff", "--cached", "--binary", "--full-index", "--no-textconv", candidate.baseSha, "--", file], { env: callerEnv }).stdout;
      if (patch && !reconciledPaths.has(file)) {
        try { runGitAt(repositoryRoot, ["apply", "--cached", "--3way", "--binary", "--whitespace=nowarn", "-"], { env: index.env, input: patch }); }
        catch (error) { throw callerIndexConflict(candidate, file, error, phase); }
      }
    }
    return staleNoopPaths;
  } finally {
    fs.rmSync(index.directory, { recursive: true, force: true });
    fs.rmSync(callerIndexDirectory, { recursive: true, force: true });
  }
}

export function verifyCallerIndexReconciliation(repositoryRoot, candidate, recovery = null) {
  if (!recovery) return { paths: new Set(), evidence: [] };
  if (!Array.isArray(recovery.paths) || recovery.paths.length === 0 || typeof recovery.snapshotDirectory !== "string") {
    throw new Error("DEPLOY_PUBLICATION_CALLER_INDEX_RECONCILIATION_INVALID: immutable snapshot and exact paths are required.");
  }
  const paths = sortedUnique(recovery.paths);
  if (paths.some((file) => !candidate.candidateFiles.includes(file))) {
    throw new Error("DEPLOY_PUBLICATION_CALLER_INDEX_RECONCILIATION_SCOPE: every reconciled path must belong to the candidate.");
  }
  const snapshot = verifyCallerIndexRecoverySnapshot(recovery.snapshotDirectory);
  const manifest = snapshot.manifest;
  if (paths.some((file) => !manifest.stagedPaths.includes(file))) {
    throw new Error("DEPLOY_PUBLICATION_CALLER_INDEX_RECONCILIATION_SNAPSHOT: the immutable snapshot does not contain every reconciled staged path.");
  }
  const ancestor = runGitAt(repositoryRoot, ["merge-base", "--is-ancestor", manifest.baseSha, candidate.baseSha], { env: candidate.callerIndexEnv, allowFailure: true });
  if (ancestor.status !== 0) throw new Error("DEPLOY_PUBLICATION_CALLER_INDEX_RECONCILIATION_BASE: snapshot base is not an ancestor of the candidate parent.");
  const changedSinceSnapshot = sortedUnique(gitTextAt(repositoryRoot, ["diff", "--name-only", "--no-renames", "-z", manifest.baseSha, candidate.baseSha, "--", ...paths], { env: candidate.callerIndexEnv }).split("\0"));
  if (changedSinceSnapshot.length) {
    throw new Error(`DEPLOY_PUBLICATION_CALLER_INDEX_RECONCILIATION_HISTORY: selected paths changed after the snapshot base (${changedSinceSnapshot.join(", ")}).`);
  }
  const snapshotIndex = path.join(path.resolve(recovery.snapshotDirectory), manifest.indexSnapshot.snapshot);
  const snapshotIndexEnv = { ...candidate.callerIndexEnv, GIT_INDEX_FILE: snapshotIndex };
  const snapshotStatus = gitTextAt(repositoryRoot, ["diff", "--cached", "--name-status", "--no-renames", manifest.baseSha, "--", ...paths], { env: snapshotIndexEnv })
    .split(/\r?\n/).filter(Boolean).map((line) => line.split("\t"));
  const currentStatus = gitTextAt(repositoryRoot, ["diff", "--cached", "--name-status", "--no-renames", candidate.baseSha, "--", ...paths], { env: candidate.callerIndexEnv })
    .split(/\r?\n/).filter(Boolean).map((line) => line.split("\t"));
  const snapshotByPath = new Map(snapshotStatus.map(([status, file]) => [file, status]));
  const currentByPath = new Map(currentStatus.map(([status, file]) => [file, status]));
  const snapshotEntries = gitTextAt(repositoryRoot, ["ls-files", "-s", "-z", "--", ...paths], { env: snapshotIndexEnv });
  const currentEntries = gitTextAt(repositoryRoot, ["ls-files", "-s", "-z", "--", ...paths], { env: candidate.callerIndexEnv });
  if (paths.some((file) => !snapshotByPath.has(file) || !currentByPath.has(file) || snapshotByPath.get(file) !== currentByPath.get(file))) {
    throw new Error("DEPLOY_PUBLICATION_CALLER_INDEX_RECONCILIATION_STATUS: staged path states changed since the verified snapshot.");
  }
  if (snapshotEntries !== currentEntries) {
    throw new Error("DEPLOY_PUBLICATION_CALLER_INDEX_RECONCILIATION_INDEX: staged entries changed since the verified snapshot.");
  }
  return {
    paths: new Set(paths),
    evidence: [{
      kind: "shared-index-path-reconciliation",
      recoveryId: manifest.recoveryId,
      snapshotManifestSha256: snapshot.manifestSha256,
      paths,
      priorIndexSha256: manifest.indexSnapshot.sha256,
      priorStagedPatchSha256: manifest.stagedPatch.sha256,
      ownerAttribution: manifest.ownerAttribution,
    }],
  };
}
