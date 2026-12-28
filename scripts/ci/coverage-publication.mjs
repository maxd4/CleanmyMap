#!/usr/bin/env node

import path from "node:path";
import { fileURLToPath } from "node:url";
import { gitSha } from "./coverage-publication-scope.mjs";
import { getCandidateInstrumentableWebFiles } from "./coverage-publication-scope.mjs";
import { runCoveragePublicationGate } from "./coverage-publication-gate.mjs";
export {
  isWebCoverageRelevantFile,
  isWebRuntimeCoverageRelevantFile,
  getCandidateDiffFiles,
  getCandidateInstrumentableWebFiles,
  buildTargetedWebScope,
  getCoveragePublicationRequirements,
} from "./coverage-publication-scope.mjs";
export {
  resolveCoverageCandidate,
  hasSameCoverageCandidateSnapshot,
  findReusableWebCoverageProof,
  validateCoveragePublicationProof,
  writeCoveragePublicationProof,
} from "./coverage-publication-proof.mjs";
export { runCoveragePublicationGate } from "./coverage-publication-gate.mjs";

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const candidateRef = process.argv.find((argument) => argument.startsWith("--candidate-ref="))?.slice("--candidate-ref=".length) ?? "HEAD";
  const baseRef = process.argv.find((argument) => argument.startsWith("--base-ref="))?.slice("--base-ref=".length) ?? null;
  const candidateSha = gitSha(process.cwd(), candidateRef);
  if (process.argv.includes("--no-reuse-scan")) process.env.CMM_COVERAGE_REUSE_SCAN = "false";
  try {
    if (process.argv.includes("--print-web-runtime-files")) {
      const files = getCandidateInstrumentableWebFiles({ repositoryRoot: process.cwd(), candidateSha, baseRef });
      console.log(JSON.stringify(files));
      process.exit(0);
    }
    if (process.argv.includes("--check-only")) {
      runCoveragePublicationGate({ repositoryRoot: process.cwd(), candidateSha, baseRef, currentRef: candidateSha });
      console.log("COVERAGE_PROOF_REUSE: VALID candidate=" + candidateSha);
      process.exit(0);
    }
    runCoveragePublicationGate({ repositoryRoot: process.cwd(), candidateSha, baseRef, currentRef: candidateSha });
  } catch (error) {
    const diagnostic = "COVERAGE_PUBLICATION_GATE_BLOCKED: " + (error instanceof Error ? error.message : String(error));
    if (process.argv.includes("--check-only")) { console.log(diagnostic); process.exitCode = 3; }
    else { console.error(diagnostic); process.exitCode = 1; }
  }
}
