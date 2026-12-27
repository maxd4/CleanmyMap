import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gitExecutable } from "./git-executable.mjs";
import { finalizeCommitAttribution, finalizeMergeCommitAttribution, prepareCommitAttributionIntent, readCommitProvenance, readPublicationQueue, recordCommitProvenance, recoverPostCommitAttribution, verifyPublishedCommitAttributions } from "./publish-commit-attribution.mjs";

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function commitWithIntent(root, message) {
  const parentSha = git(root, ["rev-parse", "HEAD"]);
  const treeSha = git(root, ["write-tree"]);
  const files = git(root, ["diff", "--cached", "--name-only", "-z", parentSha]).split("\0").filter(Boolean).sort();
  const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha, treeSha, files, evidence: [{ kind: "targeted-test", status: "PASS" }] });
  git(root, ["commit", "--quiet", "-m", `${message}\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`]);
  const commitSha = git(root, ["rev-parse", "HEAD"]);
  finalizeCommitAttribution({ repositoryRoot: root, commitSha, parentSha, treeSha, files, intentId: intent.intentId, evidence: intent.evidence });
  return commitSha;
}

test("pre-commit attribution fails closed for invalid identities and unavailable Git evidence", () => {
  const parentSha = "a".repeat(40);
  const treeSha = "b".repeat(40);
  const existing = "c".repeat(40);
  const candidate = { parentSha, treeSha, files: ["scripts/example.mjs"] };
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, parentSha: "invalid" }), /INTENT_INVALID/);
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, files: [] }), /empty change set/);
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, scope: "scope\ncontinued" }), /must not contain line breaks/);
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, files: ["scripts/example.mjs", "second\npath.mjs"] }), /must not contain line breaks/);
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, parentShas: [treeSha] }), /invalid parent list/);
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, runGitCommand: () => ({ status: 1 }) }), /cannot establish/);
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, runGitCommand: args => args[0] === "rev-list"
    ? { status: 0, stdout: `commit ${existing}\n${existing}\0${treeSha}\0${parentSha}\n` } : { status: 1 } }), /INTENT_LATE/);
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, runGitCommand: args => args[0] === "rev-list"
    ? { status: 0, stdout: "" } : { status: 1 } }), /cannot fingerprint/);
  assert.throws(() => prepareCommitAttributionIntent({ ...candidate, runGitCommand: args => args[0] === "rev-list"
    ? { status: 0, stdout: `commit ${existing}\n${existing}\0${treeSha}\0${parentSha}\n` } : { status: 0, stdout: treeSha } }), /INTENT_LATE/);
});

test("post-commit recovery never attributes a commit when Git evidence is incomplete", () => {
  const sha = "a".repeat(40);
  const parent = "b".repeat(40);
  const responses = [
    { status: 0, stdout: sha },
    { status: 0, stdout: `${sha} ${parent}` },
    { status: 0, stdout: "file.mjs\0" },
    { status: 0, stdout: "c".repeat(40) },
  ];
  for (let failure = 0; failure < responses.length; failure += 1) {
    let index = 0;
    const result = recoverPostCommitAttribution({ runGitCommand: () => index++ === failure ? { status: 1 } : responses[index - 1] });
    assert.equal(result, failure === 0 ? null : sha);
  }
  assert.throws(() => recordCommitProvenance({ commitSha: sha, runGitCommand: () => ({ status: 1 }) }), /cannot inspect commit/);
  assert.throws(() => recordCommitProvenance({ commitSha: sha, runGitCommand: () => ({ status: 0, stdout: "invalid" }) }), /incomplete Git identity/);
  let calls = 0;
  assert.throws(() => recordCommitProvenance({ commitSha: sha, runGitCommand: () => ++calls === 1
    ? { status: 0, stdout: `${sha}\0${parent}\0${"c".repeat(40)}\0` } : { status: 1 } }), /cannot inspect changed paths/);
});

test("finalization rejects incomplete identities and missing prior intent", () => {
  const sha = "a".repeat(40);
  const identity = { commitSha: sha, parentSha: "b".repeat(40), treeSha: "c".repeat(40), files: ["file.mjs"] };
  assert.throws(() => finalizeCommitAttribution({ ...identity, commitSha: "invalid" }), /identity is incomplete/);
  assert.throws(() => finalizeCommitAttribution({ ...identity, parentShas: [] }), /parent list/);
  assert.throws(() => finalizeCommitAttribution(identity), /pre-commit intent is required/);
});

