import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { packageManagerInvocation } from "./package-manager-invocation.mjs";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { assertMain, assertNoOperationInProgress } from "./publish-main-push.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { finalizeCommitAttribution, prepareCommitAttributionIntent, verifyCommitAttributionIntent } from "./publish-commit-attribution.mjs";
import {
  CALLER_INDEX_LOCK_TIMEOUT_MS,
  candidateFingerprint,
  createTemporaryIndex,
  gitTextAt,
  hasGeneratedPath,
  inventoryWorktree,
  runGitAt,
  sortedUnique,
  stageCandidateIntoIndex,
  waitSynchronously,
} from "./publish-main-shared.mjs";
import {
  acquireCallerIndexLock,
  preflightCallerIndexSynchronization,
  preserveCallerIndexBeforeRecovery,
  releaseCallerIndexLock,
  synchronizeCallerIndex,
  verifyCallerIndexReconciliation,
} from "./publish-main-caller-index.mjs";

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
    if (
      !actualPaths.length
      || actualPaths.some((file) => !attributedFiles.includes(file))
      || attributedFiles.some((file) => !actualPaths.includes(file))
    ) {
      throw new Error(
        `DEPLOY_PUBLICATION_CANDIDATE_ATTRIBUTION_INVALID: patch paths differ from the declared lot `
          + `(${actualPaths.join(", ") || "empty patch"}).`,
      );
    }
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
  const changedPathOutput = runGitAt(repositoryRoot, [
    "log",
    "--format=",
    "--name-only",
    "--no-renames",
    "-z",
    `${baseSha}..${currentSha}`,
    "--",
  ]).stdout;
  const advancedPaths = new Set(changedPathOutput.split("\0").filter(Boolean));
  const overlaps = sortedUnique(candidateFiles).filter((file) => advancedPaths.has(file));
  const error = new Error(overlaps.length > 0
    ? `DEPLOY_PUBLICATION_CANDIDATE_PATH_CONFLICT: ${phase}; parent advanced ${baseSha} -> ${currentSha} and touched attributed paths ${overlaps.join(", ")}.`
    : `DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE: ${phase}; disjoint paths; rebuild and revalidate from ${currentSha} to bind quality evidence and attribution to the new parent.`);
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

function runCandidateLotQualityGate({ repositoryRoot, candidate, qualityDeltaExemptionReason, qualityExemptions, runCommand }) {
  const args = [path.join(repositoryRoot, "scripts/checks/check-lot-quality-delta.mjs"), `--base-ref=${candidate.baseSha}`];
  for (const file of candidate.actualPaths) args.push(`--files=${file}`);
  for (const exemption of qualityExemptions) {
    args.push(`--quality-exemption=${exemption?.code ?? ""}|${exemption?.file ?? ""}|${exemption?.reason ?? ""}`);
  }
  const legacyReason = String(qualityDeltaExemptionReason ?? "").trim();
  if (legacyReason) args.push(`--top-heavy-review-margin-exemption=${legacyReason}`);
  const result = runCommand(process.execPath, args, { ...candidate.indexEnv, ...process.env }, { capture: true });
  if ((result?.status ?? 1) !== 0) {
    const detail = [result?.stderr, result?.stdout].filter(Boolean).join("\n").trim();
    throw new Error(`DEPLOY_LOT_QUALITY_DELTA_FAILED: fix the new complexity/top-heavy findings or correct a proven quality-gaming false positive before committing.${detail ? `\n${detail}` : ""}`);
  }
  let report = null;
  const evidenceLine = String(result?.stdout ?? "").split(/\r?\n/).find((line) => line.startsWith("LOT_QUALITY_EVIDENCE_JSON="));
  if (!evidenceLine) throw new Error("DEPLOY_LOT_QUALITY_EVIDENCE_INVALID: publisher received no machine-readable quality evidence.");
  try { report = JSON.parse(evidenceLine.slice("LOT_QUALITY_EVIDENCE_JSON=".length)); }
  catch { throw new Error("DEPLOY_LOT_QUALITY_EVIDENCE_INVALID: publisher could not parse the quality gate evidence."); }
  if (!report || !Array.isArray(report.exemptedFindings) || !Array.isArray(report.warnings)) {
    throw new Error("DEPLOY_LOT_QUALITY_EVIDENCE_INVALID: publisher received malformed quality evidence.");
  }
  return { kind: "lot-quality-delta", files: candidate.actualPaths, baseSha: candidate.baseSha,
    exemptedFindings: report.exemptedFindings, warnings: report.warnings };
}

