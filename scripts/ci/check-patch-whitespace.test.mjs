import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { checkPatchWhitespace, findNestedPatchWhitespaceErrors } from "./check-patch-whitespace.mjs";

const validPatch = [
  "diff --git a/src/example.ts b/src/example.ts",
  "index 1234567..7654321 100644",
  "--- a/src/example.ts",
  "+++ b/src/example.ts",
  "@@ -1,3 +1,4 @@",
  " const first = 1;",
  " ",
  "+const second = 2;",
  " end",
  "",
].join("\n");

function createGitFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-patch-whitespace-"));
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git(["init", "--quiet", "--initial-branch=main"]);
  git(["config", "user.name", "Patch whitespace test"]);
  git(["config", "user.email", "patch-whitespace@example.invalid"]);
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  git(["add", "--", "README.md"]);
  git(["commit", "--quiet", "-m", "base"]);
  return { root, git, base: git(["rev-parse", "HEAD"]) };
}

test("accepts required unified-diff context spaces and checks staged and committed patch blobs", () => {
  const fixture = createGitFixture();
  try {
    const candidatePatch = path.join(fixture.root, "docs", "candidate.patch");
    fs.mkdirSync(path.dirname(candidatePatch), { recursive: true });
    fs.writeFileSync(candidatePatch, validPatch);
    execFileSync("git", ["add", "--", "docs/candidate.patch"], { cwd: fixture.root });
    assert.deepEqual(checkPatchWhitespace({ staged: true }, { root: fixture.root }), []);
    const outerDiff = spawnSync("git", ["diff", "--cached", "--check", "--", ".", ":(exclude,glob)**/*.patch"], {
      cwd: fixture.root,
      encoding: "utf8",
    });
    assert.equal(outerDiff.status, 0, outerDiff.stderr);

    execFileSync("git", ["commit", "--quiet", "-m", "add patch"], { cwd: fixture.root });
    const head = fixture.git(["rev-parse", "HEAD"]);
    assert.deepEqual(checkPatchWhitespace({ base: fixture.base, head }, { root: fixture.root }), []);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("rejects trailing whitespace added inside a patch and in ordinary staged files", () => {
  const invalidPatch = validPatch.replace("+const second = 2;", "+const second = 2; ");
  assert.deepEqual(
    findNestedPatchWhitespaceErrors(invalidPatch, "candidate.patch"),
    ["candidate.patch:8: added patch content has trailing whitespace"],
  );

  const fixture = createGitFixture();
  try {
    fs.writeFileSync(path.join(fixture.root, "docs.patch"), invalidPatch);
    fs.writeFileSync(path.join(fixture.root, "ordinary.ts"), "const value = 1; \n");
    execFileSync("git", ["add", "--", "docs.patch", "ordinary.ts"], { cwd: fixture.root });
    assert.equal(checkPatchWhitespace({ staged: true }, { root: fixture.root }).length, 1);

    const outerDiff = spawnSync("git", ["diff", "--cached", "--check", "--", ".", ":(exclude,glob)**/*.patch"], {
      cwd: fixture.root,
      encoding: "utf8",
    });
    assert.equal(outerDiff.status, 2);
    assert.match(outerDiff.stdout + outerDiff.stderr, /ordinary\.ts:1: trailing whitespace/);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});
