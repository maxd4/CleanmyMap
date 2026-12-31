import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  captureWorktreeCandidate,
  commitCandidate as commitCandidateImpl,
  diagnosePhantomCallerIndexDeletions,
  makeCandidateRevalidationError,
  publishMain as publishMainImpl,
  preserveCallerIndexBeforeRecovery,
  runCandidateCoverageGate,
  validatePushBypassAcknowledgement,
  verifyCallerIndexRecoverySnapshot,
} from "./publish-main.mjs";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { verifyGitHubPushAuthorization } from "./github-push-authorization.mjs";
import { removePathWithRetry } from "./validation-evidence.mjs";
import { prepareCommitAttributionIntent, readCommitAttributionIntent, readCommitProvenance, readPublicationQueue, recoverPostCommitAttribution } from "./publish-commit-attribution.mjs";
import { reservePublicationAttempt } from "./validation-investigation-state.mjs";

let fixtureTemplate;

function commitCandidate(options) {
  const runCommand = options.runCommand ?? (() => ({ status: 0, stdout: "LOT_QUALITY_EVIDENCE_JSON={\"exemptedFindings\":[],\"warnings\":[]}\n", stderr: "" }));
  return commitCandidateImpl({ ...options, runCommand, qualityDeltaExemptionReason: options.qualityDeltaExemptionReason ?? "isolated publisher unit fixture" });
}

test.after(() => { if (fixtureTemplate) removePathWithRetry(fixtureTemplate, { recursive: true }); });

function fixtureRepository() {
  if (!fixtureTemplate) {
    fixtureTemplate = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-template-"));
    execFileSync("git", ["init", "--initial-branch=main", "--quiet"], { cwd: fixtureTemplate });
    execFileSync("git", ["config", "core.autocrlf", "false"], { cwd: fixtureTemplate });
    execFileSync("git", ["config", "user.name", "CleanMyMap fixture"], { cwd: fixtureTemplate });
    execFileSync("git", ["config", "user.email", "fixture@cleanmymap.local"], { cwd: fixtureTemplate });
    fs.mkdirSync(path.join(fixtureTemplate, "apps", "web", "src"), { recursive: true });
    fs.writeFileSync(path.join(fixtureTemplate, "README.md"), "baseline\n");
    execFileSync("git", ["add", "--", "."], { cwd: fixtureTemplate });
    execFileSync("git", ["commit", "--quiet", "-m", "baseline"], { cwd: fixtureTemplate });
  }
  // Each test owns a complete, independently mutable Git directory and worktree.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-candidate-"));
  try { fs.cpSync(fixtureTemplate, root, { recursive: true }); }
  catch (error) { removePathWithRetry(root, { recursive: true }); throw error; }
  return root;
}

