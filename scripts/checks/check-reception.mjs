#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { collectReceptionCoverage, resolveReceptionProfile, validateReceptionCoverage } from "./reception-profile.mjs";
import { resolvePythonExecutable, selectTargetedTests } from "../ci/targeted-runtime-coverage.mjs";
import { verifyBehavioralValidationProof } from "../ci/behavioral-validation-proof.mjs";
import { verifyPublishedCommitAttributions } from "../ci/publish-commit-attribution.mjs";
import { verifyDynamicCandidateMaterialization } from "../ci/validation-evidence.mjs";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { verifyExecutionEvidence } from "./execution-evidence.mjs";
import {
  defaultIsAncestor,
  defaultResolveSha,
  loadExternalApprovedRegistry,
  NATIVE_BASELINE_FILES,
  loadNativeBaselinesByScope,
  readGitCandidateText,
  readSummaryMetricsByFile,
  provenEmptyMetrics,
  readVerifiedProofOccurrences,
  readVerifiedScopedRunOccurrences,
  requiredDuplicationScopesForFiles,
} from "./reception-evidence-files.mjs";
export { provenEmptyMetrics, readSummaryMetricsByFile, readVerifiedScopedRunOccurrences };
import {
  listGitCandidateFiles,
  resolveDuplicationPath,
  validateDuplicationJustificationsRegistry,
} from "./duplication-policy.mjs";
import {
  evaluateIdenticalNewTests,
  evaluateReception,
  getExpectedRuntimeFilesFromGit,
  getExpectedTestFilesFromGit,
  inferRuntimeScope,
} from "./reception-gate.mjs";

const defaultRepositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function parseArg(argv, prefix) {
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? null;
}

