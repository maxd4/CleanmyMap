import { getCandidateTreeSha, writeDeployValidationEvidence, writeFullValidationEvidence } from "./validation-evidence.mjs";

export function writeModeValidationEvidence({
  plan, provenanceRoot, candidateSha, completionSha, completionFingerprint, candidateFingerprint,
  passed, failed, blocked, notRun, reused, preexisting, verdict, deployScope, changedFiles,
  options, dynamicCandidate, dynamicStable, checkoutStable, vercelDeploymentInspection, controls = [], log,
}) {
  if (plan.mode === "FULL") {
    writeFullValidationEvidence({
    repositoryRoot: provenanceRoot,
    candidateSha,
    completionSha,
    completionFingerprint,
    candidateFingerprint,
    plan,
    baseSha: options.baseRef,
    passed,
    failed,
    blocked,
    notRun,
    reused,
    preexisting,
    controls,
    verdict,
    });
    log(`CANDIDATE_SHA: ${candidateSha}`);
    if (completionSha !== candidateSha) log(`HEAD_AT_COMPLETION: ${completionSha}`);
    if (completionFingerprint !== candidateFingerprint) log("CHECKOUT_AT_COMPLETION: CHANGED");
    log(`FULL_ATTESTATION: ${checkoutStable ? "ATTESTED_CANDIDATE" : "NOT_ATTESTED_CHECKOUT_CHANGED"}`);
    log(`RELEASE_READY: ${verdict === "PASS" && candidateSha !== "NO_GIT_HEAD" && checkoutStable ? "YES" : "NO"}`);
  } else if (plan.mode === "DEPLOY") {
    writeDeployValidationEvidence({
    repositoryRoot: provenanceRoot,
    candidateSha,
    completionSha,
    candidateTreeSha: getCandidateTreeSha(provenanceRoot, candidateSha),
    completionTreeSha: getCandidateTreeSha(provenanceRoot, completionSha),
    completionFingerprint,
    candidateFingerprint,
    plan,
    baseRef: deployScope?.baseRef ?? options.baseRef,
    baseSha: deployScope?.baseSha ?? "",
    productionBaseSha: deployScope?.productionBaseSha ?? deployScope?.baseSha ?? "",
    publicationBaseSha: deployScope?.publicationBaseSha ?? "",
    publicationReference: deployScope?.publicationReference ?? null,
    baselineMode: deployScope?.bootstrapProductionReference ? "BOOTSTRAP_UNVERIFIED_PRODUCTION" : "VERIFIED_PRODUCTION",
    dependencyGraphChanged: Boolean(deployScope?.dependencyGraphChanged),
    changedFiles,
    validationFiles: deployScope?.validationFiles ?? changedFiles,
    validationScope: deployScope?.validationScope ?? "DIFF",
    scopeEstablished: Boolean(deployScope?.valid),
    passed,
    failed,
    blocked,
    notRun,
    reused,
    preexisting,
    verdict,
    dynamicCandidate: dynamicStable ? dynamicCandidate : null,
    deploymentUrl: options.deploymentUrl,
    deploymentId: options.deploymentId,
    vercelDeploymentInspection,
    });
    log(`CANDIDATE_SHA: ${candidateSha}`);
    log(`DEPLOY_ATTESTATION: ${checkoutStable ? "ATTESTED_CANDIDATE" : "NOT_ATTESTED_CHECKOUT_CHANGED"}`);
    log(`RELEASE_READY: ${verdict === "PASS" && candidateSha !== "NO_GIT_HEAD" && checkoutStable ? "YES" : "NO"}`);
  }

}