function exactCandidatePatch(repositoryRoot, candidateFiles) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-explicit-patch-"));
  const indexPath = path.join(directory, "index");
  const env = { ...process.env, GIT_INDEX_FILE: indexPath };
  try {
    execFileSync("git", ["read-tree", "HEAD"], { cwd: repositoryRoot, env });
    try { execFileSync("git", ["add", "--", ...candidateFiles], { cwd: repositoryRoot, env }); }
    catch { return ""; }
    return execFileSync("git", ["diff", "--binary", "--full-index", "--cached", "HEAD", "--", ...candidateFiles], { cwd: repositoryRoot, env, encoding: "utf8" });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function captureCandidate(options) {
  const candidateFiles = options.candidateFiles ?? [];
  return captureWorktreeCandidate({ ...options, candidatePatch: options.candidatePatch ?? exactCandidatePatch(options.repositoryRoot, candidateFiles) });
}

function fakeGit({
  pushResults = [{ status: 0, stdout: "", stderr: "" }],
  local = "candidate",
  remote = "base",
  parents = { candidate: "base" },
  onFetch,
  onHeadRead,
  onPush,
  changedFiles = ["AGENTS.md"],
  commitFiles = {},
  pushDestinations = ["https://github.com/maxd4/CleanMyMap.git"],
} = {}) {
  const calls = [];
  const state = { local, branch: local, remote };
  const graph = new Map(Object.entries(parents));
  let headReads = 0;
  let pushIndex = 0;
  let pushDestinationReads = 0;

  const isAncestor = (ancestor, descendant) => {
    const visited = new Set();
    let current = descendant;
    while (current && !visited.has(current)) {
      if (current === ancestor) return true;
      visited.add(current);
      current = graph.get(current);
    }
    return false;
  };

  const runGitCommand = (args) => {
    calls.push(args);
    if (args[0] === "branch") return { status: 0, stdout: "main\n", stderr: "" };
    if (args[0] === "remote" && args[1] === "get-url" && args[2] === "--push" && args[3] === "--all" && args[4] === "origin") {
      pushDestinationReads += 1;
      const destinations = typeof pushDestinations === "function" ? pushDestinations(pushDestinationReads) : pushDestinations;
      return { status: 0, stdout: `${destinations.join("\n")}\n`, stderr: "" };
    }
    if (args[0] === "rev-parse" && args[1] === "--verify") return { status: 1, stdout: "", stderr: "" };
    if (args[0] === "fetch") {
      onFetch?.({ fetchCount: calls.filter((entry) => entry[0] === "fetch").length, state });
      return { status: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "rev-parse" && args[1] === "HEAD") {
      headReads += 1;
      onHeadRead?.({ headReads, state });
      return { status: 0, stdout: `${state.local}\n`, stderr: "" };
    }
    if (args[0] === "rev-parse" && args[1] === "refs/heads/main") {
      return { status: 0, stdout: `${state.branch}\n`, stderr: "" };
    }
    if (args[0] === "rev-parse" && args[1] === "origin/main") {
      return { status: 0, stdout: `${state.remote}\n`, stderr: "" };
    }
    if (args[0] === "merge-base" && args[1] === "--is-ancestor") {
      return { status: isAncestor(args[2], args[3]) ? 0 : 1, stdout: "", stderr: "" };
    }
    if (args[0] === "rev-list" && args[1] === "--reverse") {
      const [base, tip] = args[2].split("..");
      const commits = [];
      let current = tip;
      while (current && current !== base) {
        commits.unshift(current);
        current = graph.get(current);
      }
      return { status: current === base ? 0 : 1, stdout: `${commits.join("\n")}\n`, stderr: "" };
    }
    if (args[0] === "rev-list" && args[1] === "--parents") {
      const sha = args.at(-1);
      const parent = graph.get(sha);
      return { status: 0, stdout: `${sha}${parent ? ` ${parent}` : ""}\n`, stderr: "" };
    }
    if (args[0] === "show" && args[1] === "-s") {
      const sha = args.at(-1);
      const parent = graph.get(sha) ?? "";
      return { status: 0, stdout: [sha, parent, `tree-${sha}`, "Git Writer", "writer@example.invalid", "Committer", "committer@example.invalid", "2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z"].join("\0"), stderr: "" };
    }
    if (args[0] === "show" && args[1] === "--remerge-diff") return { status: 0, stdout: "", stderr: "" };
    if (args[0] === "diff-tree") {
      const sha = args.at(-2);
      const paths = commitFiles[sha] ?? changedFiles;
      return { status: 0, stdout: `${paths.join("\0")}\0`, stderr: "" };
    }
    if (args[0] === "merge" && args[1] === "--ff-only") {
      state.local = state.remote;
      state.branch = state.remote;
      return { status: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "read-tree" && args[1] === "-m" && args[2] === "-u") return { status: 0, stdout: "", stderr: "" };
    if (args[0] === "update-ref" && args[1] === "refs/heads/main") {
      if (state.branch !== args[3]) return { status: 1, stdout: "", stderr: "reference changed" };
      state.local = args[2];
      state.branch = args[2];
      return { status: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "merge-tree" && args[1] === "--write-tree") return { status: 1, stdout: "CONFLICT (content): README.md", stderr: "" };
    if (args[0] === "push") {
      const result = pushResults[pushIndex] ?? pushResults.at(-1);
      pushIndex += 1;
      if (result.status === 0) state.remote = args[2].split(":", 1)[0];
      onPush?.({ pushIndex, state });
      return result;
    }
    throw new Error(`Unexpected fake git call: ${args.join(" ")}`);
  };

  return { calls, state, runGitCommand };
}

function publishMain(options = {}) {
  // State-machine fixtures stub attestation inventory; tests of the real
  // publication boundary use publishMainImpl without this override.
  return publishMainImpl({ verifyAttributions: () => [], verifyAuthorization: async () => ({ login: "publisher" }), reserveAttempt: () => {}, ...options });
}

function pushCalls(fake) {
  return fake.calls.filter((args) => args[0] === "push");
}

export { assert, execFileSync, spawn, spawnSync, fs, os, path, test, captureWorktreeCandidate, commitCandidateImpl, diagnosePhantomCallerIndexDeletions, makeCandidateRevalidationError, publishMainImpl, preserveCallerIndexBeforeRecovery, runCandidateCoverageGate, validatePushBypassAcknowledgement, verifyCallerIndexRecoverySnapshot, acquirePublicationFinalizationLock, verifyGitHubPushAuthorization, removePathWithRetry, prepareCommitAttributionIntent, readCommitAttributionIntent, readCommitProvenance, readPublicationQueue, recoverPostCommitAttribution, reservePublicationAttempt, commitCandidate, fixtureRepository, exactCandidatePatch, captureCandidate, fakeGit, publishMain, pushCalls };
