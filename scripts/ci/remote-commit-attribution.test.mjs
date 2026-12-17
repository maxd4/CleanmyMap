import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gitExecutable } from "./git-executable.mjs";
import { finalizeCommitAttribution, finalizeMergeCommitAttribution, prepareCommitAttributionIntent, verifyPublishedCommitAttributions } from "./publish-commit-attribution.mjs";
import { publishMain } from "./publish-main.mjs";
import { verifyRemoteAttributedCommit, verifyRemoteAttributedRange } from "./remote-commit-attribution.mjs";

function git(root, args, input, env) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", input, env: env ? { ...process.env, ...env } : process.env, stdio: ["pipe", "pipe", "pipe"] }).trim();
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

function remoteCommit({ root, base, baseTree, files = ["lot.md"], evidence = [{ kind: "node-tests", status: "PASS", source: "local: node --test" }], intentDate, candidateDate }) {
  const intent = { schemaVersion: 1, kind: "remote-commit-attribution-intent", baseSha: base, baseTreeSha: baseTree, treeSha: "", paths: files, scope: "remote contribution", evidence };
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "candidate\n");
  }
  git(root, ["add", "--", ...files]);
  const tree = git(root, ["write-tree"]);
  intent.treeSha = tree;
  const intentEnv = intentDate ? { GIT_AUTHOR_DATE: intentDate, GIT_COMMITTER_DATE: intentDate } : undefined;
  const candidateEnv = candidateDate ? { GIT_AUTHOR_DATE: candidateDate, GIT_COMMITTER_DATE: candidateDate } : undefined;
  const finalizedIntent = git(root, ["commit-tree", baseTree, "-p", base, "-m", `Remote contribution intent\n\nCleanMyMap-Remote-Intent: ${Buffer.from(JSON.stringify(intent)).toString("base64url")}`], undefined, intentEnv);
  const commit = git(root, ["commit-tree", tree, "-p", finalizedIntent, "-m", `Remote contribution\n\nCleanMyMap-Remote-Intent-Commit: ${finalizedIntent}`], undefined, candidateEnv);
  git(root, ["reset", "--hard", "--quiet", commit]);
  return { commit, intentSha: finalizedIntent };
}

function localAttestedCommit(root, file, content, commitDate) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
  git(root, ["add", "--", file]);
  const parentSha = git(root, ["rev-parse", "HEAD"]);
  const treeSha = git(root, ["write-tree"]);
  const files = git(root, ["diff", "--name-only", "--no-renames", "-z", parentSha, treeSha]).split("\0").filter(Boolean).sort();
  const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha, treeSha, files, scope: `local contribution ${file}`, evidence: [{ kind: "node-tests", status: "PASS" }] });
  const env = commitDate ? { GIT_AUTHOR_DATE: commitDate, GIT_COMMITTER_DATE: commitDate } : undefined;
  git(root, ["commit", "--quiet", "-m", `Local contribution\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`], undefined, env);
  const commitSha = git(root, ["rev-parse", "HEAD"]);
  finalizeCommitAttribution({ repositoryRoot: root, commitSha, parentSha, treeSha, files, intentId: intent.intentId, evidence: intent.evidence });
  return commitSha;
}

function attestedMerge({ root, firstParent, secondParent, mergeDate }) {
  git(root, ["reset", "--hard", "--quiet", firstParent]);
  git(root, ["merge", "--no-ff", "--no-commit", secondParent]);
  const treeSha = git(root, ["write-tree"]);
  const mergeFiles = git(root, ["diff", "--name-only", "--no-renames", "-z", firstParent, treeSha]).split("\0").filter(Boolean).sort();
  const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha: firstParent, parentShas: [firstParent, secondParent], treeSha, files: mergeFiles, evidence: [{ kind: "merge-resolution-test", status: "PASS" }] });
  const env = mergeDate ? { GIT_AUTHOR_DATE: mergeDate, GIT_COMMITTER_DATE: mergeDate } : undefined;
  const mergeSha = git(root, ["commit-tree", treeSha, "-p", firstParent, "-p", secondParent, "-m", `Attested merge\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`], undefined, env);
  git(root, ["reset", "--hard", "--quiet", mergeSha]);
  finalizeMergeCommitAttribution({ repositoryRoot: root, commitSha: mergeSha, intentId: intent.intentId, files: [], publisher: "merge test" });
  return mergeSha;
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

function ts(offsetSeconds) {
  return new Date(Date.now() + offsetSeconds * 1000).toISOString();
}

