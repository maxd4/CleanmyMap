#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { validateCoveragePublicationProof } from "../ci/coverage-publication.mjs";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";
import { validateCoverageEvidence } from "./coverage-evidence.mjs";
import {
  nativeBaselineFingerprintCount,
  readJscpdFingerprints,
  readJscpdOccurrences,
  resolveDuplicationPath,
  validateDuplicationJustificationsRegistry,
} from "./duplication-policy.mjs";
import {
  detectIdenticalNewTests,
  evaluateReception,
  getExpectedRuntimeFilesFromGit,
  getExpectedTestFilesFromGit,
  inferRuntimeScope,
} from "./reception-gate.mjs";

const defaultRepositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function defaultResolveSha(ref, repositoryRoot) {
  return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${ref}^{commit}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function defaultIsAncestor(baseSha, candidateSha, repositoryRoot) {
  try {
    execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", baseSha, candidateSha], {
      cwd: repositoryRoot,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function defaultValidateCoverageProof({ repositoryRoot, scope, candidateSha }) {
  if (scope === "web" || scope === "mobile") {
    try {
      return validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope });
    } catch {
      return validateCoverageEvidence({
        repositoryRoot,
        scope,
        expectedCandidateSha: candidateSha,
        candidateRef: candidateSha,
      });
    }
  }
  return validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope });
}

function loadExternalApprovedRegistry(repositoryRoot) {
  const registryPath = path.join(repositoryRoot, "scripts", "checks", "reception-exceptions.json");
  if (!existsSync(registryPath)) return [];
  try {
    const raw = JSON.parse(readFileSync(registryPath, "utf8"));
    return Array.isArray(raw?.exceptions) ? raw.exceptions : [];
  } catch {
    return [];
  }
}

const NATIVE_BASELINE_FILES = Object.freeze({
  runtime: "duplication-runtime-baseline.json",
  tests: "duplication-tests-baseline.json",
  "fixtures/data": "duplication-data-baseline.json",
  "sql-tests": "duplication-sql-tests-baseline.json",
});

function loadNativeBaselinesByScope(repositoryRoot) {
  const baselines = {};
  for (const [scopeName, fileName] of Object.entries(NATIVE_BASELINE_FILES)) {
    const p = path.join(repositoryRoot, "scripts", "checks", fileName);
    if (!existsSync(p)) continue;
    try {
      const raw = JSON.parse(readFileSync(p, "utf8"));
      nativeBaselineFingerprintCount(raw);
      baselines[scopeName] = raw;
    } catch {
      // Malformed baseline is excluded so no fingerprint is falsely waived
    }
  }
  return baselines;
}

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function readVerifiedProofOccurrences({ repositoryRoot, proof, proofFile }) {
  const proofDir = path.dirname(proofFile);
  const occurrencesByScope = {};
  const fingerprintsByScope = {};
  for (const scopeEntry of proof?.scopes ?? []) {
    const jsonPath = path.join(proofDir, ...String(scopeEntry.report?.jsonPath ?? "").split("/"));
    const sarifPath = path.join(proofDir, ...String(scopeEntry.report?.sarifPath ?? "").split("/"));
    const jsonReport = JSON.parse(readFileSync(jsonPath, "utf8"));
    const sarifReport = JSON.parse(readFileSync(sarifPath, "utf8"));
    occurrencesByScope[scopeEntry.name] = readJscpdOccurrences(jsonReport, sarifReport, scopeEntry.name, { repositoryRoot });
    fingerprintsByScope[scopeEntry.name] = readJscpdFingerprints(sarifReport);
  }
  return { occurrencesByScope, fingerprintsByScope };
}

