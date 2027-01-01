import assert from "node:assert/strict";

import { execFileSync } from "node:child_process";

import fs from "node:fs";

import os from "node:os";

import path from "node:path";

import {
  classifyValidationResult,
  parseArgs,
  runCheck,
  runChecksWithScheduler,
  runValidationMode,
} from "./run-validation-mode.mjs";

import {
  removePathWithRetry,
  VALIDATION_EVIDENCE_RELATIVE_ROOT,
} from "./validation-evidence.mjs";

import { captureWorktreeCandidate, commitCandidate, makeCandidateRevalidationError } from "./publish-main.mjs";

import {
  resolveValidationCommand,
  resolveWindowsSystemExecutable,
  runCommandWithTimeout,
} from "./validation-process.mjs";

export function makeRepository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-validation-mode-"));
  fs.mkdirSync(path.join(root, "documentation", "development"), { recursive: true });
  fs.writeFileSync(path.join(root, "documentation", "development", "TESTING.md"), "candidate\n");
  return root;
}

export function removeFixture(root) {
  removePathWithRetry(root, { recursive: true });
}

export function readFullValidationEvidence(root, candidateSha) {
  const file = path.join(root, "artifacts", "validation", "full", `${candidateSha}.json`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function initializeFixtureGitRepository(root, {
  initArgs = [],
  environment = process.env,
  commitArgs = ["commit", "--quiet", "-m", "baseline"],
  hooksPath,
  userName,
  userEmail,
  remoteUrl,
} = {}) {
  execFileSync("git", ["init", ...initArgs], { cwd: root, env: environment, stdio: "ignore" });
  if (userName) execFileSync("git", ["config", "user.name", userName], { cwd: root, env: environment });
  if (userEmail) execFileSync("git", ["config", "user.email", userEmail], { cwd: root, env: environment });
  if (remoteUrl) execFileSync("git", ["remote", "add", "origin", remoteUrl], { cwd: root, env: environment });
  execFileSync("git", ["add", "--", "."], { cwd: root, env: environment, stdio: "ignore" });
  const command = hooksPath
    ? ["-c", `core.hooksPath=${hooksPath}`, "-c", "commit.gpgSign=false", ...commitArgs]
    : commitArgs;
  execFileSync("git", command, { cwd: root, env: environment, stdio: "ignore" });
  execFileSync("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], { cwd: root, env: environment, stdio: "ignore" });
}

export function createFixtureGitEnv(root) {
  const fixtureEmail = ["cleanmymap", "fixture", "invalid"].join("@");
  return {
    ...process.env,
    GIT_AUTHOR_NAME: "CleanMyMap fixture",
    GIT_AUTHOR_EMAIL: fixtureEmail,
    GIT_COMMITTER_NAME: "CleanMyMap fixture",
    GIT_COMMITTER_EMAIL: fixtureEmail,
    GIT_CONFIG_GLOBAL: path.join(root, ".fixture-global-config"),
    GIT_CONFIG_NOSYSTEM: "1",
  };
}

export function initializeGitFixture(root) {
  const hooksPath = path.join(root, ".fixture-hooks");
  fs.mkdirSync(hooksPath, { recursive: true });
  const fixtureGitEnv = createFixtureGitEnv(root);
  initializeFixtureGitRepository(root, {
    environment: fixtureGitEnv,
    hooksPath,
    commitArgs: ["commit", "--no-verify", "-m", "fixture"],
  });
}

export function readFixtureIdentity(root) {
  return execFileSync(
    "git",
    ["show", "-s", "--format=%an%n%ae%n%cn%n%ce"],
    { cwd: root, encoding: "utf8" },
  ).trim().split("\n");
}

export function withAmbientGitIdentityUnset(callback) {
  const keys = [
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_NOSYSTEM",
  ];
  const previous = new Map(keys.map((key) => [key, process.env[key]]));

  for (const key of keys) {
    delete process.env[key];
  }

  try {
    return callback();
  } finally {
    for (const key of keys) {
      const value = previous.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

function isAlive(pid) {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

export async function waitForExit(pid) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && isAlive(pid)) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return isAlive(pid);
}

export function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function publicationFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-auto-publish-"));
  fs.mkdirSync(path.join(root, "apps", "web", "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "README.md"), "baseline\n");
  initializeFixtureGitRepository(root, {
    initArgs: ["--initial-branch=main", "--quiet"],
    userName: "CleanMyMap fixture",
    userEmail: "fixture@cleanmymap.local",
    remoteUrl: "https://github.com/maxd4/CleanMyMap.git",
  });
  return root;
}

export function writeCandidatePatch(root, files) {
  const indexDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-patch-index-"));
  const indexPath = path.join(indexDirectory, "index");
  const env = { ...process.env, GIT_INDEX_FILE: indexPath };
  try {
    execFileSync("git", ["read-tree", "HEAD"], { cwd: root, env });
    execFileSync("git", ["add", "--", ...files], { cwd: root, env });
    const patch = execFileSync("git", ["diff", "--binary", "--full-index", "--cached", "HEAD", "--", ...files], { cwd: root, env, encoding: "utf8" });
    const patchPath = path.join(root, "candidate.patch");
    fs.writeFileSync(patchPath, patch);
    return patchPath;
  } finally { fs.rmSync(indexDirectory, { recursive: true, force: true }); }
}

export function publicationProof(baseSha) {
  return {
    version: 1,
    commitSha: baseSha,
    provider: "vercel",
    projectName: "web",
    rootDirectory: "apps/web",
    target: "production",
    projectId: "prj_test",
    deploymentId: "dpl_test",
    productionAlias: "cleanmymap.fr",
    verified: true,
    verificationMethod: "fixture",
  };
}

export function commitFixture(options) {
  return commitCandidate({
    ...options,
    runCommand: () => ({ status: 0, stdout: "LOT_QUALITY_EVIDENCE_JSON={\"exemptedFindings\":[],\"warnings\":[]}\n" }),
  });
}

export function publicationRuntime(
  root,
  {
    runCheck,
    publishMain = async ({ expectedCandidateSha }) => expectedCandidateSha,
    coverageGate = async () => {},
    releaseGate = async () => {},
    commitCandidate: commitCandidateImpl,
    log = () => {},
  } = {},
) {
  return {
    repositoryRoot: root,
    interactive: false,
    maxParallel: 1,
    runCheck,
    vercelClient: async ({ proof: reference }) => ({
      valid: true,
      inspection: {
        verified: true,
        projectId: reference.projectId,
        projectName: "web",
        rootDirectory: "apps/web",
        repository: "maxd4/CleanmyMap",
        deploymentId: reference.deploymentId,
        deploymentProjectId: reference.projectId,
        target: "production",
        readyState: "READY",
        gitSha: reference.sha,
        productionAlias: reference.productionAlias,
        alias: reference.productionAlias,
        aliasDeploymentId: reference.deploymentId,
        aliasProjectId: reference.projectId,
        aliasDeletedAt: null,
      },
    }),
    runPreCommit: false,
    releaseGate,
    coverageGate,
    publishMain,
    commitCandidate: commitCandidateImpl ?? commitFixture,
    log,
  };
}

export async function runAutoPublicationFixture({ runCheck, createRunCheck, publishMain, releaseGate, coverageGate, commitCandidate: commitCandidateImpl, productionLag = false, log } = {}) {
  const root = publicationFixture();
  const productionSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  if (productionLag) {
    fs.writeFileSync(path.join(root, "README.md"), "baseline advanced before candidate\n");
    execFileSync("git", ["add", "--", "README.md"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "advance publication base"], { cwd: root });
    execFileSync("git", ["update-ref", "refs/remotes/origin/main", "HEAD"], { cwd: root });
  }
  const page = path.join(root, "apps", "web", "src", "page.tsx");
  fs.writeFileSync(page, "export default null;\n");
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const proofPath = path.join(root, "vercel-proof.json");
  fs.writeFileSync(proofPath, JSON.stringify(publicationProof(productionLag ? productionSha : baseSha)));
  const patchPath = writeCandidatePatch(root, ["apps/web/src/page.tsx"]);
  const effectiveRunCheck = createRunCheck?.(root) ?? runCheck ?? (async () => ({ status: "PASS", exitCode: 0 }));
  const result = await runValidationMode({
    mode: "DEPLOY",
    autoPublish: true,
    candidateFiles: ["apps/web/src/page.tsx"],
    candidatePatchFile: patchPath,
    deploymentReferenceSha: productionLag ? productionSha : baseSha,
    deploymentProofPath: proofPath,
    maxParallel: 1,
  }, publicationRuntime(root, {
    runCheck: effectiveRunCheck,
    publishMain,
    releaseGate,
    coverageGate,
    commitCandidate: commitCandidateImpl,
    log,
  }));
  return { root, result, baseSha, productionSha: productionLag ? productionSha : baseSha, proofPath, patchPath };
}

export {
  VALIDATION_EVIDENCE_RELATIVE_ROOT,
  assert,
  captureWorktreeCandidate,
  classifyValidationResult,
  execFileSync,
  fs,
  makeCandidateRevalidationError,
  os,
  parseArgs,
  path,
  removePathWithRetry,
  resolveValidationCommand,
  resolveWindowsSystemExecutable,
  runCheck,
  runChecksWithScheduler,
  runCommandWithTimeout,
  runValidationMode,
};
