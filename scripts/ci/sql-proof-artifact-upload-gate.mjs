#!/usr/bin/env node

import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function isSqlProofArtifactUploadAllowed({ prepared, privacyOutcome }) {
  return prepared === "true" && privacyOutcome === "success";
}

function main(environment = process.env) {
  const allowed = isSqlProofArtifactUploadAllowed({
    prepared: environment.SQL_EVIDENCE_PREPARED,
    privacyOutcome: environment.SQL_EVIDENCE_PRIVACY_OUTCOME,
  });
  if (!environment.GITHUB_OUTPUT) throw new Error("GITHUB_OUTPUT is required.");
  appendFileSync(environment.GITHUB_OUTPUT, `upload_allowed=${allowed}\n`, "utf8");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