test("publication verification accepts merged ChatGPT and Codex histories regardless of rev-list date order and preserves local changes", (t) => {
  for (const dates of [
    { local: ts(60), intent: ts(120), candidate: ts(180), merge: ts(240) },
    { intent: ts(60), local: ts(120), candidate: ts(180), merge: ts(240) },
  ]) {
    const ctx = fixture(t);
    const localSha = localAttestedCommit(ctx.root, "codex.md", "codex\n", dates.local);
    git(ctx.root, ["reset", "--hard", "--quiet", ctx.base]);
    const remote = remoteCommit({
      root: ctx.root,
      base: ctx.base,
      baseTree: ctx.baseTree,
      files: ["chatgpt.md"],
      intentDate: dates.intent,
      candidateDate: dates.candidate,
    });
    const mergeSha = attestedMerge({ root: ctx.root, firstParent: localSha, secondParent: remote.commit, mergeDate: dates.merge });

    fs.writeFileSync(path.join(ctx.root, "README.md"), "base\nunstaged\n");
    fs.writeFileSync(path.join(ctx.root, "keep-staged.md"), "staged\n");
    git(ctx.root, ["add", "keep-staged.md"]);
    fs.writeFileSync(path.join(ctx.root, "keep-untracked.md"), "untracked\n");
    const statusBefore = git(ctx.root, ["status", "--porcelain"]);

    const inventory = verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: ctx.base, candidateSha: mergeSha });
    assert.deepEqual(new Set(inventory.map((entry) => entry.commitSha)), new Set([localSha, remote.commit, mergeSha]));
    assert.equal(inventory.length, 3);
    assert.ok(inventory.every((entry) => entry.attested));
    assert.equal(git(ctx.root, ["status", "--porcelain"]), statusBefore);
  }
});

test("publication verification accepts multiple remote contributions across consecutive merges", (t) => {
  const ctx = fixture(t);
  const local1 = localAttestedCommit(ctx.root, "codex-1.md", "codex 1\n", ts(60));
  git(ctx.root, ["reset", "--hard", "--quiet", ctx.base]);
  const remote1 = remoteCommit({ root: ctx.root, base: ctx.base, baseTree: ctx.baseTree, files: ["remote-1.md"], intentDate: ts(120), candidateDate: ts(180) });
  const merge1 = attestedMerge({ root: ctx.root, firstParent: local1, secondParent: remote1.commit, mergeDate: ts(240) });

  const merge1Tree = git(ctx.root, ["rev-parse", `${merge1}^{tree}`]);
  const local2 = localAttestedCommit(ctx.root, "codex-2.md", "codex 2\n", ts(300));
  git(ctx.root, ["reset", "--hard", "--quiet", merge1]);
  const remote2 = remoteCommit({ root: ctx.root, base: merge1, baseTree: merge1Tree, files: ["remote-2.md"], intentDate: ts(360), candidateDate: ts(420) });
  const merge2 = attestedMerge({ root: ctx.root, firstParent: local2, secondParent: remote2.commit, mergeDate: ts(480) });

  const inventory = verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: ctx.base, candidateSha: merge2 });
  assert.deepEqual(new Set(inventory.map((entry) => entry.commitSha)), new Set([local1, remote1.commit, merge1, local2, remote2.commit, merge2]));
  assert.equal(inventory.length, 6);
});

