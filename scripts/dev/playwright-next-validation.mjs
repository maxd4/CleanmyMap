import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CANDIDATE_FAMILIES, createCandidateMaterialization } from "../ci/candidate-lifecycle.mjs";
import { hasActiveNextProcess } from "./artifacts-lifecycle.mjs";
import { pruneArtifactRetention } from "./artifact-retention.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const webRoot = path.join(repositoryRoot, "apps", "web");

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

export function createRunScopedProfile(profile, runId = randomUUID()) {
  if (!/^[a-z0-9-]+$/.test(profile) || !/^[a-f0-9-]{36}$/.test(runId)) {
    throw new Error("Playwright validation profile and run ID must be safe path segments.");
  }
  return `${profile}-${runId}`;
}

export async function runPlaywrightNextValidation({ profile, serverArgs = [], runId = randomUUID(), spawnProcess = spawn } = {}) {
  const runProfile = createRunScopedProfile(profile, runId);
  const { env, lifecycle } = await createPlaywrightNextValidationConfig(runProfile, runId);
  let server;
  let requestedSignal = null;
  let settled = false;
  let resolveExit;
  const exitPromise = new Promise((resolve) => { resolveExit = resolve; });
  const handlers = new Map();
  const cleanup = () => {
    lifecycle.cleanup();
    try { pruneArtifactRetention({ root: repositoryRoot, apply: true, getProcessState: () => hasActiveNextProcess(repositoryRoot), logger: () => {} }); }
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
    server = spawnProcess(
      process.execPath,
      [path.join(repositoryRoot, "scripts", "dev", "dev-with-fallback-port.mjs"), ...serverArgs],
      { cwd: repositoryRoot, env, stdio: "inherit" },
    );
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
    return requestedSignal || result.signal ? 1 : (result.code ?? 1);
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
