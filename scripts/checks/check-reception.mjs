#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { evaluateReception, getExpectedRuntimeFilesFromGit } from "./reception-gate.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function resolveSha(ref) {
  return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${ref}^{commit}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function parseArg(prefix) {
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? null;
}

function main() {
  const reportPath = parseArg("--report=");
  const covDupReportPath = parseArg("--coverage-duplication-report=");
  const baseRef = parseArg("--base-ref=");
  const currentRef = parseArg("--current-ref=") ?? "HEAD";
  const jsonOutput = process.argv.includes("--json");
  const strict = process.argv.includes("--strict");
  const requireDuplication = process.argv.includes("--require-duplication");

  const expectedCandidateSha = resolveSha(currentRef);
  let input = {};
  if (reportPath) {
    input = JSON.parse(readFileSync(path.resolve(repositoryRoot, reportPath), "utf8"));
  }
  if (covDupReportPath) {
    const covDup = JSON.parse(readFileSync(path.resolve(repositoryRoot, covDupReportPath), "utf8"));
    input = {
      ...input,
      candidateSha: input.candidateSha ?? covDup.auditedSha,
      files: input.files ?? (covDup.files ?? []).filter((f) => f.instrumentable).map((f) => ({
        path: f.path,
        scope: f.runtime,
        after: {
          statements: f.coverage?.statements?.total !== null ? { covered: f.coverage.statements.covered, total: f.coverage.statements.total } : null,
          lines: f.coverage?.lines?.total !== null ? { covered: f.coverage.lines.covered, total: f.coverage.lines.total } : null,
          functions: f.coverage?.functions?.total !== null ? { covered: f.coverage.functions.covered, total: f.coverage.functions.total } : null,
          branches: f.coverage?.branches?.total !== null ? { covered: f.coverage.branches.covered, total: f.coverage.branches.total } : null,
        },
      })),
      duplication: input.duplication ?? {
        proofSha: covDup.auditedSha,
        proofStatus: covDup.provenance?.duplication?.source === "PUBLICATION_PROOF" || covDup.provenance?.duplication?.source === "JSCPD_SCOPED_RUN" ? "MEASURED" : "NOT_MEASURED",
        unjustifiedModifiedFileClones: (covDup.files ?? []).filter((f) => (f.duplication?.cloneCount ?? 0) > 0).length,
      },
    };
  }

  const resolvedBaseRef = input.baseRef ?? baseRef;
  const expectedFiles = input.expectedFiles ?? (resolvedBaseRef
    ? getExpectedRuntimeFilesFromGit({ repositoryRoot, baseRef: resolvedBaseRef, currentRef: expectedCandidateSha })
    : null);

  const result = evaluateReception({
    ...input,
    candidateSha: input.candidateSha ?? expectedCandidateSha,
    expectedCandidateSha,
    baseRef: resolvedBaseRef,
    expectedFiles,
    duplicationRequired: requireDuplication || Boolean(covDupReportPath) || Boolean(input.duplicationRequired),
  });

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
