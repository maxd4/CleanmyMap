import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gitExecutable } from "./git-executable.mjs";
import { finalizeMergeCommitAttribution, readCommitProvenance, readPublicationQueue, verifyPublishedCommitAttributions } from "./publish-commit-attribution.mjs";

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

test("Git provenance supplies automatic file ownership without an explicit assignment", (t) => {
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

  const inventory = verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: baseSha,
    candidateSha,
    attributedCommits: [],
    runGitCommand: (args) => {
      const result = execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return { status: 0, stdout: result, stderr: "" };
    },
  });
  assert.equal(inventory.length, 1);
  assert.deepEqual(inventory[0].changedPaths, ["lot.md"]);
  assert.equal(inventory[0].author.name, "Attribution Test");
  assert.deepEqual(inventory[0].lotOwner, inventory[0].author);
  assert.equal(readCommitProvenance({ repositoryRoot: root, commitSha: candidateSha }).treeSha, git(root, ["rev-parse", `${candidateSha}^{tree}`]));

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
});

test("publisher repairs an incomplete provenance registry from Git objects idempotently", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-provenance-recovery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Recovery Writer"]);
  git(root, ["config", "user.email", "recovery@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "reports-README.md"), "concurrent hunk\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "unassigned prior writer"]);
  const candidate = git(root, ["rev-parse", "HEAD"]);
  const runGitCommand = (args) => { try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }), stderr: "" }; } catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; } };
  const first = verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: base, candidateSha: candidate, attributedCommits: [], runGitCommand });
  const second = verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: base, candidateSha: candidate, attributedCommits: [], runGitCommand });
  assert.deepEqual(first[0].changedPaths, ["reports-README.md"]);
  assert.deepEqual(second[0].parents, [base]);
  assert.deepEqual(readCommitProvenance({ repositoryRoot: root, commitSha: candidate }).lotOwner, { name: "Recovery Writer", email: "recovery@example.invalid" });
});

test("invalid optional provenance metadata cannot block Git object inventory", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-corrupt-metadata-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Metadata Writer"]);
  git(root, ["config", "user.email", "metadata@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "owned.md"), "owned\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "owned"]);
  const candidate = git(root, ["rev-parse", "HEAD"]);
  const commonDir = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  fs.mkdirSync(path.join(commonDir, "cleanmymap-commit-attribution"), { recursive: true });
  fs.writeFileSync(path.join(commonDir, "cleanmymap-commit-attribution", `provenance-${candidate}.json`), "invalid json");
  const inventory = verifyPublishedCommitAttributions({
    repositoryRoot: root, remoteSha: base, candidateSha: candidate,
    runGitCommand: (args) => { try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }), stderr: "" }; } catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: "" }; } },
  });
  assert.deepEqual(inventory[0].changedPaths, ["owned.md"]);
  assert.deepEqual(inventory[0].lotOwner, inventory[0].author);
});

test("three concurrent writers register provenance with Git-derived authors", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-writers-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Concurrent Writer"]);
  git(root, ["config", "user.email", "writer@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  const commits = [];
  for (const index of [1, 2, 3]) {
    fs.writeFileSync(path.join(root, `lot-${index}.md`), `writer ${index}\n`);
    git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", `writer ${index}`]);
    commits.push(git(root, ["rev-parse", "HEAD"]));
  }
  const moduleUrl = new URL("./publish-commit-attribution.mjs", import.meta.url).href;
  const writeFromWriter = (commitSha) => new Promise((resolve, reject) => {
    const source = `import { recordCommitProvenance } from ${JSON.stringify(moduleUrl)}; recordCommitProvenance({ repositoryRoot: process.env.TEST_ROOT, commitSha: process.env.TEST_COMMIT });`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", source], { env: { ...process.env, TEST_ROOT: root, TEST_COMMIT: commitSha }, stdio: "ignore" });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve(commitSha) : reject(new Error(`writer for ${commitSha} exited ${code}`)));
  });
  const recorded = await Promise.all(commits.map(writeFromWriter));
  assert.deepEqual(recorded.map((sha) => readCommitProvenance({ repositoryRoot: root, commitSha: sha }).lotOwner), Array(3).fill({ name: "Concurrent Writer", email: "writer@example.invalid" }));
  assert.deepEqual(recorded.map((sha) => readCommitProvenance({ repositoryRoot: root, commitSha: sha }).changedPaths), [["lot-1.md"], ["lot-2.md"], ["lot-3.md"]]);
});

test("merge attribution checks only conflict resolutions, not paths inherited from its parents", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-merge-attribution-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Attribution Test"]);
  git(root, ["config", "user.email", "attribution@example.invalid"]);
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "local.md"), "local\n");
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "local lot"]);
  const local = git(root, ["rev-parse", "HEAD"]);
  git(root, ["checkout", "--quiet", "-b", "remote-lot", base]);
  fs.writeFileSync(path.join(root, "remote.md"), "remote\n");
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "remote lot"]);
  const remote = git(root, ["rev-parse", "HEAD"]);
  git(root, ["checkout", "--quiet", "main"]);
  git(root, ["merge", "--no-ff", "--quiet", "remote-lot", "-m", "merge"]);
  const candidate = git(root, ["rev-parse", "HEAD"]);
  verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: remote,
    candidateSha: candidate,
    attributedCommits: [],
    runGitCommand: (args) => {
      try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
    },
  });
});

