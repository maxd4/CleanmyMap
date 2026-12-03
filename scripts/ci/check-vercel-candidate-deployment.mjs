#!/usr/bin/env node

import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { inspectVercelCandidateDeployment } from "./deploy-validation.mjs";

function parseArgs(argv) {
  const result = {};
  for (const arg of argv) {
    const [key, ...valueParts] = arg.replace(/^--/, "").split("=");
    if (["sha", "deployment-id", "target"].includes(key)) result[key] = valueParts.join("=");
  }
  return result;
}

export async function checkVercelCandidateDeployment({ argv = process.argv.slice(2), repositoryRoot = process.cwd(), inspect = inspectVercelCandidateDeployment } = {}) {
  const args = parseArgs(argv);
  const result = await inspect({
    repositoryRoot,
    candidateSha: args.sha,
    deploymentId: args["deployment-id"],
    expectedTarget: args.target || "production",
  });
  console.log(`VERCEL_CANDIDATE_DEPLOYMENT: ${result.valid ? "VERIFIED" : "UNVERIFIED"}`);
  if (result.inspection) console.log(`VERCEL_CANDIDATE_INSPECTION: ${JSON.stringify(result.inspection)}`);
  if (!result.valid) console.error(`VERCEL_CANDIDATE_BLOCKED: ${result.reason}`);
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = (await checkVercelCandidateDeployment()).valid ? 0 : 1;
}
