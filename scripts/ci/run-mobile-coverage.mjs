#!/usr/bin/env node

import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import { coverageCandidateIdentity, runCoverageEntryPoint } from "./targeted-runtime-coverage.mjs";

import { COVERAGE_ENFORCEMENT_POLICY } from "../checks/coverage-policy.mjs";
import { packageManagerInvocation } from "./package-manager-invocation.mjs";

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
  candidateIdentity = coverageCandidateIdentity,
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
  const npmCommand = packageManagerInvocation({
    name: "npm", platform, nodeExecutable, executable: npmExecutable, packageManagerCliPath: npmCliPath,
  });
  console.log(`COVERAGE_CANDIDATE_PREFLIGHT: ${identity?.verified ? "PASS" : "DIAGNOSTIC_WORKTREE_LIVE"} (mobile)`);
  console.log(`MOBILE_COVERAGE_MODE: ${coveragePolicy.suspension?.active !== true ? "ENFORCE" : measure ? "INFORMATIVE_MEASURE" : "SUSPENDED"}`);

  const tests = run(spawn, npmCommand.executable, [
    ...npmCommand.prefixArgs,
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
  process.exitCode = runCoverageEntryPoint({
    argv: process.argv.slice(2), scope: "mobile", repositoryRoot,
    runDefault: runMobileCoverage, prepareBudget: prepareHeavyArtifactBudget,
  });
}
