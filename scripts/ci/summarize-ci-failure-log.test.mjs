import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { summarizeCiFailureLog } from "./summarize-ci-failure-log.mjs";

const script = fileURLToPath(new URL("./summarize-ci-failure-log.mjs", import.meta.url));

test("summary strips ANSI and decorative Vitest progress while compacting repeated warnings", () => {
  const warning = "[Supabase Dev Fallback] using local fallback";
  const input = `${`${warning}\u001B[0m\n`.repeat(20)}··········\n\u001B[31mFATAL ERROR: Reached heap limit - heap out of memory\u001B[0m\nTest timed out in 5000ms\n`;
  const summary = summarizeCiFailureLog(input);

  assert.match(summary.text, /\[Supabase Dev Fallback\] using local fallback \(x20\)/);
  assert.match(summary.text, /FATAL ERROR: Reached heap limit - heap out of memory/);
  assert.match(summary.text, /Test timed out in 5000ms/);
  assert.doesNotMatch(summary.text, /\u001B|······/);
  assert.ok(Buffer.byteLength(summary.text, "utf8") < Buffer.byteLength(input, "utf8"));
  assert.match(summary.text, /compacted_warning_lines=19/);
  assert.match(summary.text, /decorative_lines_removed=1/);
});

test("failure signatures remain complete in the summary", () => {
  const input = [
    " FAIL src/example.test.ts",
    "AssertionError: expected 4 to equal 5",
    "ERR_MODULE_NOT_FOUND: Cannot find module fixture.mjs",
    "OOM worker exceeded configured memory",
    "Test timed out in 5000ms",
    "Test Files  1 failed | 2 passed (3)",
    "Process completed with exit code 1",
    "##[error] Process completed with exit code 1",
  ].join("\n");
  const { text } = summarizeCiFailureLog(input, { contextLines: 0 });

  for (const signature of ["FAIL src/example.test.ts", "AssertionError: expected 4 to equal 5", "ERR_MODULE_NOT_FOUND: Cannot find module fixture.mjs", "OOM worker exceeded configured memory", "Test timed out in 5000ms", "Test Files  1 failed | 2 passed (3)", "exit code 1", "##[error]"]) {
    assert.ok(text.includes(signature), `missing signature: ${signature}`);
  }
});

test("summary truncates by complete lines and states how many lines were omitted", () => {
  const input = Array.from({ length: 60 }, (_, index) => `FAIL distinct failure ${index} ${"x".repeat(30)}`).join("\n");
  const { text, omittedLines } = summarizeCiFailureLog(input, { contextLines: 0, maxOutputBytes: 512 });

  assert.ok(Buffer.byteLength(text, "utf8") <= 512);
  assert.ok(omittedLines > 0);
  assert.match(text, new RegExp(`omitted=${omittedLines}`));
});

test("CLI reads a local file without changing it", () => {
  const root = mkdtempSync(join(tmpdir(), "ci-failure-summary-"));
  const file = join(root, "failed.log");
  const input = "FAIL local test\nTest timed out in 5000ms\n";
  try {
    writeFileSync(file, input, "utf8");
    const result = spawnSync(process.execPath, [script, file], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /FAIL local test/);
    assert.match(result.stdout, /Test timed out in 5000ms/);
    assert.equal(readFileSync(file, "utf8"), input);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("CLI reads stdin and reports input truncation", () => {
  const result = spawnSync(process.execPath, [script, "--max-input-bytes=32"], {
    encoding: "utf8",
    input: "prefix text that is longer than the configured input bound\nFATAL ERROR: OOM\n",
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /input_truncated=true/);
  assert.match(result.stdout, /CI_FAILURE_SUMMARY/);
});