function runCandidateDiffCheck(runCommand, candidate, commitEnv) {
  const result = runCommand(
    gitExecutable(),
    ["diff", "--check", candidate.baseSha, candidate.candidateTreeSha, "--"],
    commitEnv,
    { capture: true },
  );
  if ((result?.status ?? 1) !== 0) {
    const detail = [result?.stderr, result?.stdout].filter(Boolean).join("\n").trim();
    throw new Error(`DEPLOY_PUBLICATION_DIFF_CHECK_FAILED: the isolated candidate contains whitespace errors.${detail ? `\n${detail}` : ""}`);
  }
}

function assertFinalizationCandidateState({ repositoryRoot, candidate, commitEnv, callerIndexReconciliation, phase }) {
  const headSha = gitTextAt(repositoryRoot, ["rev-parse", "HEAD"]);
  const mainSha = gitTextAt(repositoryRoot, ["rev-parse", "refs/heads/main"]);
  if (headSha !== candidate.baseSha || mainSha !== candidate.baseSha) {
    assertCandidateFilesStable(candidate);
    const observed = headSha !== candidate.baseSha ? headSha : mainSha;
    throw makeCandidateRevalidationError(repositoryRoot, candidate.baseSha, observed, candidate.candidateFiles, phase);
  }
  assertWorktreeCandidateStable(candidate);
  const currentTreeSha = gitTextAt(repositoryRoot, ["write-tree"], { env: commitEnv });
  if (currentTreeSha !== candidate.candidateTreeSha) {
    throw new Error(`DEPLOY_PUBLICATION_TREE_CHANGED: ${phase}; expected ${candidate.candidateTreeSha}, got ${currentTreeSha}.`);
  }
  const currentPaths = sortedUnique(gitTextAt(repositoryRoot,
    ["diff", "--name-only", "--no-renames", "-z", candidate.baseSha, currentTreeSha, "--"], { env: candidate.indexEnv }).split("\0"));
  if (JSON.stringify(currentPaths) !== JSON.stringify(candidate.actualPaths)) throw new Error(`DEPLOY_PUBLICATION_ATTRIBUTION_CHANGED: ${phase}.`);
  const actualPaths = sortedUnique(gitTextAt(repositoryRoot,
    ["diff", "--name-only", "--no-renames", "-z", candidate.baseSha, candidate.candidateTreeSha, "--"], { env: candidate.callerIndexEnv }).split("\0"));
  const unauthorizedPaths = actualPaths.filter((file) => !candidate.candidateFiles.includes(file));
  if (actualPaths.length === 0 || unauthorizedPaths.length > 0) {
    throw new Error(`DEPLOY_PUBLICATION_CANDIDATE_ATTRIBUTION_INVALID: ${phase}; ${unauthorizedPaths.join(",") || "empty diff"}.`);
  }
  const reconciliation = verifyCallerIndexReconciliation(repositoryRoot, candidate, callerIndexReconciliation);
  return { paths: reconciliation.paths, evidence: reconciliation.evidence,
    stale: preflightCallerIndexSynchronization(repositoryRoot, candidate, phase, reconciliation.paths) };
}

