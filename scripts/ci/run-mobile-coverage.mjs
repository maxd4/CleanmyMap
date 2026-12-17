#!/usr/bin/env node

import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";

import { assertCoverageCandidateIdentity } from "./validation-evidence.mjs";
import { resolveCoverageCandidate } from "./coverage-publication.mjs";
import { COVERAGE_ENFORCEMENT_POLICY } from "../checks/coverage-policy.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function run(spawn, executable, args, env) {
  const result = spawn(executable, args, {
    cwd: repositoryRoot,
    stdio: "inherit",
    windowsHide: true,
    env,
  });
  if (result.error) {
    console.error(`Mobile validation command could not start: ${result.error.message}`);
    return result.status ?? 1;
  }
  return result.status ?? 1;
}

export function runMobileCoverage({
  spawn = spawnSync,
  npmExecutable = process.platform === "win32" ? "npm.cmd" : "npm",
  npmCliPath = process.env.npm_execpath,
  platform = process.platform,
  nodeExecutable = process.execPath,
  measure = false,
  candidateIdentity = ({ repositoryRoot: root, scope }) => {
    const candidate = resolveCoverageCandidate({ repositoryRoot: root });
    return assertCoverageCandidateIdentity({
      repositoryRoot: root,
      candidateSha: candidate.candidateSha,
      candidateScope: candidate.candidateScope,
      scope,
    });
  },
  coveragePolicy = COVERAGE_ENFORCEMENT_POLICY,
} = {}) {
  let identity;
  try {
    identity = candidateIdentity({ repositoryRoot, scope: "mobile" });
  } catch (error) {
    console.error(`Mobile coverage candidate identity is not exact: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  const executionEnvironment = { ...process.env };
  if (identity?.verified) {
    executionEnvironment.CMM_COVERAGE_CANDIDATE_IDENTITY = JSON.stringify(identity);
  } else {
    delete executionEnvironment.CMM_COVERAGE_CANDIDATE_IDENTITY;
  }
  const coverageEnabled = coveragePolicy.suspension?.active !== true || measure;
  const useNodeForNpmCli = platform === "win32" && typeof npmCliPath === "string" && npmCliPath.length > 0;
  const npmCommand = useNodeForNpmCli ? nodeExecutable : npmExecutable;
  const npmPrefix = useNodeForNpmCli ? [npmCliPath] : [];
  console.log(`COVERAGE_CANDIDATE_PREFLIGHT: ${identity?.verified ? "PASS" : "DIAGNOSTIC_WORKTREE_LIVE"} (mobile)`);
  console.log(`MOBILE_COVERAGE_MODE: ${coveragePolicy.suspension?.active !== true ? "ENFORCE" : measure ? "INFORMATIVE_MEASURE" : "SUSPENDED"}`);

  const tests = run(spawn, npmCommand, [
    ...npmPrefix,
    "run",
    coverageEnabled ? "test:coverage" : "test",
    "-w",
    "apps/mobile",
  ], executionEnvironment);
  if (tests !== 0) return tests;
  if (!coverageEnabled) return 0;

  return run(spawn, nodeExecutable, ["scripts/checks/write-coverage-evidence.mjs", "--scope=mobile"], executionEnvironment);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  prepareHeavyArtifactBudget({ root: repositoryRoot });
  const measure = process.argv.includes("--measure") || process.argv.includes("--informative");
  process.exitCode = runMobileCoverage({ measure });
}
