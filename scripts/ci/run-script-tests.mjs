#!/usr/bin/env node

import { readdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const SCRIPT_TEST_ROOTS = Object.freeze(["scripts", "apps/web/scripts"]);

export const EXCLUSIVE_SCRIPT_TEST_FILES = new Set([
  "scripts/checks/coverage-evidence.test.mjs",
  "scripts/checks/guard-artifacts.test.mjs",
  "scripts/ci/coverage-publication.test.mjs",
  "scripts/ci/pre_push_guard.test.mjs",
  "scripts/reports/generate-coverage-reference.test.mjs",
]);

function normalizePath(filePath) {
  return filePath.replaceAll("\\", "/");
}

export function discoverScriptTestFiles(root = REPO_ROOT) {
  const discovered = [];
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "coverage") continue;
        walk(fullPath);
        continue;
      }
      if (/\.(?:test)\.(?:mjs|js)$/.test(entry.name)) {
        discovered.push(normalizePath(path.relative(root, fullPath)));
      }
    }
  }
  for (const relativeRoot of SCRIPT_TEST_ROOTS) {
    const absRoot = path.join(root, relativeRoot);
    walk(absRoot);
  }
  return discovered.sort((a, b) => a.localeCompare(b, "en"));
}

export function partitionScriptTestFiles(allFiles) {
  const parallelFiles = [];
  const exclusiveFiles = [];
  for (const file of allFiles) {
    if (EXCLUSIVE_SCRIPT_TEST_FILES.has(file)) {
      exclusiveFiles.push(file);
    } else {
      parallelFiles.push(file);
    }
  }
  return { parallelFiles, exclusiveFiles };
}

function decodeXmlAttribute(value) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

export function parseJUnitTimingSummary(xml, root = REPO_ROOT) {
  const suites = new Map();
  let tests = 0;
  let failed = 0;
  let skipped = 0;
  const testcasePattern = /<testcase\b([^>]*)>([\s\S]*?)<\/testcase>|<testcase\b([^>]*)\s*\/>/g;
  for (const match of String(xml ?? "").matchAll(testcasePattern)) {
    const attributes = Object.fromEntries(
      [...(match[1] ?? match[3] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)]
        .map((attribute) => [attribute[1], decodeXmlAttribute(attribute[2])]),
    );
    if (!attributes.file || !Number.isFinite(Number(attributes.time))) continue;
    const suitePath = path.isAbsolute(attributes.file)
      ? path.relative(root, attributes.file).split(path.sep).join("/")
      : attributes.file.replaceAll("\\", "/");
    const testcaseBody = match[2] ?? "";
    const durationSeconds = Number(attributes.time);
    const isSkipped = /<skipped(?:\s|\/|>)/.test(testcaseBody);
    const isFailed = /<(?:failure|error)(?:\s|\/|>)/.test(testcaseBody);
    const suite = suites.get(suitePath) ?? { path: suitePath, tests: 0, failed: 0, skipped: 0, testCaseSeconds: 0 };
    suite.tests += 1;
    suite.failed += Number(isFailed);
    suite.skipped += Number(isSkipped);
    suite.testCaseSeconds += durationSeconds;
    suites.set(suitePath, suite);
    tests += 1;
    failed += Number(isFailed);
    skipped += Number(isSkipped);
  }
  return {
    tests,
    failed,
    skipped,
    suites: [...suites.values()].sort((left, right) =>
      right.testCaseSeconds - left.testCaseSeconds || left.path.localeCompare(right.path, "en")),
  };
}

function runNodeTestBatch(files, concurrency, family) {
  if (files.length === 0) return 0;
  const args = [
    "--experimental-strip-types",
    "--test",
    `--test-concurrency=${concurrency}`,
    "--test-reporter=dot",
    "--test-reporter-destination=stdout",
    "--test-reporter=junit",
    "--test-reporter-destination=stderr",
    "--test-timeout=300000",
    ...files,
  ];
  const startedAt = performance.now();
  const result = spawnSync(process.execPath, args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "inherit", "pipe"],
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) {
    throw result.error;
  }
  const wallSeconds = (performance.now() - startedAt) / 1000;
  const timing = parseJUnitTimingSummary(result.stderr);
  console.log(
    `[test:scripts] batch=${family} files=${files.length} tests=${timing.tests} failed=${timing.failed} skipped=${timing.skipped} test_case_seconds=${timing.suites.reduce((total, suite) => total + suite.testCaseSeconds, 0).toFixed(3)} wall_seconds=${wallSeconds.toFixed(3)} status=${result.status === 0 ? "PASS" : "FAIL"}`,
  );
  if (timing.tests === 0) {
    console.log(`[test:scripts] suite_timing=UNAVAILABLE batch=${family}`);
  } else {
    for (const suite of timing.suites.slice(0, 5)) {
      console.log(
        `[test:scripts] slow_suite=${suite.path} test_case_seconds=${suite.testCaseSeconds.toFixed(3)} tests=${suite.tests} failed=${suite.failed} skipped=${suite.skipped}`,
      );
    }
  }
  return result.status ?? 1;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isDirectExecution) {
  const startedAt = performance.now();
  const allFiles = discoverScriptTestFiles();
  const { parallelFiles, exclusiveFiles } = partitionScriptTestFiles(allFiles);
  console.log(
    `[test:scripts] parallel=${parallelFiles.length} (concurrency=6) exclusive=${exclusiveFiles.length} (concurrency=1) total=${allFiles.length}`,
  );
  const parallelStatus = runNodeTestBatch(parallelFiles, 6, "parallel");
  const exclusiveStatus = runNodeTestBatch(exclusiveFiles, 1, "exclusive");
  console.log(
    `[test:scripts] total_wall_seconds=${((performance.now() - startedAt) / 1000).toFixed(3)} child_processes=${Number(parallelFiles.length > 0) + Number(exclusiveFiles.length > 0)} status=${parallelStatus !== 0 || exclusiveStatus !== 0 ? "FAIL" : "PASS"}`,
  );
  process.exitCode = parallelStatus !== 0 ? parallelStatus : exclusiveStatus;
}
