import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function nextBuildEnvironment(environment) {
  return {
    ...environment,
    NEXT_TSCONFIG_PATH: environment.NEXT_TSCONFIG_PATH ?? "tsconfig.runtime.json",
  };
}

export function nextBuildTypeScriptOptions(environment) {
  return {
    ignoreBuildErrors: environment.GITHUB_ACTIONS === "true"
      && environment.CMM_WEB_TYPECHECK_PREVERIFIED === "1",
  };
}

export function runNextBuild({
  environment = process.env,
  arguments: nextArguments = process.argv.slice(2),
  spawn = spawnSync,
} = {}) {
  const nextCli = require.resolve("next/dist/bin/next");
  const result = spawn(process.execPath, [nextCli, "build", ...nextArguments], {
    cwd: webRoot,
    env: nextBuildEnvironment(environment),
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) {
    console.error(`Next.js production build could not start: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runNextBuild();
}