function readVerifiedScopedRunOccurrences({ repositoryRoot, covDup, expectedCandidateSha }) {
  if (!covDup?.auditedSha || covDup.auditedSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    throw new Error("JSCPD_SCOPED_RUN auditedSha mismatch.");
  }
  if (covDup.measurementStatus !== "MEASURED" || covDup.status === "FAIL") {
    throw new Error("JSCPD_SCOPED_RUN measurement status is not passing.");
  }
  const artifacts = covDup.provenance?.duplication?.reportArtifacts;
  if (!Array.isArray(artifacts) || artifacts.length === 0) {
    throw new Error("JSCPD_SCOPED_RUN requires verifiable reportArtifacts.");
  }
  const occurrencesByScope = {};
  const fingerprintsByScope = {};
  for (const artifact of artifacts) {
    if (!artifact?.scope || !artifact.jsonPath || !artifact.sarifPath || !artifact.jsonSha256 || !artifact.sarifSha256) {
      throw new Error("JSCPD_SCOPED_RUN report artifact entry is incomplete.");
    }
    const jsonPath = path.resolve(repositoryRoot, artifact.jsonPath);
    const sarifPath = path.resolve(repositoryRoot, artifact.sarifPath);
    if (sha256File(jsonPath) !== artifact.jsonSha256 || sha256File(sarifPath) !== artifact.sarifSha256) {
      throw new Error(`JSCPD_SCOPED_RUN report hash mismatch for ${artifact.scope}.`);
    }
    const jsonReport = JSON.parse(readFileSync(jsonPath, "utf8"));
    const sarifReport = JSON.parse(readFileSync(sarifPath, "utf8"));
    occurrencesByScope[artifact.scope] = readJscpdOccurrences(jsonReport, sarifReport, artifact.scope, { repositoryRoot });
    fingerprintsByScope[artifact.scope] = readJscpdFingerprints(sarifReport);
  }
  return { occurrencesByScope, fingerprintsByScope };
}

function parseArg(argv, prefix) {
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? null;
}