test("publication verification rejects unattested secondary branch commits and incomplete remote pairs in merges", (t) => {
  const ctx = fixture(t);
  const localSha = localAttestedCommit(ctx.root, "codex.md", "codex\n", ts(60));
  git(ctx.root, ["reset", "--hard", "--quiet", ctx.base]);
  fs.writeFileSync(path.join(ctx.root, "rogue.md"), "unattested\n");
  git(ctx.root, ["add", "rogue.md"]);
  git(ctx.root, ["commit", "--quiet", "-m", "unattested secondary branch"]);
  const rogueSha = git(ctx.root, ["rev-parse", "HEAD"]);
  const badMerge = attestedMerge({ root: ctx.root, firstParent: localSha, secondParent: rogueSha, mergeDate: ts(180) });
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: ctx.base, candidateSha: badMerge }), /PUBLISH_ATTRIBUTION_MISSING/);

  const ctx2 = fixture(t);
  const local2 = localAttestedCommit(ctx2.root, "codex.md", "codex\n", ts(60));
  git(ctx2.root, ["reset", "--hard", "--quiet", ctx2.base]);
  const remote2 = remoteCommit({ root: ctx2.root, base: ctx2.base, baseTree: ctx2.baseTree, files: ["remote.md"], intentDate: ts(120), candidateDate: ts(180) });
  const rogueBranchOffIntent = localAttestedCommit(ctx2.root, "branch-off-intent.md", "bad\n", ts(210));
  // Move branch-off-intent to be parented directly to remote2.intentSha:
  const rogueOffIntentSha = git(ctx2.root, ["commit-tree", git(ctx2.root, ["rev-parse", `${rogueBranchOffIntent}^{tree}`]), "-p", remote2.intentSha, "-m", "Rogue child of intent"]);
  const mergeWithBadIntentChild = attestedMerge({ root: ctx2.root, firstParent: local2, secondParent: rogueOffIntentSha, mergeDate: ts(240) });
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: ctx2.root, remoteSha: ctx2.base, candidateSha: mergeWithBadIntentChild }), /REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR|PUBLISH_ATTRIBUTION_MISSING/);
});

test("historical remote ChatGPT pairs on main remain verifiable across docs, runtime, and tests", () => {
  const repositoryRoot = process.cwd();
  const baseSha = "805076110deafdb7ccb4464d532c23810b5c9e5d";
  const tipSha = "5a3ecb47afa1ae35307effd165d5381aa44198e1";
  const verified = verifyRemoteAttributedRange({ repositoryRoot, baseSha, candidateSha: tipSha });
  assert.equal(verified.length, 15);
  assert.equal(verified[0].parentSha, "77d479ec22040ceff3b265c1444f49fb55286d71");
  assert.equal(verified[0].commitSha, "b4ee80ba50a63a77d17595fc62ea82b2c8bfd8d1");
  assert.equal(verified[1].parentSha, "1127e23ff4c81f9a3057c3f2e11fa81e9be84864");
  assert.equal(verified[1].commitSha, "0ecf50c76e38e193ebb447fcb5c061505ea74ff7");
  assert.equal(verified[14].commitSha, tipSha);

  const inventory = verifyPublishedCommitAttributions({ repositoryRoot, remoteSha: baseSha, candidateSha: tipSha });
  assert.equal(inventory.length, 15);
  assert.ok(inventory.every((entry) => entry.attested && entry.attribution === "remote-parent-intent"));
  assert.deepEqual(inventory.map((entry) => entry.commitSha), verified.map((entry) => entry.commitSha));
});

function captureRepoState(root, files = []) {
  return {
    status: git(root, ["status", "--porcelain=v1"]),
    indexEntries: git(root, ["ls-files", "--stage"]),
    stagedPatch: git(root, ["diff", "--cached", "--binary", "--full-index"]),
    unstagedPatch: git(root, ["diff", "--binary", "--full-index"]),
    refs: git(root, ["show-ref"]),
    head: git(root, ["rev-parse", "HEAD"]),
    contents: Object.fromEntries(files.map((file) => [file, fs.readFileSync(path.join(root, file), "utf8")])),
  };
}

