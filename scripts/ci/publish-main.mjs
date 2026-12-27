import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { verifyGitHubPushAuthorization } from "./github-push-authorization.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { packageManagerInvocation } from "./package-manager-invocation.mjs";
import { readFileNoFollowSync } from "./safe-paths.mjs";
import { finalizeCommitAttribution, finalizeMergeCommitAttribution, prepareCommitAttributionIntent, recordPublicationProvenance, verifyCommitAttributionIntent, verifyPublishedCommitAttributions } from "./publish-commit-attribution.mjs";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { reservePublicationAttempt, resolvePublicationSession } from "./validation-investigation-state.mjs";

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = 1_000;
const CALLER_INDEX_LOCK_TIMEOUT_MS = 120_000;
const MAX_FALLBACK_COVERAGE_VALIDATIONS = 4;
const GENERATED_CANDIDATE_PATHS = Object.freeze([
  /(^|\/)artifacts\//,
  /(^|\/)coverage\//,
  /(^|\/)\.next(?:-|\/)/,
  /(^|\/)(?:dist|build|playwright-report|test-results)\//,
  /(^|\/)\.vercel\//,
]);

function logElapsed(label, startedAt) {
  console.log(`${label}_SECONDS: ${((performance.now() - startedAt) / 1000).toFixed(3)}`);
}

function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

function sortedUnique(files = []) {
  return [...new Set(files.map(normalizePath).filter(Boolean))].sort((left, right) => left.localeCompare(right, "en"));
}