export function runReceptionCheck({
  repositoryRoot = defaultRepositoryRoot,
  argv = process.argv.slice(2),
  resolveSha = (ref) => defaultResolveSha(ref, repositoryRoot),
  isAncestor = (baseSha, candidateSha) => defaultIsAncestor(baseSha, candidateSha, repositoryRoot),
  validateDupProof = validateDuplicationPublicationProof,
  validateCovProof = defaultValidateCoverageProof,
} = {}) {
  const reportPath = parseArg(argv, "--report=");
  const covDupReportPath = parseArg(argv, "--coverage-duplication-report=");
  const cliBaseRef = parseArg(argv, "--base-ref=");
  const currentRef = parseArg(argv, "--current-ref=") ?? "HEAD";
  const jsonOutput = argv.includes("--json");
  const strict = argv.includes("--strict");

  const expectedCandidateSha = resolveSha(currentRef);
  let input = {};
  if (reportPath) {
    input = JSON.parse(readFileSync(path.resolve(repositoryRoot, reportPath), "utf8"));
  }

  const extraBlockingReasons = [];
  const resolvedBaseRef = cliBaseRef ?? input.baseRef ?? null;
  let baseSha = null;
  if (!resolvedBaseRef) {
    extraBlockingReasons.push("BASE_REF_REQUIRED");
  } else {
    try {
      baseSha = resolveSha(resolvedBaseRef);
      if (baseSha.toLowerCase() === expectedCandidateSha.toLowerCase() || !isAncestor(baseSha, expectedCandidateSha)) {
        extraBlockingReasons.push("INVALID_BASE_REF");
        baseSha = null;
      }
    } catch {
      extraBlockingReasons.push("INVALID_BASE_REF");
      baseSha = null;
    }
  }

  const expectedFiles = baseSha
    ? getExpectedRuntimeFilesFromGit({ repositoryRoot, baseRef: baseSha, currentRef: expectedCandidateSha })
    : [];
  const expectedTestFiles = baseSha
    ? getExpectedTestFilesFromGit({ repositoryRoot, baseRef: baseSha, currentRef: expectedCandidateSha })
    : [];

  let files = [];
  let duplication = undefined;

  if (Array.isArray(input.expectedFiles) && input.expectedFiles.length < expectedFiles.length) {
    extraBlockingReasons.push("ARTIFICIALLY_REDUCED_PERIMETER");
  }

  if (covDupReportPath) {
    const covDup = JSON.parse(readFileSync(path.resolve(repositoryRoot, covDupReportPath), "utf8"));
    const attestedCoverageFiles = (covDup.files ?? []).filter((f) => f.instrumentable && f.coverage?.state === "MEASURED");
    const requiredScopes = new Set([
      ...expectedFiles.map((f) => inferRuntimeScope(f)).filter(Boolean),
      ...attestedCoverageFiles.map((f) => f.runtime ?? inferRuntimeScope(f.path)).filter(Boolean),
    ]);
    let coverageProofVerified = covDup.auditedSha?.toLowerCase() === expectedCandidateSha.toLowerCase()
      && covDup.measurementStatus === "MEASURED";
    if (coverageProofVerified && requiredScopes.size > 0) {
      for (const scope of requiredScopes) {
        try {
          validateCovProof({ repositoryRoot, scope, candidateSha: expectedCandidateSha });
        } catch {
          coverageProofVerified = false;
          extraBlockingReasons.push("COVERAGE_EVIDENCE_UNVERIFIED");
          break;
        }
      }
    }

    files = attestedCoverageFiles.map((f) => ({
      path: f.path,
      scope: f.runtime,
      proofSha: covDup.auditedSha,
      proofStatus: coverageProofVerified ? "MEASURED" : "STALE",
      after: {
        statements: f.coverage?.statements?.total !== null && f.coverage?.statements?.total !== undefined ? { covered: f.coverage.statements.covered, total: f.coverage.statements.total } : null,
        lines: f.coverage?.lines?.total !== null && f.coverage?.lines?.total !== undefined ? { covered: f.coverage.lines.covered, total: f.coverage.lines.total } : null,
        functions: f.coverage?.functions?.total !== null && f.coverage?.functions?.total !== undefined ? { covered: f.coverage.functions.covered, total: f.coverage.functions.total } : null,
        branches: f.coverage?.branches?.total !== null && f.coverage?.branches?.total !== undefined ? { covered: f.coverage.branches.covered, total: f.coverage.branches.total } : null,
      },
    }));

    const dupSource = covDup.provenance?.duplication?.source;
    let dupProofVerified = false;
    let occurrencesByScope = {};
    let fingerprintsByScope = {};
    if (dupSource === "PUBLICATION_PROOF") {
      try {
        const validated = validateDupProof({ repositoryRoot, candidateSha: expectedCandidateSha });
        ({ occurrencesByScope, fingerprintsByScope } = readVerifiedProofOccurrences({
          repositoryRoot,
          proof: validated.proof,
          proofFile: validated.proofFile,
        }));
        dupProofVerified = true;
      } catch {
        dupProofVerified = false;
      }
    } else if (dupSource === "JSCPD_SCOPED_RUN") {
      try {
        ({ occurrencesByScope, fingerprintsByScope } = readVerifiedScopedRunOccurrences({
          repositoryRoot,
          covDup,
          expectedCandidateSha,
        }));
        dupProofVerified = true;
      } catch {
        dupProofVerified = false;
      }
    }

    const nativeBaselinesByScope = loadNativeBaselinesByScope(repositoryRoot);
    const qualifiedByScope = new Set();
    const justPath = path.join(repositoryRoot, "scripts", "checks", "duplication-justifications.json");
    if (dupProofVerified && existsSync(justPath)) {
      try {
        const justifications = JSON.parse(readFileSync(justPath, "utf8"));
        const allScopesPresent = Object.keys(NATIVE_BASELINE_FILES).every((s) => nativeBaselinesByScope[s] && fingerprintsByScope[s]);
        if (allScopesPresent) {
          const justReport = validateDuplicationJustificationsRegistry(justifications, {
            nativeBaselines: nativeBaselinesByScope,
            currentFingerprintsByScope: fingerprintsByScope,
            currentOccurrencesByScope: occurrencesByScope,
            reviewedRefValidation: {
              auditedSha: expectedCandidateSha,
              gitRunner: (args) => execFileSync(gitExecutable(), args, { cwd: repositoryRoot, stdio: "ignore" }),
            },
          });
          for (const id of Object.values(justReport.classifications).flat()) {
            qualifiedByScope.add(id);
          }
        }
      } catch {
        dupProofVerified = false;
      }
    }

    const modifiedFilesSet = new Set([...expectedFiles, ...expectedTestFiles]);
    const newFingerprints = [];
    const unjustifiedModifiedClones = [];
    if (dupProofVerified) {
      for (const [scopeName, occurrences] of Object.entries(occurrencesByScope)) {
        const scopeBaselineFps = nativeBaselinesByScope[scopeName]?.fingerprints ?? {};
        for (const occ of occurrences) {
          const pathA = resolveDuplicationPath(occ.occurrenceA.path, repositoryRoot);
          const pathB = resolveDuplicationPath(occ.occurrenceB.path, repositoryRoot);
          const touchesModified = modifiedFilesSet.size === 0 || modifiedFilesSet.has(pathA) || modifiedFilesSet.has(pathB);
          if (!touchesModified) continue;
          const isBaselined = Object.hasOwn(scopeBaselineFps, occ.fingerprint);
          const isQualified = qualifiedByScope.has(`${scopeName}:${occ.fingerprint}`);
          if (!isBaselined && !isQualified) {
            newFingerprints.push(occ.fingerprint);
            const file = modifiedFilesSet.has(pathA) ? pathA : pathB;
            unjustifiedModifiedClones.push({ file, scope: scopeName, fingerprint: occ.fingerprint });
          }
        }
      }
    }

    const identicalTests = baseSha
      ? detectIdenticalNewTests({
        repositoryRoot,
        candidateRef: expectedCandidateSha,
        baseRef: baseSha,
        testFiles: expectedTestFiles,
      })
      : [];

    duplication = {
      proofSha: covDup.auditedSha,
      proofStatus: dupProofVerified ? (dupSource === "PUBLICATION_PROOF" ? "REUSED_PROOF" : "MEASURED") : "NOT_MEASURED",
      newCloneFingerprints: [...new Set(newFingerprints)],
      identicalNewTests: identicalTests,
      unjustifiedModifiedFileClones: unjustifiedModifiedClones,
    };
  } else {
    if (input.duplication || (Array.isArray(input.files) && input.files.length > 0)) {
      extraBlockingReasons.push("UNATTESTED_DECLARATIVE_REPORT");
    }
    const identicalTests = baseSha && expectedTestFiles.length > 0
      ? detectIdenticalNewTests({
        repositoryRoot,
        candidateRef: expectedCandidateSha,
        baseRef: baseSha,
        testFiles: expectedTestFiles,
      })
      : [];
    if (identicalTests.length > 0) {
      duplication = {
        proofSha: expectedCandidateSha,
        proofStatus: "NOT_MEASURED",
        newCloneFingerprints: [],
        identicalNewTests: identicalTests,
        unjustifiedModifiedFileClones: [],
      };
    }
  }

  const externalApprovedRegistry = loadExternalApprovedRegistry(repositoryRoot);
  const { approvedRegistry: _ignoredAgentRegistry, ...safeInput } = input;
  const result = evaluateReception({
    ...safeInput,
    candidateSha: input.candidateSha ?? expectedCandidateSha,
    expectedCandidateSha,
    baseRef: baseSha ?? resolvedBaseRef,
    expectedFiles,
    files,
    duplication,
    duplicationRequired: true,
    approvedRegistry: externalApprovedRegistry,
  });

  if (extraBlockingReasons.length > 0) {
    result.blockingReasons = [...new Set([...result.blockingReasons, ...extraBlockingReasons])];
    result.verdict = "PARTIEL";
    result.receptionStatus = "PARTIEL";
  }

  return { result, jsonOutput, strict };
}

