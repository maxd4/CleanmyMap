import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  acquireFullValidationLock, cleanupValidationEvidence, createCandidateFingerprint, createValidationEvidenceKey,
  getCandidateTreeSha, getCandidateSha, readDevelopmentValidationEvidence,
  writeDeployValidationEvidence, writeDevelopmentValidationEvidence, verifyDynamicCandidateMaterialization,
} from "./validation-evidence.mjs";
import { inspectVercelCandidateDeployment, resolveDeployCandidate } from "./deploy-validation.mjs";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import { captureWorktreeCandidate, commitCandidate, publishMain } from "./publish-main.mjs";
import { classifyValidationFailure, createModeValidationPlan, getBudgetDecision } from "./validation-modes.mjs";
import { parseArgs, getCandidateFiles, createProgressReporter, runCheck, runChecksWithScheduler, printReport, readDeploymentProof, runPendingReleaseGate, summarizeValidationDiagnostic } from "./run-validation-mode-support.mjs";
import { evaluateCompletionState } from "./run-validation-mode-completion.mjs";
import { writeModeValidationEvidence } from "./run-validation-mode-evidence.mjs";

function createCandidateDriftMonitor({ repositoryRoot, candidateFiles, candidateScope, candidateSha }) {
  let driftObserved = false;
  const watchedDirectories = new Map();
  const watchers = [];
  const addTarget = (targetPath) => {
    const absolute = path.resolve(targetPath);
    const directory = path.dirname(absolute);
    const name = path.basename(absolute);
    const names = watchedDirectories.get(directory) ?? new Set();
    names.add(name);
    watchedDirectories.set(directory, names);
  };

  if (candidateScope !== "STAGED") {
    for (const relativePath of candidateFiles) {
      const absolute = path.resolve(repositoryRoot, ...String(relativePath).replaceAll("\\", "/").split("/"));
      const relative = path.relative(path.resolve(repositoryRoot), absolute);
      if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        driftObserved = true;
        continue;
      }
      addTarget(absolute);
    }
  }

  if (candidateSha !== "NO_GIT_HEAD") {
    try {
      const gitPath = (name) => {
        const value = execFileSync(gitExecutable(), ["rev-parse", "--git-path", name], {
          cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        addTarget(path.isAbsolute(value) ? value : path.resolve(repositoryRoot, value));
      };
      for (const name of ["HEAD", "index", "index.lock", "packed-refs"]) gitPath(name);
      try {
        const headReference = execFileSync(gitExecutable(), ["symbolic-ref", "--quiet", "HEAD"], {
          cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        if (headReference) gitPath(headReference);
      } catch { /* Detached HEAD changes are observed through the git HEAD file. */ }
    } catch {
      driftObserved = true;
    }
  }

  for (const [directory, names] of watchedDirectories) {
    try {
      const watcher = fs.watch(directory, { persistent: false }, (_eventType, fileName) => {
        if (fileName === null || names.has(String(fileName))) driftObserved = true;
      });
      watcher.on("error", () => { driftObserved = true; });
      watchers.push(watcher);
    } catch {
      driftObserved = true;
    }
  }

  return {
    get driftObserved() { return driftObserved; },
    async flush() { await new Promise((resolve) => setImmediate(resolve)); },
    close() { for (const watcher of watchers) watcher.close(); },
  };
}

async function runValidationModeAttempt(
  options = parseArgs(process.argv.slice(2)),
  runtime = {},
) {
  const repositoryRoot = runtime.repositoryRoot ?? process.cwd();
  if (String(options.mode).toUpperCase() === "DEPLOY" && process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED !== "1") {
    prepareHeavyArtifactBudget({ root: repositoryRoot, logger: runtime.log ?? console.log });
  }
  if (String(options.mode).toUpperCase() === "FULL") {
    const requestedBase = options.baseRef || "origin/main";
    try {
      const baseSha = execFileSync(gitExecutable(), ["rev-parse", "--verify", `${requestedBase}^{commit}`], {
        cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      }).trim();
      execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", baseSha, "HEAD"], { cwd: repositoryRoot, stdio: "ignore" });
      options = { ...options, baseRef: baseSha };
    } catch {
      throw new Error(`FULL validation requires a resolvable Git base reference: ${requestedBase}.`);
    }
  }
  if (options.autoPublish && options.mode !== "DEPLOY") {
    throw new Error("--auto-publish is only supported with --mode DEPLOY.");
  }
  let publicationCandidate = null;
  let previousIndexFile;
  let publicationIndexRestored = true;
  let releaseFullValidationLock = () => {};
  let releaseFinalizationLock = () => {};
  const previousArtifactBudgetPreflighted = process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED;
  let previousFinalizationToken;
  const restorePublicationIndex = () => {
    if (publicationIndexRestored) return;
    if (previousIndexFile === undefined) delete process.env.GIT_INDEX_FILE;
    else process.env.GIT_INDEX_FILE = previousIndexFile;
    publicationIndexRestored = true;
  };

  try {
    if (options.autoPublish) {
      previousIndexFile = process.env.GIT_INDEX_FILE;
      publicationCandidate = (runtime.captureCandidate ?? captureWorktreeCandidate)({
        repositoryRoot,
        candidateFiles: options.candidateFiles,
        candidatePatch: options.candidatePatchFile ? fs.readFileSync(path.resolve(repositoryRoot, options.candidatePatchFile), "utf8") : undefined,
        scope: options.commitMessage || "DEPLOY validated worktree candidate",
      });
      process.env.GIT_INDEX_FILE = publicationCandidate.indexPath;
      publicationIndexRestored = false;
    }
    const dynamicRequested = options.candidateScope === "DYNAMIC_CANDIDATE" || process.env.CMM_DYNAMIC_CANDIDATE_ROOT;
    const effectiveOptions = options.autoPublish
      ? { ...options, candidateScope: "STAGED" }
      : process.env.CMM_DYNAMIC_CANDIDATE_ROOT && options.candidateScope === "WORKTREE"
        ? { ...options, candidateScope: "DYNAMIC_CANDIDATE" }
        : options;
    if (dynamicRequested && (!process.env.CMM_DYNAMIC_CANDIDATE_ROOT || !process.env.CMM_CANONICAL_REPO_ROOT
      || process.env.CMM_VALIDATION_SCOPE !== "DYNAMIC_CANDIDATE" || !process.env.CMM_DYNAMIC_CANDIDATE_SHA)) {
      throw new Error("DYNAMIC_CANDIDATE_REQUIRES_VERIFIED_MATERIALIZATION");
    }
    const candidateContentRoot = effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      ? path.resolve(process.env.CMM_DYNAMIC_CANDIDATE_ROOT)
      : repositoryRoot;
    const provenanceRoot = effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      ? (process.env.CMM_CANONICAL_REPO_ROOT || repositoryRoot)
      : repositoryRoot;
    const candidateSha = getCandidateSha(candidateContentRoot);
    const dynamicCandidate = effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      ? verifyDynamicCandidateMaterialization({
        repositoryRoot: provenanceRoot,
        candidateRoot: candidateContentRoot,
        candidateSha,
      })
      : null;
    if (effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      && (!dynamicCandidate?.verified || process.env.CMM_DYNAMIC_CANDIDATE_SHA !== candidateSha)) {
      throw new Error(dynamicCandidate?.reason ?? "DYNAMIC_CANDIDATE_SHA_MISMATCH");
    }
    const deploymentProof = effectiveOptions.mode === "DEPLOY"
      ? readDeploymentProof(options.deploymentProofPath)
      : null;
    const deployScope = effectiveOptions.mode === "DEPLOY"
      ? await resolveDeployCandidate({
        repositoryRoot: provenanceRoot,
        candidateSha,
        baseRef: options.baseRef,
        deploymentReference: options.deploymentReferenceSha ? { sha: options.deploymentReferenceSha } : null,
        deploymentProof,
        bootstrapUnverifiedProduction: options.bootstrapUnverifiedProduction,
        validateWebInventory: options.validateWebInventory,
        candidateTreeSha: publicationCandidate?.candidateTreeSha ?? dynamicCandidate?.candidateTreeSha,
        candidateScope: effectiveOptions.candidateScope,
        allowDirtyCandidate: Boolean(publicationCandidate),
        allowUnpublishedCandidate: Boolean(publicationCandidate),
        allowedDirtyFiles: [options.deploymentProofPath, options.candidatePatchFile].filter(Boolean),
        vercelClient: runtime.vercelClient,
      })
      : null;
    const changedFiles = effectiveOptions.mode === "DEPLOY"
      ? deployScope?.changedFiles ?? []
      : effectiveOptions.changedFiles.length > 0
        ? effectiveOptions.changedFiles
        : getCandidateFiles(effectiveOptions.candidateScope, candidateContentRoot);
    const validationFiles = effectiveOptions.mode === "DEPLOY"
      ? deployScope?.validationFiles ?? changedFiles
      : changedFiles;
    const plan = createModeValidationPlan({
      ...effectiveOptions,
      candidateSha,
      changedFiles: validationFiles,
      baseRef: deployScope?.baseRef || options.baseRef || options.deploymentReferenceSha || "origin/main",
      publicationReference: deployScope?.publicationReference
        ?? (options.deploymentReferenceSha ? { sha: options.deploymentReferenceSha } : null),
      bootstrapUnverifiedProduction: deployScope?.bootstrapProductionReference === true,
      validateWebInventory: deployScope?.validationScope === "WEB_INVENTORY",
      deploymentUrl: options.deploymentUrl,
      deploymentId: options.deploymentId,
      publicationProofPath: options.deploymentProofPath,
      dependencyGraphChanged: deployScope?.dependencyGraphChanged,
      candidateTreeSha: publicationCandidate?.candidateTreeSha ?? dynamicCandidate?.candidateTreeSha,
      allowDirtyCandidate: Boolean(publicationCandidate),
    });
    const candidateFingerprint = createCandidateFingerprint({
      repositoryRoot: candidateContentRoot,
      candidateScope: plan.candidateScope,
      changedFiles: validationFiles,
      candidateSha,
      freezeCandidateFiles: plan.mode === "FULL",
    });
    releaseFullValidationLock = plan.mode === "FULL"
      ? acquireFullValidationLock({ repositoryRoot, candidateSha })
      : () => {};
    if (plan.mode === "FULL" && process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED !== "1") {
      prepareHeavyArtifactBudget({ root: repositoryRoot, logger: runtime.log ?? console.log });
      process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED = "1";
    }
    const developmentEvidence = plan.mode === "FULL"
      ? readDevelopmentValidationEvidence({ repositoryRoot, candidateFingerprint })
      : new Map();
    const developmentEvidenceEntries = plan.mode === "DEVELOPMENT"
      ? readDevelopmentValidationEvidence({ repositoryRoot, candidateFingerprint })
      : new Map();
    const startedAt = performance.now();
    const maxParallel = options.maxParallel ?? 2;
    if (!Number.isInteger(maxParallel) || maxParallel < 1) {
      throw new Error(`--max-parallel doit être un entier positif (reçu: ${maxParallel})`);
    }
    const log = runtime.log ?? console.log;
    const progress = createProgressReporter({
      plan,
      candidateSha,
      maxParallel,
      log,
      write: runtime.write,
      interactive: runtime.interactive,
    });
    const passed = [];
    const failed = [];
    const blocked = [];
    const notRun = [];
    const reused = [];
    const preexisting = [];
    let timedOut = false;
    let candidateChangedDuringValidation = false;
    let cleanupError;
    const executeCheck = runtime.runCheck ?? runCheck;
    const candidateDriftMonitor = createCandidateDriftMonitor({
      repositoryRoot: candidateContentRoot,
      candidateFiles: validationFiles,
      candidateScope: effectiveOptions.candidateScope,
      candidateSha,
    });
    candidateChangedDuringValidation = candidateDriftMonitor.driftObserved;

    try {
      const evidenceKeys = new Map();
      for (const check of plan.checks) {
        const evidenceKey = createValidationEvidenceKey({
          candidateFingerprint,
          check,
          candidateScope: plan.candidateScope,
          configuration: check.evidenceConfiguration,
        });
        evidenceKeys.set(check.id, evidenceKey);
        if (plan.mode === "FULL" && developmentEvidence.get(evidenceKey)?.verdict === "PASS") {
          reused.push({ id: check.id, reason: "preuve DEVELOPMENT du même candidat et de la même commande" });
          progress.update(check, "REUSED", { durationSeconds: 0 });
        }
      }

      const schedulerChecks = plan.checks.filter((check) => !reused.some((entry) => entry.id === check.id));
      const schedulerResult = await runChecksWithScheduler({
        checks: schedulerChecks,
        maxParallel,
        initialStates: new Map(reused.map((entry) => [entry.id, "REUSED"])),
        getDecision: (check) => {
          if (!candidateChangedDuringValidation) {
            candidateChangedDuringValidation = candidateDriftMonitor.driftObserved
              || createCandidateFingerprint({
                repositoryRoot: candidateContentRoot,
                candidateScope: effectiveOptions.candidateScope,
                changedFiles: validationFiles,
                candidateSha,
                freezeCandidateFiles: plan.mode === "FULL",
              }) !== candidateFingerprint;
          }
          if (candidateChangedDuringValidation) {
            return { decision: "skip", status: "NOT_RUN_CHECKOUT_CHANGED", remainingSeconds: 0 };
          }
          return getBudgetDecision({
            elapsedSeconds: (performance.now() - startedAt) / 1000,
            estimatedSeconds: check.estimatedSeconds,
            budgetSeconds: plan.budgetSeconds,
          });
        },
        onStart: (check, timing) => progress.update(check, "RUNNING", { elapsedSeconds: timing.elapsedSeconds }),
        executeCheck: async (check, remainingSeconds) => {
          return executeCheck(
            check,
            remainingSeconds,
            repositoryRoot,
            {
              heartbeatMs: runtime.heartbeatMs ?? 15_000,
              env: process.env,
              onHeartbeat: (elapsedSeconds) => progress.heartbeat(check, elapsedSeconds),
            },
          );
        },
        normalizeResult: async (_check, result) => {
          await candidateDriftMonitor.flush();
          candidateChangedDuringValidation ||= candidateDriftMonitor.driftObserved
            || createCandidateFingerprint({
              repositoryRoot: candidateContentRoot,
              candidateScope: effectiveOptions.candidateScope,
              changedFiles: validationFiles,
              candidateSha,
              freezeCandidateFiles: plan.mode === "FULL",
            }) !== candidateFingerprint;
          return candidateChangedDuringValidation
            ? {
              ...result,
              status: "BLOCKED",
              failureKind: "ATTESTATION_INVALIDATED",
              reason: "CANDIDATE_CHANGED_DURING_CONTROL",
            }
            : result;
        },
        onResult: (check, result, state) => {
          const durationSeconds = Number(result.elapsedSeconds ?? 0);
          const diagnostic = summarizeValidationDiagnostic(result);
          const failureKind = result.failureKind ?? result.controlStatus
            ?? (state === "NOT_RUN" ? `NOT_RUN:${result.reason ?? "unknown"}` : state === "FAIL" ? "CONTROL_FAILURE" : "");
          progress.update(check, state, {
            durationSeconds,
            diagnostic,
            failureKind,
            candidateScope: plan.candidateScope,
            configurationFingerprint: evidenceKeys.get(check.id),
          });
          if (plan.mode === "DEVELOPMENT") {
            developmentEvidenceEntries.set(evidenceKeys.get(check.id), {
              checkId: check.id,
              candidateScope: plan.candidateScope,
              configurationFingerprint: evidenceKeys.get(check.id),
              durationSeconds,
              verdict: state,
              failureKind,
              diagnostic,
              recordedAt: new Date().toISOString(),
            });
            writeDevelopmentValidationEvidence({
              repositoryRoot,
              candidateFingerprint,
              entries: developmentEvidenceEntries,
            });
          }
          if (state === "PASS") {
            passed.push(check.id);
            return;
          }
          if (result.status === "TIME_BUDGET_EXCEEDED") {
            timedOut = true;
            failed.push(`${check.id}: TIME_BUDGET_EXCEEDED`);
            return;
          }
          if (result.status === "NOT_RUN") {
            notRun.push({ id: check.id, reason: result.reason ?? "NOT_RUN" });
            return;
          }
          if (state === "BLOCKED") {
            blocked.push(`${check.id}: ${result.controlStatus ?? result.reason ?? "BLOCKED_DECISION"}`);
            return;
          }
          const classification = classifyValidationFailure({
            candidateChangedFiles: changedFiles,
            failureFiles: result.failureFiles ?? [],
            preexistingProof: result.preexistingProof ?? check.preexistingProof,
          });
          if (classification === "PREEXISTING_PARALLEL_FAILURE") {
            preexisting.push(`${check.id}: ${classification}`);
          } else {
            failed.push(`${check.id}: ${failureKind}; exit=${result.exitCode ?? "unavailable"}${diagnostic ? `; diagnostic=${diagnostic}` : "; diagnostic=unavailable"}`);
          }
        },
      });
      timedOut ||= schedulerResult.timedOut;
    } finally {
      candidateDriftMonitor.close();
      if (plan.mode === "FULL") {
        try {
          cleanupValidationEvidence({ repositoryRoot, candidateFingerprint });
        } catch (error) {
          cleanupError = error instanceof Error ? error : new Error(String(error));
        }
      }
    }

    const completionState = await evaluateCompletionState({
      options, runtime, repositoryRoot, candidateContentRoot, effectiveOptions, provenanceRoot,
      publicationCandidate, dynamicCandidate, deploymentProof, deployScope, validationFiles,
      candidateSha, candidateFingerprint, plan, changedFiles, startedAt,
    });
    const { elapsedSeconds, completionSha, completionFingerprint, dynamicStable, checkoutStable } = completionState;
    if (plan.mode === "DEPLOY" && !deployScope?.valid) {
      failed.push(`deploy-candidate: ${deployScope?.reason ?? "DEPLOY_SCOPE_NOT_ESTABLISHED"}`);
    }
    let vercelDeploymentInspection = null;
    if (plan.mode === "DEPLOY" && options.deploymentId) {
      const deploymentResult = await inspectVercelCandidateDeployment({
        repositoryRoot: provenanceRoot,
        deploymentId: options.deploymentId,
        candidateSha: completionSha,
        expectedTarget: "production",
      });
      vercelDeploymentInspection = deploymentResult.inspection ?? null;
      if (!deploymentResult.valid) failed.push(`vercel-deployment-provenance: ${deploymentResult.reason}`);
    }
    if (effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE" && !dynamicStable) {
      failed.push("candidate: DYNAMIC_CANDIDATE_CHANGED_DURING_VALIDATION");
    }
    if (candidateChangedDuringValidation) failed.push("candidate: CANDIDATE_CHANGED_DURING_CONTROL");
    if (plan.mode === "DEPLOY" && !checkoutStable) failed.push("candidate: CHECKOUT_CHANGED");
    if (plan.mode === "FULL" && !checkoutStable) failed.push("candidate: CHECKOUT_CHANGED");
    const verdict = printReport({
      plan,
      elapsedSeconds,
      candidateFingerprint,
      passed,
      failed,
      blocked,
      notRun,
      timedOut,
      reused,
      preexisting,
      cleanupError,
      records: [...progress.records.values()],
      log,
    });
    progress.finishInteractive();
    if (plan.mode === "DEPLOY" && options.autoPublish) {
      log(`CANDIDATE_SHA: ${candidateSha}`);
      log(`DEPLOY_ATTESTATION: ${checkoutStable ? "ATTESTED_WORKTREE_CANDIDATE" : "NOT_ATTESTED_CHECKOUT_CHANGED"}`);
      log(`RELEASE_READY: ${verdict === "PASS" ? "PENDING_PUBLICATION" : "NO"}`);
      if (verdict !== "PASS") return verdict === "INCOMPLETE" ? 2 : 1;

      publicationCandidate.evidence = [{
        kind: "validation-run",
        mode: plan.mode,
        verdict,
        candidateSha: completionSha,
        candidateTreeSha: publicationCandidate.candidateTreeSha,
        completedAt: new Date().toISOString(),
      }];

      previousFinalizationToken = process.env.CMM_FINALIZATION_LOCK_TOKEN;
      const finalizationLock = acquirePublicationFinalizationLock({ repositoryRoot, candidateSha });
      process.env.CMM_FINALIZATION_LOCK_TOKEN = finalizationLock.token;
      releaseFinalizationLock = () => {
        try {
          if (!finalizationLock.nested) finalizationLock.release();
        } finally {
          if (previousFinalizationToken === undefined) delete process.env.CMM_FINALIZATION_LOCK_TOKEN;
          else process.env.CMM_FINALIZATION_LOCK_TOKEN = previousFinalizationToken;
        }
      };
      restorePublicationIndex();
      try {
        const committed = await (runtime.commitCandidate ?? commitCandidate)({
          repositoryRoot,
          candidate: publicationCandidate,
          commitMessage: options.commitMessage,
          runPreCommit: runtime.runPreCommit ?? true,
        });
        const finalScope = await resolveDeployCandidate({
          repositoryRoot,
          candidateSha: committed.commitSha,
          baseRef: deployScope.baseRef,
          deploymentReference: options.deploymentReferenceSha ? { sha: options.deploymentReferenceSha } : null,
          deploymentProof,
          allowDirtyCandidate: true,
          allowUnpublishedCandidate: true,
          allowedDirtyFiles: [options.deploymentProofPath, options.candidatePatchFile].filter(Boolean),
          vercelClient: runtime.vercelClient,
        });
        const finalTreeSha = getCandidateTreeSha(repositoryRoot, committed.commitSha);
        if (!finalScope.valid
          || finalScope.productionBaseSha !== deployScope.productionBaseSha
          || finalScope.publicationBaseSha !== deployScope.publicationBaseSha
          || finalTreeSha !== publicationCandidate.candidateTreeSha) {
          throw new Error(
            `DEPLOY_PUBLICATION_FINAL_CANDIDATE_INVALID: scope=${finalScope.reason}; tree=${finalTreeSha}.`,
          );
        }
        const finalPlan = { ...plan, candidateScope: "WORKTREE" };
        const finalFingerprint = createCandidateFingerprint({
          repositoryRoot,
          candidateScope: "WORKTREE",
          changedFiles: finalScope.changedFiles,
          validationFiles: finalScope.validationFiles,
          validationScope: finalScope.validationScope,
          candidateSha: committed.commitSha,
        });
        writeDeployValidationEvidence({
          repositoryRoot,
          candidateSha: committed.commitSha,
          completionSha: committed.commitSha,
          candidateTreeSha: finalTreeSha,
          completionTreeSha: finalTreeSha,
          completionFingerprint: finalFingerprint,
          candidateFingerprint: finalFingerprint,
          plan: finalPlan,
          baseRef: finalScope.baseRef,
          baseSha: finalScope.baseSha,
          productionBaseSha: finalScope.productionBaseSha,
          publicationBaseSha: finalScope.publicationBaseSha,
          publicationReference: finalScope.publicationReference,
          dependencyGraphChanged: Boolean(finalScope.dependencyGraphChanged),
          changedFiles: finalScope.changedFiles,
          validationFiles: finalScope.validationFiles,
          validationScope: finalScope.validationScope,
          scopeEstablished: true,
          passed,
          failed: [],
          blocked: [],
          notRun: [],
          reused,
          preexisting: [],
          verdict: "PASS",
        });
        const releaseGate = runtime.releaseGate ?? runPendingReleaseGate;
        await releaseGate({
          repositoryRoot,
          candidateSha: committed.commitSha,
          publicationBaseSha: finalScope.publicationBaseSha,
          target: "production",
        });
        const publishedSha = await (runtime.publishMain ?? publishMain)({
          expectedRemoteSha: finalScope.publicationBaseSha,
          expectedCandidateSha: committed.commitSha,
          attributedCandidateSha: committed.commitSha,
          attributedCommitShas: [committed.commitSha],
        });
        if (publishedSha !== committed.commitSha) {
          throw new Error(`DEPLOY_PUBLICATION_CANDIDATE_MISMATCH: expected ${committed.commitSha}, received ${publishedSha}.`);
        }
        log(`PUBLISHED_MAIN_SHA: ${publishedSha}`);
        log(`PUBLISHED_TREE_SHA: ${finalTreeSha}`);
        return 0;
      } catch (error) {
        if (error?.code === "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE") throw error;
        log(`DEPLOY_PUBLICATION_BLOCKED: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
      }
    }
    writeModeValidationEvidence({
      plan, provenanceRoot, candidateSha, completionSha, completionFingerprint, candidateFingerprint,
      passed, failed, blocked, notRun, reused, preexisting, verdict, deployScope, changedFiles,
      options, dynamicCandidate, dynamicStable, checkoutStable, vercelDeploymentInspection,
      controls: [...progress.records.values()], log,
    });
    return verdict === "PASS" ? 0 : verdict === "INCOMPLETE" ? 2 : 1;
  } finally {
    releaseFinalizationLock();
    releaseFullValidationLock();
    if (previousArtifactBudgetPreflighted === undefined) delete process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED;
    else process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED = previousArtifactBudgetPreflighted;
    restorePublicationIndex();
    publicationCandidate?.cleanup?.();
  }
}

export async function runValidationMode(options = parseArgs(process.argv.slice(2)), runtime = {}) {
  const maximumCandidateRebuilds = 2;
  for (let rebuild = 0; ; rebuild += 1) {
    try {
      return await runValidationModeAttempt(options, runtime);
    } catch (error) {
      if (error?.code !== "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE") throw error;
      if (rebuild >= maximumCandidateRebuilds) {
        (runtime.log ?? console.log)(`DEPLOY_PUBLICATION_REVALIDATION_EXHAUSTED: ${error.message}`);
        return 1;
      }
      (runtime.log ?? console.log)(`DEPLOY_PUBLICATION_REVALIDATING: ${error.message}`);
    }
  }
}
