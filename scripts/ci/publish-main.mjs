#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import process from "node:process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { verifyGitHubPushAuthorization } from "./github-push-authorization.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { reservePublicationAttempt, resolvePublicationSession } from "./validation-investigation-state.mjs";
import { verifyPublishedCommitAttributions, recordPublicationProvenance, finalizeMergeCommitAttribution } from "./publish-commit-attribution.mjs";
import { DEFAULT_MAX_ATTEMPTS, DEFAULT_BACKOFF_MS, MAX_FALLBACK_COVERAGE_VALIDATIONS, diagnosePhantomCallerIndexDeletions, logElapsed, waitMs } from "./publish-main-shared.mjs";
import {
  assertMain,
  assertNoOperationInProgress,
  isAncestor,
  isRetryablePushRace,
  resolveSinglePushDestination,
  assertCandidateIsCurrent,
  assertLocalMainMatchesCandidate,
  reconcileRemoteFastForward,
  assertMergeTreeConflictFree,
  validatePushBypassAcknowledgement,
  createMergeCommit,
  moveMainAndCheckout,
  runMergePostCommitHook,
  selectLatestAttestedPrefix,
  classifyUnavailablePublicationValidation,
  runGit,
  gitText,
} from "./publish-main-push.mjs";

export { diagnosePhantomCallerIndexDeletions } from "./publish-main-shared.mjs";
export { verifyCallerIndexRecoverySnapshot, preserveCallerIndexBeforeRecovery } from "./publish-main-caller-index.mjs";
export { captureWorktreeCandidate, makeCandidateRevalidationError, assertWorktreeCandidateStable, assertCandidateFilesStable, commitCandidate } from "./publish-main-candidate.mjs";
export { validatePushBypassAcknowledgement } from "./publish-main-push.mjs";

export function logPushHookTimings(pushOutput, log = console.log, enabled = process.env.PUBLISH_TIMINGS === "1") {
  if (!enabled) return 0;
  const timingPrefixes = [
    "GUARD_STEP_SECONDS:",
    "PREPUSH_TOTAL_SECONDS:",
    "PREPUSH_STATIC_RUNNER_INVOCATIONS:",
    "PREPUSH_GUARD_STEPS:",
    "STATIC_CANDIDATE_PREPARATION_SECONDS:",
    "STATIC_CANDIDATE_CLEANUP_SECONDS:",
    "STATIC_CANDIDATE_TOTAL_SECONDS:",
    "STATIC_CANDIDATE_CHECKS:",
    "STATIC_CANDIDATE_CHECKS_EXECUTED:",
    "STATIC_CANDIDATE_MATERIALIZATIONS:",
  ];
  const timingLines = String(pushOutput ?? "").split(/\r?\n/).filter((line) =>
    timingPrefixes.some((prefix) => line.trim().startsWith(prefix)),
  );
  for (const line of timingLines) log(`PUBLISH_HOOK_TIMING: ${line.trim()}`);
  return timingLines.length;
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
            finalizeMergeCommitAttribution({
              repositoryRoot,
              commitSha: mergeSha,
              intentId,
              publisher: "publish-main coordinated merge",
              evidence: [{ kind: "parent-attribution-inheritance", parents: [localSha, remoteSha] }],
            });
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
          log(
            `A later local commit is blocked at ${coverage.blockedAtSha ?? candidateSha}: ${coverage.blockedReason ?? "required validation failed"}; `
              + `publishing validated prefix ${publishSha} and preserving the remaining commits locally.`,
          );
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
      logPushHookTimings(pushOutput, log);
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
        try {
          recordPublicationProvenance({
            repositoryRoot,
            candidateSha: publishSha,
            commitShas: rangeResult.stdout.split(/\r?\n/).filter(Boolean),
            publisher: publisherAuthorization?.login ?? publisherAuthorization?.username ?? "unknown",
          });
        }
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
