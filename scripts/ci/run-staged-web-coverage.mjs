#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { captureStagedCoverageCandidate, assertStagedCoverageCandidateStable } from "./staged-coverage-candidate.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function main() {
  const candidate = captureStagedCoverageCandidate({ repositoryRoot });
  if (!candidate.required) {
    console.log(`STAGED_WEB_COVERAGE: NOT_REQUIRED (${candidate.reason})`);
    return;
  }
  const environment = {
    ...process.env,
    CMM_COVERAGE_PUBLICATION_ROOT: path.join(repositoryRoot, "artifacts/coverage-publication"),
    CMM_COVERAGE_BASE_SHA: candidate.baseSha,
  };
  const args = [
    "scripts/ci/run-dynamic-candidate-check.mjs",
    `--ref=${candidate.candidateSha}`,
    "--command=node",
    `--dependency-mode=${candidate.dependencyMode}`,
    "--",
    "scripts/ci/run-targeted-web-coverage.mjs",
    `--base-ref=${candidate.baseSha}`,
  ];
  const result = spawnSync(process.execPath, args, {
    cwd: repositoryRoot,
    env: environment,
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`STAGED_WEB_COVERAGE_FAILED: exit=${result.status ?? "unknown"}.`);
  assertStagedCoverageCandidateStable({ repositoryRoot, candidate });
  console.log(`STAGED_WEB_COVERAGE: PASS candidate=${candidate.candidateSha} base=${candidate.baseSha} files=${candidate.webRuntimeFiles.length}`);
}

try {
  main();
} catch (error) {
  console.error(`STAGED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
