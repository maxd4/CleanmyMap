export {
  VALIDATION_EVIDENCE_RELATIVE_ROOT,
  assertCoverageCandidateIdentity,
  createCandidateFingerprint,
  createValidationEvidenceKey,
  getCandidateSha,
  getCandidateTreeSha,
  getCoverageCandidateTreeSha,
  getWorktreeCandidateFiles,
  isVerifiedDynamicCandidateEvidence,
  verifyCiCheckoutCandidate,
  verifyDynamicCandidateMaterialization,
} from "./validation-evidence-candidate.mjs";
export {
  acquireFullValidationLock,
  cleanupValidationEvidence,
  readDevelopmentValidationEvidence,
  removePathWithRetry,
  writeDeployValidationEvidence,
  writeDevelopmentValidationEvidence,
  writeFullValidationEvidence,
} from "./validation-evidence-store.mjs";