function runCandidatePrecommitGuard(runPreCommit, runCommand, commitEnv) {
  if (!runPreCommit) return;
  const guard = runCommand("npm", ["run", "precommit:guard"], commitEnv);
  if ((guard.status ?? 1) !== 0) throw new Error("DEPLOY_PUBLICATION_PRECOMMIT_FAILED");
}

function finalizeCandidateCommit({ repositoryRoot, candidate, commitMessage, commitEnv, callerIndexLockTimeoutMs,
  callerIndexLockSleep, callerIndexReconciliation, recoverySnapshots, reconciledCallerIndexPaths,
  callerIndexReconciliationEvidence, staleNoopCallerIndexPaths, lotQualityEvidence }) {
  const callerIndexLock = acquireCallerIndexLock(repositoryRoot, candidate,
    { timeoutMs: callerIndexLockTimeoutMs, sleep: callerIndexLockSleep });
  try {
    const snapshot = preserveCallerIndexBeforeRecovery({ repositoryRoot, candidate, phase: "under shared-index lock before final preflight" });
    if (snapshot) recoverySnapshots.push(snapshot);
    const preflight = assertFinalizationCandidateState({ repositoryRoot, candidate, commitEnv, callerIndexReconciliation,
      phase: "after pre-commit guard" });
    reconciledCallerIndexPaths = preflight.paths;
    callerIndexReconciliationEvidence = preflight.evidence;
    staleNoopCallerIndexPaths = preflight.stale;
    const recoveryEvidence = recoverySnapshots.map((snapshot) => ({
      kind: "shared-index-preservation-snapshot", recoveryId: snapshot.recoveryId,
      snapshotManifestSha256: snapshot.manifestSha256, sharedIndexSha256: snapshot.manifest.indexSnapshot.sha256,
      stagedPatchSha256: snapshot.manifest.stagedPatch.sha256, ownerAttribution: snapshot.manifest.ownerAttribution,
    }));
    const commitEvidence = [...(candidate.evidence ?? []), lotQualityEvidence, ...recoveryEvidence, ...callerIndexReconciliationEvidence];
    const intent = prepareCommitAttributionIntent({ repositoryRoot, parentSha: candidate.baseSha,
      treeSha: candidate.candidateTreeSha, files: candidate.actualPaths, scope: commitMessage || candidate.scope,
      evidence: commitEvidence });
    verifyCommitAttributionIntent({ repositoryRoot, intentId: intent.intentId, parentSha: candidate.baseSha,
      treeSha: candidate.candidateTreeSha, files: candidate.actualPaths });
    const message = `${commitMessage || "chore(deploy): publish validated candidate"}\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`;
    const commit = runGitAt(repositoryRoot, ["commit", "-m", message], { env: commitEnv });
    const commitSha = gitTextAt(repositoryRoot, ["rev-parse", "HEAD"], { env: candidate.callerIndexEnv });
    const committedTreeSha = gitTextAt(repositoryRoot, ["rev-parse", `${commitSha}^{tree}`], { env: candidate.callerIndexEnv });
    if (committedTreeSha !== candidate.candidateTreeSha) throw new Error(`DEPLOY_PUBLICATION_COMMIT_TREE_MISMATCH: expected ${candidate.candidateTreeSha}, got ${committedTreeSha}.`);
    const committedParent = gitTextAt(repositoryRoot, ["rev-list", "--parents", "-n", "1", commitSha], { env: candidate.callerIndexEnv }).split(/\s+/)[1];
    if (committedParent !== candidate.baseSha) throw new Error(`DEPLOY_PUBLICATION_COMMIT_PARENT_MISMATCH: expected ${candidate.baseSha}, got ${committedParent || "none"}.`);
    const actualPaths = sortedUnique(gitTextAt(repositoryRoot,
      ["diff-tree", "--no-renames", "--no-commit-id", "--name-only", "-z", "-r", "--root", commitSha], { env: candidate.callerIndexEnv }).split("\0"));
    const unauthorizedPaths = actualPaths.filter((file) => !candidate.candidateFiles.includes(file));
    if (actualPaths.length === 0 || unauthorizedPaths.length > 0) throw new Error(`DEPLOY_PUBLICATION_COMMITTED_PATHS_MISMATCH: ${unauthorizedPaths.join(",") || "empty commit"}.`);
    finalizeCommitAttribution({ repositoryRoot, commitSha, parentSha: candidate.baseSha, treeSha: committedTreeSha,
      files: actualPaths, evidence: commitEvidence, intentId: intent.intentId });
    synchronizeCallerIndex(repositoryRoot, candidate, commitSha, callerIndexLock, reconciledCallerIndexPaths, staleNoopCallerIndexPaths);
    return { commitSha, treeSha: committedTreeSha, output: `${commit.stdout}${commit.stderr}` };
  } finally { releaseCallerIndexLock(callerIndexLock); }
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
  qualityExemptions = [],
  runCommand = (executable, args, env = process.env, { capture = false } = {}) => {
    const command = executable === "npm"
      ? packageManagerInvocation({ name: "npm", executable: process.platform === "win32" ? "npm.cmd" : "npm" })
      : { executable, prefixArgs: [] };
    return spawnSync(command.executable, [...command.prefixArgs, ...args], {
      cwd: repositoryRoot,
      env,
      encoding: "utf8",
      stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
      shell: false,
      windowsHide: true,
    });
  },
} = {}) {
  if (!candidate?.candidateFiles?.length) throw new Error("DEPLOY_PUBLICATION_CANDIDATE_EMPTY");
  const commitEnv = { ...candidate.indexEnv, ...process.env, GIT_INDEX_FILE: candidate.indexPath };
  runCandidateDiffCheck(runCommand, candidate, commitEnv);
  const previousLockToken = process.env.CMM_FINALIZATION_LOCK_TOKEN;
  const finalizationLock = acquirePublicationFinalizationLock({ repositoryRoot, candidateSha: candidate.candidateTreeSha });
  if (finalizationLock) {
    process.env.CMM_FINALIZATION_LOCK_TOKEN = finalizationLock.token;
    commitEnv.CMM_FINALIZATION_LOCK_TOKEN = finalizationLock.token;
  }
  try {
    const recoverySnapshots = [];
    const preserveSharedIndexBeforeRecovery = (phase) => {
      const snapshot = preserveCallerIndexBeforeRecovery({ repositoryRoot, candidate, phase });
      if (snapshot) recoverySnapshots.push(snapshot);
      return snapshot;
    };
    preserveSharedIndexBeforeRecovery("before initial candidate preflight");
    const preflight = assertFinalizationCandidateState({ repositoryRoot, candidate, commitEnv, callerIndexReconciliation,
      phase: "before pre-commit guard" });
    const reconciledCallerIndexPaths = preflight.paths;
    const callerIndexReconciliationEvidence = preflight.evidence;
    const staleNoopCallerIndexPaths = preflight.stale;
    const lotQualityEvidence = runCandidateLotQualityGate({ repositoryRoot, candidate, qualityDeltaExemptionReason,
      qualityExemptions, runCommand });
    runCandidatePrecommitGuard(runPreCommit, runCommand, commitEnv);
    return finalizeCandidateCommit({ repositoryRoot, candidate, commitMessage, commitEnv, callerIndexLockTimeoutMs,
      callerIndexLockSleep, callerIndexReconciliation, recoverySnapshots, reconciledCallerIndexPaths,
      callerIndexReconciliationEvidence, staleNoopCallerIndexPaths, lotQualityEvidence });
  } finally {
    if (finalizationLock && !finalizationLock.nested) finalizationLock.release();
    if (previousLockToken === undefined) delete process.env.CMM_FINALIZATION_LOCK_TOKEN;
    else process.env.CMM_FINALIZATION_LOCK_TOKEN = previousLockToken;
  }
}
