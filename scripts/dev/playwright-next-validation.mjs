import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CANDIDATE_FAMILIES, createCandidateMaterialization } from "../ci/candidate-lifecycle.mjs";
import { startArtifactBudgetMonitor } from "../ci/candidate-lifecycle.mjs";
import { hasActiveNextProcess } from "./artifacts-lifecycle.mjs";
import { pruneArtifactRetention } from "./artifact-retention.mjs";
import { prepareHeavyArtifactBudget } from "./artifacts-lifecycle.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const webRoot = path.join(repositoryRoot, "apps", "web");
const webRequire = createRequire(path.join(webRoot, "package.json"));

function toPosixPath(value) {
  return value.split(path.sep).join("/");
}

export async function createPlaywrightNextValidationConfig(profile, runId = randomUUID()) {
  if (!/^[a-z0-9-]+$/.test(profile)) {
    throw new Error("Playwright validation profile must contain lowercase letters, numbers, and hyphens only.");
  }

  const lifecycle = createCandidateMaterialization({
    repositoryRoot,
    family: CANDIDATE_FAMILIES.PLAYWRIGHT_NEXT,
    key: runId,
    purpose: `playwright-next:${profile}`,
  });
  const validationRoot = lifecycle.materializedRoot;
  const distRoot = path.join(validationRoot, "next");
  const configPath = path.join(validationRoot, "tsconfig.json");
  const config = {
    extends: toPosixPath(path.relative(validationRoot, path.join(webRoot, "tsconfig.json"))),
    include: [
      path.join(webRoot, "next-env.d.ts"),
      path.join(webRoot, "**", "*.ts"),
      path.join(webRoot, "**", "*.tsx"),
      path.join(webRoot, "**", "*.mts"),
      path.join(distRoot, "types", "**", "*.ts"),
      path.join(distRoot, "dev", "types", "**", "*.ts"),
    ].map(toPosixPath),
    exclude: [
      path.join(webRoot, "node_modules"),
      path.join(webRoot, ".next", "cache"),
      path.join(repositoryRoot, "node_modules"),
    ].map(toPosixPath),
  };

  try {
    await mkdir(validationRoot, { recursive: true });
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  } catch (error) {
    lifecycle.cleanup();
    throw error;
  }

  return {
    configPath,
    distRoot,
    lifecycle,
    env: {
      ...process.env,
      NEXT_TSCONFIG_PATH: toPosixPath(path.relative(webRoot, configPath)),
      NEXT_DIST_DIR: toPosixPath(path.relative(webRoot, distRoot)),
    },
  };
}

function parseArguments(args) {
  const profileIndex = args.indexOf("--profile");
  if (profileIndex < 0 || !args[profileIndex + 1]) {
    throw new Error("Usage: node scripts/dev/playwright-next-validation.mjs --profile <name> [--port <port>]");
  }

  return {
    profile: args[profileIndex + 1],
    serverArgs: args.filter((_, index) => index !== profileIndex && index !== profileIndex + 1),
  };
}

function resolveOutputRoots(rawRoots = process.env.CMM_PLAYWRIGHT_OUTPUT_ROOTS) {
  if (!rawRoots) return [];
  const parsed = JSON.parse(rawRoots);
  if (!Array.isArray(parsed) || parsed.length > 8 || parsed.some((entry) => typeof entry !== "string")) {
    throw new Error("CMM_PLAYWRIGHT_OUTPUT_ROOTS_INVALID");
  }
  const artifactsRoot = path.resolve(repositoryRoot, "artifacts", "playwright");
  return [...new Set(parsed.map((entry) => path.resolve(entry)))].map((candidate) => {
    const relative = path.relative(artifactsRoot, candidate);
    if (!relative || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error("CMM_PLAYWRIGHT_OUTPUT_ROOT_OUTSIDE_ARTIFACTS");
    }
    return candidate;
  });
}

