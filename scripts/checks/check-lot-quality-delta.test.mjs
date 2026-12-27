import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { identifyNewTopHeavyViolations, runLotQualityDelta } from "./check-lot-quality-delta.mjs";

const assignedFile = "apps/web/src/assigned.ts";

function createRepository(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lot-quality-delta-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Quality fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "quality@example.invalid"], { cwd: root });
  fs.mkdirSync(path.dirname(path.join(root, assignedFile)), { recursive: true });
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  execFileSync("git", ["add", "--", "README.md"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "base"], { cwd: root });
  fs.writeFileSync(path.join(root, assignedFile), "export const value = 1;\n");
  return root;
}

function cleanEngines() {
  return {
    complexityRunner: async ({ files }) => ({ files, metrics: [], result: { failures: [], stale: [] } }),
    topHeavyRunner: async ({ files }) => ({ files, rows: [], beforeRows: [], baseline: {}, evaluation: {} }),
    gamingRunner: async ({ files }) => ({ files, findings: [] }),
  };
}

test("clean attributed lot passes the targeted quality delta", async (t) => {
  const root = createRepository(t);
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines() });
  assert.equal(report.status, "PASS");
  assert.deepEqual(report.files, [assignedFile]);
});

test("new complexity violation fails with file, line, value and threshold", async (t) => {
  const root = createRepository(t);
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
    complexityRunner: async () => ({ metrics: [], result: { failures: [{ path: assignedFile, line: 42,
      metric: "complexity", value: 18, limit: 15, reason: "above blocking threshold" }], stale: [] } }),
  });
  assert.equal(report.status, "FAIL");
  assert.deepEqual(report.violations[0], { family: "complexity", file: assignedFile, line: 42,
    metric: "complexity", value: 18, threshold: 15, reason: "above blocking threshold" });
});

test("files outside the exact lot list are never passed to any engine", async (t) => {
  const root = createRepository(t);
  const foreignFile = "apps/web/src/foreign.ts";
  fs.writeFileSync(path.join(root, foreignFile), "export const foreign = 1;\n");
  const seen = [];
  const capture = async ({ files }) => { seen.push([...files]); return { files, rows: [], beforeRows: [], baseline: {}, evaluation: {}, metrics: [], result: { failures: [], stale: [] }, findings: [] }; };
  const report = await runLotQualityDelta({ root, files: [assignedFile], complexityRunner: capture,
    topHeavyRunner: capture, gamingRunner: capture });
  assert.equal(report.status, "PASS");
  assert.ok(seen.every((files) => files.every((file) => file !== foreignFile)));
  assert.equal(report.files.includes(foreignFile), false);
});

test("new top-heavy REVIEW crossing fails on the selected file", () => {
  const beforeRows = [{ file: assignedFile, kind: "runtime", lines: 599, bytes: 1000 }];
  const afterRows = [{ file: assignedFile, kind: "runtime", lines: 601, bytes: 1000 }];
  const violations = identifyNewTopHeavyViolations({ beforeRows, afterRows });
  assert.equal(violations.length, 1);
  assert.equal(violations[0].metric, "top-heavy REVIEW");
  assert.equal(violations[0].value.lines, 601);
});

test("new top-heavy threshold crossing returns a non-zero lot verdict", async (t) => {
  const root = createRepository(t);
  const beforeRows = [{ file: assignedFile, kind: "runtime", lines: 599, bytes: 1000 }];
  const afterRows = [{ file: assignedFile, kind: "runtime", lines: 601, bytes: 1000 }];
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
    topHeavyRunner: async ({ files }) => ({ files, beforeRows, rows: afterRows, baseline: {}, evaluation: {} }),
  });
  assert.equal(report.status, "FAIL");
  assert.equal(report.violations[0].family, "top-heavy");
  assert.match(report.violations[0].threshold, /600 lines/);
});

test("new top-heavy HARD crossing is reported even when the file was already in REVIEW", () => {
  const beforeRows = [{ file: assignedFile, kind: "runtime", lines: 700, bytes: 1000 }];
  const afterRows = [{ file: assignedFile, kind: "runtime", lines: 1001, bytes: 1000 }];
  const violations = identifyNewTopHeavyViolations({ beforeRows, afterRows });
  assert.equal(violations.length, 1);
  assert.equal(violations[0].metric, "top-heavy HARD");
});

test("new quality-gaming signal blocks the lot", async (t) => {
  const root = createRepository(t);
  const report = await runLotQualityDelta({ root, files: [assignedFile], ...cleanEngines(),
    gamingRunner: async () => ({ findings: [{ family: "complexity", code: "near-threshold", path: assignedFile,
      line: 8, message: "near blocking threshold" }] }),
  });
  assert.equal(report.status, "FAIL");
  assert.match(report.violations[0].reason, /near blocking threshold/);
});
