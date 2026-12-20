#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  CANDIDATE_FAMILIES,
  createCandidateMaterialization,
  startArtifactBudgetMonitor,
} from "./candidate-lifecycle.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import { isHeavyValidationCommand, withHeavyValidationCampaign } from "./validation-campaign-lock.mjs";

const DEPENDENCY_MANIFESTS = Object.freeze([
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "apps/web/package.json",
  "apps/web/package-lock.json",
  "apps/mobile/package.json",
  "apps/mobile/package-lock.json",
  ".nvmrc",
  ".node-version",
  ".npmrc",
  "apps/web/.npmrc",
  "apps/mobile/.npmrc",
]);

const CANONICAL_DEPENDENCY_PATHS = Object.freeze([
  "node_modules",
  "apps/web/node_modules",
  "apps/mobile/node_modules",
]);

const DEPENDENCY_MODES = Object.freeze(["reuse", "isolated"]);

function usage(message) {
  if (message) console.error(message);
  console.error(
    "Usage: node scripts/ci/run-dynamic-candidate-check.mjs --ref=<commit> --command=<tool> --dependency-mode=<reuse|isolated> -- [arguments]",
  );
  process.exitCode = 2;
}

function parseArguments(argv = process.argv.slice(2)) {
  const separatorIndex = argv.indexOf("--");
  const runnerArguments = separatorIndex === -1 ? argv : argv.slice(0, separatorIndex);
  const commandArguments = separatorIndex === -1 ? [] : argv.slice(separatorIndex + 1);
  const refArgument = runnerArguments.find((argument) => argument.startsWith("--ref="));
  const commandArgument = runnerArguments.find((argument) => argument.startsWith("--command="));
  const dependencyModeArgument = runnerArguments.find((argument) => argument.startsWith("--dependency-mode="));

  if (!refArgument || !commandArgument || !dependencyModeArgument) {
    usage("--ref, --command and --dependency-mode are required.");
    return null;
  }

  const command = commandArgument.slice("--command=".length);
  const dependencyMode = dependencyModeArgument.slice("--dependency-mode=".length);
  if (!command) {
    usage("--command must not be empty.");
    return null;
  }
  if (!DEPENDENCY_MODES.includes(dependencyMode)) {
    usage(`--dependency-mode must be one of: ${DEPENDENCY_MODES.join(", ")}.`);
    return null;
  }
  return {
    ref: refArgument.slice("--ref=".length),
    command,
    dependencyMode,
    commandArguments,
  };
}

function cleanGitEnvironment() {
  const environment = { ...process.env };
  delete environment.GIT_DIR;
  delete environment.GIT_WORK_TREE;
  delete environment.GIT_INDEX_FILE;
  return environment;
}

function git(repositoryRoot, arguments_, options = {}) {
  return execFileSync(gitExecutable(), arguments_, {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    env: cleanGitEnvironment(),
    ...options,
  }).trim();
}

function resolveCanonicalRepositoryRoot(repositoryRoot) {
  const commonDir = path.resolve(repositoryRoot, git(repositoryRoot, ["rev-parse", "--git-common-dir"]));
  const canonicalRoot = path.dirname(commonDir);
  if (!fs.existsSync(path.join(canonicalRoot, ".git"))) {
    throw new Error(`HOST_ENVIRONMENT: canonical repository root could not be resolved from ${commonDir}.`);
  }
  return canonicalRoot;
}

export function dependencyManifestsMatch(candidateTreeRoot, canonicalRoot) {
  let compared = 0;
  for (const relativePath of DEPENDENCY_MANIFESTS) {
    const candidatePath = path.join(candidateTreeRoot, ...relativePath.split("/"));
    const canonicalPath = path.join(canonicalRoot, ...relativePath.split("/"));
    const candidateExists = fs.existsSync(candidatePath);
    const canonicalExists = fs.existsSync(canonicalPath);
    if (candidateExists !== canonicalExists) return false;
    if (!candidateExists) continue;
    compared += 1;
    if (!Buffer.from(fs.readFileSync(candidatePath)).equals(fs.readFileSync(canonicalPath))) return false;
  }
  return compared > 0;
}

