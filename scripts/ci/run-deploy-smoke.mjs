#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export function resolveSmokeUrl(argv = process.argv.slice(2), env = process.env) {
  return argv.find((argument) => argument.startsWith("--url="))?.slice("--url=".length)
    || env.DEPLOY_SMOKE_URL?.trim()
    || "";
}

export function isAllowedSmokeUrl(smokeUrl) {
  try {
    const parsed = new URL(smokeUrl);
    return parsed.protocol === "https:"
      && (parsed.hostname.endsWith(".vercel.app") || ["cleanmymap.fr", "www.cleanmymap.fr"].includes(parsed.hostname))
      && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}

export function runDeploySmoke({ smokeUrl = resolveSmokeUrl(), cwd = process.cwd(), spawn = spawnSync, log = console.log, error = console.error } = {}) {
  if (!isAllowedSmokeUrl(smokeUrl)) {
    log("CONTROL_STATUS: BLOCKED_ENVIRONMENT");
    error("A valid HTTPS Vercel deployment or CleanMyMap production URL is required for the DEPLOY smoke.");
    return 1;
  }
  const result = spawn(process.execPath, ["apps/web/scripts/smoke-tests.mjs"], {
    cwd,
    env: { ...process.env, NEXT_PUBLIC_APP_URL: smokeUrl },
    stdio: "inherit",
    windowsHide: true,
  });
  return result.error ? 1 : (result.status ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runDeploySmoke();
}