test("merge resolution attribution records both parents, result tree, and path provenance", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-merge-resolution-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Attribution Test"]);
  git(root, ["config", "user.email", "attribution@example.invalid"]);
  fs.writeFileSync(path.join(root, "shared.md"), "base\n");
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "shared.md"), "local resolution\n");
  git(root, ["commit", "--quiet", "-am", "local edit"]);
  const local = git(root, ["rev-parse", "HEAD"]);
  git(root, ["checkout", "--quiet", "-b", "remote-lot", base]);
  fs.writeFileSync(path.join(root, "shared.md"), "remote edit\n");
  git(root, ["commit", "--quiet", "-am", "remote edit"]);
  const remote = git(root, ["rev-parse", "HEAD"]);
  git(root, ["checkout", "--quiet", "main"]);
  try { git(root, ["merge", "--no-ff", "remote-lot", "-m", "merge"]); } catch { /* resolve fixture conflict below */ }
  fs.writeFileSync(path.join(root, "shared.md"), "resolved\n");
  git(root, ["add", "shared.md"]);
  git(root, ["commit", "--quiet", "-m", "merge resolution"]);
  const merge = git(root, ["rev-parse", "HEAD"]);
  const result = finalizeMergeCommitAttribution({ repositoryRoot: root, commitSha: merge, files: ["shared.md"], publisher: "coordinated resolution" });
  assert.deepEqual(result.parentShas, [local, remote]);
  assert.equal(result.treeSha, git(root, ["rev-parse", `${merge}^{tree}`]));
  assert.deepEqual(result.resolutionPaths, ["shared.md"]);
  assert.deepEqual(result.inheritedPaths, []);
  assert.ok(git(root, ["diff-tree", "--no-commit-id", "--name-only", "-m", "-r", merge]).split(/\r?\n/).includes("shared.md"));
  const record = readPublicationQueue({ repositoryRoot: root }).find((entry) => entry.commitSha === merge);
  assert.deepEqual(record.parentShas, [local, remote]);
  assert.equal(record.owner, "unknown");
  assert.equal(record.publisher, "coordinated resolution");
  assert.deepEqual(record.provenance, { kind: "merge-resolution", inheritedPaths: [], resolutionPaths: ["shared.md"] });
  verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: remote,
    candidateSha: merge,
    attributedCommits: [],
    runGitCommand: (args) => {
      try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: "" }; }
    },
  });
});

test("published ancestral attribution is accepted when verifying a later range", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-published-attribution-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Attribution Test"]);
  git(root, ["config", "user.email", "attribution@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n");
  git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "published.md"), "published\n");
  git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "published"]);
  const published = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "new.md"), "new\n");
  git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "new"]);
  const candidate = git(root, ["rev-parse", "HEAD"]);
  verifyPublishedCommitAttributions({
    repositoryRoot: root, remoteSha: published, candidateSha: candidate,
    attributedCommits: [{ commitSha: published, files: ["published.md"] }, { commitSha: candidate, files: ["new.md"] }],
    runGitCommand: (args) => {
      try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: "" }; }
    },
  });
  assert.notEqual(base, published);
});