function main() {
  const { result, jsonOutput, strict } = runReceptionCheck();
  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`RECEPTION_VERDICT: ${result.verdict} (${result.receptionStatus})`);
    console.log(`CANDIDATE_SHA: ${result.candidateSha}`);
    console.log(`GIT_PUBLICATION_BLOCKED_BY_COVERAGE: ${result.publicationPolicy.gitPublicationBlockedByCoverage}`);
    if (result.blockingReasons.length > 0) {
      console.log(`BLOCKING_REASONS: ${result.blockingReasons.join(", ")}`);
    }
    console.log(`FILES_UNDER_TARGET: ${result.filesUnderTarget.length}`);
    console.log(`OMITTED_FILES: ${result.omittedFiles.length}`);
    console.log(`MISSING_METRICS: ${result.missingMetrics.length}`);
    console.log(`STALE_PROOFS: ${result.staleProofs.length}`);
    console.log(`UNVALIDATED_CRITICAL_SCENARIOS: ${result.unvalidatedCriticalScenarios.length}`);
    console.log(`UNAUTHORIZED_EXCEPTIONS: ${result.unauthorizedExceptions.length}`);
    console.log(`AUTHORIZED_EXCEPTIONS: ${result.authorizedExceptions.length}`);
    console.log(`DUPLICATION_STATUS: ${result.duplication?.status ?? "NOT_PROVIDED"}`);
  }

  if (strict && result.verdict !== "TERMINÉ") {
    process.exitCode = 1;
  }
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