function runGitAt(repositoryRoot, args, { env = process.env, allowFailure = false, input } = {}) {
  const binaryDiff = args.includes("--binary") && args[0] === "diff";
  const result = spawnSync(gitExecutable(), args, {
    cwd: repositoryRoot,
    env: { ...env, GIT_OPTIONAL_LOCKS: "0" },
    encoding: "utf8",
    input,
    maxBuffer: binaryDiff ? 256 * 1024 * 1024 : 16 * 1024 * 1024,
  });
  const normalized = {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
  if (!allowFailure && normalized.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${(normalized.stderr || normalized.stdout).trim()}`);
  }
  return normalized;
}

function gitTextAt(repositoryRoot, args, options = {}) {
  return runGitAt(repositoryRoot, args, options).stdout.trim();
}

function worktreeGitEnv() {
  const env = { ...process.env };
  delete env.GIT_INDEX_FILE;
  return env;
}

export function diagnosePhantomCallerIndexDeletions({ repositoryRoot = process.cwd(), warn = console.warn } = {}) {
  const env = worktreeGitEnv();
  const deleted = runGitAt(repositoryRoot, ["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=D", "-z", "HEAD", "--"], { env }).stdout
    .split("\0").filter(Boolean);
  const phantomPaths = deleted.filter((relativePath) => {
    const headEntry = runGitAt(repositoryRoot, ["cat-file", "-e", `HEAD:${relativePath}`], { env, allowFailure: true });
    if (headEntry.status !== 0) return false;
    try { fs.lstatSync(path.resolve(repositoryRoot, relativePath)); return true; }
    catch (error) { if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return false; throw error; }
  }).sort((left, right) => left.localeCompare(right, "en"));
  if (phantomPaths.length > 0) {
    warn(`[PUBLISH_INDEX_PHANTOM_DELETIONS] staged index marks HEAD/worktree files deleted: ${phantomPaths.join(", ")}; index and worktree left unchanged.`);
  }
  return phantomPaths;
}

function inventoryWorktree(repositoryRoot) {
  const env = worktreeGitEnv();
  const tracked = gitTextAt(repositoryRoot, ["diff", "--name-only", "--no-renames", "HEAD", "--"], { env });
  const staged = gitTextAt(repositoryRoot, ["diff", "--cached", "--name-only", "--no-renames", "--"], { env });
  const untracked = gitTextAt(repositoryRoot, ["ls-files", "--others", "--exclude-standard"], { env });
  return sortedUnique(`${tracked}\n${staged}\n${untracked}`.split(/\r?\n/));
}

function hasGeneratedPath(file) {
  return GENERATED_CANDIDATE_PATHS.some((pattern) => pattern.test(normalizePath(file)));
}

function createTemporaryIndex(repositoryRoot, baseSha) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-deploy-index-"));
  const indexPath = path.join(directory, "index");
  const env = { ...process.env, GIT_INDEX_FILE: indexPath, GIT_OPTIONAL_LOCKS: "0" };
  try {
    runGitAt(repositoryRoot, ["read-tree", baseSha], { env });
    return { directory, indexPath, env };
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

function stageCandidateIntoIndex(repositoryRoot, index, candidateFiles, candidatePatch) {
  if (candidateFiles.length === 0) throw new Error("DEPLOY publication requires at least one attributed candidate file.");
  if (typeof candidatePatch !== "string" || !candidatePatch.trim()) throw new Error("DEPLOY_PUBLICATION_PATCH_REQUIRED: provide the exact attributed patch for this lot.");
  runGitAt(repositoryRoot, ["apply", "--cached", "--binary", "--whitespace=nowarn", "-"], { env: index.env, input: candidatePatch });
  const treeSha = gitTextAt(repositoryRoot, ["write-tree"], { env: index.env });
  return { treeSha, env: index.env };
}

function candidateFingerprint(repositoryRoot, candidateFiles) {
  const hash = crypto.createHash("sha256");
  for (const file of sortedUnique(candidateFiles)) {
    const absolute = path.join(repositoryRoot, ...file.split("/"));
    hash.update(file);
    hash.update("\0");
    try {
      const stat = fs.lstatSync(absolute);
      hash.update(stat.isSymbolicLink() ? "120000" : (stat.mode & 0o111) ? "100755" : "100644");
      hash.update("\0");
      if (stat.isSymbolicLink()) hash.update(fs.readlinkSync(absolute));
      else hash.update(readFileNoFollowSync(absolute, { maxBytes: Number.MAX_SAFE_INTEGER, label: "publication candidate" }).bytes);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      hash.update("<deleted>");
    }
    hash.update("\0");
  }
  return hash.digest("hex");
}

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
  if (!after.isFile() || after.isSymbolicLink() || opened.stat.dev !== stat.dev || opened.stat.ino !== stat.ino || after.dev !== stat.dev || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ino !== stat.ino) {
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
  const stagedPatch = Buffer.from(runGitAt(repositoryRoot, ["diff", "--cached", "--binary", "--full-index", candidate.baseSha, "--", ...candidateFiles], { env: callerEnv }).stdout, "utf8");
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

function acquireCallerIndexLock(repositoryRoot, candidate, { timeoutMs = CALLER_INDEX_LOCK_TIMEOUT_MS, sleep = waitSynchronously } = {}) {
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
      const timedOut = new Error(`DEPLOY_PUBLICATION_CALLER_INDEX_TIMEOUT: contention=persistent; owner=unknown; path=${lockPath}; ${observed}; elapsedMs=${Math.floor(elapsedMs)}; original=${lastContention?.code ?? "EEXIST"}. Foreign lock preserved.`);
      timedOut.code = "DEPLOY_PUBLICATION_CALLER_INDEX_TIMEOUT";
      timedOut.retryable = true;
      timedOut.ownerKnown = false;
      throw timedOut;
    }
    sleep(Math.min(delayMs, Math.max(1, timeoutMs - elapsedMs)));
    delayMs = Math.min(500, Math.ceil(delayMs * 1.6));
  }
}

function releaseCallerIndexLock(lock) {
  if (lock.consumed) return;
  try { fs.closeSync(lock.fd); } catch { /* Close is best effort during cleanup. */ }
  try { fs.unlinkSync(lock.lockPath); } catch (error) { if (error?.code !== "ENOENT") throw error; }
  lock.consumed = true;
}

function callerIndexConflict(candidate, file, error, phase) {
  const conflict = new Error(`DEPLOY_PUBLICATION_CALLER_INDEX_REBASE_CONFLICT: ${phase}; staged foreign changes to ${file} do not apply cleanly to the committed candidate. ${error instanceof Error ? error.message : String(error)}`);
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

function findStaleNoopCallerIndexPaths(repositoryRoot, candidate, candidateTreeSha) {
  const stagedPaths = gitTextAt(repositoryRoot, ["diff", "--cached", "--name-only", "--no-renames", "-z", candidate.baseSha, "--"], { env: candidate.callerIndexEnv })
    .split("\0").filter(Boolean);
  const staleNoopPaths = new Set();
  for (const file of stagedPaths) {
    const status = gitTextAt(repositoryRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=no", "--", file], { env: candidate.callerIndexEnv });
    if (!status.startsWith("MM ")) continue;
    const matchesBase = runGitAt(repositoryRoot, ["diff", "--quiet", candidate.baseSha, "--", file], { env: candidate.callerIndexEnv, allowFailure: true });
    if (matchesBase.status !== 0) continue;
    const matchesCandidate = runGitAt(repositoryRoot, ["diff", "--quiet", candidateTreeSha, "--", file], { env: candidate.callerIndexEnv, allowFailure: true });
    if (matchesCandidate.status === 0) staleNoopPaths.add(file);
  }
  return staleNoopPaths;
}

function synchronizeCallerIndex(repositoryRoot, candidate, commitSha, callerIndexLock, reconciledPaths = new Set(), staleNoopPaths = new Set()) {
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
      const stagedPatch = runGitAt(repositoryRoot, ["diff", "--cached", "--binary", "--full-index", candidate.baseSha, "--", file], { env: isolatedIndexEnv }).stdout;
      if (staleNoopPaths.has(file)) {
        const status = gitTextAt(repositoryRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=no", "--", file], { env: candidate.callerIndexEnv });
        const matchesBase = runGitAt(repositoryRoot, ["diff", "--quiet", candidate.baseSha, "--", file], { env: candidate.callerIndexEnv, allowFailure: true });
        const matchesCommit = runGitAt(repositoryRoot, ["diff", "--quiet", commitSha, "--", file], { env: candidate.callerIndexEnv, allowFailure: true });
        if (!status.startsWith("MM ") || matchesBase.status !== 0 || matchesCommit.status !== 0) {
          throw callerIndexConflict(candidate, file, new Error("the worktree no longer matches both the base and committed candidate."), "stale no-op revalidation");
        }
        const committedNoopEntry = runGitAt(repositoryRoot, ["ls-tree", "-z", commitSha, "--", file], { env: isolatedIndexEnv }).stdout.split("\0").filter(Boolean)[0];
        if (!committedNoopEntry) throw callerIndexConflict(candidate, file, new Error("stale no-op path is absent from the committed candidate."), "stale no-op revalidation");
        const tab = committedNoopEntry.indexOf("\t");
        const [mode, objectType, objectSha] = committedNoopEntry.slice(0, tab).split(" ");
        if (tab < 0 || (objectType !== "blob" && objectType !== "commit")) throw new Error(`DEPLOY_PUBLICATION_CALLER_INDEX_ENTRY_INVALID: ${file}`);
        runGitAt(repositoryRoot, ["update-index", "--add", "--cacheinfo", mode, objectSha, file], { env: isolatedIndexEnv });
        console.log(`PUBLISH_CALLER_INDEX_STALE_NOOP_RESYNC: ${file} matched base and candidate; removed the staged revert.`);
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

function preflightCallerIndexSynchronization(repositoryRoot, candidate, phase = "preflight", reconciledPaths = new Set()) {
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
      const patch = runGitAt(repositoryRoot, ["diff", "--cached", "--binary", "--full-index", candidate.baseSha, "--", file], { env: callerEnv }).stdout;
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

function verifyCallerIndexReconciliation(repositoryRoot, candidate, recovery = null) {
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

export function captureWorktreeCandidate({ repositoryRoot = process.cwd(), candidateFiles = [], candidatePatch, scope = "" } = {}) {
  assertMain((args) => runGitAt(repositoryRoot, args));
  assertNoOperationInProgress((args) => runGitAt(repositoryRoot, args, { allowFailure: true }));

  const worktreeFiles = inventoryWorktree(repositoryRoot);
  const attributedFiles = sortedUnique(candidateFiles);
  if (attributedFiles.length === 0) {
    throw new Error("DEPLOY_PUBLICATION_ATTRIBUTION_REQUIRED: pass --candidate-file for each attributed change.");
  }
  const missingFiles = attributedFiles.filter((file) => !worktreeFiles.includes(file));
  const generatedFiles = attributedFiles.filter(hasGeneratedPath);
  if (missingFiles.length > 0) {
    throw new Error(`DEPLOY_PUBLICATION_SCOPE_UNRESOLVED: missing=${missingFiles.join(",")}.`);
  }
  if (generatedFiles.length > 0) {
    throw new Error(`DEPLOY_PUBLICATION_GENERATED_ARTIFACT: ${generatedFiles.join(", ")}`);
  }

  const baseSha = gitTextAt(repositoryRoot, ["rev-parse", "HEAD"]);
  const index = createTemporaryIndex(repositoryRoot, baseSha);
  const callerIndexEnv = { ...process.env };
  try {
    const sourceFingerprintBeforeStage = candidateFingerprint(repositoryRoot, attributedFiles);
    const candidate = stageCandidateIntoIndex(repositoryRoot, index, attributedFiles, candidatePatch);
    const worktreeFingerprint = candidateFingerprint(repositoryRoot, attributedFiles);
    if (worktreeFingerprint !== sourceFingerprintBeforeStage) {
      const error = new Error("DEPLOY_PUBLICATION_CANDIDATE_FILES_CHANGED_DURING_CAPTURE: attributed worktree files changed while constructing the temporary index.");
      error.code = "DEPLOY_PUBLICATION_CANDIDATE_FILES_CHANGED_DURING_CAPTURE";
      throw error;
    }
    const currentSha = gitTextAt(repositoryRoot, ["rev-parse", "HEAD"]);
    if (currentSha !== baseSha) {
      fs.rmSync(index.directory, { recursive: true, force: true });
      throw makeCandidateRevalidationError(repositoryRoot, baseSha, currentSha, attributedFiles, "during candidate capture");
    }
    const actualPaths = sortedUnique(gitTextAt(repositoryRoot, ["diff", "--name-only", "--no-renames", "-z", baseSha, candidate.treeSha, "--"], { env: index.env }).split("\0"));
    if (!actualPaths.length || actualPaths.some((file) => !attributedFiles.includes(file)) || attributedFiles.some((file) => !actualPaths.includes(file))) throw new Error(`DEPLOY_PUBLICATION_CANDIDATE_ATTRIBUTION_INVALID: patch paths differ from the declared lot (${actualPaths.join(", ") || "empty patch"}).`);
    return {
      repositoryRoot,
      baseSha,
      callerIndexEnv,
      candidateFiles: attributedFiles,
      actualPaths,
      scope: String(scope || attributedFiles.join(",")),
      candidateTreeSha: candidate.treeSha,
      worktreeFingerprint,
      indexPath: index.indexPath,
      indexEnv: index.env,
      cleanup: () => fs.rmSync(index.directory, { recursive: true, force: true }),
    };
  } catch (error) {
    if (fs.existsSync(index.directory)) fs.rmSync(index.directory, { recursive: true, force: true });
    throw error;
  }
}

export function makeCandidateRevalidationError(repositoryRoot, baseSha, currentSha, candidateFiles, phase = "finalization") {
  const commits = gitTextAt(repositoryRoot, ["rev-list", "--reverse", `${baseSha}..${currentSha}`]).split(/\r?\n/).filter(Boolean);
  const advancedPaths = new Set();
  for (const commitSha of commits) {
    const paths = gitTextAt(repositoryRoot, ["diff-tree", "--no-renames", "--no-commit-id", "--name-only", "-z", "-r", "-m", commitSha]).split("\0").filter(Boolean);
    for (const file of paths) advancedPaths.add(file);
  }
  const overlaps = sortedUnique(candidateFiles).filter((file) => advancedPaths.has(file));
  const error = new Error(overlaps.length > 0
    ? `DEPLOY_PUBLICATION_CANDIDATE_PATH_CONFLICT: ${phase}; parent advanced ${baseSha} -> ${currentSha} and touched attributed paths ${overlaps.join(", ")}.`
    : `DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE: ${phase}; rebuild and revalidate candidate from ${currentSha} (previous parent ${baseSha}).`);
  error.code = overlaps.length > 0 ? "DEPLOY_PUBLICATION_CANDIDATE_PATH_CONFLICT" : "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE";
  error.baseSha = baseSha;
  error.currentSha = currentSha;
  error.candidateFiles = sortedUnique(candidateFiles);
  error.advancedPaths = sortedUnique([...advancedPaths]);
  return error;
}

export function assertWorktreeCandidateStable(candidate) {
  assertCandidateFilesStable(candidate);
  if (gitTextAt(candidate.repositoryRoot, ["rev-parse", "HEAD"]) !== candidate.baseSha) {
    throw new Error("DEPLOY_PUBLICATION_CANDIDATE_CHANGED: parent changed after candidate validation.");
  }
  return true;
}

export function assertCandidateFilesStable(candidate) {
  if (candidateFingerprint(candidate.repositoryRoot, candidate.candidateFiles) !== candidate.worktreeFingerprint) {
    throw new Error("DEPLOY_PUBLICATION_CANDIDATE_CHANGED: attributed worktree files changed after candidate validation.");
  }
  return true;
}

export function commitCandidate({
  repositoryRoot = process.cwd(),
  candidate,
  commitMessage,
  runPreCommit = true,
  callerIndexLockTimeoutMs = CALLER_INDEX_LOCK_TIMEOUT_MS,
  callerIndexLockSleep = waitSynchronously,
  callerIndexReconciliation = null,
  qualityDeltaExemptionReason = "",
  runCommand = (executable, args, env = process.env) => {
    const command = executable === "npm"
      ? packageManagerInvocation({ name: "npm", executable: process.platform === "win32" ? "npm.cmd" : "npm" })
      : { executable, prefixArgs: [] };
    return spawnSync(command.executable, [...command.prefixArgs, ...args], {
      cwd: repositoryRoot,
      env,
      encoding: "utf8",
      stdio: "inherit",
      shell: false,
      windowsHide: true,
    });
  },
} = {}) {
  if (!candidate?.candidateFiles?.length) throw new Error("DEPLOY_PUBLICATION_CANDIDATE_EMPTY");
  const previousLockToken = process.env.CMM_FINALIZATION_LOCK_TOKEN;
  const finalizationLock = acquirePublicationFinalizationLock({ repositoryRoot, candidateSha: candidate.candidateTreeSha });
  if (finalizationLock) process.env.CMM_FINALIZATION_LOCK_TOKEN = finalizationLock.token;
  try {
    const commitEnv = { ...candidate.indexEnv, ...process.env, GIT_INDEX_FILE: candidate.indexPath };
    const recoverySnapshots = [];
    let callerIndexReconciliationEvidence = [];
    let reconciledCallerIndexPaths = new Set();
    let staleNoopCallerIndexPaths = new Set();
    const preserveSharedIndexBeforeRecovery = (phase) => {
      const snapshot = preserveCallerIndexBeforeRecovery({ repositoryRoot, candidate, phase });
      if (snapshot) recoverySnapshots.push(snapshot);
      return snapshot;
    };
    const assertFinalizationCandidate = (phase) => {
      const headSha = gitTextAt(repositoryRoot, ["rev-parse", "HEAD"]);
      const mainSha = gitTextAt(repositoryRoot, ["rev-parse", "refs/heads/main"]);
      if (headSha !== candidate.baseSha || mainSha !== candidate.baseSha) {
        assertCandidateFilesStable(candidate);
        throw makeCandidateRevalidationError(repositoryRoot, candidate.baseSha, headSha !== candidate.baseSha ? headSha : mainSha, candidate.candidateFiles, phase);
      }
      assertWorktreeCandidateStable(candidate);
      const currentTreeSha = gitTextAt(repositoryRoot, ["write-tree"], { env: commitEnv });
      if (currentTreeSha !== candidate.candidateTreeSha) {
        throw new Error(`DEPLOY_PUBLICATION_TREE_CHANGED: ${phase}; expected ${candidate.candidateTreeSha}, got ${currentTreeSha}.`);
      }
      if (JSON.stringify(sortedUnique(gitTextAt(repositoryRoot, ["diff", "--name-only", "--no-renames", "-z", candidate.baseSha, currentTreeSha, "--"], { env: candidate.indexEnv }).split("\0"))) !== JSON.stringify(candidate.actualPaths)) throw new Error(`DEPLOY_PUBLICATION_ATTRIBUTION_CHANGED: ${phase}.`);
      const actualPaths = sortedUnique(gitTextAt(repositoryRoot, ["diff", "--name-only", "--no-renames", "-z", candidate.baseSha, candidate.candidateTreeSha, "--"], { env: candidate.callerIndexEnv }).split("\0"));
      const unauthorizedPaths = actualPaths.filter((file) => !candidate.candidateFiles.includes(file));
      if (actualPaths.length === 0 || unauthorizedPaths.length > 0) {
        throw new Error(`DEPLOY_PUBLICATION_CANDIDATE_ATTRIBUTION_INVALID: ${phase}; ${unauthorizedPaths.join(",") || "empty diff"}.`);
      }
      const reconciliation = verifyCallerIndexReconciliation(repositoryRoot, candidate, callerIndexReconciliation);
      reconciledCallerIndexPaths = reconciliation.paths;
      callerIndexReconciliationEvidence = reconciliation.evidence;
      staleNoopCallerIndexPaths = preflightCallerIndexSynchronization(repositoryRoot, candidate, phase, reconciledCallerIndexPaths);
    };

    preserveSharedIndexBeforeRecovery("before initial candidate preflight");
    assertFinalizationCandidate("before pre-commit guard");
    let lotQualityEvidence;
    if (qualityDeltaExemptionReason) {
      const reason = String(qualityDeltaExemptionReason).trim();
      if (!reason) throw new Error("DEPLOY_LOT_QUALITY_EXEMPTION_REASON_REQUIRED");
      lotQualityEvidence = { kind: "lot-quality-delta-exemption", reason, files: candidate.actualPaths };
      console.warn(`LOT_QUALITY_DELTA_EXEMPTED: ${reason}`);
    } else {
      const qualityArgs = [path.join(repositoryRoot, "scripts/checks/check-lot-quality-delta.mjs"), `--base-ref=${candidate.baseSha}`];
      for (const file of candidate.actualPaths) qualityArgs.push(`--files=${file}`);
      const quality = runCommand(process.execPath, qualityArgs, { ...candidate.indexEnv, ...process.env });
      if ((quality?.status ?? 1) !== 0) {
        const detail = [quality?.stderr, quality?.stdout].filter(Boolean).join("\n").trim();
        throw new Error(`DEPLOY_LOT_QUALITY_DELTA_FAILED: fix the new complexity/top-heavy findings or correct a proven quality-gaming false positive before committing.${detail ? `\n${detail}` : ""}`);
      }
      lotQualityEvidence = { kind: "lot-quality-delta", files: candidate.actualPaths, baseSha: candidate.baseSha };
    }
    if (runPreCommit) {
      const guard = runCommand("npm", ["run", "precommit:guard"], commitEnv);
      if ((guard.status ?? 1) !== 0) throw new Error("DEPLOY_PUBLICATION_PRECOMMIT_FAILED");
    }
    const callerIndexLock = acquireCallerIndexLock(repositoryRoot, candidate, { timeoutMs: callerIndexLockTimeoutMs, sleep: callerIndexLockSleep });
    try {
    preserveSharedIndexBeforeRecovery("under shared-index lock before final preflight");
    assertFinalizationCandidate("after pre-commit guard");
    const recoveryEvidence = recoverySnapshots.map((snapshot) => ({
      kind: "shared-index-preservation-snapshot",
      recoveryId: snapshot.recoveryId,
      snapshotManifestSha256: snapshot.manifestSha256,
      sharedIndexSha256: snapshot.manifest.indexSnapshot.sha256,
      stagedPatchSha256: snapshot.manifest.stagedPatch.sha256,
      ownerAttribution: snapshot.manifest.ownerAttribution,
    }));
    const commitEvidence = [...(candidate.evidence ?? []), lotQualityEvidence, ...recoveryEvidence, ...callerIndexReconciliationEvidence];
    const intent = prepareCommitAttributionIntent({ repositoryRoot, parentSha: candidate.baseSha, treeSha: candidate.candidateTreeSha, files: candidate.actualPaths, scope: commitMessage || candidate.scope, evidence: commitEvidence });
    verifyCommitAttributionIntent({ repositoryRoot, intentId: intent.intentId, parentSha: candidate.baseSha, treeSha: candidate.candidateTreeSha, files: candidate.actualPaths });
    const parentSha = candidate.baseSha;
    const message = `${commitMessage || "chore(deploy): publish validated candidate"}\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`;
    const commit = runGitAt(repositoryRoot, ["commit", "-m", message], { env: commitEnv });
    const commitSha = gitTextAt(repositoryRoot, ["rev-parse", "HEAD"], { env: candidate.callerIndexEnv });
    const committedTreeSha = gitTextAt(repositoryRoot, ["rev-parse", `${commitSha}^{tree}`], { env: candidate.callerIndexEnv });
    if (committedTreeSha !== candidate.candidateTreeSha) {
      throw new Error(`DEPLOY_PUBLICATION_COMMIT_TREE_MISMATCH: expected ${candidate.candidateTreeSha}, got ${committedTreeSha}.`);
    }
    const committedParent = gitTextAt(repositoryRoot, ["rev-list", "--parents", "-n", "1", commitSha], { env: candidate.callerIndexEnv }).split(/\s+/)[1];
    if (committedParent !== parentSha) throw new Error(`DEPLOY_PUBLICATION_COMMIT_PARENT_MISMATCH: expected ${parentSha}, got ${committedParent || "none"}.`);
    const actualPaths = sortedUnique(gitTextAt(repositoryRoot, ["diff-tree", "--no-renames", "--no-commit-id", "--name-only", "-z", "-r", "--root", commitSha], { env: candidate.callerIndexEnv }).split("\0"));
    const unauthorizedPaths = actualPaths.filter((file) => !candidate.candidateFiles.includes(file));
    if (actualPaths.length === 0 || unauthorizedPaths.length > 0) throw new Error(`DEPLOY_PUBLICATION_COMMITTED_PATHS_MISMATCH: ${unauthorizedPaths.join(",") || "empty commit"}.`);
    finalizeCommitAttribution({ repositoryRoot, commitSha, parentSha, treeSha: committedTreeSha, files: actualPaths, evidence: commitEvidence, intentId: intent.intentId });
    synchronizeCallerIndex(repositoryRoot, candidate, commitSha, callerIndexLock, reconciledCallerIndexPaths, staleNoopCallerIndexPaths);
    return { commitSha, treeSha: committedTreeSha, output: `${commit.stdout}${commit.stderr}` };
    } finally {
      releaseCallerIndexLock(callerIndexLock);
    }
  } finally {
    if (finalizationLock && !finalizationLock.nested) finalizationLock.release();
    if (previousLockToken === undefined) delete process.env.CMM_FINALIZATION_LOCK_TOKEN;
    else process.env.CMM_FINALIZATION_LOCK_TOKEN = previousLockToken;
  }
}

function runGit(args) {
  const result = spawnSync(gitExecutable(), args, { encoding: "utf8", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function gitText(runGitCommand, args) {
  const result = runGitCommand(args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout.trim();
}

function assertMain(runGitCommand) {
  const branch = gitText(runGitCommand, ["branch", "--show-current"]);
  if (branch !== "main") {
    throw new Error(`MAIN_ONLY_MULTI_WRITER requires branch main; found ${branch || "detached HEAD"}.`);
  }
}

function assertNoOperationInProgress(runGitCommand) {
  for (const ref of ["MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
    const result = runGitCommand(["rev-parse", "--verify", "--quiet", ref]);
    if (result.status === 0 && result.stdout.trim()) {
      throw new Error(`Git operation in progress (${ref}); resolve it explicitly before publishing.`);
    }
  }
}

function isAncestor(runGitCommand, ancestor, descendant) {
  return runGitCommand(["merge-base", "--is-ancestor", ancestor, descendant]).status === 0;
}

function isRetryablePushRace(result) {
  return /non-fast-forward|fetch first|stale info|remote contains work|tip of your current branch is behind/i.test(
    `${result.stdout}\n${result.stderr}`,
  );
}

function waitMs(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function waitSynchronously(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function isIndexLockContention(result) {
  return /(?:Unable to create|cannot create|lock file .* already exists|index\.lock[^\r\n]*(?:File exists|already exists)|File exists[^\r\n]*index\.lock)/i
    .test(`${result?.stdout ?? ""}\n${result?.stderr ?? ""}`);
}

function runGitWithIndexLockWait(runGitCommand, args, phase, { timeoutMs = CALLER_INDEX_LOCK_TIMEOUT_MS, sleep = waitSynchronously } = {}) {
  const startedAt = performance.now();
  let delayMs = 40;
  while (true) {
    const result = runGitCommand(args);
    if (result.status === 0 || !isIndexLockContention(result)) return result;
    const elapsedMs = performance.now() - startedAt;
    if (elapsedMs >= timeoutMs) {
      throw new Error(`PUBLISH_INDEX_LOCK_TIMEOUT: phase=${phase}; contention=persistent; owner=unknown; path=Git-reported index.lock; elapsedMs=${Math.floor(elapsedMs)}; diagnostic=${(result.stderr || result.stdout).trim()}`);
    }
    sleep(Math.min(delayMs, Math.max(1, timeoutMs - elapsedMs)));
    delayMs = Math.min(500, Math.ceil(delayMs * 1.6));
  }
}

function resolveSinglePushDestination(runGitCommand) {
  const result = runGitCommand(["remote", "get-url", "--push", "--all", "origin"]);
  if (result.status !== 0) {
    throw new Error(`PUBLISH_PUSH_DESTINATION_UNVERIFIED: cannot resolve origin push destinations: ${(result.stderr || result.stdout).trim()}`);
  }
  const destinations = result.stdout.split(/\r?\n/).map((url) => url.trim()).filter(Boolean);
  if (destinations.length !== 1) {
    throw new Error(`PUBLISH_PUSH_DESTINATION_AMBIGUOUS: expected exactly one origin push destination, found ${destinations.length}.`);
  }
  return destinations[0];
}

function readLocalMain(runGitCommand) {
  return {
    head: gitText(runGitCommand, ["rev-parse", "HEAD"]),
    branch: gitText(runGitCommand, ["rev-parse", "refs/heads/main"]),
  };
}

function assertCandidateIsCurrent(runGitCommand, candidateSha, phase) {
  const local = readLocalMain(runGitCommand);
  if (local.head !== candidateSha || local.branch !== candidateSha) {
    throw new Error(
      `Local main changed ${phase}; candidate ${candidateSha} is no longer current `
        + `(HEAD=${local.head}, refs/heads/main=${local.branch}). `
        + "Reconcile the new local commit and its validations before publishing.",
    );
  }
}

function assertLocalMainMatchesCandidate(runGitCommand, phase) {
  const local = readLocalMain(runGitCommand);
  if (local.head !== local.branch) {
    throw new Error(
      `Local main is not aligned ${phase}; HEAD=${local.head}, refs/heads/main=${local.branch}. `
        + "Reconcile local refs explicitly before publishing.",
    );
  }
  return local.head;
}

function reconcileRemoteFastForward(runGitCommand, candidateSha, remoteSha, acquireFinalizationLock) {
  if (!acquireFinalizationLock) throw new Error("PUBLISH_FINALIZATION_LOCK_REQUIRED: fast-forward reconciliation updates the shared checkout and index.");
  const previousLockToken = process.env.CMM_FINALIZATION_LOCK_TOKEN;
  const finalizationLock = acquireFinalizationLock({ candidateSha: remoteSha });
  if (finalizationLock) process.env.CMM_FINALIZATION_LOCK_TOKEN = finalizationLock.token;
  try {
    assertCandidateIsCurrent(runGitCommand, candidateSha, "before remote fast-forward reconciliation");
    moveMainAndCheckout(runGitCommand, candidateSha, remoteSha, "fast-forward");
    const reconciledSha = gitText(runGitCommand, ["rev-parse", "refs/heads/main"]);
    if (!isAncestor(runGitCommand, candidateSha, reconciledSha) || !isAncestor(runGitCommand, remoteSha, reconciledSha)) {
      throw new Error(
        `Remote fast-forward reconciliation produced an unexpected local SHA ${reconciledSha}; `
          + "resolve the refs explicitly before publishing.",
      );
    }
    return reconciledSha;
  } finally {
    if (finalizationLock && !finalizationLock.nested) finalizationLock.release();
    if (previousLockToken === undefined) delete process.env.CMM_FINALIZATION_LOCK_TOKEN;
    else process.env.CMM_FINALIZATION_LOCK_TOKEN = previousLockToken;
  }
}

function moveMainAndCheckout(runGitCommand, currentSha, targetSha, description, lockWaitOptions = {}) {
  const checkout = runGitWithIndexLockWait(runGitCommand, ["read-tree", "-m", "-u", currentSha, targetSha], description, lockWaitOptions);
  if (checkout.status !== 0) {
    throw new Error(`PUBLISH_CHECKOUT_RECONCILIATION_FAILED: ${description} could not update index/worktree without overwriting local changes: ${(checkout.stderr || checkout.stdout).trim()}`);
  }
  const update = runGitCommand(["update-ref", "refs/heads/main", targetSha, currentSha]);
  if (update.status !== 0) {
    const branchSha = gitText(runGitCommand, ["rev-parse", "refs/heads/main"]);
    const recoveryTarget = branchSha === currentSha ? currentSha : branchSha;
    const recovery = runGitCommand(["read-tree", "-m", "-u", targetSha, recoveryTarget]);
    if (recovery.status !== 0) {
      throw new Error(`PUBLISH_CHECKOUT_RECOVERY_FAILED: main advanced to ${branchSha} while reconciling ${description}; preserved local state could not be rebased onto that ref: ${(recovery.stderr || recovery.stdout).trim()}`);
    }
    if (branchSha === currentSha) {
      throw new Error(`PUBLISH_MAIN_REF_UPDATE_FAILED: ${description} checkout/index were restored because refs/heads/main did not advance: ${(update.stderr || update.stdout).trim()}`);
    }
    throw new Error(`Local main advanced during ${description}; checkout and index were reconciled to ${branchSha}.`);
  }
  const headSha = gitText(runGitCommand, ["rev-parse", "HEAD"]);
  const branchSha = gitText(runGitCommand, ["rev-parse", "refs/heads/main"]);
  if (headSha !== targetSha || branchSha !== targetSha) {
    throw new Error(`PUBLISH_CHECKOUT_IDENTITY_MISMATCH: expected HEAD and main ${targetSha}, received HEAD=${headSha}, main=${branchSha}.`);
  }
}

function runMergePreCommitHook(repositoryRoot, treeSha) {
  const configuredHook = path.resolve(repositoryRoot, gitTextAt(repositoryRoot, ["rev-parse", "--git-path", "hooks/pre-commit"]));
  if (!fs.existsSync(configuredHook)) return;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-merge-index-"));
  const indexPath = path.join(directory, "index");
  const env = { ...process.env, GIT_INDEX_FILE: indexPath, GIT_OPTIONAL_LOCKS: "0" };
  try {
    runGitAt(repositoryRoot, ["read-tree", treeSha], { env });
    const result = spawnSync(gitExecutable(), ["hook", "run", "pre-commit"], { cwd: repositoryRoot, env, encoding: "utf8", windowsHide: true });
    if ((result.status ?? 1) !== 0) throw new Error(`PUBLISH_MERGE_PRECOMMIT_FAILED: ${(result.stderr || result.stdout || "existing pre-commit hook failed").trim()}`);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function runMergePostCommitHook(repositoryRoot) {
  const configuredHook = path.resolve(repositoryRoot, gitTextAt(repositoryRoot, ["rev-parse", "--git-path", "hooks/post-commit"]));
  if (!fs.existsSync(configuredHook)) return;
  const result = spawnSync(gitExecutable(), ["hook", "run", "post-commit"], { cwd: repositoryRoot, env: process.env, encoding: "utf8", windowsHide: true });
  if ((result.status ?? 1) !== 0) throw new Error(`PUBLISH_MERGE_POSTCOMMIT_FAILED: ${(result.stderr || result.stdout || "existing post-commit hook failed").trim()}`);
}

function assertMergeTreeConflictFree(localSha, remoteSha, runGitCommand) {
  const merged = runGitCommand(["merge-tree", "--write-tree", localSha, remoteSha]);
  if (merged.status !== 0) {
    const conflicts = (merged.stdout || merged.stderr).trim().slice(0, 2000);
    throw new Error(`PUBLISH_CONTENT_CONFLICT: divergent main histories contain incompatible content; merge-tree reported: ${conflicts || "unknown conflict"}`);
  }
  return merged.stdout.trim().split(/\s+/)[0];
}

function createMergeCommit({ repositoryRoot, localSha, remoteSha, runGitCommand, mergeTreeDropPaths = [] }) {
  const treeResult = assertMergeTreeConflictFree(localSha, remoteSha, runGitCommand);
  let treeSha = treeResult;
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(treeSha)) throw new Error("PUBLISH_MERGE_TREE_UNVERIFIED: merge-tree did not return a full tree SHA.");
  if (mergeTreeDropPaths.length > 0) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-merge-drop-index-"));
    const indexPath = path.join(directory, "index");
    const env = { ...process.env, GIT_INDEX_FILE: indexPath, GIT_OPTIONAL_LOCKS: "0" };
    try {
      runGitAt(repositoryRoot, ["read-tree", treeSha], { env });
      const removals = new Set();
      for (const rawPath of mergeTreeDropPaths) {
        const relative = String(rawPath).replaceAll("\\", "/");
        if (!relative.startsWith("documentation/specs/") || relative.split("/").some((part) => !part || part === "." || part === "..")) {
          throw new Error(`PUBLISH_MERGE_DROP_PATH_INVALID: ${rawPath}`);
        }
        const listed = runGitAt(repositoryRoot, ["ls-files", "-z", "--", relative], { env });
        for (const file of listed.stdout.split("\0").filter(Boolean)) removals.add(file);
      }
      if (removals.size === 0) throw new Error("PUBLISH_MERGE_DROP_PATH_EMPTY: explicit specification paths matched no tracked merge entries.");
      runGitAt(repositoryRoot, ["update-index", "--force-remove", "--", ...removals], { env });
      treeSha = gitTextAt(repositoryRoot, ["write-tree"], { env });
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  }
  runMergePreCommitHook(repositoryRoot, treeSha);
  const mergeFiles = sortedUnique(gitTextAt(repositoryRoot, ["diff", "--name-only", "--no-renames", "-z", localSha, treeSha, "--"], { env: worktreeGitEnv() }).split("\0"));
  const intent = prepareCommitAttributionIntent({ repositoryRoot, parentSha: localSha, parentShas: [localSha, remoteSha], treeSha, files: mergeFiles, scope: "publish-main coordinated merge", evidence: [{ kind: "coordinated-merge", parents: [localSha, remoteSha] }] });
  const message = `Merge origin/main into main\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`;
  const commit = runGitCommand(["commit-tree", treeSha, "-p", localSha, "-p", remoteSha, "-m", message]);
  if (commit.status !== 0) throw new Error(`PUBLISH_MERGE_COMMIT_FAILED: ${(commit.stderr || commit.stdout).trim()}`);
  const mergeSha = commit.stdout.trim();
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(mergeSha)) throw new Error("PUBLISH_MERGE_COMMIT_UNVERIFIED: commit-tree did not return a full SHA.");
  return { mergeSha, treeSha, intentId: intent.intentId };
}

export function validatePushBypassAcknowledgement(output) {
  const text = String(output ?? "");
  if (!/Bypassed rule violations/i.test(text)) return false;
  const headers = [...text.matchAll(/^\s*remote:\s*Bypassed rule violations for ([^\s:]+):\s*$/gim)];
  if (headers.length !== 1 || [...text.matchAll(/Bypassed rule violations/gi)].length !== 1) {
    throw new Error("PUSH_BYPASS_MALFORMED: bypass acknowledgement is present but malformed.");
  }
  if (headers[0][1] !== "refs/heads/main") {
    throw new Error("PUSH_BYPASS_UNEXPECTED_REF: bypass acknowledgement did not target exactly refs/heads/main.");
  }
  const violations = [...text.matchAll(/^\s*remote:\s*-\s*(.+?)\s*$/gim)].map((match) => match[1]);
  if (violations.length !== 1 || violations[0] !== "Cannot update this protected ref.") {
    throw new Error(`PUSH_BYPASS_UNEXPECTED_RULES: only the configured main update rule may be bypassed; received ${violations.join(" | ") || "no listed rule"}.`);
  }
  return true;
}

function classifyUnavailablePublicationValidation(error) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/\b(?:BLOCKED(?:_ACCESS|_ENVIRONMENT|_DECISION)?|HOST_ENVIRONMENT|PENDING|NOT_RUN|MEASUREMENT_UNAVAILABLE|ENOENT|ECONNRESET|ECONNREFUSED|ECONN_TIMEOUT|ETIMEDOUT|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)\b|Coverage proof is missing|Cannot find (?:package|module)/iu.test(message)) {
    return "BLOCKED";
  }
  return null;
}

function isAttributionRejection(error) {
  return /PUBLISH_ATTRIBUTION_(?:MISSING|INVALID|MISMATCH|INTENT_MISSING|INTENT_MISMATCH|INTENT_LATE)/.test(error instanceof Error ? error.message : String(error));
}

function selectLatestAttestedPrefix({ repositoryRoot, remoteSha, candidateSha, runGitCommand, verifyAttributions, log }) {
  try {
    verifyAttributions({ repositoryRoot, remoteSha, candidateSha, runGitCommand });
    return candidateSha;
  } catch (error) {
    if (!isAttributionRejection(error)) throw error;
    const firstParent = runGitCommand(["rev-list", "--first-parent", "--reverse", `${remoteSha}..${candidateSha}`]);
    if (firstParent.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: cannot enumerate first-parent publication prefixes.");
    const prefixes = firstParent.stdout.split(/\r?\n/).map((sha) => sha.trim()).filter(Boolean);
    for (const prefixSha of [...prefixes].reverse()) {
      try {
        verifyAttributions({ repositoryRoot, remoteSha, candidateSha: prefixSha, runGitCommand });
        log(`An unattested descendant blocks ${candidateSha}; selecting the latest attested prefix ${prefixSha} and preserving later commits locally.`);
        return prefixSha;
      } catch (prefixError) {
        if (!isAttributionRejection(prefixError)) throw prefixError;
      }
    }
    const chain = prefixes.length > 0 ? prefixes.join(" -> ") : `${remoteSha}..${candidateSha}`;
    throw new Error(`${error instanceof Error ? error.message : String(error)} Local chain origin/main..main (${remoteSha}..${candidateSha}; ${chain}) has no fully attested prefix. Do not fabricate a retroactive attestation. Preserve local changes and use npm run recover:unpublished-chain -- --manifest=<json> --dry-run only when an original intent is verifiable; if dry-run refuses, stop and request owner resolution.`);
  }
}

export async function publishMain({
  repositoryRoot = process.cwd(),
  runGitCommand = runGit,
  sleep = waitMs,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  backoffMs = DEFAULT_BACKOFF_MS,
  log = console.log,
  coverageGate = null,
  verifyAuthorization = verifyGitHubPushAuthorization,
  expectedRemoteSha = "",
  expectedCandidateSha = "",
  attributedCandidateSha = "",
  attributedCommitShas = [],
  mergeTreeDropPaths = [],
  acquireFinalizationLock = null,
  verifyAttributions = verifyPublishedCommitAttributions,
  reserveAttempt = reservePublicationAttempt,
} = {}) {
  assertMain(runGitCommand);
  assertNoOperationInProgress(runGitCommand);
  let candidateSha = null;
  const attributedCandidate = attributedCandidateSha || expectedCandidateSha;
  let sessionCandidateSha = attributedCandidate || null;
  let sessionCommitShas = null;

  const reserveReconciliation = (attempt, technicalCandidateSha = candidateSha) => {
    if (attempt >= maxAttempts) throw new Error("Publication reconciliation attempts exhausted.");
    reserveAttempt({ repositoryRoot, candidateSha: sessionCandidateSha, baseSha: "reconciliation", operation: "reconcile", maxAttempts: maxAttempts - 1,
      technicalCandidateSha, attributedCommitShas: sessionCommitShas });
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const fetchStartedAt = performance.now();
    const fetch = runGitCommand(["fetch", "origin", "main"]);
    logElapsed("PUBLISH_FETCH", fetchStartedAt);
    if (fetch.status !== 0) {
      throw new Error(`git fetch origin main failed: ${(fetch.stderr || fetch.stdout).trim()}`);
    }

    const currentCandidateSha = assertLocalMainMatchesCandidate(runGitCommand, "when establishing or refreshing the candidate");
    if (expectedCandidateSha && currentCandidateSha !== expectedCandidateSha) {
      throw new Error(`DEPLOY_CANDIDATE_CHANGED: validated candidate ${expectedCandidateSha}, found ${currentCandidateSha}.`);
    }
    if (sessionCommitShas === null) {
      const resumed = !sessionCandidateSha ? resolvePublicationSession({ repositoryRoot, technicalCandidateSha: currentCandidateSha }) : null;
      sessionCandidateSha ??= resumed?.candidateSha ?? currentCandidateSha;
      sessionCommitShas = [...new Set([...attributedCommitShas, ...(resumed?.commitShas ?? []), sessionCandidateSha])];
      if (sessionCommitShas.some((sha) => !isAncestor(runGitCommand, sha, sessionCandidateSha))) {
        throw new Error("PUBLISH_SESSION_ATTRIBUTION_INVALID: an attributed commit is outside the frozen candidate.");
      }
      log(`SESSION_CANDIDATE_SHA: ${sessionCandidateSha}; ATTRIBUTED_COMMITS: ${sessionCommitShas.join(",")}`);
    }
    if (candidateSha !== currentCandidateSha) {
      if (sessionCandidateSha && !isAncestor(runGitCommand, sessionCandidateSha, currentCandidateSha)) {
        throw new Error(`PUBLISH_LOCAL_CANDIDATE_DIVERGED: ${currentCandidateSha} does not contain attributed candidate ${sessionCandidateSha}.`);
      }
      if (candidateSha === null && sessionCandidateSha && sessionCandidateSha !== currentCandidateSha) {
        verifyAttributions({ repositoryRoot, remoteSha: sessionCandidateSha, candidateSha: currentCandidateSha, runGitCommand });
      }
      if (candidateSha !== null && currentCandidateSha !== candidateSha) {
        if (!isAncestor(runGitCommand, candidateSha, currentCandidateSha)) {
          throw new Error(`PUBLISH_LOCAL_CANDIDATE_DIVERGED: ${currentCandidateSha} does not descend from ${candidateSha}.`);
        }
        verifyAttributions({ repositoryRoot, remoteSha: candidateSha, candidateSha: currentCandidateSha, runGitCommand });
      }
      if (candidateSha !== null) log(`Local main advanced compatibly during validation; recalculating candidate ${currentCandidateSha}.`);
      candidateSha = currentCandidateSha;
    }

    const remoteSha = gitText(runGitCommand, ["rev-parse", "origin/main"]);
    if (candidateSha === remoteSha) {
      log(`main already converged at candidate ${candidateSha}.`);
      return sessionCandidateSha;
    }
    if (expectedRemoteSha && remoteSha !== expectedRemoteSha) {
      throw new Error(`origin/main changed during DEPLOY publication: expected ${expectedRemoteSha}, found ${remoteSha}.`);
    }

    if (!isAncestor(runGitCommand, remoteSha, candidateSha)) {
      if (expectedRemoteSha || expectedCandidateSha) {
        throw new Error(`origin/main is not the validated DEPLOY base ${expectedRemoteSha}; publication is blocked.`);
      }
      if (isAncestor(runGitCommand, candidateSha, remoteSha)) {
        verifyAttributions({ repositoryRoot, remoteSha: candidateSha, candidateSha: remoteSha, runGitCommand });
        candidateSha = reconcileRemoteFastForward(runGitCommand, candidateSha, remoteSha, acquireFinalizationLock);
        log(`Attributed task candidate ${sessionCandidateSha} is already reachable from origin/main; reconciled local main to ${candidateSha}.`);
        return sessionCandidateSha;
      } else {
        assertMergeTreeConflictFree(candidateSha, remoteSha, runGitCommand);
        const sharedBase = gitText(runGitCommand, ["merge-base", candidateSha, remoteSha]);
        verifyAttributions({ repositoryRoot, remoteSha: sharedBase, candidateSha: remoteSha, runGitCommand });
        const localSha = candidateSha;
        if (!acquireFinalizationLock) throw new Error("PUBLISH_MERGE_FINALIZATION_LOCK_REQUIRED: cannot advance main to a merge candidate without the shared publication lock.");
        const previousLockToken = process.env.CMM_FINALIZATION_LOCK_TOKEN;
        const finalizationLock = acquireFinalizationLock({ candidateSha: localSha });
        if (finalizationLock) process.env.CMM_FINALIZATION_LOCK_TOKEN = finalizationLock.token;
        let createdMergeSha;
        try {
          const { mergeSha, treeSha, intentId } = createMergeCommit({ repositoryRoot, localSha, remoteSha, runGitCommand, mergeTreeDropPaths });
          createdMergeSha = mergeSha;
          const mergeFetch = runGitCommand(["fetch", "origin", "main"]);
          if (mergeFetch.status !== 0) throw new Error(`Merge finalization fetch failed: ${(mergeFetch.stderr || mergeFetch.stdout).trim()}`);
          const latestLocal = assertLocalMainMatchesCandidate(runGitCommand, "before merge candidate ref update");
          const latestRemote = gitText(runGitCommand, ["rev-parse", "origin/main"]);
          if (latestLocal !== localSha || latestRemote !== remoteSha) {
            log("A writer advanced a parent during merge preparation; rebuilding the isolated merge candidate.");
            reserveReconciliation(attempt, latestLocal);
            continue;
          }
          const mergeIdentity = gitText(runGitCommand, ["rev-list", "--parents", "-n", "1", mergeSha]).split(/\s+/);
          const verifiedTreeSha = gitText(runGitCommand, ["rev-parse", `${mergeSha}^{tree}`]);
          if (mergeIdentity[0] !== mergeSha || JSON.stringify(mergeIdentity.slice(1)) !== JSON.stringify([localSha, remoteSha]) || verifiedTreeSha !== treeSha) {
            throw new Error("PUBLISH_MERGE_IDENTITY_MISMATCH: created merge commit identity differs from the verified candidate.");
          }
          try {
            finalizeMergeCommitAttribution({ repositoryRoot, commitSha: mergeSha, intentId, publisher: "publish-main coordinated merge", evidence: [{ kind: "parent-attribution-inheritance", parents: [localSha, remoteSha] }] });
          } catch (error) {
            throw new Error(`PUBLISH_MERGE_ATTRIBUTION_FAILED: ${error instanceof Error ? error.message : String(error)}`);
          }
          try { moveMainAndCheckout(runGitCommand, localSha, mergeSha, "merge finalization"); }
          catch (error) {
            if (/Local main advanced during merge finalization/.test(error instanceof Error ? error.message : String(error))) {
              log("Local main advanced during merge finalization; rebuilding from the current refs.");
              reserveReconciliation(attempt);
              continue;
            }
            throw error;
          }
          runMergePostCommitHook(repositoryRoot);
        } finally {
          if (finalizationLock && !finalizationLock.nested) finalizationLock.release();
          if (previousLockToken === undefined) delete process.env.CMM_FINALIZATION_LOCK_TOKEN;
          else process.env.CMM_FINALIZATION_LOCK_TOKEN = previousLockToken;
        }
        log(`Created attributed two-parent merge candidate ${createdMergeSha}; revalidating the exact candidate.`);
        reserveReconciliation(attempt, createdMergeSha);
        continue;
      }
    }

    assertCandidateIsCurrent(runGitCommand, candidateSha, "immediately before push");
    const attributionStartedAt = performance.now();
    const attestedCandidateSha = selectLatestAttestedPrefix({ repositoryRoot, remoteSha, candidateSha, runGitCommand, verifyAttributions, log });
    if (expectedCandidateSha && attestedCandidateSha !== expectedCandidateSha) throw new Error("DEPLOY_CANDIDATE_CHANGED: cannot publish an alternate prefix.");
    let publishSha = attestedCandidateSha;
    if (coverageGate) {
      const coverageStartedAt = performance.now();
      try {
        const coverage = coverageGate({ candidateSha: attestedCandidateSha, baseRef: remoteSha, runGitCommand });
        if (coverage?.publishCandidateSha) {
          if (coverage.publishCandidateSha === remoteSha || !isAncestor(runGitCommand, remoteSha, coverage.publishCandidateSha) || !isAncestor(runGitCommand, coverage.publishCandidateSha, attestedCandidateSha)) {
            throw new Error("PUBLISH_VALIDATED_PREFIX_INVALID: selected candidate is not a non-empty prefix of the current push range.");
          }
          publishSha = coverage.publishCandidateSha;
          if (expectedCandidateSha && publishSha !== expectedCandidateSha) throw new Error("DEPLOY_CANDIDATE_CHANGED: publication cannot select a different prefix.");
          log(`A later local commit is blocked at ${coverage.blockedAtSha ?? candidateSha}: ${coverage.blockedReason ?? "required validation failed"}; publishing validated prefix ${publishSha} and preserving the remaining commits locally.`);
        }
        logElapsed("PUBLISH_COVERAGE_GATE", coverageStartedAt);
        log(`Required validation passed for publication candidate ${publishSha}.`);
      } catch (error) {
        const status = classifyUnavailablePublicationValidation(error);
        if (status !== "BLOCKED") throw error;
        logElapsed("PUBLISH_COVERAGE_GATE", coverageStartedAt);
        log(`PUBLISH_VALIDATION_${status}: ${error instanceof Error ? error.message : String(error)}; continuing with Git publication. Complementary validation remains outstanding.`);
      }
    }
    const rangeResult = runGitCommand(["rev-list", "--reverse", `${remoteSha}..${publishSha}`]);
    if (rangeResult.status !== 0) throw new Error("PUBLISH_QUEUE_UNVERIFIED: cannot inventory the current publication range.");
    verifyAttributions({ repositoryRoot, remoteSha, candidateSha: publishSha, runGitCommand });
    logElapsed("PUBLISH_COMMIT_ATTRIBUTION", attributionStartedAt);
    const pushUrl = resolveSinglePushDestination(runGitCommand);
    const authorizationStartedAt = performance.now();
    const publisherAuthorization = await verifyAuthorization({ pushUrl, candidateSha: publishSha, remoteSha, targetRef: "refs/heads/main" });
    logElapsed("PUBLISH_AUTHORIZATION", authorizationStartedAt);
    const previousLockToken = process.env.CMM_FINALIZATION_LOCK_TOKEN;
    const finalizationLock = acquireFinalizationLock?.({ candidateSha: publishSha });
    if (finalizationLock) process.env.CMM_FINALIZATION_LOCK_TOKEN = finalizationLock.token;
    let retryAfterFinalization = false;
    try {
      const finalFetch = runGitCommand(["fetch", "origin", "main"]);
      if (finalFetch.status !== 0) throw new Error(`Finalization fetch failed: ${(finalFetch.stderr || finalFetch.stdout).trim()}`);
      const lockedCandidateSha = assertLocalMainMatchesCandidate(runGitCommand, "after acquiring publication finalization");
      if (lockedCandidateSha !== candidateSha) {
        if (expectedCandidateSha) throw new Error(`DEPLOY_CANDIDATE_CHANGED: validated candidate ${expectedCandidateSha}, found ${lockedCandidateSha}.`);
        log(`Local main advanced before finalization; inspecting ${lockedCandidateSha} on the next attempt.`);
        reserveReconciliation(attempt, lockedCandidateSha);
        continue;
      }
      const lockedRemoteSha = gitText(runGitCommand, ["rev-parse", "origin/main"]);
      if (lockedRemoteSha !== remoteSha) {
        if (expectedRemoteSha) throw new Error(`origin/main changed during DEPLOY publication: expected ${expectedRemoteSha}, found ${lockedRemoteSha}.`);
        if (lockedRemoteSha === candidateSha) {
          log(`main already converged at candidate ${candidateSha} during finalization.`);
          return sessionCandidateSha;
        }
        log(`origin/main advanced during validation; recalculating candidate requirements from ${lockedRemoteSha}.`);
        reserveReconciliation(attempt);
        continue;
      }
      if (resolveSinglePushDestination(runGitCommand) !== pushUrl) {
        throw new Error("PUBLISH_PUSH_DESTINATION_CHANGED: origin push destination changed during authorization verification.");
      }
      const pushStartedAt = performance.now();
      reserveAttempt({
        repositoryRoot,
        candidateSha: sessionCandidateSha,
        baseSha: remoteSha,
        maxAttempts,
        technicalCandidateSha: publishSha,
        attributedCommitShas: sessionCommitShas,
      });
      const push = runGitCommand(["push", "origin", `${publishSha}:refs/heads/main`]);
      logElapsed("PUBLISH_PUSH_WITH_HOOKS", pushStartedAt);
      const pushOutput = `${push.stdout ?? ""}\n${push.stderr ?? ""}`;
      const authorizedUpdateBypass = validatePushBypassAcknowledgement(pushOutput);
      if (authorizedUpdateBypass) log("GitHub acknowledged the configured main update ruleset bypass; pre-push guards remain mandatory.");
      if (push.status === 0) {
      const verifyFetchStartedAt = performance.now();
      const verifyFetch = runGitCommand(["fetch", "origin", "main"]);
      logElapsed("PUBLISH_POST_PUSH_FETCH", verifyFetchStartedAt);
      if (verifyFetch.status !== 0) {
        throw new Error(`Post-push fetch failed: ${(verifyFetch.stderr || verifyFetch.stdout).trim()}`);
      }

      const publishedSha = gitText(runGitCommand, ["rev-parse", "origin/main"]);
      if (publishedSha === publishSha) {
        try { recordPublicationProvenance({ repositoryRoot, candidateSha: publishSha, commitShas: rangeResult.stdout.split(/\r?\n/).filter(Boolean), publisher: publisherAuthorization?.login ?? publisherAuthorization?.username ?? "unknown" }); }
        catch (error) { log(`Publication metadata was not recorded after successful push: ${error instanceof Error ? error.message : String(error)}`); }
        if (publishSha !== candidateSha) {
          log(`Published validated prefix ${publishSha}; later commits remain local for diagnosis and repair.`);
        } else {
          log(`Published main at candidate ${publishSha}.`);
        }
        return isAncestor(runGitCommand, sessionCandidateSha, publishSha) ? sessionCandidateSha : publishSha;
      }

      if (isAncestor(runGitCommand, publishSha, publishedSha)) {
        verifyAttributions({ repositoryRoot, remoteSha: publishSha, candidateSha: publishedSha, runGitCommand });
        const localAfterPush = assertLocalMainMatchesCandidate(runGitCommand, "after push verification");
        if (publishSha === candidateSha && localAfterPush === candidateSha) {
          reconcileRemoteFastForward(runGitCommand, candidateSha, publishedSha, acquireFinalizationLock);
        }
        log(`Published ${publishSha}; verified remote advancement to ${publishedSha} without changing the attributed candidate.`);
        return isAncestor(runGitCommand, sessionCandidateSha, publishedSha) ? sessionCandidateSha : publishSha;
      }

      throw new Error("origin/main advanced to an incompatible SHA after push; resolve the divergence explicitly before publishing.");
      }

      if (!isRetryablePushRace(push) || attempt === maxAttempts) {
        throw new Error(`git push candidate ${candidateSha}:refs/heads/main failed: ${(push.stderr || push.stdout).trim()}`);
      }

      retryAfterFinalization = true;
    } finally {
      if (finalizationLock && !finalizationLock.nested) finalizationLock.release();
      if (previousLockToken === undefined) delete process.env.CMM_FINALIZATION_LOCK_TOKEN;
      else process.env.CMM_FINALIZATION_LOCK_TOKEN = previousLockToken;
    }
    if (retryAfterFinalization) {
      log(`Concurrent push detected; waiting before retry ${attempt + 1}/${maxAttempts}.`);
      await sleep(backoffMs * attempt);
    }
  }

  throw new Error("Publication retries exhausted.");
}

export function runCandidateCoverageGate({ candidateSha, baseRef, repositoryRoot = process.cwd(), runCommand = spawnSync } = {}) {
  if (!candidateSha || !baseRef) throw new Error("PUBLISH_COVERAGE_IDENTITY_REQUIRED: candidate and base refs are required.");
  const runNode = (args, label, sha = candidateSha) => {
    const result = runCommand(process.execPath, args, {
      cwd: repositoryRoot,
      env: {
        ...process.env,
        CMM_CANONICAL_REPO_ROOT: repositoryRoot,
        CMM_COVERAGE_PUBLICATION_ROOT: path.join(repositoryRoot, "artifacts/coverage-publication"),
        CMM_COVERAGE_BASE_SHA: baseRef,
      },
      encoding: "utf8",
      windowsHide: true,
    });
    if ((result.status ?? 1) !== 0) {
      const detail = [result.stderr, result.stdout].filter(Boolean).join("\n").trim();
      throw new Error(`${label} failed for candidate ${sha} on base ${baseRef}.${detail ? `\n${detail}` : ""}`);
    }
    return result;
  };
  const validate = (sha) => {
    const scope = runNode([
      "scripts/ci/coverage-publication.mjs",
      `--candidate-ref=${sha}`,
      `--base-ref=${baseRef}`,
      "--print-web-runtime-files",
    ], "Coverage scope derivation", sha);
    const scopeOutput = String(scope.stdout ?? "").trim().split(/\r?\n/).at(-1) ?? "";
    const files = JSON.parse(scopeOutput);
    if (!Array.isArray(files)) throw new Error("PUBLISH_COVERAGE_SCOPE_INVALID: expected a JSON file list.");
    if (files.length > 0) {
      runNode([
        "scripts/ci/run-dynamic-candidate-check.mjs",
        `--ref=${sha}`,
        "--command=node",
        "--dependency-mode=reuse",
        "--",
        "scripts/ci/run-targeted-web-coverage.mjs",
        `--base-ref=${baseRef}`,
      ], "Final candidate behavioral and V8 validation", sha);
    } else {
      runNode([
        "scripts/ci/coverage-publication.mjs",
        `--candidate-ref=${sha}`,
        `--base-ref=${baseRef}`,
      ], "Coverage publication gate", sha);
    }
    return files;
  };
  try {
    return { candidateSha, baseRef, files: validate(candidateSha) };
  } catch (candidateError) {
    const failureText = candidateError instanceof Error ? candidateError.message : String(candidateError);
    if (/HOST_ENVIRONMENT|ENOENT|ECONN(?:RESET|REFUSED|TIMEOUT)|ETIMEDOUT|network|TLS|certificate|spawn .*ENOENT|timed? out|interrupted|lock timeout|materializ(?:e|ation).*failed/i.test(failureText)) {
      throw candidateError;
    }
    const inventory = spawnSync(gitExecutable(), ["rev-list", "--reverse", "--topo-order", `${baseRef}..${candidateSha}`], { cwd: repositoryRoot, encoding: "utf8", windowsHide: true });
    if ((inventory.status ?? 1) !== 0) throw candidateError;
    const commits = String(inventory.stdout ?? "").split(/\r?\n/).map((sha) => sha.trim()).filter(Boolean);
    const publishableCommits = commits.filter((sha) => {
      const ancestry = spawnSync(gitExecutable(), ["merge-base", "--is-ancestor", baseRef, sha], { cwd: repositoryRoot, encoding: "utf8", windowsHide: true });
      if (ancestry.status === 0) return true;
      if (ancestry.status === 1) return false;
      throw new Error(`PUBLISH_COVERAGE_ANCESTRY_UNVERIFIED: could not verify that ${sha} descends from ${baseRef}.`);
    });
    let publishCandidateSha = null;
    let publishFiles = [];
    const failedPrefixes = new Map();
    for (const sha of publishableCommits.filter((sha) => sha !== candidateSha).reverse().slice(0, MAX_FALLBACK_COVERAGE_VALIDATIONS)) {
      try {
        // The canonical coverage runner checks for a compatible persisted
        // proof before it starts a fresh behavioral/coverage run.
        publishFiles = validate(sha);
        publishCandidateSha = sha;
        break;
      } catch (error) {
        failedPrefixes.set(sha, error instanceof Error ? error.message : String(error));
      }
    }
    if (!publishCandidateSha) throw candidateError;
    const publishedPrefixIndex = publishableCommits.indexOf(publishCandidateSha);
    const blockedAtSha = publishableCommits[publishedPrefixIndex + 1] ?? candidateSha;
    const blockedReason = failedPrefixes.get(blockedAtSha)
      ?? (candidateError instanceof Error ? candidateError.message : String(candidateError));
    return { candidateSha, baseRef, files: publishFiles, publishCandidateSha, blockedCandidateSha: candidateSha, blockedAtSha, blockedReason };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mergeTreeDropPaths = [];
  for (let index = 2; index < process.argv.length; index += 1) {
    const argument = process.argv[index];
    const dropPath = argument === "--merge-drop-spec-path" ? process.argv[++index] : argument.startsWith("--merge-drop-spec-path=") ? argument.slice("--merge-drop-spec-path=".length) : null;
    if (dropPath !== null) { mergeTreeDropPaths.push(dropPath); continue; }
  }
  try { diagnosePhantomCallerIndexDeletions(); }
  catch (error) { console.warn(`[PUBLISH_INDEX_DIAGNOSTIC_UNAVAILABLE] ${error instanceof Error ? error.message : String(error)}; publication continues without changing the index.`); }
  publishMain({
    maxAttempts: Number(process.env.CMM_PUBLISH_MAX_ATTEMPTS ?? DEFAULT_MAX_ATTEMPTS),
    backoffMs: Number(process.env.CMM_PUBLISH_BACKOFF_MS ?? DEFAULT_BACKOFF_MS),
    mergeTreeDropPaths,
    acquireFinalizationLock: ({ candidateSha }) => acquirePublicationFinalizationLock({
      candidateSha,
      onWait: ({ ownerPid, ownerCandidateSha, timeoutMs }) => console.warn(`[PUBLISH_FINALIZATION_LOCK_WAIT] waiting up to ${timeoutMs}ms for pid=${ownerPid} candidate=${ownerCandidateSha}; contender=${candidateSha}.`),
    }),
  }).catch((error) => {
    console.error(`PUBLISH_MAIN_BLOCKED: ${error.message}`);
    process.exitCode = 1;
  });
}
