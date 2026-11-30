#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { runVitestProcess, withProgressAndJsonReporters } from "./vitest-process-runner.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function parseOptions(argv) {
  const value = {};
  for (const argument of argv) {
    if (argument.startsWith("--manifest=")) value.manifest = argument.slice("--manifest=".length);
    else if (argument.startsWith("--workers=")) value.workers = argument.slice("--workers=".length).split(",").map(Number);
    else if (argument.startsWith("--expected-candidate=")) value.candidateSha = argument.slice("--expected-candidate=".length);
  }
  return value;
}

export function buildWorkerBenchmarkVitestArguments({ affectedFiles, workers, outputFile } = {}) {
  if (!Array.isArray(affectedFiles) || affectedFiles.length === 0
    || affectedFiles.some((file) => typeof file !== "string" || !file.startsWith("apps/web/src/") || file.includes(".."))) {
    throw new Error("Benchmark targets must be repository-relative Web runtime files.");
  }
  if (!Number.isInteger(workers) || ![2, 4, 6, 11].includes(workers) || typeof outputFile !== "string" || !outputFile) {
    throw new Error("Benchmark requires --workers=2|4|6|11 and a JSON report path.");
  }
  return ["vitest", "related", ...affectedFiles.map((file) => file.replace(/^apps\/web\//, "")), "--run", "--reporter=dot", "--reporter=json", `--outputFile=${outputFile}`, `--maxWorkers=${workers}`];
}

export async function benchmarkCandidateWorkers({ argv = process.argv.slice(2) } = {}) {
  const options = parseOptions(argv);
  const candidateRoot = process.env.CMM_DYNAMIC_CANDIDATE_ROOT;
  const candidateSha = process.env.CMM_DYNAMIC_CANDIDATE_SHA;
  if (!candidateRoot || candidateSha !== options.candidateSha || !/^[a-f0-9]{40}$/i.test(candidateSha ?? "")) {
    throw new Error("Benchmark requires the matching immutable DYNAMIC_CANDIDATE environment.");
  }
  if (!Array.isArray(options.workers) || options.workers.length === 0 || options.workers.some((workers) => ![2, 4, 6, 11].includes(workers))
    || new Set(options.workers).size !== options.workers.length || !options.manifest) {
    throw new Error("Benchmark requires unique --workers=2,4,6,11 values and --manifest=<verified JSON>.");
  }
  const manifest = JSON.parse(fs.readFileSync(options.manifest, "utf8"));
  if (manifest.candidate?.sha !== candidateSha || manifest.outcome?.tests !== "PASS" || manifest.tests?.status !== "PASS") {
    throw new Error("Reference report does not identify a passing report for the dynamic candidate.");
  }
  const targets = manifest.affectedFiles ?? [];
  if (manifest.tests?.suites?.length !== 854 || manifest.tests.total !== 6639 || manifest.tests.passed !== 6639 || manifest.tests.failed !== 0 || targets.length !== 3) {
    throw new Error(`Benchmark baseline scope mismatch: suites=${manifest.tests?.suites?.length}, tests=${manifest.tests?.total}, targets=${targets.length}.`);
  }
  const webRoot = path.join(candidateRoot, "apps/web");
  const missing = targets.filter((file) => !file.startsWith("apps/web/src/") || !fs.existsSync(path.join(candidateRoot, ...file.split("/"))));
  if (missing.length) throw new Error(`Candidate is missing ${missing.length} reference suite files.`);
  const outputRoot = path.join(repositoryRoot, "artifacts/validation/vitest-worker-benchmark", candidateSha);
  fs.mkdirSync(outputRoot, { recursive: true });
  const outcomes = [];
  for (const workers of options.workers) {
    const reportPath = path.join(outputRoot, `workers-${workers}.json`);
    let args = buildWorkerBenchmarkVitestArguments({
      affectedFiles: targets,
      workers,
      outputFile: path.relative(webRoot, reportPath).split(path.sep).join("/"),
    });
    ({ args } = withProgressAndJsonReporters(args));
    const result = await runVitestProcess({
      command: process.execPath,
      args: [path.join(candidateRoot, "node_modules/vitest/vitest.mjs"), ...args.slice(1)],
      cwd: webRoot,
      env: { ...process.env, CI: "true" },
      requestedWorkers: workers,
    });
    let report = null;
    try { report = JSON.parse(fs.readFileSync(reportPath, "utf8")); } catch { /* written result records missing report */ }
    const outcome = {
      schemaVersion: 1,
      kind: "cleanmymap-vitest-worker-benchmark",
      candidateSha,
      referenceReportSha: manifest.candidate.sha,
      referenceBaseSha: manifest.candidate.baseSha,
      requestedWorkers: workers,
      selectedSuites: manifest.tests.suites.length,
      selectedTests: manifest.tests.total,
      executedSuites: report?.testResults?.length ?? null,
      executedTests: report?.numTotalTests ?? null,
      status: result.status === "PASS" && report?.success === true && report.numTotalTests === manifest.tests.total && report.testResults.length === manifest.tests.suites.length ? "PASS" : result.status === "PASS" ? "FAIL" : result.status,
      durationMs: Math.round(result.elapsedMs),
      metrics: result.metrics,
      reportPath,
      targetRuntimeFiles: targets,
    };
    const outputPath = path.join(outputRoot, `workers-${workers}.benchmark.json`);
    fs.writeFileSync(outputPath, `${JSON.stringify(outcome, null, 2)}\n`, "utf8");
    console.log(`VITEST_WORKER_BENCHMARK: ${outcome.status} candidate=${candidateSha} workers=${workers} suites=${outcome.executedSuites}/${outcome.selectedSuites} tests=${outcome.executedTests}/${outcome.selectedTests} durationMs=${outcome.durationMs} peakRssBytes=${outcome.metrics.peakRssBytes ?? "NOT_MEASURED"} output=${outputPath}`);
    outcomes.push(outcome);
  }
  const comparison = { schemaVersion: 1, candidateSha, baseSha: manifest.candidate.baseSha, selectedSuites: 854, selectedTests: 6639, status: outcomes.every((entry) => entry.status === "PASS") ? "PASS" : "FAIL", results: outcomes };
  fs.writeFileSync(path.join(outputRoot, "comparison.json"), `${JSON.stringify(comparison, null, 2)}\n`, "utf8");
  return comparison;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  benchmarkCandidateWorkers().then((result) => { process.exitCode = result.status === "PASS" ? 0 : 1; }).catch((error) => {
    console.error(`VITEST_WORKER_BENCHMARK: FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
