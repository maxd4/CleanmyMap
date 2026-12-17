#!/usr/bin/env node

import path from "node:path";
import fs from "node:fs";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import { createRequire } from "node:module";

import { assertCoverageCandidateIdentity } from "./validation-evidence.mjs";
import { resolveCoverageCandidate } from "./coverage-publication.mjs";
import { COVERAGE_ENFORCEMENT_POLICY } from "../checks/coverage-policy.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const defaultC8Executable = process.platform === "win32" ? process.execPath : "c8";
const defaultC8Script = path.join(path.dirname(require.resolve("c8/package.json")), "bin", "c8.js");

function npmInvocation({ platform = process.platform, nodeExecutable = process.execPath, npmExecutable = platform === "win32" ? "npm.cmd" : "npm", npmCliPath = process.env.npm_execpath } = {}) {
  if (platform !== "win32") return { executable: npmExecutable, args: ["run", "test:scripts"] };
  if (npmExecutable.toLowerCase() !== "npm.cmd") return { executable: npmExecutable, args: ["run", "test:scripts"] };
  const fallbackCliPath = path.join(path.dirname(nodeExecutable), "node_modules", "npm", "bin", "npm-cli.js");
  const cliPath = npmCliPath || (fs.existsSync(fallbackCliPath) ? fallbackCliPath : null);
  if (!cliPath) throw new Error("NODE_COVERAGE_NPM_CLI_UNAVAILABLE: Windows requires npm_execpath or the colocated npm CLI.");
  return { executable: nodeExecutable, args: [cliPath, "run", "test:scripts"] };
}

export function nodeCoverageCommands({
  c8Executable = defaultC8Executable,
  npmExecutable = process.platform === "win32" ? "npm.cmd" : "npm",
  npmCliPath = process.env.npm_execpath,
  nodeExecutable = process.execPath,
  platform = process.platform,
  c8Script = c8Executable === process.execPath && process.platform === "win32" ? defaultC8Script : null,
} = {}) {
  const npm = npmInvocation({ platform, nodeExecutable, npmExecutable, npmCliPath });
  return [{
    executable: c8Executable,
    args: [
      ...(c8Script ? [c8Script] : []),
      "--all",
      "--src", "scripts",
      "--src", "apps/web/scripts",
      "--exclude", "scripts/**/*.test.*",
      "--exclude", "apps/web/scripts/**/*.test.*",
      "--exclude", "scripts/coverage/**",
      "--exclude", "apps/web/scripts/coverage/**",
      "--reporter=lcov",
      "--reporter=json-summary",
      "--reports-dir=scripts/coverage",
      npm.executable,
      ...npm.args,
    ],
  }];
}

export function runNodeCoverage({
  spawn = spawnSync,
  nodeExecutable = process.execPath,
  c8Executable = defaultC8Executable,
  npmExecutable = process.platform === "win32" ? "npm.cmd" : "npm",
  npmCliPath = process.env.npm_execpath,
  platform = process.platform,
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
  const candidateStartedAt = performance.now();
  try {
    identity = candidateIdentity({ repositoryRoot, scope: "node" });
  } catch (error) {
    console.log(`NODE_COVERAGE_CANDIDATE_PREFLIGHT_SECONDS: ${((performance.now() - candidateStartedAt) / 1000).toFixed(3)} status=FAIL`);
    console.error(`Node coverage candidate identity is not exact: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  console.log(`NODE_COVERAGE_CANDIDATE_PREFLIGHT_SECONDS: ${((performance.now() - candidateStartedAt) / 1000).toFixed(3)} status=${identity?.verified ? "PASS" : "DIAGNOSTIC_WORKTREE_LIVE"}`);

  const executionEnvironment = { ...process.env };
  let npm;
  try {
    npm = npmInvocation({ platform, nodeExecutable, npmExecutable, npmCliPath });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  if (identity?.verified) {
    executionEnvironment.CMM_COVERAGE_CANDIDATE_IDENTITY = JSON.stringify(identity);
  } else {
    delete executionEnvironment.CMM_COVERAGE_CANDIDATE_IDENTITY;
  }
  console.log(`COVERAGE_CANDIDATE_PREFLIGHT: ${identity?.verified ? "PASS" : "DIAGNOSTIC_WORKTREE_LIVE"} (node)`);

  if (coveragePolicy.suspension?.active === true && !measure) {
    const testsStartedAt = performance.now();
    const tests = spawn(npm.executable, npm.args, {
      cwd: repositoryRoot,
      stdio: "inherit",
      windowsHide: true,
      env: executionEnvironment,
    });
    console.log(`NODE_COVERAGE_BEHAVIORAL_SECONDS: ${((performance.now() - testsStartedAt) / 1000).toFixed(3)} status=${tests.status === 0 ? "PASS" : "FAIL"}`);
    if (tests.error) {
      console.error(`Node behavioral tests could not start: ${tests.error.message}`);
      return tests.status ?? 1;
    }
    return tests.status ?? 1;
  }

  for (const command of nodeCoverageCommands({ c8Executable, npmExecutable, npmCliPath, nodeExecutable, platform })) {
    const commandStartedAt = performance.now();
    const result = spawn(command.executable, command.args, {
      cwd: repositoryRoot,
      stdio: "inherit",
      windowsHide: true,
      env: executionEnvironment,
    });
    console.log(`NODE_COVERAGE_C8_PIPELINE_SECONDS: ${((performance.now() - commandStartedAt) / 1000).toFixed(3)} status=${result.status === 0 ? "PASS" : "FAIL"}`);
    if (result.error) {
      console.error(`Node coverage producer could not start: ${result.error.message}`);
      return result.status ?? 1;
    }
    if (result.status !== 0) return result.status ?? 1;
  }

  const publicationStartedAt = performance.now();
  const proof = spawn(nodeExecutable, ["scripts/checks/write-coverage-publication-proof.mjs", "--scope=node"], {
    cwd: repositoryRoot,
    stdio: "inherit",
    windowsHide: true,
    env: executionEnvironment,
  });
  console.log(`NODE_COVERAGE_PUBLICATION_PROOF_SECONDS: ${((performance.now() - publicationStartedAt) / 1000).toFixed(3)} status=${proof.status === 0 ? "PASS" : "FAIL"}`);
  if (proof.error) {
    console.error(`Node coverage publication could not start: ${proof.error.message}`);
    return proof.status ?? 1;
  }
  return proof.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  prepareHeavyArtifactBudget({ root: repositoryRoot });
  const measure = process.argv.includes("--measure") || process.argv.includes("--informative");
  process.exitCode = runNodeCoverage({ measure });
}