export function createRunScopedProfile(profile, runId = randomUUID()) {
  if (!/^[a-z0-9-]+$/.test(profile) || !/^[a-f0-9-]{36}$/.test(runId)) {
    throw new Error("Playwright validation profile and run ID must be safe path segments.");
  }
  return `${profile}-${runId}`;
}

export async function runPlaywrightNextValidation({ profile, serverArgs = [], runId = randomUUID(), spawnProcess = spawn, outputRoots = resolveOutputRoots(), prepareBudget = prepareHeavyArtifactBudget, startMonitor = startArtifactBudgetMonitor, monitorOptions = {}, pruneRetention = pruneArtifactRetention, nextMode = null, port = process.env.PORT ?? "3000" } = {}) {
  if (nextMode !== null && !["dev", "start"].includes(nextMode)) throw new Error("PLAYWRIGHT_NEXT_MODE_INVALID");
  const runProfile = createRunScopedProfile(profile, runId);
  prepareBudget({ root: repositoryRoot });
  const { env, lifecycle } = await createPlaywrightNextValidationConfig(runProfile, runId);
  let budgetStopReason = null;
  let monitor;
  let server;
  let requestedSignal = null;
  let settled = false;
  let resolveExit;
  const exitPromise = new Promise((resolve) => { resolveExit = resolve; });
  const handlers = new Map();
  const cleanup = () => {
    monitor?.stop();
    lifecycle.cleanup();
    try { pruneRetention({ root: repositoryRoot, apply: true, getProcessState: () => hasActiveNextProcess(repositoryRoot), logger: () => {} }); }
    catch (error) { console.error(`[artifact-retention] deferred: ${error.message}`); }
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    const handler = () => {
      requestedSignal = signal;
      if (server && !settled) server.kill(signal);
    };
    handlers.set(signal, handler);
    process.once(signal, handler);
  }
  try {
    for (const outputRoot of outputRoots) await mkdir(outputRoot, { recursive: true });
    monitor = startMonitor({
      root: repositoryRoot,
      runRoots: [lifecycle.materializedRoot, ...outputRoots],
      ...monitorOptions,
      stop: ({ reason }) => {
        budgetStopReason = reason;
        console.error(`[playwright] ARTIFACT_BUDGET_STOP: ${reason}`);
        if (server && !settled) server.kill("SIGINT");
      },
    });
    monitor.check();
    if (budgetStopReason) throw new Error(`ARTIFACT_BUDGET_STOP:${budgetStopReason}`);
    const executableArgs = nextMode
      ? [webRequire.resolve("next/dist/bin/next"), nextMode, "--hostname", "127.0.0.1", "--port", String(port), ...serverArgs]
      : [path.join(repositoryRoot, "scripts", "dev", "dev-with-fallback-port.mjs"), ...serverArgs];
    const serverEnv = nextMode ? {
      ...env,
      CMM_QA_PREVIEWS: "1",
      CMM_QA_BIND_HOST: "127.0.0.1",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
    } : env;
    server = spawnProcess(process.execPath, executableArgs, {
      cwd: nextMode ? webRoot : repositoryRoot,
      env: serverEnv,
      stdio: "inherit",
    });
    server.once("error", (error) => resolveExit({ error }));
    server.once("spawn", () => {
      try { lifecycle.setChildProcess(server.pid, true); }
      catch (error) { server.kill("SIGTERM"); resolveExit({ error }); }
    });
    server.once("close", (code, signal) => {
      try { if (server.pid) lifecycle.setChildProcess(server.pid, false); }
      catch (error) { resolveExit({ error }); return; }
      resolveExit({ code, signal });
    });
    const result = await exitPromise;
    settled = true;
    if (result.error) throw result.error;
    return requestedSignal || result.signal || budgetStopReason ? 1 : (result.code ?? 1);
  } finally {
    settled = true;
    for (const [signal, handler] of handlers) process.removeListener(signal, handler);
    cleanup();
  }
}

async function main() {
  const { profile, serverArgs } = parseArguments(process.argv.slice(2));
  process.exitCode = await runPlaywrightNextValidation({ profile, serverArgs });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
