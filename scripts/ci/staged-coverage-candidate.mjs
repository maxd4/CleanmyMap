import { execFileSync } from "node:child_process";
import { gitExecutable } from "./git-executable.mjs";

function git(repositoryRoot, args, options = {}) {
  return execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], ...options }).trim();
}

export function captureStagedCoverageCandidate({ repositoryRoot = process.cwd() } = {}) {
  const baseSha = git(repositoryRoot, ["rev-parse", "--verify", "HEAD^{commit}"]);
  const stagedFiles = git(repositoryRoot, ["diff", "--cached", "--name-only", "--diff-filter=ACMRTUXB", "--"])
    .split(/\r?\n/).map((file) => file.replaceAll("\\", "/").trim()).filter(Boolean).sort();
  if (stagedFiles.length === 0) return { required: false, reason: "NO_STAGED_FILES" };

  const treeSha = git(repositoryRoot, ["write-tree"]);
  const candidateSha = git(repositoryRoot, ["commit-tree", treeSha, "-p", baseSha], {
    // A dangling commit object lets existing DYNAMIC_CANDIDATE tooling
    // validate the staged tree without moving a ref or reading WORKTREE_LIVE.
    input: "Staged coverage candidate\n",
    env: { ...process.env, GIT_AUTHOR_NAME: "CleanMyMap staged coverage", GIT_AUTHOR_EMAIL: "codex@localhost", GIT_COMMITTER_NAME: "CleanMyMap staged coverage", GIT_COMMITTER_EMAIL: "codex@localhost", GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" },
  });
  const runtimeDiff = git(repositoryRoot, ["diff-tree", "--no-commit-id", "--name-only", "--diff-filter=ACMRTUXB", "-r", candidateSha, "--"])
    .split(/\r?\n/).filter(Boolean);
  const webRuntimeFiles = runtimeDiff.filter((file) => /^apps\/web\/src\/.*\.(?:js|jsx|ts|tsx)$/i.test(file)
    && !/\.test\.(?:js|jsx|ts|tsx)$/i.test(file)
    && !/\.d\.ts$/i.test(file));
  const dependencyManifests = ["package.json", "package-lock.json", "apps/web/package.json", "apps/web/package-lock.json"];
  const dependencyMode = dependencyManifests.some((file) => stagedFiles.includes(file)) ? "isolated" : "reuse";
  return {
    required: webRuntimeFiles.length > 0,
    reason: webRuntimeFiles.length > 0 ? "WEB_RUNTIME_STAGED" : "NO_WEB_RUNTIME_STAGED",
    baseSha,
    candidateSha,
    treeSha,
    stagedFiles,
    webRuntimeFiles,
    dependencyMode,
  };
}

export function assertStagedCoverageCandidateStable({ repositoryRoot = process.cwd(), candidate } = {}) {
  if (!candidate?.required) return true;
  const head = git(repositoryRoot, ["rev-parse", "--verify", "HEAD^{commit}"]);
  const tree = git(repositoryRoot, ["write-tree"]);
  if (head !== candidate.baseSha || tree !== candidate.treeSha) {
    throw new Error("STAGED_COVERAGE_CANDIDATE_CHANGED: HEAD or staged index changed during coverage validation.");
  }
  return true;
}
