import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { countUnsafeSyntax, runTypeSafetyDelta } from "./lot-quality-type-safety.mjs";

const target = "apps/web/src/sensitive.ts";

test("counts TypeScript any keywords with the supported compiler API", () => {
  assert.deepEqual(countUnsafeSyntax("const label = 'any'; type Safe = unknown; type Unsafe = any;"), {
    any: 1,
    doubleAssertion: 0,
    nonNull: 0,
  });
});

function createRepository(t, initial = "export const value = 1;\n", extraFiles = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lot-quality-type-safety-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Quality fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "quality@example.invalid"], { cwd: root });
  fs.mkdirSync(path.dirname(path.join(root, target)), { recursive: true });
  fs.writeFileSync(path.join(root, target), initial);
  for (const [file, source] of Object.entries(extraFiles)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), source);
  }
  execFileSync("git", ["add", "--", target, ...Object.keys(extraFiles)], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "typed source baseline"], { cwd: root });
  return { root, baseRef: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim() };
}

function markerAnalyzer({ files }) {
  const findings = files.flatMap((file) => [...file.source.matchAll(/unsafe-marker/g)].map((match, index) => ({
    family: "TYPE_SAFETY",
    file: file.path,
    line: file.source.slice(0, match.index).split("\n").length,
    ruleId: "@typescript-eslint/no-unsafe-assignment",
    index,
  })));
  return { findings, diagnostics: [], summary: { filesMeasured: files.length, measuredFilePaths: files.map((file) => file.path) } };
}

test("blocks an increase on a modified file with an actionable delta", async (t) => {
  const { root, baseRef } = createRepository(t, "const baseline = 'unsafe-marker';\n");
  fs.writeFileSync(path.join(root, target), "const baseline = 'unsafe-marker';\nconst added = 'unsafe-marker';\n");

  const report = await runTypeSafetyDelta({ root, files: [target], baseRef, analyze: markerAnalyzer });

  assert.equal(report.status, "FAIL");
  assert.equal(report.findings[0].file, target);
  assert.equal(report.findings[0].value, "+1 finding(s)");
  assert.match(report.findings[0].reason, /explicit type or runtime guard/);
});

test("accepts unchanged and reduced type-safety finding counts", async (t) => {
  const { root, baseRef } = createRepository(t, "const baseline = 'unsafe-marker';\nconst second = 'unsafe-marker';\n");
  fs.writeFileSync(path.join(root, target), "const baseline = 'unsafe-marker';\n");

  const report = await runTypeSafetyDelta({ root, files: [target], baseRef, analyze: markerAnalyzer });

  assert.equal(report.status, "PASS");
  assert.deepEqual(report.findings, []);
});

test("skips identical sources and runs the base analysis only for after findings", async (t) => {
  const { root, baseRef } = createRepository(t, "const baseline = 1;\n", { "apps/web/src/unchanged.ts": "const unchanged = 1;\n" });
  const unchanged = "apps/web/src/unchanged.ts";
  fs.writeFileSync(path.join(root, target), "const added = 'unsafe-marker';\n");
  const calls = [];
  const analyze = async ({ files }) => {
    calls.push(files.map(({ path: file }) => file));
    return markerAnalyzer({ files });
  };

  const report = await runTypeSafetyDelta({ root, files: [target, unchanged], baseRef, analyze });

  assert.equal(report.status, "FAIL");
  assert.deepEqual(calls, [[target], [target]]);
  assert.equal(report.findings[0].value, "+1 finding(s)");
});

test("does not run base analysis when changed after sources have no type-safety findings", async (t) => {
  const { root, baseRef } = createRepository(t);
  fs.writeFileSync(path.join(root, target), "export const value = 2;\n");
  const calls = [];

  const report = await runTypeSafetyDelta({ root, files: [target], baseRef, analyze: async ({ files }) => {
    calls.push(files.map(({ path: file }) => file));
    return markerAnalyzer({ files });
  } });

  assert.equal(report.status, "PASS");
  assert.deepEqual(calls, [[target]]);
});

test("blocks findings introduced by a new selected file", async (t) => {
  const { root, baseRef } = createRepository(t);
  const newFile = "apps/web/src/new-sensitive.ts";
  fs.writeFileSync(path.join(root, newFile), "const added = 'unsafe-marker';\n");

  const report = await runTypeSafetyDelta({ root, files: [newFile], baseRef, analyze: markerAnalyzer });

  assert.equal(report.status, "FAIL");
  assert.equal(report.findings[0].file, newFile);
  assert.equal(report.findings[0].value, "+1 finding(s)");
});

test("blocks incomplete typed measurements instead of treating them as zero", async (t) => {
  const { root, baseRef } = createRepository(t);
  fs.writeFileSync(path.join(root, target), "export const value = 2;\n");
  const report = await runTypeSafetyDelta({
    root,
    files: [target],
    baseRef,
    analyze: ({ files }) => ({ findings: [], diagnostics: [], summary: { filesMeasured: 0, measuredFilePaths: [] }, files }),
  });

  assert.equal(report.status, "FAIL");
  assert.equal(report.findings.length, 1);
  assert.ok(report.findings.every((finding) => finding.metric === "measurement"));
});

test("ignores non-TypeScript files and keeps the gate targeted", async (t) => {
  const { root, baseRef } = createRepository(t);
  let analyzed = false;
  const report = await runTypeSafetyDelta({
    root,
    files: ["scripts/checks/run.mjs"],
    baseRef,
    analyze: async () => {
      analyzed = true;
      return { findings: [], diagnostics: [], summary: { measuredFilePaths: [] } };
    },
  });

  assert.equal(report.status, "PASS");
  assert.equal(analyzed, false);
  assert.deepEqual(report.files, []);
});
