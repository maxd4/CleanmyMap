import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gitExecutable } from "./git-executable.mjs";
import { finalizeCommitAttribution, prepareCommitAttributionIntent } from "./publish-commit-attribution.mjs";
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
  git(root, ["reset", "--hard", "--quiet", commit]);
  return { commit, intentSha: finalizedIntent };
}

function localAttestedCommit(root, file, content) {
  fs.writeFileSync(path.join(root, file), content);
  git(root, ["add", "--", file]);
  const parentSha = git(root, ["rev-parse", "HEAD"]);
  const treeSha = git(root, ["write-tree"]);
  const files = git(root, ["diff", "--name-only", "--no-renames", "-z", parentSha, treeSha]).split("\0").filter(Boolean).sort();
  const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha, treeSha, files, scope: `local contribution ${file}`, evidence: [{ kind: "node-tests", status: "PASS" }] });
  git(root, ["commit", "--quiet", "-m", `Local contribution\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`]);
  const commitSha = git(root, ["rev-parse", "HEAD"]);
  finalizeCommitAttribution({ repositoryRoot: root, commitSha, parentSha, treeSha, files, intentId: intent.intentId, evidence: intent.evidence });
  return commitSha;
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
  assert.equal(git(ctx.root, ["rev-parse", "HEAD"]), commit, "the fixture advances HEAD to the remote candidate before adding a competing commit");
  fs.writeFileSync(path.join(ctx.root, "foreign.md"), "foreign\n");
  git(ctx.root, ["add", "foreign.md"]);
  git(ctx.root, ["commit", "--quiet", "-m", "unattributed concurrent writer"]);
  const tip = git(ctx.root, ["rev-parse", "HEAD"]);
  assert.throws(() => verifyRemoteAttributedRange({ repositoryRoot: ctx.root, baseSha: ctx.base, candidateSha: tip }), /INCOMPLETE_INTENT_PAIR|CONCURRENT_OR_UNATTRIBUTED/);
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: ctx.base, candidateSha: tip }), /PUBLISH_ATTRIBUTION_MISSING/);
  assert.equal(git(ctx.root, ["rev-list", "--parents", "-n", "1", tip]).split(/\s+/)[1], commit, "the competing commit is genuinely a descendant of the remote candidate");
  assert.notEqual(tip, commit);
});

test("remote attribution refuses a divergent range base", (t) => {
  const ctx = fixture(t);
  const pair = remoteCommit(ctx);
  const divergentBase = git(ctx.root, ["commit-tree", ctx.baseTree, "-p", ctx.base, "-m", "divergent publication base"]);
  assert.throws(() => verifyRemoteAttributedRange({ repositoryRoot: ctx.root, baseSha: divergentBase, candidateSha: pair.commit }), /BASE_MISMATCH|INCOMPLETE_INTENT_PAIR|CONCURRENT_OR_UNATTRIBUTED_INTENT/);
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: divergentBase, candidateSha: pair.commit }), /PUBLISH_ATTRIBUTION_MISSING|REMOTE_ATTRIBUTION_BASE_MISMATCH/);
});

test("publication verification accepts multiple consecutive remote contributions", (t) => {
  const ctx = fixture(t);
  const first = remoteCommit(ctx);
  const firstTree = git(ctx.root, ["rev-parse", `${first.commit}^{tree}`]);
  const second = remoteCommit({ root: ctx.root, base: first.commit, baseTree: firstTree, files: ["second-lot.md"] });
  const inventory = verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: ctx.base, candidateSha: second.commit });
  assert.deepEqual(inventory.map((entry) => entry.commitSha), [first.commit, second.commit]);
  assert.ok(inventory.every((entry) => entry.attested && entry.attribution === "remote-parent-intent"));
  assert.deepEqual(inventory.map((entry) => entry.changedPaths), [["lot.md"], ["second-lot.md"]]);
});

