import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { captureStagedCoverageCandidate, assertStagedCoverageCandidateStable } from "./staged-coverage-candidate.mjs";
import { gitExecutable } from "./git-executable.mjs";

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-staged-coverage-"));
  fs.mkdirSync(path.join(root, "apps/web/src"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps/web/src/a.ts"), "export const a = 1;\n");
  fs.writeFileSync(path.join(root, "apps/web/src/b.ts"), "export const b = 1;\n");
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.email", "staged-coverage@example.test"]);
  git(root, ["config", "user.name", "Staged Coverage"]);
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  return root;
}

test("STAGED coverage candidate excludes unrelated WORKTREE_LIVE edits", (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "apps/web/src/a.ts"), "export const a = 2;\n");
  git(root, ["add", "apps/web/src/a.ts"]);
  fs.writeFileSync(path.join(root, "apps/web/src/b.ts"), "export const b = 2;\n");

  const candidate = captureStagedCoverageCandidate({ repositoryRoot: root });
  assert.equal(candidate.required, true);
  assert.deepEqual(candidate.webRuntimeFiles, ["apps/web/src/a.ts"]);
  assert.equal(candidate.baseSha, git(root, ["rev-parse", "HEAD"]));
  assert.equal(assertStagedCoverageCandidateStable({ repositoryRoot: root, candidate }), true);
});

test("a changed staged tree invalidates the in-flight coverage candidate", (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "apps/web/src/a.ts"), "export const a = 2;\n");
  git(root, ["add", "apps/web/src/a.ts"]);
  const candidate = captureStagedCoverageCandidate({ repositoryRoot: root });
  fs.writeFileSync(path.join(root, "apps/web/src/b.ts"), "export const b = 2;\n");
  git(root, ["add", "apps/web/src/b.ts"]);
  assert.throws(() => assertStagedCoverageCandidateStable({ repositoryRoot: root, candidate }), /STAGED_COVERAGE_CANDIDATE_CHANGED/);
});

test("dependency manifest changes require isolated candidate dependencies", (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "apps/web/package.json"), "{\"name\":\"candidate\"}\n");
  git(root, ["add", "apps/web/package.json"]);
  const candidate = captureStagedCoverageCandidate({ repositoryRoot: root });
  assert.equal(candidate.dependencyMode, "isolated");
});

test("independent writers get distinct staged snapshots and bases", (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "apps/web/src/a.ts"), "export const a = 2;\n");
  git(root, ["add", "apps/web/src/a.ts"]);
  const first = captureStagedCoverageCandidate({ repositoryRoot: root });
  const firstCommit = execFileSync(gitExecutable(), ["commit-tree", first.treeSha, "-p", first.baseSha], {
    cwd: root, encoding: "utf8", input: "first lot\n",
    env: { ...process.env, GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.test", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.test" },
  }).trim();
  git(root, ["reset", "--mixed", firstCommit]);
  fs.writeFileSync(path.join(root, "apps/web/src/b.ts"), "export const b = 2;\n");
  git(root, ["add", "apps/web/src/b.ts"]);
  const second = captureStagedCoverageCandidate({ repositoryRoot: root });
  assert.notEqual(first.baseSha, second.baseSha);
  assert.notEqual(first.treeSha, second.treeSha);
  assert.deepEqual(first.webRuntimeFiles, ["apps/web/src/a.ts"]);
  assert.deepEqual(second.webRuntimeFiles, ["apps/web/src/b.ts"]);
});
