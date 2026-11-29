#!/usr/bin/env node
import { spawn } from "node:child_process";
import process from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function resolvePowerShellExecutable({ platform = process.platform, core = false } = {}) {
  if (core || platform !== "win32") return "pwsh";
  return "powershell.exe";
}

export function buildPowerShellArguments(args) {
  const [scriptPath, ...scriptArgs] = args;
  if (!scriptPath || scriptPath.startsWith("-")) {
    throw new Error("Usage: node scripts/ci/run-powershell.mjs [--core] <script.ps1> [arguments...]");
  }
  return ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath, ...scriptArgs];
}

export function runPowerShell(args, {
  platform = process.platform,
  spawnImpl = spawn,
  cwd = process.cwd(),
  env = process.env,
  stdio = "inherit",
  core = false,
} = {}) {
  const executable = resolvePowerShellExecutable({ platform, core });
  const commandArgs = buildPowerShellArguments(args);
  return new Promise((resolve, reject) => {
    const child = spawnImpl(executable, commandArgs, {
      cwd,
      env,
      stdio,
      shell: false,
      windowsHide: true,
    });
    const signalHandlers = new Map();
    const removeSignalHandlers = () => {
      for (const [signal, handler] of signalHandlers) process.removeListener(signal, handler);
      signalHandlers.clear();
    };
    for (const signal of ["SIGINT", "SIGTERM"]) {
      const handler = () => { if (!child.killed) child.kill(signal); };
      signalHandlers.set(signal, handler);
      process.on(signal, handler);
    }
    child.once("error", (error) => {
      removeSignalHandlers();
      reject(error);
    });
    child.once("close", (code, signal) => {
      removeSignalHandlers();
      resolve({ code: code ?? (signal ? 1 : 0), signal });
    });
  });
}

async function main(argv) {
  let core = false;
  const args = [...argv];
  if (args[0] === "--core") {
    core = true;
    args.shift();
  }
  try {
    const result = await runPowerShell(args, { core });
    process.exitCode = result.code;
  } catch (error) {
    const executable = resolvePowerShellExecutable({ core });
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      console.error(`HOST_ENVIRONMENT: ${executable} is required to run ${args[0] ?? "the PowerShell script"}.`);
    } else {
      console.error(error instanceof Error ? error.message : "PowerShell invocation failed.");
    }
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await main(process.argv.slice(2));
}
