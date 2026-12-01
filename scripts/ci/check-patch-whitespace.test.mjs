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
  git(["config", "core.autocrlf", "false"]);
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
    const uppercasePatch = path.join(fixture.root, "dossier avec accents", "Ébauche.PATCH");
    fs.mkdirSync(path.dirname(candidatePatch), { recursive: true });
    fs.mkdirSync(path.dirname(uppercasePatch), { recursive: true });
    fs.writeFileSync(candidatePatch, validPatch);
    fs.writeFileSync(uppercasePatch, validPatch);
    execFileSync("git", ["add", "--", "docs/candidate.patch", "dossier avec accents/Ébauche.PATCH"], { cwd: fixture.root });
    assert.deepEqual(checkPatchWhitespace({ staged: true }, { root: fixture.root }), []);
    const outerDiff = spawnSync("git", ["diff", "--cached", "--check", "--", ".", ":(exclude,icase,glob)**/*.patch"], {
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

test("rejects trailing whitespace in lowercase and uppercase patch files and ordinary staged files", () => {
  const invalidPatch = validPatch.replace("+const second = 2;", "+const second = 2; ");
  assert.deepEqual(
    findNestedPatchWhitespaceErrors(invalidPatch, "candidate.patch"),
    ["candidate.patch:8: added patch content has trailing whitespace"],
  );

  const fixture = createGitFixture();
  try {
    const uppercasePath = "dossier avec accents/Ébauche.PATCH";
    fs.mkdirSync(path.dirname(path.join(fixture.root, uppercasePath)), { recursive: true });
    fs.mkdirSync(path.join(fixture.root, "docs"), { recursive: true });
    fs.mkdirSync(path.join(fixture.root, "ordinary dir"), { recursive: true });
    fs.writeFileSync(path.join(fixture.root, "docs", "candidate.patch"), invalidPatch);
    fs.writeFileSync(path.join(fixture.root, uppercasePath), invalidPatch);
    fs.writeFileSync(path.join(fixture.root, "docs.patch"), invalidPatch);
    fs.writeFileSync(path.join(fixture.root, "ordinary dir", "État.ts"), "const value = 1; \n");
    execFileSync("git", ["add", "--", "docs/candidate.patch", uppercasePath, "docs.patch", "ordinary dir/État.ts"], { cwd: fixture.root });
    assert.deepEqual(checkPatchWhitespace({ staged: true }, { root: fixture.root }).sort(), [
      "+const value = 1;",
      "docs/candidate.patch:8: added patch content has trailing whitespace",
      `${uppercasePath}:8: added patch content has trailing whitespace`,
      "docs.patch:8: added patch content has trailing whitespace",
      "ordinary dir/État.ts:1: trailing whitespace.",
    ].sort());

    const outerDiff = spawnSync("git", ["diff", "--cached", "--check", "--", ".", ":(exclude,icase,glob)**/*.patch"], {
      cwd: fixture.root,
      encoding: "utf8",
    });
    assert.equal(outerDiff.status, 2);
    assert.match(outerDiff.stdout + outerDiff.stderr, /ordinary dir\/État\.ts:1: trailing whitespace/);
    assert.doesNotMatch(outerDiff.stdout + outerDiff.stderr, /candidate\.patch|Ébauche\.PATCH|docs\.patch/);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});
