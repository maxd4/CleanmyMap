import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gitExecutable } from "./git-executable.mjs";
import { verifyRemoteAttributedCommit, verifyRemoteAttributedRange } from "./remote-commit-attribution.mjs";
import { verifyPublishedCommitAttributions } from "./publish-commit-attribution.mjs";

function git(root, args, input) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] }).trim();
}

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-remote-attribution-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "API fixture"]);
  git(root, ["config", "user.email", "api@example.invalid"]);
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  git(root, ["add", "README.md"]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  return { root, base: git(root, ["rev-parse", "HEAD"]), baseTree: git(root, ["rev-parse", "HEAD^{tree}"]) };
}

function remoteCommit({ root, base, baseTree, files = ["lot.md"], evidence = [{ kind: "node-tests", status: "PASS", source: "local: node --test" }] }) {
  const intent = { schemaVersion: 1, kind: "remote-commit-attribution-intent", baseSha: base, baseTreeSha: baseTree, treeSha: "", paths: files, scope: "remote contribution", evidence };
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "candidate\n");
  }
  git(root, ["add", "--", ...files]);
  const tree = git(root, ["write-tree"]);
  intent.treeSha = tree;
  const finalizedIntent = git(root, ["commit-tree", baseTree, "-p", base, "-m", `Remote contribution intent\n\nCleanMyMap-Remote-Intent: ${Buffer.from(JSON.stringify(intent)).toString("base64url")}`]);
  const commit = git(root, ["commit-tree", tree, "-p", finalizedIntent, "-m", `Remote contribution\n\nCleanMyMap-Remote-Intent-Commit: ${finalizedIntent}`]);
  return { commit, intentSha: finalizedIntent };
}

test("remote API intent binds expected base, tree, paths, evidence and candidate parent", (t) => {
  const ctx = fixture(t);
  const { commit } = remoteCommit(ctx);
  const verified = verifyRemoteAttributedCommit({ repositoryRoot: ctx.root, commitSha: commit });
  assert.equal(verified.commitSha, commit);
  assert.equal(verified.baseSha, ctx.base);
  const range = verifyRemoteAttributedRange({ repositoryRoot: ctx.root, baseSha: ctx.base, candidateSha: commit });
  assert.equal(range.length, 1);
  assert.deepEqual(range[0].files, ["lot.md"]);
  assert.equal(range[0].evidence[0].status, "PASS");
  const publisherInventory = verifyPublishedCommitAttributions({
    repositoryRoot: ctx.root,
    remoteSha: ctx.base,
    candidateSha: commit,
  });
  assert.equal(publisherInventory.length, 1);
  assert.equal(publisherInventory[0].attribution, "remote-parent-intent");
  assert.equal(publisherInventory[0].attested, true);
});

test("remote attribution refuses missing evidence, wrong paths and incomplete commits", (t) => {
  const missingEvidence = fixture(t);
  const absent = remoteCommit({ ...missingEvidence, evidence: [] });
  assert.throws(() => verifyRemoteAttributedCommit({ repositoryRoot: missingEvidence.root, commitSha: absent.commit }), /INTENT_MISMATCH/);
  assert.throws(() => verifyRemoteAttributedCommit({ repositoryRoot: missingEvidence.root, commitSha: missingEvidence.base }), /EXPECTED_INTENT_PARENT/);

  const wrongPaths = fixture(t);
  const wrong = remoteCommit({ ...wrongPaths, files: ["claimed.md"] });
  git(wrongPaths.root, ["reset", "--hard", "--quiet", wrongPaths.base]);
  fs.writeFileSync(path.join(wrongPaths.root, "actual.md"), "unattributed\n");
  git(wrongPaths.root, ["add", "actual.md"]);
  const actualTree = git(wrongPaths.root, ["write-tree"]);
  const candidate = git(wrongPaths.root, ["commit-tree", actualTree, "-p", wrong.intentSha, "-m", `Remote contribution\n\nCleanMyMap-Remote-Intent-Commit: ${wrong.intentSha}`]);
  assert.throws(() => verifyRemoteAttributedCommit({ repositoryRoot: wrongPaths.root, commitSha: candidate }), /INTENT_MISMATCH/);
});

test("remote attribution refuses a range containing a competing or unattributed commit", (t) => {
  const ctx = fixture(t);
  const { commit } = remoteCommit(ctx);
  fs.writeFileSync(path.join(ctx.root, "foreign.md"), "foreign\n");
  git(ctx.root, ["add", "foreign.md"]);
  git(ctx.root, ["commit", "--quiet", "-m", "unattributed concurrent writer"]);
  const tip = git(ctx.root, ["rev-parse", "HEAD"]);
  assert.throws(() => verifyRemoteAttributedRange({ repositoryRoot: ctx.root, baseSha: ctx.base, candidateSha: tip }), /INCOMPLETE_INTENT_PAIR|CONCURRENT_OR_UNATTRIBUTED/);
  assert.notEqual(tip, commit);
});
