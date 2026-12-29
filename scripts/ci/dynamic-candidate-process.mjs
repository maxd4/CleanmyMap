import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const DEPENDENCY_MODES = Object.freeze(["reuse", "isolated"]);

function usage(message) {
  if (message) console.error(message);
  console.error(
    "Usage: node scripts/ci/run-dynamic-candidate-check.mjs --ref=<commit> --command=<tool> --dependency-mode=<reuse|isolated> -- [arguments]",
  );
  process.exitCode = 2;
}

export function parseArguments(argv = process.argv.slice(2)) {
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
  return { ref: refArgument.slice("--ref=".length), command, dependencyMode, commandArguments };
}

export function stopProcessTree(child, signal) {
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

export function waitForChild(command, args, options, control) {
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

export async function installIsolatedDependencies(materialization, control, cleanGitEnvironment) {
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

export function resolveInvocation(command) {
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

export function assertNotLocalProductionDeployment(command, commandArguments = []) {
  if (command === "vercel" && commandArguments[0] === "deploy"
    && (commandArguments.includes("--prod") || commandArguments.includes("--target=production"))) {
    throw new Error("VERCEL_PRODUCTION_DEPLOY_REQUIRES_PUBLISHED_GIT_SHA");
  }
  return true;
}

export function validationCampaignName(command, commandArguments) {
  const normalized = [command, ...commandArguments].join(" ").replaceAll("\\", "/");
  if (/playwright(?:\.cmd)?\s+test/i.test(normalized)) return "playwright";
  if (/run-targeted-web-coverage\.mjs|vitest(?:\.mjs)?\s+(?:run|related)/i.test(normalized)) return "vitest-web";
  if (/validation-policy\.mjs[^\n]*--run-vitest/i.test(normalized)) return "vitest-policy";
  return "test-campaign";
}

export async function runDiscoveryOnly(repositoryRoot, command, commandArguments, cleanGitEnvironment) {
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

export function candidateCommandEnvironment({ materialization, command, commandArguments, repositoryRoot, cleanGitEnvironment, playwrightOutputs }) {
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
  const nativeCommand = [command, ...commandArguments].join(" ");
  if (/\bquality:duplication\b|(?:^|\s)scripts\/checks\/check-duplication\.mjs\b/.test(nativeCommand)) {
    childEnvironment.CMM_DUPLICATION_PUBLICATION_ROOT ??= path.join(repositoryRoot, "artifacts/duplication-publication");
  }
  if (/\b(?:quality:coverage|test:coverage:web|test:coverage:mobile|test:coverage:node|test:coverage:python)\b|(?:^|\s)scripts\/ci\/run-targeted-web-coverage\.mjs\b/.test(nativeCommand)) {
    childEnvironment.CMM_COVERAGE_PUBLICATION_ROOT ??= path.join(repositoryRoot, "artifacts/coverage-publication");
  }
  if (playwrightOutputs.htmlOutputDirectory) {
    fs.mkdirSync(path.join(materialization.materializedRoot, "outputs", "playwright-results"), { recursive: true });
    fs.mkdirSync(playwrightOutputs.htmlOutputDirectory, { recursive: true });
    childEnvironment.PLAYWRIGHT_HTML_OUTPUT_DIR = playwrightOutputs.htmlOutputDirectory;
  }
  return childEnvironment;
}
