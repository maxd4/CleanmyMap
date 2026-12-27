import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { gitExecutable } from "./git-executable.mjs";
import { readFileNoFollowSync } from "./safe-paths.mjs";

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_BACKOFF_MS = 1_000;
export const CALLER_INDEX_LOCK_TIMEOUT_MS = 120_000;
export const MAX_FALLBACK_COVERAGE_VALIDATIONS = 4;
const GENERATED_CANDIDATE_PATHS = Object.freeze([
  /(^|\/)artifacts\//,
  /(^|\/)coverage\//,
  /(^|\/)\.next(?:-|\/)/,
  /(^|\/)(?:dist|build|playwright-report|test-results)\//,
  /(^|\/)\.vercel\//,
]);

export function logElapsed(label, startedAt) {
  console.log(`${label}_SECONDS: ${((performance.now() - startedAt) / 1000).toFixed(3)}`);
}

export function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

export function sortedUnique(files = []) {
  return [...new Set(files.map(normalizePath).filter(Boolean))].sort((left, right) => left.localeCompare(right, "en"));
}

export function runGitAt(repositoryRoot, args, { env = process.env, allowFailure = false, input } = {}) {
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

export function gitTextAt(repositoryRoot, args, options = {}) {
  return runGitAt(repositoryRoot, args, options).stdout.trim();
}

export function worktreeGitEnv() {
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

export function inventoryWorktree(repositoryRoot) {
  const env = worktreeGitEnv();
  const tracked = gitTextAt(repositoryRoot, ["diff", "--name-only", "--no-renames", "HEAD", "--"], { env });
  const staged = gitTextAt(repositoryRoot, ["diff", "--cached", "--name-only", "--no-renames", "--"], { env });
  const untracked = gitTextAt(repositoryRoot, ["ls-files", "--others", "--exclude-standard"], { env });
  return sortedUnique(`${tracked}\n${staged}\n${untracked}`.split(/\r?\n/));
}

export function hasGeneratedPath(file) {
  return GENERATED_CANDIDATE_PATHS.some((pattern) => pattern.test(normalizePath(file)));
}

export function createTemporaryIndex(repositoryRoot, baseSha) {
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

export function stageCandidateIntoIndex(repositoryRoot, index, candidateFiles, candidatePatch) {
  if (candidateFiles.length === 0) throw new Error("DEPLOY publication requires at least one attributed candidate file.");
  if (typeof candidatePatch !== "string" || !candidatePatch.trim()) throw new Error("DEPLOY_PUBLICATION_PATCH_REQUIRED: provide the exact attributed patch for this lot.");
  runGitAt(repositoryRoot, ["apply", "--cached", "--binary", "--whitespace=nowarn", "-"], { env: index.env, input: candidatePatch });
  const treeSha = gitTextAt(repositoryRoot, ["write-tree"], { env: index.env });
  return { treeSha, env: index.env };
}

export function candidateFingerprint(repositoryRoot, candidateFiles) {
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


export function waitMs(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function waitSynchronously(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}
