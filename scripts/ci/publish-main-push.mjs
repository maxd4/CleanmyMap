import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gitExecutable } from "./git-executable.mjs";
import { prepareCommitAttributionIntent } from "./publish-commit-attribution.mjs";
import { CALLER_INDEX_LOCK_TIMEOUT_MS, DEFAULT_MAX_ATTEMPTS, DEFAULT_BACKOFF_MS, runGitAt, gitTextAt, sortedUnique, waitSynchronously, waitMs, worktreeGitEnv } from "./publish-main-shared.mjs";

export function runGit(args) {
  const r = spawnSync(gitExecutable(), args, { encoding: "utf8", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, maxBuffer: 72e6 });
  return {
    status: r.status ?? 1,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
  };
}

export function gitText(runGitCommand, args) {
  const result = runGitCommand(args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout.trim();
}

export function assertMain(runGitCommand) {
  const branch = gitText(runGitCommand, ["branch", "--show-current"]);
  if (branch !== "main") {
    throw new Error(`MAIN_ONLY_MULTI_WRITER requires branch main; found ${branch || "detached HEAD"}.`);
  }
}

export function assertNoOperationInProgress(runGitCommand) {
  for (const ref of ["MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"]) {
    const result = runGitCommand(["rev-parse", "--verify", "--quiet", ref]);
    if (result.status === 0 && result.stdout.trim()) {
      throw new Error(`Git operation in progress (${ref}); resolve it explicitly before publishing.`);
    }
  }
}

export function isAncestor(runGitCommand, ancestor, descendant) {
  return runGitCommand(["merge-base", "--is-ancestor", ancestor, descendant]).status === 0;
}

export function isRetryablePushRace(result) {
  return /non-fast-forward|fetch first|stale info|remote contains work|tip of your current branch is behind/i.test(
    `${result.stdout}\n${result.stderr}`,
  );
}

export function isIndexLockContention(result) {
  return /(?:Unable to create|cannot create|lock file .* already exists|index\.lock[^\r\n]*(?:File exists|already exists)|File exists[^\r\n]*index\.lock)/i
    .test(`${result?.stdout ?? ""}\n${result?.stderr ?? ""}`);
}

export function runGitWithIndexLockWait(runGitCommand, args, phase, { timeoutMs = CALLER_INDEX_LOCK_TIMEOUT_MS, sleep = waitSynchronously } = {}) {
  const startedAt = performance.now();
  let delayMs = 40;
  while (true) {
    const result = runGitCommand(args);
    if (result.status === 0 || !isIndexLockContention(result)) return result;
    const elapsedMs = performance.now() - startedAt;
    if (elapsedMs >= timeoutMs) {
      throw new Error(
        `PUBLISH_INDEX_LOCK_TIMEOUT: phase=${phase}; contention=persistent; owner=unknown; `
          + `path=Git-reported index.lock; elapsedMs=${Math.floor(elapsedMs)}; diagnostic=${(result.stderr || result.stdout).trim()}`,
      );
    }
    sleep(Math.min(delayMs, Math.max(1, timeoutMs - elapsedMs)));
    delayMs = Math.min(500, Math.ceil(delayMs * 1.6));
  }
}

export function resolveSinglePushDestination(runGitCommand) {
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

export function readLocalMain(runGitCommand) {
  return {
    head: gitText(runGitCommand, ["rev-parse", "HEAD"]),
    branch: gitText(runGitCommand, ["rev-parse", "refs/heads/main"]),
  };
}

export function assertCandidateIsCurrent(runGitCommand, candidateSha, phase) {
  const local = readLocalMain(runGitCommand);
  if (local.head !== candidateSha || local.branch !== candidateSha) {
    throw new Error(
      `Local main changed ${phase}; candidate ${candidateSha} is no longer current `
        + `(HEAD=${local.head}, refs/heads/main=${local.branch}). `
        + "Reconcile the new local commit and its validations before publishing.",
    );
  }
}

export function assertLocalMainMatchesCandidate(runGitCommand, phase) {
  const local = readLocalMain(runGitCommand);
  if (local.head !== local.branch) {
    throw new Error(
      `Local main is not aligned ${phase}; HEAD=${local.head}, refs/heads/main=${local.branch}. `
        + "Reconcile local refs explicitly before publishing.",
    );
  }
  return local.head;
}

export function reconcileRemoteFastForward(runGitCommand, candidateSha, remoteSha, acquireFinalizationLock) {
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

export function moveMainAndCheckout(runGitCommand, currentSha, targetSha, description, lockWaitOptions = {}) {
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
      throw new Error(
        `PUBLISH_CHECKOUT_RECOVERY_FAILED: main advanced to ${branchSha} while reconciling ${description}; `
          + `preserved local state could not be rebased onto that ref: ${(recovery.stderr || recovery.stdout).trim()}`,
      );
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

export function runMergePreCommitHook(repositoryRoot, treeSha) {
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

export function runMergePostCommitHook(repositoryRoot) {
  const configuredHook = path.resolve(repositoryRoot, gitTextAt(repositoryRoot, ["rev-parse", "--git-path", "hooks/post-commit"]));
  if (!fs.existsSync(configuredHook)) return;
  const result = spawnSync(gitExecutable(), ["hook", "run", "post-commit"], { cwd: repositoryRoot, env: process.env, encoding: "utf8", windowsHide: true });
  if ((result.status ?? 1) !== 0) throw new Error(`PUBLISH_MERGE_POSTCOMMIT_FAILED: ${(result.stderr || result.stdout || "existing post-commit hook failed").trim()}`);
}

export function assertMergeTreeConflictFree(localSha, remoteSha, runGitCommand) {
  const merged = runGitCommand(["merge-tree", "--write-tree", localSha, remoteSha]);
  if (merged.status !== 0) {
    const conflicts = (merged.stdout || merged.stderr).trim().slice(0, 2000);
    throw new Error(`PUBLISH_CONTENT_CONFLICT: divergent main histories contain incompatible content; merge-tree reported: ${conflicts || "unknown conflict"}`);
  }
  return merged.stdout.trim().split(/\s+/)[0];
}

export function createMergeCommit({ repositoryRoot, localSha, remoteSha, runGitCommand, mergeTreeDropPaths = [] }) {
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
  const intent = prepareCommitAttributionIntent({
    repositoryRoot,
    parentSha: localSha,
    parentShas: [localSha, remoteSha],
    treeSha,
    files: mergeFiles,
    scope: "publish-main coordinated merge",
    evidence: [{ kind: "coordinated-merge", parents: [localSha, remoteSha] }],
  });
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

export function classifyUnavailablePublicationValidation(error) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const unavailable = /\b(?:BLOCKED(?:_ACCESS|_ENVIRONMENT|_DECISION)?|HOST_ENVIRONMENT|PENDING|NOT_RUN|MEASUREMENT_UNAVAILABLE|ENOENT|ECONNRESET|ECONNREFUSED|ECONN_TIMEOUT|ETIMEDOUT)\b/iu;
  const missingModule = /\b(?:ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)\b/iu;
  if (
    unavailable.test(message)
    || missingModule.test(message)
    || /Coverage proof is missing|Cannot find (?:package|module)/iu.test(message)
  ) {
    return "BLOCKED";
  }
  return null;
}

export function isAttributionRejection(error) {
  return /PUBLISH_ATTRIBUTION_(?:MISSING|INVALID|MISMATCH|INTENT_MISSING|INTENT_MISMATCH|INTENT_LATE)/.test(error instanceof Error ? error.message : String(error));
}

export function selectLatestAttestedPrefix({ repositoryRoot, remoteSha, candidateSha, runGitCommand, verifyAttributions, log }) {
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
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} Local chain origin/main..main `
        + `(${remoteSha}..${candidateSha}; ${chain}) has no fully attested prefix. `
        + "Do not fabricate a retroactive attestation. Preserve local changes and use "
        + "npm run recover:unpublished-chain -- --manifest=<json> --dry-run only when an original intent is verifiable; "
        + "if dry-run refuses, stop and request owner resolution.",
    );
  }
}
