import { assertWorktreeCandidateStable } from "./publish-main.mjs";
import { createCandidateFingerprint } from "./validation-evidence.mjs";
import { getCandidateSha, verifyDynamicCandidateMaterialization } from "./validation-evidence.mjs";
import { resolveDeployCandidate } from "./deploy-validation.mjs";

export async function evaluateCompletionState({
  options, runtime, repositoryRoot, candidateContentRoot, effectiveOptions, provenanceRoot,
  publicationCandidate, dynamicCandidate, deploymentProof, deployScope, validationFiles,
  candidateSha, candidateFingerprint, plan, changedFiles, startedAt,
}) {
    const elapsedSeconds = (performance.now() - startedAt) / 1000;
    const completionSha = getCandidateSha(candidateContentRoot);
    if (plan.mode === "DEPLOY" && options.autoPublish && publicationCandidate && completionSha !== publicationCandidate.baseSha) {
      assertCandidateFilesStable(publicationCandidate);
      throw makeCandidateRevalidationError(
        repositoryRoot,
        publicationCandidate.baseSha,
        completionSha,
        publicationCandidate.candidateFiles,
        "during deployment validation",
      );
    }
    const completionDynamicCandidate = effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      ? verifyDynamicCandidateMaterialization({
        repositoryRoot: provenanceRoot,
        candidateRoot: candidateContentRoot,
        candidateSha: completionSha,
      })
      : null;
    const completionDeployScope = plan.mode === "DEPLOY"
      ? await resolveDeployCandidate({
        repositoryRoot: provenanceRoot,
        candidateSha: completionSha,
        baseRef: options.baseRef,
        deploymentReference: options.deploymentReferenceSha ? { sha: options.deploymentReferenceSha } : null,
        deploymentProof,
        validateWebInventory: options.validateWebInventory,
        candidateTreeSha: publicationCandidate?.candidateTreeSha ?? dynamicCandidate?.candidateTreeSha,
        candidateScope: effectiveOptions.candidateScope,
        allowDirtyCandidate: Boolean(publicationCandidate),
        allowUnpublishedCandidate: Boolean(publicationCandidate),
        allowedDirtyFiles: [options.deploymentProofPath, options.candidatePatchFile].filter(Boolean),
        vercelClient: runtime.vercelClient,
      })
      : null;
    const completionChangedFiles = plan.mode === "FULL"
      ? changedFiles
      : plan.mode === "DEPLOY"
        ? completionDeployScope?.changedFiles ?? []
        : [];
    const completionFingerprint = plan.mode === "FULL" || plan.mode === "DEPLOY"
      ? createCandidateFingerprint({
        repositoryRoot: candidateContentRoot,
        candidateScope: plan.candidateScope,
        changedFiles: plan.mode === "DEPLOY"
          ? completionDeployScope?.validationFiles ?? completionChangedFiles
          : completionChangedFiles,
        candidateSha,
        freezeCandidateFiles: plan.mode === "FULL",
      })
      : undefined;
    const worktreeStable = publicationCandidate
      ? (() => {
        try {
          return assertWorktreeCandidateStable(publicationCandidate);
        } catch {
          return false;
        }
      })()
      : true;
    const dynamicStable = effectiveOptions.candidateScope !== "DYNAMIC_CANDIDATE"
      || (completionDynamicCandidate?.verified === true
        && completionDynamicCandidate.candidateSha === dynamicCandidate?.candidateSha
        && completionDynamicCandidate.candidateTreeSha === dynamicCandidate?.candidateTreeSha);
    const checkoutStable = plan.mode === "FULL"
      ? completionSha === candidateSha && completionFingerprint === candidateFingerprint && dynamicStable
      : plan.mode === "DEPLOY"
        ? Boolean(
          deployScope?.valid
            && completionDeployScope?.valid
            && completionDeployScope.baseSha === deployScope.baseSha
            && completionDeployScope.productionBaseSha === deployScope.productionBaseSha
            && completionDeployScope.publicationBaseSha === deployScope.publicationBaseSha
            && completionDeployScope.publicationReference?.sha === deployScope.publicationReference?.sha
            && completionDeployScope.validationScope === deployScope.validationScope
            && JSON.stringify(completionDeployScope.validationFiles) === JSON.stringify(deployScope.validationFiles)
            && completionSha === candidateSha
            && completionFingerprint === candidateFingerprint
            && dynamicStable
            && worktreeStable,
        )
        : true;
  return { elapsedSeconds, completionSha, completionDynamicCandidate, completionDeployScope, completionChangedFiles, completionFingerprint, worktreeStable, dynamicStable, checkoutStable };
}