export function runReceptionCheck({
  repositoryRoot = defaultRepositoryRoot,
  argv = process.argv.slice(2),
  resolveSha = (ref) => defaultResolveSha(ref, repositoryRoot),
  isAncestor = (baseSha, candidateSha) => defaultIsAncestor(baseSha, candidateSha, repositoryRoot),
  validateDupProof = validateDuplicationPublicationProof,
  validateCovProof = null,
  verifyBehavioralProof = verifyBehavioralValidationProof,
} = {}) {
  const reportPath = parseArg(argv, "--report=");
  const covDupReportPath = parseArg(argv, "--coverage-duplication-report=");
  const cliBaseRef = parseArg(argv, "--base-ref=");
  const currentRef = parseArg(argv, "--current-ref=") ?? "HEAD";
  const jsonOutput = argv.includes("--json");
  const profile = resolveReceptionProfile(argv);
  const validateCoverageProof = validateCovProof ?? ((options) => validateReceptionCoverage({ ...options, readMetricsByFile: readSummaryMetricsByFile }));
  const validateProof = (validator, options) => {
    if (!jsonOutput) return validator(options);
    const log = console.log;
    try {
      console.log = () => {};
      return validator(options);
    } finally {
      console.log = log;
    }
  };

  const expectedCandidateSha = resolveSha(currentRef);
  let input = {};
  if (reportPath) {
    input = JSON.parse(readFileSync(path.resolve(repositoryRoot, reportPath), "utf8"));
  }

  const extraBlockingReasons = [];
  const proofDiagnostics = [];
  const diagnose = (code, error, scope = null) => {
    proofDiagnostics.push({ code, scope, reason: String(error instanceof Error ? error.message : error).slice(0, 500) });
  };
  let evidenceRoot = repositoryRoot;
  if (process.env.CMM_VALIDATION_SCOPE === "DYNAMIC_CANDIDATE") {
    const canonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
    const materialization = canonicalRoot && verifyDynamicCandidateMaterialization({
      repositoryRoot: canonicalRoot, candidateRoot: repositoryRoot, candidateSha: expectedCandidateSha,
    });
    if (materialization?.verified) evidenceRoot = path.resolve(canonicalRoot);
    else {
      extraBlockingReasons.push("DYNAMIC_CANDIDATE_MATERIALIZATION_UNVERIFIED");
      diagnose("DYNAMIC_CANDIDATE_MATERIALIZATION_UNVERIFIED", materialization?.reason ?? "Canonical root missing");
    }
  }
  const coveragePublicationRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT
    ?? (evidenceRoot !== repositoryRoot ? path.join(evidenceRoot, "artifacts/coverage-publication") : null);
  const duplicationPublicationRoot = process.env.CMM_DUPLICATION_PUBLICATION_ROOT
    ?? (evidenceRoot !== repositoryRoot ? path.join(evidenceRoot, "artifacts/duplication-publication") : null);
  const resolvedBaseRef = cliBaseRef;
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
  const behaviorallyCoveredFiles = new Set();
  const expectedWebFiles = expectedFiles.filter((file) => inferRuntimeScope(file) === "web");
  let canonicalBehavioralProof = null;
  let canonicalBehavioralScenario = null;
  if (baseSha && expectedWebFiles.length > 0) {
    try {
      const verified = verifyBehavioralProof({ repositoryRoot: evidenceRoot, candidateSha: expectedCandidateSha, baseSha });
      const proof = verified?.proof;
      const validIdentity = verified?.verified === true
        && proof?.candidateSha?.toLowerCase() === expectedCandidateSha.toLowerCase()
        && proof?.baseSha?.toLowerCase() === baseSha.toLowerCase()
        && proof.successful === true
        && proof.execution?.status === "PASS"
        && proof.execution?.exitCode === 0
        && Number.isInteger(proof.testCount) && proof.testCount > 0
        && Array.isArray(proof.testFiles) && proof.testFiles.length > 0
        && /^[0-9a-f]{64}$/i.test(String(proof.proofSha256 ?? ""))
        && ["vitest-related", "vitest-full"].includes(proof.method)
        && Array.isArray(proof.execution.selectedRuntimeFiles);
      const selectedWebFiles = new Set(proof?.execution?.selectedRuntimeFiles ?? []);
      const coveredWebFiles = validIdentity
        ? (proof.method === "vitest-full"
          ? expectedWebFiles
          : expectedWebFiles.filter((file) => selectedWebFiles.has(file)))
        : [];
      if (coveredWebFiles.length > 0) {
        canonicalBehavioralProof = verified;
        for (const file of coveredWebFiles) behaviorallyCoveredFiles.add(file);
        canonicalBehavioralScenario = {
          name: `canonical-web-${proof.method}`,
          source: "CANONICAL_BEHAVIORAL_PROOF",
          method: proof.method,
          status: "PASS",
          exitCode: 0,
          proofSha: expectedCandidateSha,
          command: `verified canonical ${proof.method} proof`,
          artifactPath: `canonical-behavioral-proof/${expectedCandidateSha}/${baseSha}`,
          artifactSha256: proof.proofSha256,
          candidateSha: expectedCandidateSha,
          baseSha,
          testFiles: proof.testFiles.map(({ path: file }) => file),
        };
      } else {
        diagnose("CANONICAL_BEHAVIORAL_PROOF_UNVERIFIED", verified?.reason ?? "Verified proof does not cover changed Web files", "web");
      }
    } catch (error) {
      diagnose("CANONICAL_BEHAVIORAL_PROOF_UNVERIFIED", error, "web");
    }
  }

  let perimeter = null;
  if (baseSha) {
    try {
      const inventory = verifyPublishedCommitAttributions({
        repositoryRoot: evidenceRoot, remoteSha: baseSha, candidateSha: expectedCandidateSha,
      });
      const changedFiles = execFileSync(gitExecutable(), [
        "diff", "--name-only", "--no-renames", baseSha, expectedCandidateSha, "--",
      ], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
        .split(/\r?\n/).filter(Boolean);
      const attributed = new Set(inventory.flatMap((commit) => commit.changedPaths ?? []));
      if (!inventory.length || inventory.some((commit) => commit.attested !== true)
        || changedFiles.some((file) => !attributed.has(file))) throw new Error("Unattributed changes");
      perimeter = { verified: true, baseSha, candidateSha: expectedCandidateSha, changedFiles, expectedFiles };
    } catch (error) {
      extraBlockingReasons.push("GIT_ATTRIBUTION_UNVERIFIED");
      diagnose("GIT_ATTRIBUTION_UNVERIFIED", error);
    }
  }

  const { verifiedCoverage, status: coverageEvidenceStatus } = collectReceptionCoverage({ profile, expectedFiles,
    candidateSha: expectedCandidateSha, repositoryRoot, evidenceRoot, publicationRoot: coveragePublicationRoot, covDupReportPath,
    validateProof, validateCoverageProof, readMetricsByFile: readSummaryMetricsByFile, provenEmptyMetrics, inferRuntimeScope,
    extraBlockingReasons, diagnose });
  let files = expectedFiles.filter((file) => verifiedCoverage.has(file)).map((file) => ({
    path: file, scope: inferRuntimeScope(file), proofSha: expectedCandidateSha,
    proofStatus: "MEASURED", after: verifiedCoverage.get(file).metrics,
  }));
  let duplication = undefined;

  if (Array.isArray(input.expectedFiles) && input.expectedFiles.length < expectedFiles.length) {
    extraBlockingReasons.push("ARTIFICIALLY_REDUCED_PERIMETER");
  }

  let automaticDup = null;
  let duplicationEvidenceStatus = profile === "development" ? "NOT_REQUIRED_IN_DEV" : "NOT_MEASURED";
  if (!covDupReportPath && (expectedFiles.length || expectedTestFiles.length)) {
    try {
      const validated = validateProof(validateDupProof, { repositoryRoot, candidateSha: expectedCandidateSha,
        publicationRoot: duplicationPublicationRoot });
      automaticDup = { auditedSha: expectedCandidateSha, provenance: { duplication: { source: "PUBLICATION_PROOF" } }, validated };
      duplicationEvidenceStatus = "MEASURED";
    } catch (error) {
      if (!(profile === "development" && !covDupReportPath && /proof is missing for/i.test(String(error)))) {
        const stale = /stale|mismatch|invalid/i.test(String(error));
        duplicationEvidenceStatus = stale ? "STALE" : "INVALID";
        extraBlockingReasons.push(stale ? "STALE_PROOF" : "DUPLICATION_EVIDENCE_UNVERIFIED");
        diagnose(stale ? "DUPLICATION_PROOF_STALE" : "DUPLICATION_EVIDENCE_UNVERIFIED", error);
      }
    }
  }
  if (covDupReportPath || automaticDup) {
    const covDup = automaticDup ?? JSON.parse(readFileSync(path.resolve(repositoryRoot, covDupReportPath), "utf8"));
    for (const declaration of covDup.files ?? []) {
      const verified = verifiedCoverage.get(declaration.path)?.metrics;
      if (!verified || !declaration.coverage) continue;
      for (const metric of ["statements", "lines", "functions", "branches"]) {
        const claimed = declaration.coverage[metric];
        if (claimed && (claimed.covered !== verified[metric]?.covered || claimed.total !== verified[metric]?.total)) {
          extraBlockingReasons.push("COVERAGE_METRICS_TAMPERED");
        }
      }
    }
    const dupSource = covDup.provenance?.duplication?.source;
    let dupProofVerified = false;
    let occurrencesByScope = {};
    let fingerprintsByScope = {};
    const candidateFiles = listGitCandidateFiles(repositoryRoot, expectedCandidateSha);
    if (dupSource === "PUBLICATION_PROOF" || dupSource === "JSCPD_SCOPED_RUN") {
      try {
        if (dupSource === "JSCPD_SCOPED_RUN") {
          readVerifiedScopedRunOccurrences({
            repositoryRoot, covDup, expectedCandidateSha,
            requiredScopes: requiredDuplicationScopesForFiles([...expectedFiles, ...expectedTestFiles]), candidateFiles,
          });
        }
        // Scoped declarations also require the canonical publication attestation.
        const validated = automaticDup?.validated ?? validateProof(validateDupProof, { repositoryRoot,
          candidateSha: expectedCandidateSha, publicationRoot: duplicationPublicationRoot });
        ({ occurrencesByScope, fingerprintsByScope } = readVerifiedProofOccurrences({
          repositoryRoot,
          proof: validated.proof,
          proofFile: validated.proofFile,
          candidateFiles,
        }));
        dupProofVerified = true;
      } catch (error) {
        dupProofVerified = false;
        diagnose("DUPLICATION_EVIDENCE_UNVERIFIED", error);
      }
    }

    const nativeBaselinesByScope = loadNativeBaselinesByScope(repositoryRoot, expectedCandidateSha);
    const qualifiedByScope = new Set();
    if (dupProofVerified && candidateFiles.has("scripts/checks/duplication-justifications.json")) {
      try {
        const justifications = JSON.parse(readGitCandidateText(repositoryRoot, expectedCandidateSha, "scripts/checks/duplication-justifications.json"));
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

    const identicalEval = baseSha
      ? evaluateIdenticalNewTests({
        repositoryRoot,
        candidateRef: expectedCandidateSha,
        baseRef: baseSha,
        testFiles: expectedTestFiles,
      })
      : { status: "NOT_MEASURED", duplicates: null };
    if (identicalEval.status !== "MEASURED") {
      extraBlockingReasons.push("IDENTICAL_TESTS_NOT_MEASURED");
    }

    duplication = {
      proofSha: covDup.auditedSha,
      proofStatus: dupProofVerified ? (dupSource === "PUBLICATION_PROOF" ? "REUSED_PROOF" : "MEASURED") : "NOT_MEASURED",
      newCloneFingerprints: [...new Set(newFingerprints)],
      identicalNewTests: identicalEval.status === "MEASURED" ? identicalEval.duplicates : null,
      unjustifiedModifiedFileClones: unjustifiedModifiedClones,
    };
  } else {
    if (input.duplication || (Array.isArray(input.files) && input.files.length > 0)) {
      extraBlockingReasons.push("UNATTESTED_DECLARATIVE_REPORT");
    }
    if (baseSha && expectedTestFiles.length > 0) {
      const identicalEval = evaluateIdenticalNewTests({
        repositoryRoot,
        candidateRef: expectedCandidateSha,
        baseRef: baseSha,
        testFiles: expectedTestFiles,
      });
      if (profile === "full" && identicalEval.status !== "MEASURED") {
        extraBlockingReasons.push("IDENTICAL_TESTS_NOT_MEASURED");
      } else if (identicalEval.duplicates.length > 0) {
        duplication = {
          proofSha: expectedCandidateSha,
          proofStatus: "NOT_MEASURED",
          newCloneFingerprints: [],
          identicalNewTests: identicalEval.duplicates,
          unjustifiedModifiedFileClones: [],
        };
      }
    }
  }

  const externalApprovedRegistry = loadExternalApprovedRegistry(repositoryRoot, expectedCandidateSha);
  const { approvedRegistry: _ignoredAgentRegistry, ...safeInput } = input;
  const selectedTestsByFile = new Map();
  const verifyScopedExecution = (record, sha) => {
    if (record === canonicalBehavioralScenario) {
      return canonicalBehavioralProof?.verified === true
        && record.candidateSha === sha
        && record.candidateSha === expectedCandidateSha
        && record.baseSha === baseSha;
    }
    if (!verifyExecutionEvidence(evidenceRoot, record, sha, { gitRepositoryRoot: repositoryRoot })) return false;
    try {
      // The dependency selectors read the checkout. Never use a different
      // checkout to establish the candidate's behavioral scope.
      if (defaultResolveSha("HEAD", repositoryRoot) !== sha || execFileSync(gitExecutable(), [
        "status", "--porcelain", "--untracked-files=normal", "--", "scripts", "apps/web/scripts",
        "apps/web/src", "apps/mobile", "maintenance/python", "package.json", "package-lock.json",
      ], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()) return false;
      const artifact = JSON.parse(readFileSync(resolvePathWithinRoot(evidenceRoot, record.artifactPath), "utf8"));
      const argv = artifact.argv.map((arg) => String(arg).replaceAll("\\", "/"));
      const executable = path.posix.basename(argv[0]).toLowerCase();
      const nodeTests = /^node(?:\.exe)?$/.test(executable) && argv[1] === "--test";
      const pythonTests = /^python(?:3|\.exe|3\.exe)?$/.test(executable) && argv[1] === "-m" && argv[2] === "pytest";
      const vitestTests = /^node(?:\.exe)?$/.test(executable) && argv[1]?.endsWith("/vitest.mjs")
        && ["run", "related"].includes(argv[2]);
      if (!nodeTests && !pythonTests && !vitestTests) return false;
      const matches = (file) => argv.some((arg) => arg === file || arg === file.replace(/^apps\/mobile\//, "")
        || arg.endsWith("/" + file));
      let matched = false;
      for (const file of expectedFiles) {
        const scope = inferRuntimeScope(file);
        if (scope === "mobile" && argv.includes("related") && matches(file)) {
          behaviorallyCoveredFiles.add(file);
          matched = true;
        }
        if (scope !== "node" && scope !== "python") continue;
        if (!selectedTestsByFile.has(file)) {
          const python = scope === "python" ? resolvePythonExecutable({ root: repositoryRoot }) : null;
          selectedTestsByFile.set(file, selectTargetedTests({ repositoryRoot, scope, files: [file], pythonExecutable: python }).tests);
        }
        if (selectedTestsByFile.get(file).some(matches)) {
          behaviorallyCoveredFiles.add(file);
          matched = true;
        }
      }
      return matched;
    } catch { return false; }
  };
  const verifyIntegration = (record, sha) => {
    if (!verifyScopedExecution(record, sha)) return false;
    try {
      const artifact = JSON.parse(readFileSync(resolvePathWithinRoot(evidenceRoot, record.artifactPath), "utf8"));
      return artifact.argv.some((argument) => {
        const file = String(argument).replaceAll("\\", "/").replace(/^.*?((?:scripts|apps|maintenance)\/)/, "$1");
        if (!/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)) return false;
        const source = readGitCandidateText(repositoryRoot, sha, file);
        return /\.integration\.(?:test|spec)\./.test(file)
          || (file === "scripts/checks/reception-gate.test.mjs" && /runReceptionCheck\(/.test(source));
      });
    } catch { return false; }
  };
  const verifyDiscriminating = (record, base, candidate) => {
    if (!base || base === candidate || !Array.isArray(record.argv)
      || !verifyExecutionEvidence(evidenceRoot, record.baseline, base, { expectedStatus: "FAIL", expectedArgv: record.argv, gitRepositoryRoot: repositoryRoot })) return false;
    try {
      const output = ["stdout", "stderr"].map((stream) => readFileSync(
        resolvePathWithinRoot(evidenceRoot, `${record.baseline.artifactPath}.${stream}`, { label: "baseline output" }), "utf8",
      )).join("\n");
      return /AssertionError|\bnot ok\b|\bFAILED\b/.test(output);
    } catch { return false; }
  };
  const result = evaluateReception({
    ...safeInput,
    scenarios: canonicalBehavioralScenario
      ? [...(Array.isArray(safeInput.scenarios) ? safeInput.scenarios : []), canonicalBehavioralScenario]
      : safeInput.scenarios,
    candidateSha: input.candidateSha ?? expectedCandidateSha,
    expectedCandidateSha,
    baseRef: baseSha ?? resolvedBaseRef,
    expectedFiles,
    files,
    duplication,
    profile,
    coverageEvidenceStatus,
    duplicationEvidenceStatus: covDupReportPath || automaticDup ? null : duplicationEvidenceStatus,
    duplicationRequired: expectedFiles.length > 0 || expectedTestFiles.length > 0,
    approvedRegistry: externalApprovedRegistry,
    verifyExecutionArtifact: verifyScopedExecution,
    verifyIntegrationArtifact: verifyIntegration,
    verifyBehavioralScope: () => expectedFiles.every((file) => behaviorallyCoveredFiles.has(file)),
    verifyDiscriminatingArtifact: verifyDiscriminating,
    verifyPerimeter: () => perimeter,
    verifyCoverageArtifact: (file) => verifiedCoverage.get(file) ?? null,
    verifyDuplicationArtifact: (record) => record === duplication && ["MEASURED", "REUSED_PROOF"].includes(record?.proofStatus),
    // Registry text alone cannot establish the identity or authorization of an owner.
    verifyOwnerApproval: () => false,
  });

  if (extraBlockingReasons.length > 0) {
    result.blockingReasons = [...new Set([...result.blockingReasons, ...extraBlockingReasons])];
    result.verdict = "PARTIEL";
    result.receptionStatus = "PARTIEL";
  }
  result.proofDiagnostics = proofDiagnostics;
  result.coverageProvenance = [...verifiedCoverage.entries()]
    .filter(([file]) => expectedFiles.includes(file))
    .map(([file, proof]) => ({ file, verifiedCandidateSha: expectedCandidateSha, ...proof.provenance }));

  return { profile, result, jsonOutput };
}

function main() {
  const { result, jsonOutput } = runReceptionCheck();
  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`RECEPTION_PROFILE: ${result.receptionProfile}`);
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
    for (const diagnostic of result.proofDiagnostics) console.log(`PROOF_DIAGNOSTIC: ${JSON.stringify(diagnostic)}`);
    console.log(`UNVALIDATED_CRITICAL_SCENARIOS: ${result.unvalidatedCriticalScenarios.length}`);
    console.log(`UNAUTHORIZED_EXCEPTIONS: ${result.unauthorizedExceptions.length}`);
    console.log(`AUTHORIZED_EXCEPTIONS: ${result.authorizedExceptions.length}`);
    console.log(`DUPLICATION_STATUS: ${result.duplication?.status ?? "NOT_PROVIDED"}`);
    console.log(`COVERAGE_STATUS: ${result.coverage?.status ?? "NOT_MEASURED"}`);
  }

  if (result.receptionProfile === "full" && result.verdict !== "TERMINÉ") {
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
