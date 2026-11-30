import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gitExecutable } from "./git-executable.mjs";
import { readExplicitCommitAttributions, verifyPublishedCommitAttributions, writeExplicitCommitAttribution } from "./publish-commit-attribution.mjs";

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

test("explicit commit attribution is shared across writers and never inferred", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-attribution-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Attribution Test"]);
  git(root, ["config", "user.email", "attribution@example.invalid"]);
  git(root, ["add", "README.md"]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  const baseSha = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "lot.md"), "owned by lot\n");
  git(root, ["add", "lot.md"]);
  git(root, ["commit", "--quiet", "-m", "lot"]);
  const candidateSha = git(root, ["rev-parse", "HEAD"]);

  assert.throws(() => verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: baseSha,
    candidateSha,
    attributedCommits: [],
    runGitCommand: (args) => {
      const result = execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return { status: 0, stdout: result, stderr: "" };
    },
  }), /PUBLISH_ATTRIBUTION_REQUIRED/);

  writeExplicitCommitAttribution({ repositoryRoot: root, commitSha: candidateSha, files: ["lot.md"], recordedBy: "writer-2 explicit lot assignment" });
  assert.deepEqual(readExplicitCommitAttributions({ repositoryRoot: root, commitSha: candidateSha }), ["lot.md"]);
  verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: baseSha,
    candidateSha,
    attributedCommits: [],
    runGitCommand: (args) => {
      const result = execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return { status: 0, stdout: result, stderr: "" };
    },
  });
  assert.throws(() => writeExplicitCommitAttribution({ repositoryRoot: root, commitSha: candidateSha, files: [] }), /explicit attribution requires at least one path/);
});

test("three concurrent writers append distinct lots to the shared registry", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-writers-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  const moduleUrl = new URL("./publish-commit-attribution.mjs", import.meta.url).href;
  const writeFromWriter = (index) => new Promise((resolve, reject) => {
    const commitSha = String(index).repeat(40);
    const source = `import { writeExplicitCommitAttribution } from ${JSON.stringify(moduleUrl)}; writeExplicitCommitAttribution({ repositoryRoot: process.env.TEST_ROOT, commitSha: ${JSON.stringify(commitSha)}, files: [${JSON.stringify(`lot-${index}.md`)}], recordedBy: ${JSON.stringify(`writer-${index}`)} });`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", source], { env: { ...process.env, TEST_ROOT: root }, stdio: "ignore" });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve(commitSha) : reject(new Error(`writer ${index} exited ${code}`)));
  });
  const commits = await Promise.all([1, 2, 3].map(writeFromWriter));
  assert.deepEqual(commits.map((sha, index) => readExplicitCommitAttributions({ repositoryRoot: root, commitSha: sha })[0]), ["lot-1.md", "lot-2.md", "lot-3.md"]);
});
