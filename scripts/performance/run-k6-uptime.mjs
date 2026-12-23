#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import process from "node:process";
import { fileURLToPath } from "node:url";
import path from "node:path";

export function validateK6Target({ baseUrl, localRunConfirmed }) {
  if (localRunConfirmed !== "1") {
    throw new Error("Set CMM_K6_LOCAL_RUN=1 to explicitly authorize this bounded local run.");
  }
  if (typeof baseUrl !== "string" || !baseUrl) {
    throw new Error("Set CMM_K6_BASE_URL to the local application origin.");
  }

  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("CMM_K6_BASE_URL must be a valid localhost origin.");
  }
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("k6 is restricted to a plain HTTP localhost origin; remote and path-specific targets are rejected.");
  }
  return url.origin;
}

export function runK6Uptime({ baseUrl, localRunConfirmed, spawn = spawnSync }) {
  const origin = validateK6Target({ baseUrl, localRunConfirmed });
  const env = { ...process.env, CMM_K6_BASE_URL: origin };
  for (const key of Object.keys(env)) {
    if (key.startsWith("K6_") || ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"].includes(key)) {
      delete env[key];
    }
  }
  const result = spawn("k6", [
    "run",
    "--summary-trend-stats=avg,min,med,max,p(50),p(95),p(99),count",
    path.join(path.dirname(fileURLToPath(import.meta.url)), "k6-uptime.js"),
  ], { env, stdio: "inherit", shell: false });
  if (result.error) throw new Error(`Unable to start k6: ${result.error.message}`);
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  return result.status;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runK6Uptime({ baseUrl: process.env.CMM_K6_BASE_URL, localRunConfirmed: process.env.CMM_K6_LOCAL_RUN });
}
