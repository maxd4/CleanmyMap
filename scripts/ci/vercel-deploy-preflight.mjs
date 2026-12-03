#!/usr/bin/env node

import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { inspectVercelProjectCompatibility } from "./deploy-validation.mjs";

export async function runVercelDeployPreflight({ repositoryRoot = process.cwd(), inspect = inspectVercelProjectCompatibility, log = console.log, error = console.error } = {}) {
  const result = await inspect({ repositoryRoot });
  log(`VERCEL_PROJECT_COMPATIBILITY: ${result.valid ? "PASS" : "FAIL"}`);
  if (result.inspection) log(`VERCEL_PROJECT_INSPECTION: ${JSON.stringify(result.inspection)}`);
  if (!result.valid) error(`VERCEL_PROJECT_BLOCKED: ${result.reason}`);
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = (await runVercelDeployPreflight()).valid ? 0 : 1;
}
