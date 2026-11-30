import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const webRoot = path.join(repositoryRoot, "apps", "web");

function toPosixPath(value) {
  return value.split(path.sep).join("/");
}

export async function createPlaywrightNextValidationConfig(profile) {
  if (!/^[a-z0-9-]+$/.test(profile)) {
    throw new Error("Playwright validation profile must contain lowercase letters, numbers, and hyphens only.");
  }

  const validationRoot = path.join(repositoryRoot, "artifacts", "validation", `playwright-${profile}-next`);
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

  await mkdir(validationRoot, { recursive: true });
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");

  return {
    configPath,
    distRoot,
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

async function main() {
  const { profile, serverArgs } = parseArguments(process.argv.slice(2));
  const runProfile = createRunScopedProfile(profile);
  const { env } = await createPlaywrightNextValidationConfig(runProfile);
  const server = spawn(
    process.execPath,
    [path.join(repositoryRoot, "scripts", "dev", "dev-with-fallback-port.mjs"), ...serverArgs],
    { cwd: repositoryRoot, env, stdio: "inherit" },
  );

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => server.kill(signal));
  }

  server.on("error", (error) => {
    console.error(`Playwright Next server could not start: ${error.message}`);
    process.exitCode = 1;
  });
  server.on("exit", (code, signal) => {
    process.exitCode = signal ? 1 : (code ?? 1);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
