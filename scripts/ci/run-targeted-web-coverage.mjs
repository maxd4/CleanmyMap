#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { writeCoverageEvidence } from "../checks/coverage-evidence.mjs";
import { runCoveragePublicationGate, writeCoveragePublicationProof, getCandidateDiffFiles } from "./coverage-publication.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
function gitText(args) {
  return execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8" }).trim();
}

function blobHash(candidateSha, relativePath) {
  const content = execFileSync(gitExecutable(), ["show", `${candidateSha}:${relativePath}`], {
    cwd: repositoryRoot,
    encoding: "buffer",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return createHash("sha256").update(content).digest("hex");
}

function resolveRuntimeFiles({ baseSha, candidateSha }) {
  return getCandidateDiffFiles({ repositoryRoot, baseRef: baseSha, candidateSha })
    .filter((file) => file.startsWith("apps/web/") && !file.startsWith("apps/web/supabase/"))
    .map((file) => file.replace(/^apps\/web\//, ""))
    .filter((file) => isInstrumentableCoveragePath(file, { scope: "web" }))
    .filter((file) => {
      try {
        blobHash(candidateSha, `apps/web/${file}`);
        return true;
      } catch {
        return false;
      }
    })
    .sort((left, right) => left.localeCompare(right, "en"));
}

function runVitest({ fullSuite, files }) {
  const webRoot = path.join(repositoryRoot, "apps/web");
  const reportPath = path.join(webRoot, "coverage/coverage-related-results.json");
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  const args = ["vitest"];
  if (fullSuite) args.push("run");
  else args.push("related", ...files.map((file) => `src/${file}`));
  args.push("--coverage", "--coverage.provider=v8", "--coverage.reporter=json-summary", "--coverage.reporter=lcovonly", "--coverage.reportsDirectory=./coverage");
  if (!fullSuite) for (const file of files) args.push(`--coverage.include=src/${file}`);
  args.push("--run", "--reporter=json", "--outputFile=coverage/coverage-related-results.json");
  const result = spawnSync("npx", args, {
    cwd: webRoot,
    encoding: "utf8",
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, CI: "true" },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Related Web tests and targeted V8 failed with exit ${result.status ?? "unknown"}.`);
  return reportPath;
}

function createTestManifest({ reportPath, candidateSha, baseSha, method }) {
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  if (report.success !== true || !Number.isInteger(report.numTotalTests) || report.numTotalTests < 1
    || !Array.isArray(report.testResults) || report.testResults.length === 0) {
    throw new Error("Vitest did not return a successful, non-empty behavioral test report.");
  }
  const testFiles = report.testResults.map((result) => {
    const absolute = path.resolve(result.name);
    const relative = path.relative(repositoryRoot, absolute).replaceAll("\\", "/");
    if (!/^apps\/web\/src\/.*\.test\.tsx?$/i.test(relative) || result.status !== "passed") {
      throw new Error(`Vitest result is outside the accepted Web test scope or failed: ${relative}.`);
    }
    return { path: relative, sha256: blobHash(candidateSha, relative) };
  }).sort((left, right) => left.path.localeCompare(right.path, "en"));
  if (new Set(testFiles.map((entry) => entry.path)).size !== testFiles.length) throw new Error("Vitest returned duplicate test-file identities.");
  const manifest = {
    schemaVersion: 1,
    method,
    candidateSha,
    baseSha,
    success: true,
    testCount: report.numPassedTests,
    testFileCount: testFiles.length,
    testFiles,
  };
  const manifestPath = path.join(repositoryRoot, "apps/web/coverage/coverage-targeted-tests.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  fs.rmSync(reportPath, { force: true });
}

function main() {
  const baseRef = process.argv.find((argument) => argument.startsWith("--base-ref="))?.slice("--base-ref=".length)
    ?? process.env.CMM_COVERAGE_BASE_SHA;
  if (!baseRef || !/^[0-9a-f]{40}$/i.test(baseRef)) throw new Error("Targeted Web coverage requires --base-ref=<full SHA>.");
  const baseSha = gitText(["rev-parse", "--verify", `${baseRef}^{commit}`]);
  const candidateSha = gitText(["rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40}$/i.test(candidateSha)) throw new Error("Targeted Web coverage requires an exact committed candidate.");
  const fullSuite = process.argv.includes("--full-suite");
  const files = resolveRuntimeFiles({ baseSha, candidateSha });
  if (files.length === 0 && !fullSuite) throw new Error("Targeted Web coverage was requested without an instrumentable candidate runtime file.");
  const reportPath = runVitest({ fullSuite, files });
  createTestManifest({ reportPath, candidateSha, baseSha, method: fullSuite ? "vitest-full" : "vitest-related" });
  process.env.CMM_COVERAGE_BASE_SHA = baseSha;
  writeCoverageEvidence({ repositoryRoot, scope: "web" });
  writeCoveragePublicationProof({ repositoryRoot, scope: "web" });
  runCoveragePublicationGate({ repositoryRoot, candidateSha, baseRef: baseSha, currentRef: candidateSha });
  console.log(`TARGETED_WEB_COVERAGE: PASS candidate=${candidateSha} files=${files.length} method=${fullSuite ? "vitest-full" : "vitest-related"}`);
}

try {
  main();
} catch (error) {
  console.error(`TARGETED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