test("publication verification accepts alternating remote and locally attested commits without disturbing local changes", (t) => {
  const ctx = fixture(t);
  const remoteOne = remoteCommit(ctx);
  const localOne = localAttestedCommit(ctx.root, "codex-one.md", "Codex one\n");
  const remoteTwo = remoteCommit({
    root: ctx.root,
    base: localOne,
    baseTree: git(ctx.root, ["rev-parse", `${localOne}^{tree}`]),
    files: ["chatgpt-two.md"],
  });
  const localTwo = localAttestedCommit(ctx.root, "codex-two.md", "Codex two\n");
  fs.writeFileSync(path.join(ctx.root, "README.md"), "base\nlocal unstaged edit\n");
  fs.writeFileSync(path.join(ctx.root, "local-staged.md"), "keep staged\n");
  git(ctx.root, ["add", "local-staged.md"]);
  fs.writeFileSync(path.join(ctx.root, "local-untracked.md"), "keep untracked\n");
  const statusBefore = git(ctx.root, ["status", "--porcelain"]);

  const inventory = verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: ctx.base, candidateSha: localTwo });

  assert.deepEqual(inventory.map((entry) => entry.commitSha), [remoteOne.commit, localOne, remoteTwo.commit, localTwo]);
  assert.deepEqual(inventory.map((entry) => entry.attribution ?? "local-attestation"), [
    "remote-parent-intent", "local-attestation", "remote-parent-intent", "local-attestation",
  ]);
  assert.ok(inventory.every((entry) => entry.attested));
  assert.deepEqual(inventory.map((entry) => entry.changedPaths), [["lot.md"], ["codex-one.md"], ["chatgpt-two.md"], ["codex-two.md"]]);
  assert.equal(git(ctx.root, ["status", "--porcelain"]), statusBefore, "verification must preserve staged, unstaged, and untracked local changes");
  assert.equal(fs.readFileSync(path.join(ctx.root, "README.md"), "utf8"), "base\nlocal unstaged edit\n");
  assert.equal(fs.readFileSync(path.join(ctx.root, "local-untracked.md"), "utf8"), "keep untracked\n");
});

test("publication verification refuses an incomplete or forged remote pair in a mixed range", (t) => {
  const incomplete = fixture(t);
  const pair = remoteCommit(incomplete);
  assert.throws(() => verifyPublishedCommitAttributions({
    repositoryRoot: incomplete.root,
    remoteSha: incomplete.base,
    candidateSha: pair.intentSha,
  }), /REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR/);

  const forged = fixture(t);
  const valid = remoteCommit(forged);
  git(forged.root, ["reset", "--hard", "--quiet", forged.base]);
  fs.writeFileSync(path.join(forged.root, "lot.md"), "candidate\n");
  fs.writeFileSync(path.join(forged.root, "foreign.md"), "undeclared\n");
  git(forged.root, ["add", "lot.md", "foreign.md"]);
  const forgedTree = git(forged.root, ["write-tree"]);
  const forgedCandidate = git(forged.root, ["commit-tree", forgedTree, "-p", valid.intentSha, "-m", `Forged candidate\n\nCleanMyMap-Remote-Intent-Commit: ${valid.intentSha}`]);
  git(forged.root, ["reset", "--hard", "--quiet", forgedCandidate]);
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: forged.root, remoteSha: forged.base, candidateSha: forgedCandidate }), /INTENT_MISMATCH/);
});