test("pre-commit intent binds the exact parent, patch, tree, paths, and evidence", (t) => {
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
  const candidateSha = commitWithIntent(root, "lot");

  const inventory = verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: baseSha,
    candidateSha,
  });
  assert.equal(inventory.length, 1);
  assert.deepEqual(inventory[0].changedPaths, ["lot.md"]);
  assert.equal(inventory[0].author.name, "Attribution Test");
  assert.equal(inventory[0].attested, true);
  assert.equal(inventory[0].patchSha256.length, 64);
  assert.equal(readCommitProvenance({ repositoryRoot: root, commitSha: candidateSha }).treeSha, git(root, ["rev-parse", `${candidateSha}^{tree}`]));

  const commonDir = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const attestationPath = path.join(commonDir, "cleanmymap-commit-attribution", "attestations", `${candidateSha}.json`);
  const attestation = JSON.parse(fs.readFileSync(attestationPath, "utf8"));
  assert.doesNotThrow(() => finalizeCommitAttribution({
    repositoryRoot: root,
    commitSha: candidateSha,
    parentSha: baseSha,
    treeSha: git(root, ["rev-parse", `${candidateSha}^{tree}`]),
    files: ["lot.md"],
    intentId: attestation.intentId,
    evidence: attestation.evidence,
  }), "interrupted attestation finalization must be safely repeatable");

  assert.doesNotThrow(() => verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: baseSha,
    candidateSha,
  }));
});

test("pre-commit intent fingerprints large binary patches without truncation", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-large-patch-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Attribution Test"]);
  git(root, ["config", "user.email", "attribution@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n");
  git(root, ["add", "base.md"]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  const parentSha = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "large.bin"), Buffer.alloc(2 * 1024 * 1024, 0x41));
  git(root, ["add", "large.bin"]);
  const treeSha = git(root, ["write-tree"]);

  const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha, treeSha, files: ["large.bin"], scope: "large binary patch" });
  git(root, ["commit", "--quiet", "-m", `large binary patch\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`]);
  const candidateSha = git(root, ["rev-parse", "HEAD"]);
  assert.equal(recoverPostCommitAttribution({ repositoryRoot: root }), candidateSha);
  assert.equal(verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: parentSha, candidateSha })[0].attested, true);
  finalizeCommitAttribution({ repositoryRoot: root, commitSha: candidateSha, parentSha, treeSha, files: ["large.bin"], intentId: intent.intentId, evidence: intent.evidence });

  assert.equal(intent.patchSha256.length, 64);
  assert.equal(intent.treeSha, treeSha);
  assert.equal(verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: parentSha, candidateSha })[0].attested, true);
});

test("post-commit recovery filters many intents before one patch diff and propagates Git failures", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-recover-filtered-intents-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Attribution Test"]);
  git(root, ["config", "user.email", "attribution@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "base.md"]); git(root, ["commit", "--quiet", "-m", "base"]);
  const parentSha = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "owned.md"), "owned\n"); git(root, ["add", "owned.md"]);
  const treeSha = git(root, ["write-tree"]);
  const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha, treeSha, files: ["owned.md"], scope: "recovery" });
  git(root, ["commit", "--quiet", "-m", `recovery\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`]);
  const candidateSha = git(root, ["rev-parse", "HEAD"]);
  const commonDir = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const intentsDir = path.join(commonDir, "cleanmymap-commit-attribution", "intents");
  for (let index = 0; index < 60; index += 1) {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
    fs.writeFileSync(path.join(intentsDir, `${id}.json`), JSON.stringify({ ...intent, intentId: id, treeSha: String(index).padStart(40, "0"), files: [`irrelevant-${index}.md`] }));
  }
  let binaryDiffs = 0;
  const binaryDiffCommands = [];
  const runGitCommand = (args) => {
    if (args[0] === "diff" && args.includes("--binary")) {
      binaryDiffs += 1;
      binaryDiffCommands.push(args);
    }
    try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }), stderr: "" }; }
    catch (error) { return { status: error.status ?? 1, stdout: error.stdout?.toString() ?? "", stderr: error.stderr?.toString() ?? "" }; }
  };
  assert.equal(recoverPostCommitAttribution({ repositoryRoot: root, runGitCommand }), candidateSha);
  assert.equal(binaryDiffs, 1);
  assert.ok(binaryDiffCommands.every((args) => args.includes("--no-textconv")));
  binaryDiffs = 0;
  binaryDiffCommands.length = 0;
  assert.equal(verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: parentSha, candidateSha, runGitCommand })[0].attested, true);
  assert.equal(binaryDiffs, 1);
  assert.ok(binaryDiffCommands.every((args) => args.includes("--no-textconv")));

  const failingRunner = (args) => args[0] === "diff" && args.includes("--binary")
    ? { status: 1, stdout: "", stderr: "simulated Git failure" }
    : runGitCommand(args);
  fs.rmSync(path.join(commonDir, "cleanmymap-commit-attribution", "attestations", `${candidateSha}.json`));
  assert.throws(() => recoverPostCommitAttribution({ repositoryRoot: root, runGitCommand: failingRunner }), /cannot fingerprint/);
});

