import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gitExecutable } from "../ci/git-executable.mjs";
import { scanGitRegressionSignals } from "./audit-git-regression-signals.mjs";

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function commit(root, message) {
  git(root, ["add", "--all"]);
  git(root, ["commit", "--quiet", "-m", message]);
  return git(root, ["rev-parse", "HEAD"]);
}

test("reports older-blob restoration, deletion, reintroduction, and test assertion loss as review signals", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-regression-signals-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Regression Signal Test"]);
  git(root, ["config", "user.email", "regression-signal@example.invalid"]);

  fs.writeFileSync(path.join(root, "feature.ts"), "export const value = 'old';\n");
  fs.writeFileSync(path.join(root, "sample.test.ts"), "test('a',()=>{ expect(true).toBe(true); });\ntest('b',()=>{ expect(true).toBe(true); });\n");
  fs.writeFileSync(path.join(root, "retired.ts"), "export const retired = true;\n");
  const base = commit(root, "base version");

  fs.writeFileSync(path.join(root, "feature.ts"), "export const value = 'new';\n");
  fs.writeFileSync(path.join(root, "sample.test.ts"), "test('a',()=>{ expect(true).toBe(true); });\n");
  fs.rmSync(path.join(root, "retired.ts"));
  const middle = commit(root, "remove coverage and retire file");

  fs.writeFileSync(path.join(root, "feature.ts"), "export const value = 'old';\n");
  fs.writeFileSync(path.join(root, "retired.ts"), "export const retired = true;\n");
  const head = commit(root, "restore earlier contents");
  const signals = scanGitRegressionSignals({ repositoryRoot: root, baseRef: base, candidateRef: head });

  assert.ok(signals.some((signal) => signal.kind === "older-blob-match" && signal.commit === head && signal.path === "feature.ts"));
  assert.ok(signals.some((signal) => signal.kind === "deletion" && signal.commit === middle && signal.path === "retired.ts"));
  assert.ok(signals.some((signal) => signal.kind === "test-assertion-count-drop" && signal.commit === middle && signal.path === "sample.test.ts"));
  assert.ok(signals.some((signal) => signal.kind === "reintroduced-path" && signal.commit === head && signal.path === "retired.ts"));
});

test("does not report unchanged blobs as restoration signals", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-regression-unchanged-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Regression Signal Test"]);
  git(root, ["config", "user.email", "regression-signal@example.invalid"]);
  fs.writeFileSync(path.join(root, "feature.ts"), "export const value = true;\n");
  const base = commit(root, "base");
  fs.writeFileSync(path.join(root, "other.ts"), "export const other = true;\n");
  const head = commit(root, "independent addition");
  const signals = scanGitRegressionSignals({ repositoryRoot: root, baseRef: base, candidateRef: head });
  assert.deepEqual(signals, []);
});

test("date scan ignores blob versions that exist only on a non-ancestral branch", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-regression-ancestry-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Regression Signal Test"]);
  git(root, ["config", "user.email", "regression-signal@example.invalid"]);
  fs.writeFileSync(path.join(root, "feature.ts"), "export const value = 'base';\n");
  commit(root, "base");
  git(root, ["switch", "--quiet", "-c", "unmerged-history"]);
  fs.writeFileSync(path.join(root, "feature.ts"), "export const value = 'return';\n");
  commit(root, "unmerged matching blob");
  git(root, ["switch", "--quiet", "main"]);
  fs.writeFileSync(path.join(root, "feature.ts"), "export const value = 'return';\n");
  commit(root, "main change matches unmerged history");

  const signals = scanGitRegressionSignals({ repositoryRoot: root, since: "2000-01-01" });
  assert.equal(signals.some((signal) => signal.kind === "older-blob-match" && signal.path === "feature.ts"), false);
});
