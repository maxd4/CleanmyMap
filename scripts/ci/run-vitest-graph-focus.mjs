#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { buildArchitectureImportGraph } from "../reports/generate-architecture-import-graph.mjs";
import { discoverRelatedTests } from "../reports/discover-related-tests.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { resolveMaxWorkers, runVitestProcess, withProgressAndJsonReporters } from "./vitest-process-runner.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function gitText(args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

function parseArgs(argv) {
  const values = { targets: [], depth: 1 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith("--base-ref=")) values.baseRef = arg.slice("--base-ref=".length);
    else if (arg === "--target") values.targets.push(argv[++index]);
    else if (arg.startsWith("--target=")) values.targets.push(arg.slice("--target=".length));
    else if (arg.startsWith("--depth=")) values.depth = Number(arg.slice("--depth=".length));
  }
  return values;
}

export async function runGraphFocusedVitest({ argv = process.argv.slice(2), signal } = {}) {
  const options = parseArgs(argv);
  if (!options.baseRef || !/^[a-f0-9]{40}$/i.test(options.baseRef) || options.targets.length === 0) {
    throw new Error("Usage: node scripts/ci/run-vitest-graph-focus.mjs --base-ref=<full-sha> --target=<runtime-path> [--target=<path>] [--depth=1..8] [--maxWorkers=N]");
  }
  if (!Number.isInteger(options.depth) || options.depth < 1 || options.depth > 8) throw new Error("Graph focus depth must be between 1 and 8.");
  const candidateSha = gitText(["rev-parse", "HEAD"]);
  const baseSha = gitText(["rev-parse", "--verify", `${options.baseRef}^{commit}`]);
  const targets = [...new Set(options.targets.map((item) => item.replaceAll("\\", "/").replace(/^\.\//, "")))].sort();
  if (targets.some((target) => !target.startsWith("apps/web/src/") || target.includes(".."))) throw new Error("Graph focus targets must be repository-relative Web source files.");
  console.log(`VITEST_GRAPH_FOCUS_GRAPH_START: candidate=${candidateSha} targets=${targets.length} depth=${options.depth}`);
  const graphStarted = performance.now();
  const graph = buildArchitectureImportGraph({ source: "git", root, ref: candidateSha });
  const discovered = discoverRelatedTests(graph, candidateSha, targets, { depth: options.depth, limit: 200 });
  if (discovered.missingTargets.length) throw new Error(`Graph does not contain target(s): ${discovered.missingTargets.join(", ")}`);
  const tests = discovered.testCandidates.web?.items?.map((item) => item.path.replace(/^apps\/web\//, "")) ?? [];
  if (tests.length === 0) throw new Error(`No Web test candidates found at depth ${options.depth}; targetsMissing=${discovered.missingTargets.length}.`);
  console.log(`VITEST_GRAPH_FOCUS_GRAPH_SECONDS: ${((performance.now() - graphStarted) / 1000).toFixed(3)} tests=${tests.length} depthBoundary=${discovered.depthBoundary}`);
  const runId = randomUUID();
  const outputRoot = path.join(root, "artifacts/validation/vitest-graph-focus", candidateSha, runId);
  fs.mkdirSync(outputRoot, { recursive: true });
  const reportPath = path.join(outputRoot, "vitest-test-report.json");
  const requestedWorkers = resolveMaxWorkers(argv);
  const relativeReportPath = path.relative(path.join(root, "apps/web"), reportPath).split(path.sep).join("/");
  let args = ["vitest", "run", ...tests, "--reporter=dot", "--reporter=json", `--outputFile=${relativeReportPath}`];
  if (requestedWorkers !== null) args.push(`--maxWorkers=${requestedWorkers}`);
  ({ args } = withProgressAndJsonReporters(args));
  const processResult = await runVitestProcess({
    command: process.execPath,
    args: [path.join(root, "node_modules/vitest/vitest.mjs"), ...args.slice(1)],
    cwd: path.join(root, "apps/web"),
    env: { ...process.env, CI: "true" },
    requestedWorkers,
    signal,
  });
  let report = null;
  try { report = JSON.parse(fs.readFileSync(reportPath, "utf8")); } catch { /* absent report remains explicit in identity */ }
  const reportHash = fs.existsSync(reportPath) ? createHash("sha256").update(fs.readFileSync(reportPath)).digest("hex") : null;
  const status = processResult.status === "PASS" && report?.success === true ? "PASS" : processResult.status;
  const result = {
    schemaVersion: 1,
    kind: "cleanmymap-vitest-graph-focus-observation",
    candidateSha,
    baseSha,
    status,
    localIterationOnly: true,
    finalRelatedConsumersStillRequired: true,
    graph: { source: "verified-git-snapshot", depth: options.depth, depthBoundary: discovered.depthBoundary, limitations: discovered.limitations },
    targets,
    selectedTestFiles: tests,
    testFiles: report?.testResults?.length ?? null,
    tests: report?.numTotalTests ?? null,
    workers: processResult.metrics,
    durationMs: Math.round(processResult.elapsedMs),
    exitCode: processResult.exitCode,
    report: reportPath,
    reportSha256: reportHash,
  };
  fs.writeFileSync(path.join(outputRoot, "observation.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.log(`VITEST_GRAPH_FOCUS_RESULT: ${status} candidate=${candidateSha} suites=${result.testFiles ?? "unknown"} tests=${result.tests ?? "unknown"} durationMs=${result.durationMs} reportSha256=${reportHash ?? "missing"}`);
  console.log(`VITEST_GRAPH_FOCUS_NOT_A_FINAL_PROOF: run the canonical targeted validation for all required consumers.`);
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  runGraphFocusedVitest({ signal: controller.signal }).then((result) => {
    process.exitCode = result.status === "PASS" ? 0 : result.status === "INTERRUPTED" ? 130 : result.status === "TIMEOUT" ? 124 : 1;
  }).catch((error) => {
    console.error(`VITEST_GRAPH_FOCUS: FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