function readGitTree(repositoryRoot, candidateSha) {
  const output = execFileSync(gitExecutable(), ["ls-tree", "--full-tree", "-r", "-z", candidateSha, "--"], {
    cwd: repositoryRoot,
    env: cleanGitEnvironment(),
    maxBuffer: 64 * 1024 * 1024,
  });
  return output
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const separator = record.indexOf("\t");
      const [mode, type, objectId] = record.slice(0, separator).split(" ");
      return { mode, type, objectId, relativePath: record.slice(separator + 1) };
    });
}

function readGitBlobs(repositoryRoot, entries) {
  const objectIds = [...new Set(entries.filter((entry) => entry.type === "blob").map((entry) => entry.objectId))];
  const batchOutput = execFileSync(gitExecutable(), ["cat-file", "--batch"], {
    cwd: repositoryRoot,
    env: cleanGitEnvironment(),
    input: objectIds.length > 0 ? objectIds.join("\n") + "\n" : "",
    maxBuffer: 256 * 1024 * 1024,
  });
  const blobs = new Map();
  let offset = 0;
  for (const objectId of objectIds) {
    const headerEnd = batchOutput.indexOf(10, offset);
    if (headerEnd < 0) throw new Error("Git blob header is missing for " + objectId);
    const header = batchOutput.toString("utf8", offset, headerEnd).split(" ");
    offset = headerEnd + 1;
    if (header[1] !== "blob") throw new Error("Expected a Git blob for " + objectId);
    const size = Number(header[2]);
    if (!Number.isSafeInteger(size) || size < 0 || offset + size > batchOutput.length) {
      throw new Error("Invalid Git blob size for " + objectId);
    }
    blobs.set(objectId, Buffer.from(batchOutput.subarray(offset, offset + size)));
    offset += size + 1;
  }
  return blobs;
}

function materializeGitTree(candidateTreeRoot, entries, blobs) {
  for (const entry of entries) {
    if (entry.type !== "blob") continue;
    const destination = path.join(candidateTreeRoot, ...entry.relativePath.split("/"));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, blobs.get(entry.objectId), {
      mode: entry.mode === "100755" ? 0o755 : 0o644,
    });
  }
}