test("stale expected_sha after concurrent main advance is rejected without rewriting commits or disturbing local state", (t) => {
  const ctx = fixture(t);
  const first = remoteCommit({ root: ctx.root, base: ctx.base, baseTree: ctx.baseTree, files: ["docs/guide.md", "src/runtime.test.ts", "src/runtime.ts"] });

  // Simulate a stale-base remote pair built against ctx.base while main already advanced to first.commit
  const staleIntent = {
    schemaVersion: 1,
    kind: "remote-commit-attribution-intent",
    baseSha: ctx.base,
    baseTreeSha: ctx.baseTree,
    treeSha: git(ctx.root, ["rev-parse", `${first.commit}^{tree}`]),
    paths: ["docs/guide.md", "src/runtime.test.ts", "src/runtime.ts"],
    scope: "stale base attempt",
    evidence: [{ kind: "remote-tree-review", status: "PASS", source: "github-api" }],
  };
  const staleIntentSha = git(ctx.root, [
    "commit-tree", ctx.baseTree, "-p", ctx.base,
    "-m", `Stale intent\n\nCleanMyMap-Remote-Intent: ${Buffer.from(JSON.stringify(staleIntent)).toString("base64url")}`,
  ]);
  const staleCandidateSha = git(ctx.root, [
    "commit-tree", staleIntent.treeSha, "-p", staleIntentSha,
    "-m", `Stale candidate\n\nCleanMyMap-Remote-Intent-Commit: ${staleIntentSha}`,
  ]);

  // Note: attribution verification validates Git object lineage, not GitHub API transport atomicity.
  assert.throws(
    () => verifyRemoteAttributedRange({ repositoryRoot: ctx.root, baseSha: first.commit, candidateSha: staleCandidateSha }),
    /REMOTE_ATTRIBUTION_CONCURRENT_OR_UNATTRIBUTED_INTENT|REMOTE_ATTRIBUTION_BASE_MISMATCH|REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR/
  );
  assert.throws(
    () => verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: first.commit, candidateSha: staleCandidateSha }),
    /REMOTE_ATTRIBUTION_BASE_MISMATCH|PUBLISH_ATTRIBUTION_MISSING/
  );

  // Preserve exact staged, unstaged, and untracked contents, modes, index entries, patches, and refs
  fs.writeFileSync(path.join(ctx.root, "README.md"), "base\nlocal-unstaged\n");
  fs.writeFileSync(path.join(ctx.root, "staged.txt"), "local-staged\n");
  git(ctx.root, ["add", "staged.txt"]);
  fs.writeFileSync(path.join(ctx.root, "untracked.txt"), "local-untracked\n");
  const stateBefore = captureRepoState(ctx.root, ["README.md", "staged.txt", "untracked.txt"]);
  const verified = verifyPublishedCommitAttributions({ repositoryRoot: ctx.root, remoteSha: ctx.base, candidateSha: first.commit });
  assert.equal(verified.length, 1);
  assert.equal(verified[0].commitSha, first.commit);
  assert.deepEqual(captureRepoState(ctx.root, ["README.md", "staged.txt", "untracked.txt"]), stateBefore);
});

test("publishMain fast-forward reconciles remote ChatGPT commit while preserving staged, unstaged, and untracked local state", async (t) => {
  const ctx = fixture(t);
  git(ctx.root, ["branch", "-M", "main"]);
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-remote-bare-"));
  t.after(() => fs.rmSync(bare, { recursive: true, force: true }));
  git(bare, ["init", "--bare", "--quiet"]);
  git(ctx.root, ["remote", "add", "origin", bare]);
  git(ctx.root, ["push", "--quiet", "-u", "origin", "main"]);

  // Advance origin/main with a remote-attributed ChatGPT pair, leaving local main at ctx.base
  const remotePair = remoteCommit({
    root: ctx.root,
    base: ctx.base,
    baseTree: ctx.baseTree,
    files: ["docs/remote-note.md"],
  });
  git(ctx.root, ["push", "--quiet", "origin", `${remotePair.commit}:refs/heads/main`]);
  git(ctx.root, ["reset", "--hard", "--quiet", ctx.base]);

  // Local checkout stays at ctx.base with staged, unstaged, and untracked changes
  fs.writeFileSync(path.join(ctx.root, "README.md"), "base\nlocal-unstaged\n");
  fs.writeFileSync(path.join(ctx.root, "staged.txt"), "local-staged\n");
  git(ctx.root, ["add", "staged.txt"]);
  fs.writeFileSync(path.join(ctx.root, "untracked.txt"), "local-untracked\n");
  const before = captureRepoState(ctx.root, ["README.md", "staged.txt", "untracked.txt"]);
  const beforeDirtyIndex = git(ctx.root, ["ls-files", "--stage", "--", "staged.txt", "README.md"]);

  await publishMain({
    repositoryRoot: ctx.root,
    runGitCommand: (args) => {
      try {
        return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: ctx.root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" };
      } catch (error) {
        return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" };
      }
    },
    acquireFinalizationLock: () => ({ token: "test-lock", nested: false, release() {} }),
    reserveAttempt: () => {},
    log: () => {},
  });

  const after = captureRepoState(ctx.root, ["README.md", "staged.txt", "untracked.txt"]);
  assert.equal(after.head, remotePair.commit);
  assert.equal(git(ctx.root, ["rev-parse", "refs/heads/main"]), remotePair.commit);
  assert.equal(after.stagedPatch, before.stagedPatch);
  assert.equal(after.unstagedPatch, before.unstagedPatch);
  assert.deepEqual(after.contents, before.contents);
  assert.equal(git(ctx.root, ["ls-files", "--stage", "--", "staged.txt", "README.md"]), beforeDirtyIndex);
  assert.equal(after.status, before.status);
});
