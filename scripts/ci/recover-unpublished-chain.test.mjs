import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { finalizeCommitAttribution, prepareCommitAttributionIntent, verifyPublishedCommitAttributions } from "./publish-commit-attribution.mjs";
import { recoverUnpublishedChain, verifyUnpublishedChainRecoveryBackup } from "./recover-unpublished-chain.mjs";

const gitBin = process.platform === "win32" ? "git.exe" : "git";
function run(root, args, { input, env = process.env, allowFailure = false } = {}) {
  const result = spawnSync(gitBin, args, { cwd: root, env, input, encoding: "utf8", windowsHide: true });
  if (!allowFailure && result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result;
}
function git(root, ...args) { return run(root, args).stdout.trim(); }
function fixture() {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-recovery-test-")); const root = path.join(parent, "repo"); const remote = path.join(parent, "origin.git");
  fs.mkdirSync(root); execFileSync(gitBin, ["init", "--bare", remote], { stdio: "ignore" }); execFileSync(gitBin, ["init", "-b", "main", root], { stdio: "ignore" });
  git(root, "config", "user.name", "Recovery Test"); git(root, "config", "user.email", "recovery@example.test");
  fs.writeFileSync(path.join(root, "base.txt"), "base\n"); git(root, "add", "base.txt"); git(root, "commit", "-m", "base");
  const baseSha = git(root, "rev-parse", "HEAD"); git(root, "remote", "add", "origin", remote); git(root, "push", "-u", "origin", "main");
  return { parent, root, remote, baseSha, commits: [], cleanup() { fs.rmSync(parent, { recursive: true, force: true }); } };
}
function addCommit(f, { file, content, subject = file, malformedTrailer = false, mergeParent = null } = {}) {
  const parent = git(f.root, "rev-parse", "HEAD"); fs.writeFileSync(path.join(f.root, file), content); git(f.root, "add", "--", file);
  const tree = git(f.root, "write-tree"); const files = git(f.root, "diff-tree", "--no-commit-id", "--name-only", "-r", "--no-renames", parent, tree).split(/\r?\n/).filter(Boolean);
  const intent = prepareCommitAttributionIntent({ repositoryRoot: f.root, parentSha: parent, treeSha: tree, files, scope: `test ${subject}`, evidence: [{ kind: "fixture-test" }] });
  const msg = malformedTrailer ? `${subject}\\n\\nCleanMyMap-Attribution-Intent: ${intent.intentId}` : `${subject}\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`;
  const args = ["commit", "-m", msg]; if (mergeParent) args.push("-m", "merge fixture"); git(f.root, ...args);
  const sha = git(f.root, "rev-parse", "HEAD");
  if (!malformedTrailer) finalizeCommitAttribution({ repositoryRoot: f.root, commitSha: sha, parentSha: parent, treeSha: tree, files, intentId: intent.intentId, evidence: [{ kind: "fixture-test" }] });
  f.commits.push({ sha, intentId: intent.intentId }); return f.commits.at(-1);
}
function recover(f, options = {}) {
  return recoverUnpublishedChain({ repositoryRoot: f.root, baseSha: f.baseSha, expectedHead: git(f.root, "rev-parse", "HEAD"), commits: f.commits, ...options });
}

test("dry-run validates replay and changes no refs or attribution files", (t) => {
  const f = fixture(); t.after(f.cleanup); addCommit(f, { file: "one.txt", content: "one\n" });
  const head = git(f.root, "rev-parse", "HEAD"); const intentsBefore = fs.readdirSync(path.join(f.root, ".git", "cleanmymap-commit-attribution", "intents")).length;
  const result = recover(f, { dryRun: true });
  assert.equal(result.dryRun, true); assert.equal(result.preview.length, 1); assert.equal(git(f.root, "rev-parse", "HEAD"), head);
  assert.equal(fs.readdirSync(path.join(f.root, ".git", "cleanmymap-commit-attribution", "intents")).length, intentsBefore);
  assert.equal(git(f.root, "for-each-ref", "--format=%(refname)", "refs/cleanmymap/recovery"), "");
});

test("a malformed historical trailer is recovered only from its exact pre-commit intent", (t) => {
  const f = fixture(); t.after(f.cleanup); addCommit(f, { file: "one.txt", content: "one\n", malformedTrailer: true });
  const result = recover(f); assert.equal(result.commits.length, 1); assert.equal(result.status, "COMPLETED"); assert.equal(git(f.root, "rev-parse", "HEAD"), result.recoveredHead);
  assert.equal(git(f.root, "rev-parse", "HEAD^{tree}"), result.originalTree);
  const message = git(f.root, "show", "-s", "--format=%B", "HEAD"); assert.match(message, /^CleanMyMap-Attribution-Intent:/m);
  assert.equal((message.match(/^CleanMyMap-Attribution-Intent:/gm) ?? []).length, 1);
  assert.equal(fs.existsSync(path.join(result.backupPath, "manifest.json")), true);
  assert.equal(verifyUnpublishedChainRecoveryBackup(result.backupPath).valid, true);
  assert.equal(fs.existsSync(path.join(result.backupPath, "recovery-plan.json")), true);
  assert.equal(fs.existsSync(path.join(result.backupPath, "recovery-result.json")), true);
});

test("an invalid trailer without its original intent is refused", (t) => {
  const f = fixture(); t.after(f.cleanup); const created = addCommit(f, { file: "one.txt", content: "one\n", malformedTrailer: true });
  fs.rmSync(path.join(f.root, ".git", "cleanmymap-commit-attribution", "intents", `${created.intentId}.json`));
  const head = git(f.root, "rev-parse", "HEAD"); assert.throws(() => recover(f), /RECOVERY_ORIGINAL_INTENT_MISSING/);
  assert.equal(git(f.root, "rev-parse", "HEAD"), head);
  const recoveryRoot = path.join(f.root, ".git", "cleanmymap-commit-attribution", "unpublished-chain-recoveries");
  assert.equal(fs.existsSync(recoveryRoot) ? fs.readdirSync(recoveryRoot).some((entry) => fs.existsSync(path.join(recoveryRoot, entry, "manifest.json"))) : false, false);
});

test("an intent prepared on an earlier ancestor recovers only its exact patch over a later base", (t) => {
  const f = fixture(); t.after(f.cleanup); const intentParent = f.baseSha;
  fs.writeFileSync(path.join(f.root, "remote.txt"), "remote\n"); git(f.root, "add", "remote.txt"); git(f.root, "commit", "-m", "remote advance");
  const newBase = git(f.root, "rev-parse", "HEAD"); git(f.root, "push", "origin", "main"); f.baseSha = newBase;
  const isolated = path.join(f.parent, "intent.index"); const env = { ...process.env, GIT_INDEX_FILE: isolated };
  run(f.root, ["read-tree", intentParent], { env });
  const blob = run(f.root, ["hash-object", "-w", "--stdin"], { input: "ui\n" }).stdout.trim();
  const remoteBlob = git(f.root, "rev-parse", `${newBase}:remote.txt`);
  run(f.root, ["update-index", "--add", "--cacheinfo", `100644,${blob},ui.txt`, "--cacheinfo", `100644,${remoteBlob},remote.txt`], { env }); const intendedTree = run(f.root, ["write-tree"], { env }).stdout.trim();
  const intent = prepareCommitAttributionIntent({ repositoryRoot: f.root, parentSha: intentParent, treeSha: intendedTree, files: ["ui.txt"], scope: "demonstrated earlier UI patch" });
  fs.writeFileSync(path.join(f.root, "ui.txt"), "ui\n"); git(f.root, "add", "ui.txt");
  git(f.root, "commit", "-m", `ui panel\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`);
  const sha = git(f.root, "rev-parse", "HEAD");
  assert.equal(git(f.root, "rev-parse", `${sha}^{tree}`), intendedTree);
  f.commits.push({ sha, intentId: intent.intentId });
  const attestationDir = path.join(f.root, ".git", "cleanmymap-commit-attribution", "attestations"); fs.mkdirSync(attestationDir, { recursive: true });
  const originalAttestationPath = path.join(attestationDir, `${sha}.json`);
  fs.writeFileSync(originalAttestationPath, JSON.stringify({ commitSha: sha, intentId: intent.intentId, treeSha: intendedTree, parents: [intentParent], files: ["ui.txt"], patchSha256: intent.patchSha256 }));
  const originalAttestation = fs.readFileSync(originalAttestationPath);
  const result = recover(f);
  assert.equal(result.commits[0].tree, git(f.root, "rev-parse", `${sha}^{tree}`));
  assert.equal(result.commits[0].original, sha);
  assert.notEqual(result.commits[0].intentId, intent.intentId);
  assert.equal(git(f.root, "show", "-s", "--format=%P", result.commits[0].recovered), newBase);
  const recoveredIntent = JSON.parse(fs.readFileSync(path.join(f.root, ".git", "cleanmymap-commit-attribution", "intents", `${result.commits[0].intentId}.json`), "utf8"));
  assert.equal(recoveredIntent.parentSha, newBase);
  assert.equal(recoveredIntent.treeSha, result.commits[0].tree);
  assert.deepEqual(fs.readFileSync(originalAttestationPath), originalAttestation);
  assert.equal(verifyPublishedCommitAttributions({ repositoryRoot: f.root, remoteSha: newBase, candidateSha: result.recoveredHead }).length, 1);
  const backup = JSON.parse(fs.readFileSync(path.join(result.backupPath, "manifest.json"), "utf8"));
  assert.equal(backup.commits[0].attributionClass, "ANCESTOR_INTENT_TREE_MATCHES_COMMIT");
  assert.equal(backup.commits[0].attestationClassification, "STALE_ATTESTATION_REJECTED_INTENT_PATCH_VERIFIED");
});

test("conforming descendants are rebuilt in order and preserve the final tree", (t) => {
  const f = fixture(); t.after(f.cleanup); addCommit(f, { file: "one.txt", content: "one\n" }); addCommit(f, { file: "two.txt", content: "two\n" });
  const result = recover(f); assert.equal(result.commits.length, 2); assert.equal(git(f.root, "rev-parse", "HEAD^{tree}"), result.originalTree);
  assert.equal(git(f.root, "status", "--porcelain"), "");
  assert.equal(verifyPublishedCommitAttributions({ repositoryRoot: f.root, remoteSha: f.baseSha, candidateSha: result.recoveredHead }).length, 2);
});

test("the byte-exact shared index, staged patch, dirty worktree, and untracked files survive recovery", (t) => {
  const f = fixture(); t.after(f.cleanup); addCommit(f, { file: "one.txt", content: "one\n" });
  fs.writeFileSync(path.join(f.root, "staged.txt"), "staged\n"); git(f.root, "add", "staged.txt");
  fs.writeFileSync(path.join(f.root, "base.txt"), "base plus local edit\n"); fs.writeFileSync(path.join(f.root, "untracked.bin"), Buffer.from([0, 1, 2, 255]));
  const indexPath = git(f.root, "rev-parse", "--path-format=absolute", "--git-path", "index"); const indexBefore = fs.readFileSync(indexPath);
  const statusBefore = git(f.root, "status", "--porcelain=v2", "-z", "--untracked-files=all"); const worktreeBefore = fs.readFileSync(path.join(f.root, "base.txt"));
  const result = recover(f); assert.deepEqual(fs.readFileSync(indexPath), indexBefore);
  assert.equal(git(f.root, "status", "--porcelain=v2", "-z", "--untracked-files=all"), statusBefore);
  assert.deepEqual(fs.readFileSync(path.join(f.root, "base.txt")), worktreeBefore);
  assert.deepEqual(fs.readFileSync(path.join(f.root, "untracked.bin")), Buffer.from([0, 1, 2, 255]));
  const backup = verifyUnpublishedChainRecoveryBackup(result.backupPath);
  assert.ok(backup.manifest.state.worktreeEntries.some((entry) => entry.path === "staged.txt"));
  assert.ok(backup.manifest.state.worktreeEntries.some((entry) => entry.path === "base.txt"));
  assert.ok(backup.manifest.state.worktreeEntries.some((entry) => entry.path === "untracked.bin"));
});

test("a divergent parent is rejected before creating a recovery backup", (t) => {
  const f = fixture(); t.after(f.cleanup); const parent = git(f.root, "rev-parse", "HEAD");
  const side = git(f.root, "rev-parse", parent); git(f.root, "checkout", "-b", "side", side); fs.writeFileSync(path.join(f.root, "side.txt"), "side\n"); git(f.root, "add", "side.txt"); git(f.root, "commit", "-m", "side"); const sideSha = git(f.root, "rev-parse", "HEAD");
  git(f.root, "checkout", "main"); fs.writeFileSync(path.join(f.root, "main.txt"), "main\n"); git(f.root, "add", "main.txt"); git(f.root, "commit", "-m", "main side");
  run(f.root, ["merge", "--no-commit", "--no-ff", "side"]); git(f.root, "commit", "-m", "merge");
  const sha = git(f.root, "rev-parse", "HEAD"); const malformed = { sha, intentId: "unattested-merge" };
  assert.throws(() => recoverUnpublishedChain({ repositoryRoot: f.root, baseSha: f.baseSha, expectedHead: sha, commits: [malformed] }), /RECOVERY_CHAIN_MISMATCH|RECOVERY_DIVERGENT_PARENT/);
  assert.equal(git(f.root, "rev-parse", "HEAD"), sha); assert.equal(fs.existsSync(path.join(f.root, ".git", "cleanmymap-commit-attribution", "unpublished-chain-recoveries")), false);
  assert.notEqual(sideSha, sha);
});

test("shared finalization lock prevents concurrent recovery", (t) => {
  const f = fixture(); t.after(f.cleanup); addCommit(f, { file: "one.txt", content: "one\n" });
  const lock = acquirePublicationFinalizationLock({ repositoryRoot: f.root, candidateSha: "fixture", timeoutMs: 0 });
  try { assert.throws(() => recover(f), /FINALIZATION_LOCK_BUSY/); } finally { lock.release(); }
});

test("an interruption after backup leaves main unchanged and the backup verifiable", (t) => {
  const f = fixture(); t.after(f.cleanup); addCommit(f, { file: "one.txt", content: "one\n" }); const oldHead = git(f.root, "rev-parse", "HEAD"); let reads = 0;
  assert.throws(() => recover(f, { remoteHeadReader: () => (++reads === 1 ? f.baseSha : "f".repeat(40)) }), /RECOVERY_REMOTE_HEAD_CHANGED_DURING_RUN/);
  assert.equal(git(f.root, "rev-parse", "HEAD"), oldHead);
  const recoveryRoot = path.join(f.root, ".git", "cleanmymap-commit-attribution", "unpublished-chain-recoveries");
  const backup = fs.readdirSync(recoveryRoot).map((entry) => path.join(recoveryRoot, entry)).find((directory) => fs.existsSync(path.join(directory, "manifest.json")));
  assert.ok(backup); assert.equal(verifyUnpublishedChainRecoveryBackup(backup).valid, true);
  const manifest = JSON.parse(fs.readFileSync(path.join(backup, "manifest.json"), "utf8"));
  const payload = manifest.payloads.find(entry => entry.size > 0);
  assert.ok(payload);
  const payloadPath = path.join(backup, ...payload.path.split("/"));
  fs.chmodSync(payloadPath, 0o600);
  fs.appendFileSync(payloadPath, "tampered");
  assert.throws(() => verifyUnpublishedChainRecoveryBackup(backup), /RECOVERY_BACKUP_DIGEST_MISMATCH/);
});

test("a same-status worktree edit during replay is detected before main moves", (t) => {
  const f = fixture(); t.after(f.cleanup); addCommit(f, { file: "one.txt", content: "one\n" }); fs.writeFileSync(path.join(f.root, "local.txt"), "before\n");
  const head = git(f.root, "rev-parse", "HEAD"); let reads = 0;
  assert.throws(() => recover(f, { remoteHeadReader: () => { reads += 1; if (reads === 2) fs.writeFileSync(path.join(f.root, "local.txt"), "after\n"); return f.baseSha; } }), /RECOVERY_WORKTREE_CHANGED:local.txt/);
  assert.equal(git(f.root, "rev-parse", "HEAD"), head); assert.equal(fs.readFileSync(path.join(f.root, "local.txt"), "utf8"), "after\n");
});

test("recovery backup verification rejects unsafe paths, missing payloads and inconsistent state", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-recovery-verify-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.throws(() => recoverUnpublishedChain({ baseSha: "invalid", commits: [] }), /ARGUMENTS_INVALID/);
  assert.throws(() => verifyUnpublishedChainRecoveryBackup(path.join(root, "missing")), /ENOENT/);
  const manifestPath = path.join(root, "manifest.json");
  const manifest = { schemaVersion: 1, kind: "unpublished-chain-recovery", payloads: [] };
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, kind: "invalid" }));
  assert.throws(() => verifyUnpublishedChainRecoveryBackup(root), /MANIFEST_INVALID/);
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, payloads: [{ path: "../outside", size: 0, sha256: "" }] }));
  assert.throws(() => verifyUnpublishedChainRecoveryBackup(root), /UNSAFE_PATH/);
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, payloads: [{ path: "missing", size: 0, sha256: "" }] }));
  assert.throws(() => verifyUnpublishedChainRecoveryBackup(root), /ENOENT/);
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, state: { worktreeEntries: [{ path: "file", snapshot: "missing", size: 1, sha256: "x" }] } }));
  assert.throws(() => verifyUnpublishedChainRecoveryBackup(root), /STATE_MISMATCH/);
});

test("recovery preserves foreign locks and refuses changed branch or remote identities", (t) => {
  const f = fixture();
  t.after(f.cleanup);
  addCommit(f, { file: "one.txt", content: "one\n" });
  const head = git(f.root, "rev-parse", "HEAD");
  const lockPath = path.join(f.root, ".git", "index.lock");
  fs.writeFileSync(lockPath, "foreign lock", { flag: "wx" });
  try {
    assert.throws(() => recover(f), /SHARED_INDEX_BUSY/);
    assert.equal(fs.readFileSync(lockPath, "utf8"), "foreign lock");
  } finally { fs.unlinkSync(lockPath); }
  assert.throws(() => recover(f, { expectedHead: f.baseSha }), /HEAD_CHANGED/);
  assert.throws(() => recover(f, { remoteHeadReader: () => "f".repeat(40) }), /REMOTE_HEAD_CHANGED/);
  git(f.root, "checkout", "-b", "other");
  try { assert.throws(() => recover(f), /MAIN_REQUIRED/); }
  finally { git(f.root, "checkout", "main"); }
  assert.equal(git(f.root, "rev-parse", "HEAD"), head);
});