function linkDirectory(candidateTreeRoot, relativePath, sourcePath, linkedPaths, lifecycle) {
  if (!fs.existsSync(sourcePath)) return;
  const destination = path.join(candidateTreeRoot, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  lifecycle.recordOwnedLink(destination, sourcePath);
  fs.symlinkSync(sourcePath, destination, "junction");
  lifecycle.verifyOwnedLink(destination, sourcePath);
  linkedPaths.push(destination);
}

function linkWorkspaceDirectory(candidateTreeRoot, relativePath, sourcePath, linkedPaths, lifecycle) {
  if (!fs.existsSync(sourcePath)) return;
  const overlayPath = path.join(
    candidateTreeRoot,
    ".next",
    "canonical-workspace-node-modules",
    relativePath.replaceAll("/", "-"),
  );
  fs.mkdirSync(overlayPath, { recursive: true });
  for (const entry of fs.readdirSync(sourcePath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const entryDestination = path.join(overlayPath, entry.name);
    lifecycle.recordOwnedLink(entryDestination, path.join(sourcePath, entry.name));
    fs.symlinkSync(path.join(sourcePath, entry.name), entryDestination, "junction");
    lifecycle.verifyOwnedLink(entryDestination, path.join(sourcePath, entry.name));
    linkedPaths.push(entryDestination);
  }
  const destination = path.join(candidateTreeRoot, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  lifecycle.recordOwnedLink(destination, overlayPath);
  fs.symlinkSync(overlayPath, destination, "junction");
  lifecycle.verifyOwnedLink(destination, overlayPath);
  linkedPaths.push(destination);
}

function createGitShim(materialization) {
  const realGit = gitExecutable();
  const shimRoot = path.join(materialization.materializedRoot, "git-shim");
  fs.mkdirSync(shimRoot);
  const helperPath = path.join(shimRoot, "git-wrapper.cjs");
  fs.writeFileSync(
    helperPath,
    [
      'const { spawnSync } = require("node:child_process");',
      'const path = require("node:path");',
      `const realGit = ${JSON.stringify(realGit)};`,
      'const candidateRoot = path.resolve(process.env.CMM_DYNAMIC_CANDIDATE_ROOT || "");',
      'const currentDirectory = path.resolve(process.cwd());',
      'const insideCandidate = currentDirectory === candidateRoot || currentDirectory.startsWith(candidateRoot + path.sep);',
      'const environment = { ...process.env };',
      'if (!insideCandidate) { delete environment.GIT_DIR; delete environment.GIT_WORK_TREE; delete environment.GIT_INDEX_FILE; }',
      'const result = spawnSync(realGit, process.argv.slice(2), { cwd: process.cwd(), env: environment, stdio: "inherit", windowsHide: true });',
      'if (result.error) { console.error(result.error.message); process.exitCode = 127; } else { process.exitCode = result.status ?? 1; }',
      "",
    ].join("\n"),
  );
  const commandPath = path.join(shimRoot, process.platform === "win32" ? "git.cmd" : "git");
  if (process.platform === "win32") {
    fs.writeFileSync(commandPath, `@echo off\r\n"${process.execPath}" "${helperPath}" %*\r\nexit /b %errorlevel%\r\n`);
  } else {
    fs.writeFileSync(commandPath, `#!/bin/sh\nexec "${process.execPath}" "${helperPath}" "$@"\n`, { mode: 0o755 });
  }
  materialization.gitShimRoot = shimRoot;
}

function createCandidateGitDirectory(materialization) {
  const gitDirectory = path.join(materialization.candidateTreeRoot, ".git");
  fs.mkdirSync(path.join(gitDirectory, "objects", "info"), { recursive: true });
  fs.mkdirSync(path.join(gitDirectory, "objects", "pack"), { recursive: true });
  fs.mkdirSync(path.join(gitDirectory, "refs", "heads"), { recursive: true });
  fs.mkdirSync(path.join(gitDirectory, "refs", "remotes", "origin"), { recursive: true });
  fs.mkdirSync(path.join(gitDirectory, "refs", "tags"), { recursive: true });
  fs.mkdirSync(path.join(gitDirectory, "hooks"), { recursive: true });
  fs.writeFileSync(path.join(gitDirectory, "description"), "Candidate validation repository.\n");
  fs.writeFileSync(path.join(gitDirectory, "HEAD"), `${materialization.candidateSha}\n`);
  fs.writeFileSync(path.join(gitDirectory, "refs", "remotes", "origin", "main"), `${materialization.candidateSha}\n`);
  fs.writeFileSync(
    path.join(gitDirectory, "config"),
    [
      "[core]",
      "\trepositoryformatversion = 0",
      "\tfilemode = false",
      "\tbare = false",
      `\tworktree = ${materialization.candidateTreeRoot.replaceAll("\\", "/")}`,
      "\tlogallrefupdates = false",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(gitDirectory, "objects", "info", "alternates"),
    `${path.resolve(materialization.repositoryRoot, git(materialization.repositoryRoot, ["rev-parse", "--git-path", "objects"]))}\n`,
  );
  fs.copyFileSync(materialization.candidateIndexPath, path.join(gitDirectory, "index"));
  materialization.gitDirectory = gitDirectory;
}

function materializeCandidate(repositoryRoot, candidateRef, dependencyMode) {
  const candidateSha = git(repositoryRoot, ["rev-parse", "--verify", candidateRef + "^{commit}"]);
  const canonicalRoot = resolveCanonicalRepositoryRoot(repositoryRoot);
  const lifecycle = createCandidateMaterialization({
    repositoryRoot,
    family: CANDIDATE_FAMILIES.PREPUSH,
    key: candidateSha,
    purpose: "dynamic-validation",
  });
  const { candidateRoot, materializedRoot } = lifecycle;
  const candidateTreeRoot = path.join(materializedRoot, "tree");
  const candidateIndexPath = path.join(materializedRoot, "candidate.index");
  const linkedPaths = [];
  lifecycle.linkedPaths = linkedPaths;
  fs.mkdirSync(candidateTreeRoot);

  try {
    const entries = readGitTree(repositoryRoot, candidateSha);
    const blobs = readGitBlobs(repositoryRoot, entries);
    materializeGitTree(candidateTreeRoot, entries, blobs);
    const dependenciesMatch = dependencyManifestsMatch(candidateTreeRoot, canonicalRoot);
    if (dependencyMode === "reuse" && dependenciesMatch) {
      for (const relativePath of CANONICAL_DEPENDENCY_PATHS) {
        const sourcePath = path.join(canonicalRoot, ...relativePath.split("/"));
        if (relativePath === "node_modules") linkDirectory(candidateTreeRoot, relativePath, sourcePath, linkedPaths, lifecycle);
        else linkWorkspaceDirectory(candidateTreeRoot, relativePath, sourcePath, linkedPaths, lifecycle);
      }
    }
    linkDirectory(candidateTreeRoot, ".vercel", path.join(repositoryRoot, ".vercel"), linkedPaths, lifecycle);
    linkDirectory(
      candidateTreeRoot,
      "apps/web/.vercel",
      path.join(repositoryRoot, "apps", "web", ".vercel"),
      linkedPaths,
      lifecycle,
    );

    const gitEnvironment = {
      ...process.env,
      GIT_DIR: path.join(repositoryRoot, ".git"),
      GIT_WORK_TREE: candidateTreeRoot,
      GIT_INDEX_FILE: candidateIndexPath,
    };
    git(repositoryRoot, ["read-tree", candidateSha], {
      cwd: candidateTreeRoot,
      env: gitEnvironment,
    });
    const materialization = {
      ...lifecycle,
      repositoryRoot,
      canonicalRoot,
      candidateSha,
      dependencyMode,
      dependenciesMatch,
      candidateTreeRoot,
      materializedRoot,
      candidateRoot,
      candidateIndexPath,
      gitEnvironment,
      linkedPaths,
    };
    createCandidateGitDirectory(materialization);
    createGitShim(materialization);
    return materialization;
  } catch (error) {
    lifecycle.cleanup(linkedPaths);
    throw error;
  }
}

function stopProcessTree(child, signal) {
  if (!child?.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
    return;
  }
  try { process.kill(-child.pid, signal); } catch { try { child.kill(signal); } catch { /* already stopped */ } }
}

export function installCandidateSignalHandlers(control, { signalSource = process, stop = stopProcessTree } = {}) {
  const handlers = new Map();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    const handler = () => {
      control.requestedSignal = signal;
      if (control.child) stop(control.child, signal);
    };
    handlers.set(signal, handler);
    signalSource.on(signal, handler);
  }
  return () => {
    for (const [signal, handler] of handlers) signalSource.removeListener(signal, handler);
  };
}

function waitForChild(command, args, options, control) {
  return new Promise((resolve) => {
    let child;
    let childError = null;
    try {
      child = spawn(command, args, { ...options, detached: process.platform !== "win32" });
      control.child = child;
      child.once("error", (error) => { childError = error; });
      child.once("spawn", () => {
        try { control.lifecycle?.setChildProcess(child.pid, true); }
        catch (error) { childError = error; stopProcessTree(child, "SIGTERM"); }
      });
      child.once("close", (status, signal) => {
        try { if (child.pid) control.lifecycle?.setChildProcess(child.pid, false); }
        catch (error) { childError ??= error; }
        resolve({ status, signal, error: childError });
      });
      if (control.requestedSignal) stopProcessTree(child, control.requestedSignal);
    } catch (error) { resolve({ error, status: null, signal: null }); }
  });
}

async function installIsolatedDependencies(materialization, control) {
  const invocation = resolveInvocation("npm");
  if (!invocation.executable) throw new Error("HOST_ENVIRONMENT: npm is unavailable for isolated dynamic candidate dependencies.");
  const result = await waitForChild(
    invocation.executable,
    [...invocation.prefixArguments, "ci", "--prefer-offline", "--no-audit", "--no-fund"],
    {
      cwd: materialization.candidateTreeRoot,
      env: cleanGitEnvironment(),
      stdio: "inherit",
      windowsHide: true,
      shell: invocation.shell,
    },
    control,
  );
  if (result.error) throw new Error(`HOST_ENVIRONMENT: npm ci could not start: ${result.error.message}`);
  control.child = null;
  if (control.requestedSignal) throw new Error(`DYNAMIC_CANDIDATE_INTERRUPTED:${control.requestedSignal}`);
  if (result.status !== 0) throw new Error(`DYNAMIC_DEPENDENCY_INSTALL_FAILED: npm ci exited with ${result.status ?? 1}.`);
}

function resolveInvocation(command) {
  if (process.platform !== "win32") return { executable: command, prefixArguments: [], shell: false };
  if (command === "node") return { executable: process.execPath, prefixArguments: [], shell: false };
  if (command === "npm" || command === "npx") {
    const cliName = command === "npm" ? "npm-cli.js" : "npx-cli.js";
    const cliPath = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", cliName);
    if (fs.existsSync(cliPath)) {
      return { executable: process.execPath, prefixArguments: [cliPath], shell: false };
    }
    return { executable: null, prefixArguments: [], shell: false };
  }
  if (command === "vercel") {
    return { executable: command, prefixArguments: [], shell: true };
  }
  return { executable: command, prefixArguments: [], shell: false };
}

async function runCandidateCheck({ repositoryRoot, ref, command, dependencyMode, commandArguments }) {
  assertNotLocalProductionDeployment(command, commandArguments);
  const materializationStartedAt = performance.now();
  const materialization = materializeCandidate(repositoryRoot, ref, dependencyMode);
  console.log(`DYNAMIC_CANDIDATE_MATERIALIZATION_SECONDS: ${((performance.now() - materializationStartedAt) / 1000).toFixed(3)}`);
  const control = { child: null, requestedSignal: null, lifecycle: materialization };
  const budgetMonitor = startArtifactBudgetMonitor({
    root: repositoryRoot,
    runRoots: [materialization.materializedRoot],
    stop: ({ reason }) => {
      console.error(`[dynamic-candidate] ARTIFACT_BUDGET_STOP: ${reason}`);
      control.requestedSignal = "SIGTERM";
      if (control.child) stopProcessTree(control.child, "SIGTERM");
    },
  });
  budgetMonitor.check();
  if (control.requestedSignal) {
    budgetMonitor.stop();
    materialization.cleanup(materialization.linkedPaths);
    throw new Error("ARTIFACT_DISK_BUDGET_EXCEEDED: run exceeds the storage budget before validation.");
  }
  const detachSignalHandlers = installCandidateSignalHandlers(control);
  try {
    const candidateNodeModules = path.join(materialization.candidateTreeRoot, "node_modules");
    const needsIsolatedInstall =
      dependencyMode === "isolated" ||
      !materialization.dependenciesMatch ||
      !fs.existsSync(candidateNodeModules);
    if (needsIsolatedInstall) {
      const installStartedAt = performance.now();
      await installIsolatedDependencies(materialization, control);
      console.log(`DYNAMIC_CANDIDATE_DEPENDENCY_INSTALL_SECONDS: ${((performance.now() - installStartedAt) / 1000).toFixed(3)} mode=isolated`);
    } else {
      console.log("DYNAMIC_CANDIDATE_DEPENDENCY_INSTALL_SECONDS: 0.000 mode=reuse");
    }
    const invocation = resolveInvocation(command);
    if (!invocation.executable) {
      console.error(
        '[dynamic-candidate] HOST_ENVIRONMENT: required tool "' +
          command +
          '" is unavailable in the local environment.',
      );
      return 127;
    }
    const commandStartedAt = performance.now();
    const childEnvironment = {
      ...cleanGitEnvironment(),
      PATH: [
        materialization.gitShimRoot,
        path.join(materialization.candidateTreeRoot, "node_modules", ".bin"),
        path.join(materialization.candidateTreeRoot, "apps", "web", "node_modules", ".bin"),
        path.join(materialization.candidateTreeRoot, "apps", "mobile", "node_modules", ".bin"),
        process.env.PATH,
      ].filter(Boolean).join(path.delimiter),
      CMM_DYNAMIC_CANDIDATE_SHA: materialization.candidateSha,
      CMM_DYNAMIC_CANDIDATE_ROOT: materialization.candidateTreeRoot,
      CMM_CANONICAL_REPO_ROOT: repositoryRoot,
      CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE",
      CMM_ARTIFACT_BUDGET_PREFLIGHTED: process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED ?? "0",
    };
    // Publication roots belong to native producers. Keep unrelated commands
    // and their independent test fixtures free of redirected output paths.
    const nativeCommand = [command, ...commandArguments].join(" ");
    if (/\bquality:duplication\b|(?:^|\s)scripts\/checks\/check-duplication\.mjs\b/.test(nativeCommand)) {
      childEnvironment.CMM_DUPLICATION_PUBLICATION_ROOT ??= path.join(repositoryRoot, "artifacts/duplication-publication");
    }
    if (/\b(?:quality:coverage|test:coverage:web|test:coverage:mobile|test:coverage:node|test:coverage:python)\b|(?:^|\s)scripts\/ci\/run-targeted-web-coverage\.mjs\b/.test(nativeCommand)) {
      childEnvironment.CMM_COVERAGE_PUBLICATION_ROOT ??= path.join(repositoryRoot, "artifacts/coverage-publication");
    }
    const playwrightOutputs = buildPlaywrightBoundedOutputs(command, commandArguments, materialization.materializedRoot);
    if (playwrightOutputs.htmlOutputDirectory) {
      fs.mkdirSync(path.join(materialization.materializedRoot, "outputs", "playwright-results"), { recursive: true });
      fs.mkdirSync(playwrightOutputs.htmlOutputDirectory, { recursive: true });
      childEnvironment.PLAYWRIGHT_HTML_OUTPUT_DIR = playwrightOutputs.htmlOutputDirectory;
    }
    const result = await waitForChild(invocation.executable, [...invocation.prefixArguments, ...playwrightOutputs.commandArguments], {
      cwd: materialization.candidateTreeRoot,
      env: childEnvironment,
      stdio: "inherit",
      windowsHide: true,
      shell: invocation.shell,
    }, control);
    control.child = null;
    console.log(`DYNAMIC_CANDIDATE_COMMAND_SECONDS: ${((performance.now() - commandStartedAt) / 1000).toFixed(3)} command=${command}`);
    if (control.requestedSignal) return control.requestedSignal === "SIGINT" ? 130 : control.requestedSignal === "SIGTERM" ? 143 : 1;
    if (result.error) {
      if (result.error.code === "ENOENT") {
        console.error(
          '[dynamic-candidate] HOST_ENVIRONMENT: required tool "' +
            command +
            '" is unavailable in the local environment.',
        );
      } else {
        console.error('[dynamic-candidate] failed to start "' + command + '": ' + result.error.message);
      }
      return 127;
    }
    return typeof result.status === "number" ? result.status : 1;
  } finally {
    if (control.child) {
      stopProcessTree(control.child, "SIGTERM");
      if (control.child.exitCode === null && control.child.signalCode === null) {
        await new Promise((resolve) => control.child.once("close", resolve));
      }
      control.child = null;
    }
    detachSignalHandlers();
    budgetMonitor.stop();
    const cleanupStartedAt = performance.now();
    materialization.cleanup(materialization.linkedPaths);
    console.log(`DYNAMIC_CANDIDATE_CLEANUP_SECONDS: ${((performance.now() - cleanupStartedAt) / 1000).toFixed(3)}`);
  }
}

export function assertNotLocalProductionDeployment(command, commandArguments = []) {
  if (command === "vercel" && commandArguments[0] === "deploy"
    && (commandArguments.includes("--prod") || commandArguments.includes("--target=production"))) {
    throw new Error("VERCEL_PRODUCTION_DEPLOY_REQUIRES_PUBLISHED_GIT_SHA");
  }
  return true;
}

function validationCampaignName(command, commandArguments) {
  const normalized = [command, ...commandArguments].join(" ").replaceAll("\\", "/");
  if (/playwright(?:\.cmd)?\s+test/i.test(normalized)) return "playwright";
  if (/run-targeted-web-coverage\.mjs|vitest(?:\.mjs)?\s+(?:run|related)/i.test(normalized)) return "vitest-web";
  if (/validation-policy\.mjs[^\n]*--run-vitest/i.test(normalized)) return "vitest-policy";
  return "test-campaign";
}

export function isPlaywrightDiscovery(command, commandArguments) {
  const normalized = [command, ...commandArguments].join(" ").replaceAll("\\", "/");
  return /(?:^|[\s/])playwright(?:\.cmd)?\s+test(?:\s|$)/i.test(normalized)
    && /(?:^|\s)--list(?:\s|$)/i.test(normalized);
}

export function buildPlaywrightBoundedOutputs(command, commandArguments, materializedRoot) {
  const normalized = [command, ...commandArguments].join(" ").replaceAll("\\", "/");
  if (!/(?:^|[\s/])playwright(?:\.cmd)?\s+test(?:\s|$)/i.test(normalized)) {
    return { commandArguments: [...commandArguments], htmlOutputDirectory: null };
  }
  const boundedArgs = commandArguments.filter((argument, index, all) => {
    if (argument.startsWith("--output=")) return false;
    if (all[index - 1] === "--output") return false;
    return argument !== "--output";
  });
  return {
    commandArguments: [...boundedArgs, "--output", path.join(materializedRoot, "outputs", "playwright-results")],
    htmlOutputDirectory: path.join(materializedRoot, "outputs", "playwright-html-report"),
  };
}

async function runDiscoveryOnly(repositoryRoot, command, commandArguments) {
  const invocation = resolveInvocation(command);
  if (!invocation.executable) throw new Error(`HOST_ENVIRONMENT: required tool "${command}" is unavailable in the local environment.`);
  const control = { child: null, requestedSignal: null, lifecycle: null };
  const detachSignalHandlers = installCandidateSignalHandlers(control);
  try {
    const result = await waitForChild(invocation.executable, [...invocation.prefixArguments, ...commandArguments], {
      cwd: repositoryRoot,
      env: cleanGitEnvironment(),
      stdio: "inherit",
      windowsHide: true,
      shell: invocation.shell,
    }, control);
    if (result.error) throw result.error;
    if (control.requestedSignal) return control.requestedSignal === "SIGINT" ? 130 : control.requestedSignal === "SIGTERM" ? 143 : 1;
    return typeof result.status === "number" ? result.status : 1;
  } finally {
    detachSignalHandlers();
  }
}

async function run() {
  const parsedArguments = parseArguments();
  if (!parsedArguments) return 2;
  const { ref, command, dependencyMode, commandArguments } = parsedArguments;
  const repositoryRoot = path.resolve(process.cwd());
  if (isPlaywrightDiscovery(command, commandArguments)) return runDiscoveryOnly(repositoryRoot, command, commandArguments);
  const execute = () => runCandidateCheck({ repositoryRoot, ref, command, dependencyMode, commandArguments });
  if (!isHeavyValidationCommand(command, commandArguments)) return execute();

  const waitStartedAt = performance.now();
  const campaign = validationCampaignName(command, commandArguments);
  return withHeavyValidationCampaign(repositoryRoot, {
    candidateSha: ref,
    campaign,
    onWait: (owner) => console.log(`VALIDATION_HEAVY_CAMPAIGN_WAITING: ownerPid=${owner.pid} campaign=${owner.campaign}`),
  }, async () => {
    console.log(`VALIDATION_HEAVY_CAMPAIGN: ${campaign}`);
    console.log(`VALIDATION_HEAVY_CAMPAIGN_WAIT_SECONDS: ${((performance.now() - waitStartedAt) / 1000).toFixed(3)}`);
    prepareHeavyArtifactBudget({ root: repositoryRoot });
    process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED = "1";
    return execute();
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await run();
  } catch (error) {
    console.error("[dynamic-candidate] " + (error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  }
}