test("publication verification rejects ambiguous remote and local attribution trailers", (t) => {
  const ambiguousIntent = fixture(t);
  const duplicateIntent = git(ambiguousIntent.root, [
    "commit-tree", ambiguousIntent.baseTree, "-p", ambiguousIntent.base,
    "-m", "Ambiguous remote intent\n\nCleanMyMap-Remote-Intent: malformed\nCleanMyMap-Remote-Intent: duplicate",
  ]);
  git(ambiguousIntent.root, ["reset", "--hard", "--quiet", duplicateIntent]);
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: ambiguousIntent.root, remoteSha: ambiguousIntent.base, candidateSha: duplicateIntent }), /REMOTE_ATTRIBUTION_TRAILER_MISMATCH/);

  const duplicateCandidate = fixture(t);
  const validPair = remoteCommit(duplicateCandidate);
  git(duplicateCandidate.root, ["reset", "--hard", "--quiet", duplicateCandidate.base]);
  const validTree = git(duplicateCandidate.root, ["rev-parse", `${validPair.commit}^{tree}`]);
  const duplicateRemoteReference = git(duplicateCandidate.root, [
    "commit-tree", validTree, "-p", validPair.intentSha,
    "-m", `Duplicate candidate reference\n\nCleanMyMap-Remote-Intent-Commit: ${validPair.intentSha}\nCleanMyMap-Remote-Intent-Commit: ${validPair.intentSha}`,
  ]);
  git(duplicateCandidate.root, ["reset", "--hard", "--quiet", duplicateRemoteReference]);
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: duplicateCandidate.root, remoteSha: duplicateCandidate.base, candidateSha: duplicateRemoteReference }), /REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR/);

  const duplicateLocal = fixture(t);
  const local = localAttestedCommit(duplicateLocal.root, "local.md", "local\n");
  const localTree = git(duplicateLocal.root, ["rev-parse", `${local}^{tree}`]);
  const duplicateLocalIntent = git(duplicateLocal.root, [
    "commit-tree", localTree, "-p", local,
    "-m", "Duplicate local intent\n\nCleanMyMap-Attribution-Intent: 00000000-0000-4000-8000-000000000000\nCleanMyMap-Attribution-Intent: 00000000-0000-4000-8000-000000000000",
  ]);
  git(duplicateLocal.root, ["reset", "--hard", "--quiet", duplicateLocalIntent]);
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: duplicateLocal.root, remoteSha: duplicateLocal.base, candidateSha: duplicateLocalIntent }), /PUBLISH_ATTRIBUTION_INTENT_INVALID/);
});

test("remote verification rejects invalid intent payloads, modified intent trees and incorrect references", (t) => {
  const ctx = fixture(t);
  const invalidIntent = git(ctx.root, ["commit-tree", ctx.baseTree, "-p", ctx.base, "-m", "Intent\n\nCleanMyMap-Remote-Intent: bm90LWpzb24"]);
  const invalidCandidate = git(ctx.root, ["commit-tree", ctx.baseTree, "-p", invalidIntent, "-m", `Candidate\n\nCleanMyMap-Remote-Intent-Commit: ${invalidIntent}`]);
  assert.throws(() => verifyRemoteAttributedCommit({ repositoryRoot: ctx.root, commitSha: invalidCandidate }), /INTENT_INVALID/);

  const pair = remoteCommit(ctx);
  const candidateTree = git(ctx.root, ["rev-parse", `${pair.commit}^{tree}`]);
  const changedIntent = git(ctx.root, ["commit-tree", candidateTree, "-p", ctx.base, "-m", "Intent with changes"]);
  const changedCandidate = git(ctx.root, ["commit-tree", candidateTree, "-p", changedIntent, "-m", "Candidate"]);
  assert.throws(() => verifyRemoteAttributedCommit({ repositoryRoot: ctx.root, commitSha: changedCandidate }), /INTENT_COMMIT_MUST_NOT_CHANGE_FILES/);
  const wrongReference = git(ctx.root, ["commit-tree", candidateTree, "-p", pair.intentSha, "-m", `Candidate\n\nCleanMyMap-Remote-Intent-Commit: ${ctx.base}`]);
  assert.throws(() => verifyRemoteAttributedCommit({ repositoryRoot: ctx.root, commitSha: wrongReference }), /CANDIDATE_REFERENCE_MISMATCH/);
});