test("publisher rejects a commit whose pre-commit intent is absent", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-provenance-recovery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Recovery Writer"]);
  git(root, ["config", "user.email", "recovery@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "reports-README.md"), "concurrent hunk\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "unassigned prior writer"]);
  const candidate = git(root, ["rev-parse", "HEAD"]);
  const treeSha = git(root, ["rev-parse", `${candidate}^{tree}`]);
  assert.throws(() => prepareCommitAttributionIntent({ repositoryRoot: root, parentSha: base, treeSha, files: ["reports-README.md"], scope: "late attempt" }), /PUBLISH_ATTRIBUTION_INTENT_LATE/);
  assert.throws(() => finalizeCommitAttribution({
    repositoryRoot: root,
    commitSha: candidate,
    parentSha: base,
    treeSha,
    files: ["reports-README.md"],
    intentId: "00000000-0000-4000-8000-000000000000",
  }), /PUBLISH_ATTRIBUTION_INTENT_MISSING/);
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: base, candidateSha: candidate }), /PUBLISH_ATTRIBUTION_MISSING/);
  assert.equal(readCommitProvenance({ repositoryRoot: root, commitSha: candidate }), null, "verification must not fabricate post-commit provenance");
});

test("accepts a compliant prefix and refuses its unattested descendant", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-prefix-attestation-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Prefix Writer"]);
  git(root, ["config", "user.email", "prefix@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "good.md"), "validated\n"); git(root, ["add", "good.md"]);
  const good = commitWithIntent(root, "compliant lot");
  fs.writeFileSync(path.join(root, "bad.md"), "unattested\n"); git(root, ["add", "bad.md"]); git(root, ["commit", "--quiet", "-m", "unattested lot"]);
  const tip = git(root, ["rev-parse", "HEAD"]);
  const runGitCommand = (args) => { try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }), stderr: "" }; } catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: "" }; } };
  assert.equal(verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: base, candidateSha: good, runGitCommand }).length, 1);
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: base, candidateSha: tip, runGitCommand }), /PUBLISH_ATTRIBUTION_MISSING/);
});

test("interrupted finalization recovers only from the unique durable pre-commit intent", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-intent-recovery-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Recovery Writer"]);
  git(root, ["config", "user.email", "recovery@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "lot.md"), "attributed\n"); git(root, ["add", "lot.md"]);
  const treeSha = git(root, ["write-tree"]);
  const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha: base, treeSha, files: ["lot.md"], scope: "recovery fixture", evidence: [{ kind: "targeted-test", status: "PASS" }] });
  git(root, ["commit", "--quiet", "-m", `interrupted after object creation\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`]);
  const commitSha = git(root, ["rev-parse", "HEAD"]);
  assert.equal(recoverPostCommitAttribution({ repositoryRoot: root }), commitSha);
  const runGitCommand = (args) => { try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }), stderr: "" }; } catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: "" }; } };
  assert.equal(verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: base, candidateSha: commitSha, runGitCommand })[0].attested, true);
  assert.equal(readCommitProvenance({ repositoryRoot: root, commitSha }).kind, "git-verified-commit-provenance");
  assert.ok(intent.intentId);
});

test("rejects an intent whose durable timestamp is later than the existing Git commit", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-late-intent-time-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Attribution Test"]);
  git(root, ["config", "user.email", "attribution@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  fs.writeFileSync(path.join(root, "owned.md"), "owned\n"); git(root, ["add", "."]);
  const candidate = commitWithIntent(root, "already created");
  const commonDir = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const attestationPath = path.join(commonDir, "cleanmymap-commit-attribution", "attestations", `${candidate}.json`);
  const attestation = JSON.parse(fs.readFileSync(attestationPath, "utf8"));
  const intentPath = path.join(commonDir, "cleanmymap-commit-attribution", "intents", `${attestation.intentId}.json`);
  const intent = JSON.parse(fs.readFileSync(intentPath, "utf8"));
  const committedAt = Date.parse(git(root, ["show", "-s", "--format=%cI", candidate]));
  intent.preparedAt = new Date(committedAt + 5000).toISOString();
  fs.writeFileSync(intentPath, JSON.stringify(intent));

  assert.throws(() => verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: git(root, ["rev-parse", `${candidate}^`]),
    candidateSha: candidate,
  }), /PUBLISH_ATTRIBUTION_INTENT_LATE/);
});

