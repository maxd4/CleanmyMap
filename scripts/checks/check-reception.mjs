#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";
import {
  detectIdenticalNewTests,
  evaluateReception,
  getExpectedRuntimeFilesFromGit,
  getExpectedTestFilesFromGit,
} from "./reception-gate.mjs";

const defaultRepositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function defaultResolveSha(ref, repositoryRoot) {
  return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${ref}^{commit}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function loadDuplicationJustificationSet(repositoryRoot) {
  const justPath = path.join(repositoryRoot, "scripts", "checks", "duplication-justifications.json");
  if (!existsSync(justPath)) return new Set();
  try {
    const raw = JSON.parse(readFileSync(justPath, "utf8"));
    return new Set((raw.justifications ?? []).map((j) => j.fingerprint).filter(Boolean));
  } catch {
    return new Set();
  }
}

function loadNativeBaselineFingerprintSet(repositoryRoot) {
  const fps = new Set();
  for (const name of [
    "duplication-runtime-baseline.json",
    "duplication-tests-baseline.json",
    "duplication-data-baseline.json",
    "duplication-sql-tests-baseline.json",
  ]) {
    const p = path.join(repositoryRoot, "scripts", "checks", name);
    if (!existsSync(p)) continue;
    try {
      const raw = JSON.parse(readFileSync(p, "utf8"));
      for (const fp of Object.keys(raw.fingerprints ?? {})) fps.add(fp);
    } catch {
      // Ignore malformed baseline here; duplication validator catches it
    }
  }
  return fps;
}

function parseArg(argv, prefix) {
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? null;
}

export function runReceptionCheck({
  repositoryRoot = defaultRepositoryRoot,
  argv = process.argv.slice(2),
  resolveSha = (ref) => defaultResolveSha(ref, repositoryRoot),
  validateDupProof = validateDuplicationPublicationProof,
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

  // CLI --base-ref is authoritative over any declarative baseRef in JSON.
  const resolvedBaseRef = cliBaseRef ?? input.baseRef ?? null;
  const expectedFiles = resolvedBaseRef
    ? getExpectedRuntimeFilesFromGit({ repositoryRoot, baseRef: resolvedBaseRef, currentRef: expectedCandidateSha })
    : null;
  const expectedTestFiles = resolvedBaseRef
    ? getExpectedTestFilesFromGit({ repositoryRoot, baseRef: resolvedBaseRef, currentRef: expectedCandidateSha })
    : [];

  let files = input.files ?? [];
  let duplication = input.duplication;
  const extraBlockingReasons = [];

  if (Array.isArray(expectedFiles) && Array.isArray(input.expectedFiles) && input.expectedFiles.length < expectedFiles.length) {
    extraBlockingReasons.push("ARTIFICIALLY_REDUCED_PERIMETER");
  }

  if (covDupReportPath) {
    const covDup = JSON.parse(readFileSync(path.resolve(repositoryRoot, covDupReportPath), "utf8"));
    const attestedCoverageFiles = (covDup.files ?? []).filter((f) => f.instrumentable && f.coverage?.state === "MEASURED");
    files = attestedCoverageFiles.map((f) => ({
      path: f.path,
      scope: f.runtime,
      proofSha: covDup.auditedSha,
      proofStatus: covDup.measurementStatus === "MEASURED" ? "MEASURED" : "STALE",
      after: {
        statements: f.coverage?.statements?.total !== null && f.coverage?.statements?.total !== undefined ? { covered: f.coverage.statements.covered, total: f.coverage.statements.total } : null,
        lines: f.coverage?.lines?.total !== null && f.coverage?.lines?.total !== undefined ? { covered: f.coverage.lines.covered, total: f.coverage.lines.total } : null,
        functions: f.coverage?.functions?.total !== null && f.coverage?.functions?.total !== undefined ? { covered: f.coverage.functions.covered, total: f.coverage.functions.total } : null,
        branches: f.coverage?.branches?.total !== null && f.coverage?.branches?.total !== undefined ? { covered: f.coverage.branches.covered, total: f.coverage.branches.total } : null,
      },
    }));

    const dupSource = covDup.provenance?.duplication?.source;
    let dupProofVerified = false;
    if (dupSource === "PUBLICATION_PROOF") {
      try {
        validateDupProof({ repositoryRoot, candidateSha: expectedCandidateSha });
        dupProofVerified = true;
      } catch {
        dupProofVerified = false;
      }
    } else if (dupSource === "JSCPD_SCOPED_RUN" && covDup.measurementStatus === "MEASURED" && covDup.status !== "FAIL") {
      dupProofVerified = true;
    }

    const justifiedFps = loadDuplicationJustificationSet(repositoryRoot);
    const nativeBaselineFps = loadNativeBaselineFingerprintSet(repositoryRoot);
    const modifiedFilesSet = new Set([...(expectedFiles ?? []), ...expectedTestFiles]);
    const relevantFiles = modifiedFilesSet.size > 0
      ? (covDup.files ?? []).filter((f) => modifiedFilesSet.has(f.path))
      : (covDup.files ?? []);

    const newFingerprints = [];
    const unjustifiedModifiedClones = [];
    for (const f of relevantFiles) {
      for (const fp of f.duplication?.fingerprints ?? []) {
        if (!nativeBaselineFps.has(fp) && !justifiedFps.has(fp)) {
          newFingerprints.push(fp);
          unjustifiedModifiedClones.push({ file: f.path, fingerprint: fp });
        }
      }
    }

    const identicalTests = detectIdenticalNewTests({
      repositoryRoot,
      testFiles: expectedTestFiles,
    });

    duplication = {
      proofSha: covDup.auditedSha,
      proofStatus: dupProofVerified ? (dupSource === "PUBLICATION_PROOF" ? "REUSED_PROOF" : "MEASURED") : "NOT_MEASURED",
      newCloneFingerprints: [...new Set(newFingerprints)],
      identicalNewTests: identicalTests,
      unjustifiedModifiedFileClones: unjustifiedModifiedClones,
    };
  } else if (expectedTestFiles.length > 0 && duplication && typeof duplication === "object") {
    const identicalTests = detectIdenticalNewTests({
      repositoryRoot,
      testFiles: expectedTestFiles,
    });
    if (identicalTests.length > 0) {
      duplication = {
        ...duplication,
        identicalNewTests: identicalTests,
      };
    }
  }

  const result = evaluateReception({
    ...input,
    candidateSha: input.candidateSha ?? expectedCandidateSha,
    expectedCandidateSha,
    baseRef: resolvedBaseRef,
    expectedFiles,
    files,
    duplication,
    duplicationRequired: true,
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
