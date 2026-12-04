import assert from "node:assert/strict";
import test from "node:test";

import { resolveMaxWorkers, resolveTargetedWorkers, runVitestProcess, withProgressAndJsonReporters } from "./vitest-process-runner.mjs";

test("worker override is optional, bounded, and accepts one value only", () => {
  assert.equal(resolveMaxWorkers([]), null);
  assert.equal(resolveMaxWorkers(["--max-workers", "4"]), 4);
  assert.equal(resolveMaxWorkers(["--maxWorkers=6"]), 6);
  assert.throws(() => resolveMaxWorkers(["--maxWorkers=0"]), /INVALID/);
  assert.throws(() => resolveMaxWorkers(["--maxWorkers=2", "--maxWorkers=4"]), /INVALID/);
});

test("targeted related runs default to four workers while full runs retain Vitest defaults", () => {
  assert.equal(resolveTargetedWorkers([], false), 4);
  assert.equal(resolveTargetedWorkers([], true), null);
  assert.equal(resolveTargetedWorkers(["--maxWorkers=2"], false), 2);
});

test("progress keeps the JSON result reporter and its path", () => {
  const configured = withProgressAndJsonReporters(["vitest", "related", "src/a.ts", "--reporter=json", "--outputFile=coverage/result.json"]);
  assert.ok(configured.args.includes("--reporter=dot"));
  assert.ok(configured.args.includes("--reporter=json"));
  assert.ok(configured.args.includes("--outputFile=coverage/result.json"));
});

test("child completion distinguishes PASS, FAIL and bounded TIMEOUT", async () => {
  const cwd = process.cwd();
  const pass = await runVitestProcess({ command: process.execPath, args: ["-e", "process.stdout.write('ok\\n')"], cwd, timeoutMs: 2_000, sampleIntervalMs: 50 });
  assert.equal(pass.status, "PASS");
  const fail = await runVitestProcess({ command: process.execPath, args: ["-e", "process.exit(7)"], cwd, timeoutMs: 2_000, sampleIntervalMs: 50 });
  assert.equal(fail.status, "FAIL");
  const timeout = await runVitestProcess({ command: process.execPath, args: ["-e", "setInterval(() => {}, 1000)"], cwd, timeoutMs: 100, sampleIntervalMs: 50 });
  assert.equal(timeout.status, "TIMEOUT");
  assert.equal(timeout.exitCode, 124);
});