test("an altered attestation blocks publication", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-corrupt-metadata-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Metadata Writer"]);
  git(root, ["config", "user.email", "metadata@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n"); git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", "base"]);
  const base = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "owned.md"), "owned\n"); git(root, ["add", "."]); const candidate = commitWithIntent(root, "owned");
  const commonDir = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const attestationPath = path.join(commonDir, "cleanmymap-commit-attribution", "attestations", `${candidate}.json`);
  const attestation = JSON.parse(fs.readFileSync(attestationPath, "utf8")); attestation.patchSha256 = "0".repeat(64); fs.writeFileSync(attestationPath, JSON.stringify(attestation));
  assert.throws(() => verifyPublishedCommitAttributions({ repositoryRoot: root, remoteSha: base, candidateSha: candidate, runGitCommand: (args) => { try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }), stderr: "" }; } catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: "" }; } } }), /PUBLISH_ATTRIBUTION_MISMATCH/);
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
  commitWithIntent(root, "local lot");
  git(root, ["checkout", "--quiet", "-b", "remote-lot", base]);
  fs.writeFileSync(path.join(root, "remote.md"), "remote\n");
  git(root, ["add", "."]);
  commitWithIntent(root, "remote lot");
  const remote = git(root, ["rev-parse", "HEAD"]);
  git(root, ["checkout", "--quiet", "main"]);
  git(root, ["merge", "--no-ff", "--quiet", "remote-lot", "-m", "merge"]);
  const candidate = git(root, ["rev-parse", "HEAD"]);
  assert.throws(() => verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: remote,
    candidateSha: candidate,
    runGitCommand: (args) => {
      try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
    },
  }), /PUBLISH_ATTRIBUTION_MISSING/);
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
  git(root, ["add", "shared.md"]);
  const local = commitWithIntent(root, "local edit");
  git(root, ["checkout", "--quiet", "-b", "remote-lot", base]);
  fs.writeFileSync(path.join(root, "shared.md"), "remote edit\n");
  git(root, ["add", "shared.md"]);
  const remote = commitWithIntent(root, "remote edit");
  git(root, ["checkout", "--quiet", "main"]);
  try { git(root, ["merge", "--no-ff", "remote-lot", "-m", "merge"]); } catch { /* resolve fixture conflict below */ }
  fs.writeFileSync(path.join(root, "shared.md"), "resolved\n");
  git(root, ["add", "shared.md"]);
  const treeSha = git(root, ["write-tree"]);
  const mergeFiles = git(root, ["diff", "--name-only", "-z", local, treeSha]).split("\0").filter(Boolean).sort();
  const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha: local, parentShas: [local, remote], treeSha, files: mergeFiles, evidence: [{ kind: "merge-resolution-test", status: "PASS" }] });
  git(root, ["commit", "--quiet", "-m", `merge resolution\n\nCleanMyMap-Attribution-Intent: ${intent.intentId}`]);
  const merge = git(root, ["rev-parse", "HEAD"]);
  const result = finalizeMergeCommitAttribution({ repositoryRoot: root, commitSha: merge, intentId: intent.intentId, files: ["shared.md"], publisher: "coordinated resolution" });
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
  const commonDir = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const mergeAttestation = JSON.parse(fs.readFileSync(path.join(commonDir, "cleanmymap-commit-attribution", "attestations", `${merge}.json`), "utf8"));
  assert.deepEqual(mergeAttestation.parents, [local, remote]);
  assert.equal(mergeAttestation.treeSha, result.treeSha);
  const verifiedRange = verifyPublishedCommitAttributions({
    repositoryRoot: root,
    remoteSha: remote,
    candidateSha: merge,
    runGitCommand: (args) => {
      try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
    },
  });
  assert.deepEqual(verifiedRange.map((entry) => entry.commitSha), [local, merge]);
  assert.ok(verifiedRange.every((entry) => entry.attested), "a pre-attested conflict-resolution merge remains accepted in a publication range");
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
  git(root, ["add", "."]); const candidate = commitWithIntent(root, "new");
  verifyPublishedCommitAttributions({
    repositoryRoot: root, remoteSha: published, candidateSha: candidate,
    runGitCommand: (args) => {
      try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: "" }; }
    },
  });
  assert.notEqual(base, published);
});
