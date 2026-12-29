import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { shouldRunEnvContract } from "./select-env-contract-candidate.mjs";

function git(root, args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

test("selects env contract for an added process.env access in a Web test", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "env-contract-trigger-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Env trigger test"]);
  git(root, ["config", "user.email", "env-trigger@example.invalid"]);
  const testFile = "apps/web/src/lib/example.test.ts";
  fs.mkdirSync(path.dirname(path.join(root, testFile)), { recursive: true });
  fs.writeFileSync(path.join(root, testFile), "export const value = 1;\n");
  git(root, ["add", "--", testFile]);
  git(root, ["commit", "--quiet", "-m", "baseline"]);
  const base = git(root, ["rev-parse", "HEAD"]);

  fs.writeFileSync(path.join(root, testFile), "process.env.CMM_TEST_UNCOVERED;\n");
  git(root, ["add", "--", testFile]);
  git(root, ["commit", "--quiet", "-m", "add env access"]);
  const head = git(root, ["rev-parse", "HEAD"]);

  assert.equal(shouldRunEnvContract({ root, ranges: [`${base}..${head}`], files: [testFile] }), true);
});

test("skips env contract for Markdown changes and removed env accesses", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "env-contract-trigger-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Env trigger test"]);
  git(root, ["config", "user.email", "env-trigger@example.invalid"]);
  const testFile = "apps/web/src/lib/example.test.ts";
  fs.mkdirSync(path.dirname(path.join(root, testFile)), { recursive: true });
  fs.writeFileSync(path.join(root, testFile), "process.env.CMM_TEST_UNCOVERED;\n");
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "baseline"]);
  const base = git(root, ["rev-parse", "HEAD"]);

  fs.writeFileSync(path.join(root, "README.md"), "process.env.CMM_DOC_ONLY is documentation\n");
  git(root, ["add", "--", "README.md"]);
  git(root, ["commit", "--quiet", "-m", "markdown only"]);
  const markdownHead = git(root, ["rev-parse", "HEAD"]);
  assert.equal(shouldRunEnvContract({ root, ranges: [`${base}..${markdownHead}`], files: ["README.md"] }), false);

  fs.writeFileSync(path.join(root, testFile), "export const value = 2;\n");
  git(root, ["add", "--", testFile]);
  git(root, ["commit", "--quiet", "-m", "remove env access"]);
  const removalHead = git(root, ["rev-parse", "HEAD"]);
  assert.equal(shouldRunEnvContract({ root, ranges: [`${markdownHead}..${removalHead}`], files: [testFile] }), false);
});
