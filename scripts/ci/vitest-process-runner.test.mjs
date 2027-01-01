import assert from "node:assert/strict";
import test from "node:test";

import { resolveMaxWorkers, resolveTargetedWorkers, runVitestProcess, withProgressAndJsonReporters } from "./vitest-process-runner.mjs";

async function captureStderr(operation) {
  const chunks = [];
  const originalWrite = process.stderr.write;
  process.stderr.write = (chunk) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk));
    return true;
  };
  try { return { result: await operation(), output: chunks.join("") }; }
  finally { process.stderr.write = originalWrite; }
}

test("worker override is optional, bounded, and accepts one value only", () => {
  assert.equal(resolveMaxWorkers([]), null);
  assert.equal(resolveMaxWorkers(["--max-workers", "4"]), 4);
  assert.equal(resolveMaxWorkers(["--maxWorkers=6"]), 6);
  assert.throws(() => resolveMaxWorkers(["--maxWorkers=0"]), /INVALID/);
  assert.throws(() => resolveMaxWorkers(["--maxWorkers=2", "--maxWorkers=4"]), /INVALID/);
});

test("targeted and full runs default to four workers and accept an explicit override", () => {
  assert.equal(resolveTargetedWorkers([]), 4);
  assert.equal(resolveTargetedWorkers(["--maxWorkers=2"]), 2);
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

test("non-zero child exit reports its code and a bounded stderr tail", async () => {
  const { result, output } = await captureStderr(() => runVitestProcess({
    command: process.execPath,
    args: ["-e", "process.stderr.write('x'.repeat(6000)); process.stderr.write('AssertionError: expected report details\\n'); process.exit(7)"],
    cwd: process.cwd(),
    timeoutMs: 2_000,
    sampleIntervalMs: 50,
  }));

  assert.equal(result.status, "FAIL");
  assert.equal(result.exitCode, 7);
  assert.match(result.failureDiagnostic, /status=FAIL exitCode=7 signal=none/);
  assert.match(result.failureDiagnostic, /AssertionError: expected report details/);
  assert.ok(Buffer.byteLength(result.failureDiagnostic, "utf8") < 5_000);
  assert.match(output, /TARGETED_VITEST_PROCESS_FAILURE/);
});

test("timeout reports its termination signal and the final stderr tail", async () => {
  const { result, output } = await captureStderr(() => runVitestProcess({
    command: process.execPath,
    args: ["-e", "process.stderr.write('worker timeout detail\\n'); setInterval(() => {}, 1000)"],
    cwd: process.cwd(),
    timeoutMs: 100,
    sampleIntervalMs: 25,
  }));

  assert.equal(result.status, "TIMEOUT");
  assert.equal(result.exitCode, 124);
  assert.match(result.failureDiagnostic, /status=TIMEOUT exitCode=124 signal=/);
  assert.match(result.failureDiagnostic, /worker timeout detail/);
  assert.match(output, /TARGETED_VITEST_PROCESS_FAILURE/);
});
