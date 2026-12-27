import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  captureWorktreeCandidate,
  commitCandidate as commitCandidateImpl,
  diagnosePhantomCallerIndexDeletions,
  makeCandidateRevalidationError,
  publishMain as publishMainImpl,
  preserveCallerIndexBeforeRecovery,
  runCandidateCoverageGate,
  validatePushBypassAcknowledgement,
  verifyCallerIndexRecoverySnapshot,
} from "./publish-main.mjs";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { verifyGitHubPushAuthorization } from "./github-push-authorization.mjs";
import { removePathWithRetry } from "./validation-evidence.mjs";
import { prepareCommitAttributionIntent, readCommitAttributionIntent, readCommitProvenance, readPublicationQueue, recoverPostCommitAttribution } from "./publish-commit-attribution.mjs";
import { reservePublicationAttempt } from "./validation-investigation-state.mjs";

let fixtureTemplate;
function commitCandidate(options) {
  return commitCandidateImpl({ ...options, qualityDeltaExemptionReason: options.qualityDeltaExemptionReason ?? "isolated publisher unit fixture" });
}
test.after(() => { if (fixtureTemplate) removePathWithRetry(fixtureTemplate, { recursive: true }); });

test("phantom caller-index deletion diagnostic reports without mutating index or worktree", () => {
  const root = fixtureRepository();
  try {
    const beforeContent = fs.readFileSync(path.join(root, "README.md"), "utf8");
    execFileSync("git", ["rm", "--cached", "--", "README.md"], { cwd: root, stdio: "ignore" });
    const indexBefore = fs.readFileSync(path.join(root, ".git", "index"));
    const warnings = [];
    assert.deepEqual(diagnosePhantomCallerIndexDeletions({ repositoryRoot: root, warn: (message) => warnings.push(message) }), ["README.md"]);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /PUBLISH_INDEX_PHANTOM_DELETIONS/);
    assert.match(warnings[0], /README\.md/);
    assert.match(warnings[0], /left unchanged/);
    assert.deepEqual(fs.readFileSync(path.join(root, ".git", "index")), indexBefore);
    assert.equal(fs.readFileSync(path.join(root, "README.md"), "utf8"), beforeContent);
    assert.equal(execFileSync("git", ["cat-file", "-e", "HEAD:README.md"], { cwd: root }).toString(), "");
  } finally { removePathWithRetry(root, { recursive: true }); }
});

test("publication contender reports bounded waiting and preserves a live finalization lock", () => {
  const root = fixtureRepository();
  let owner;
  try {
    owner = acquirePublicationFinalizationLock({ repositoryRoot: root, candidateSha: "owner-candidate", timeoutMs: 0 });
    const lockBefore = fs.readFileSync(owner.file);
    const waits = [];
    assert.throws(() => acquirePublicationFinalizationLock({
      repositoryRoot: root,
      candidateSha: "contender-candidate",
      timeoutMs: 65,
      onWait: (details) => waits.push(details),
    }), /FINALIZATION_LOCK_BUSY: pid=/);
    assert.equal(waits.length, 1);
    assert.equal(waits[0].ownerPid, process.pid);
    assert.equal(waits[0].ownerCandidateSha, "owner-candidate");
    assert.equal(waits[0].candidateSha, "contender-candidate");
    assert.equal(waits[0].timeoutMs, 65);
    assert.deepEqual(fs.readFileSync(owner.file), lockBefore);
  } finally {
    owner?.release();
    removePathWithRetry(root, { recursive: true });
  }
});

function fixtureRepository() {
  if (!fixtureTemplate) {
    fixtureTemplate = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-template-"));
    execFileSync("git", ["init", "--initial-branch=main", "--quiet"], { cwd: fixtureTemplate });
    execFileSync("git", ["config", "user.name", "CleanMyMap fixture"], { cwd: fixtureTemplate });
    execFileSync("git", ["config", "user.email", "fixture@cleanmymap.local"], { cwd: fixtureTemplate });
    fs.mkdirSync(path.join(fixtureTemplate, "apps", "web", "src"), { recursive: true });
    fs.writeFileSync(path.join(fixtureTemplate, "README.md"), "baseline\n");
    execFileSync("git", ["add", "--", "."], { cwd: fixtureTemplate });
    execFileSync("git", ["commit", "--quiet", "-m", "baseline"], { cwd: fixtureTemplate });
  }
  // Each test owns a complete, independently mutable Git directory and worktree.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-candidate-"));
  try { fs.cpSync(fixtureTemplate, root, { recursive: true }); }
  catch (error) { removePathWithRetry(root, { recursive: true }); throw error; }
  return root;
}

test("candidate revalidation distinguishes overlapping and independent parent changes", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const base = git("rev-parse", "HEAD");
  fs.writeFileSync(path.join(root, "README.md"), "advanced\n");
  git("add", "--", "README.md");
  git("commit", "--quiet", "-m", "advance parent");
  const advanced = git("rev-parse", "HEAD");
  const overlap = makeCandidateRevalidationError(root, base, advanced, ["README.md"]);
  assert.equal(overlap.code, "DEPLOY_PUBLICATION_CANDIDATE_PATH_CONFLICT");
  assert.deepEqual(overlap.advancedPaths, ["README.md"]);
  const independent = makeCandidateRevalidationError(root, base, advanced, ["other.txt"]);
  assert.equal(independent.code, "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE");
  assert.equal(independent.baseSha, base);
  assert.equal(independent.currentSha, advanced);
});

test("shared index snapshots reject escaped paths and altered payloads", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(root, "README.md"), "staged change\n");
  execFileSync("git", ["add", "--", "README.md"], { cwd: root });
  const snapshot = preserveCallerIndexBeforeRecovery({ repositoryRoot: root, candidate: { baseSha, candidateFiles: ["README.md"], callerIndexEnv: process.env } });
  assert.equal(verifyCallerIndexRecoverySnapshot(snapshot.snapshotDirectory).valid, true);
  const manifestPath = path.join(snapshot.snapshotDirectory, "manifest.json");
  const original = fs.readFileSync(manifestPath);
  const manifest = JSON.parse(original.toString("utf8"));
  for (const invalidPath of ["../outside", "nested/../../outside", path.resolve(root, "outside")]) {
    fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, indexSnapshot: { ...manifest.indexSnapshot, snapshot: invalidPath } }));
    assert.throws(() => verifyCallerIndexRecoverySnapshot(snapshot.snapshotDirectory), /PAYLOAD_PATH_INVALID/);
  }
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, ownerAttribution: "claimed" }));
  assert.throws(() => verifyCallerIndexRecoverySnapshot(snapshot.snapshotDirectory), /MANIFEST_INVALID/);
  fs.writeFileSync(manifestPath, original);
  fs.appendFileSync(path.join(snapshot.snapshotDirectory, "index.snapshot"), "tampered");
  assert.throws(() => verifyCallerIndexRecoverySnapshot(snapshot.snapshotDirectory), /PAYLOAD_DIGEST_MISMATCH/);
});

test("publication refuses incomplete candidates and missing exact patches", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  assert.throws(() => captureWorktreeCandidate({ repositoryRoot: root }), /ATTRIBUTION_REQUIRED/);
  fs.writeFileSync(path.join(root, "README.md"), "changed\n");
  assert.throws(() => captureWorktreeCandidate({ repositoryRoot: root, candidateFiles: ["README.md"] }), /PATCH_REQUIRED/);
  assert.throws(() => captureWorktreeCandidate({ repositoryRoot: root, candidateFiles: ["missing.txt"], candidatePatch: "invalid" }), /SCOPE_UNRESOLVED/);
  assert.throws(() => preserveCallerIndexBeforeRecovery({ repositoryRoot: root }), /CANDIDATE_REQUIRED/);
});

test("publication refuses a patch that omits an attributed worktree file", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  fs.writeFileSync(path.join(root, "README.md"), "changed\n");
  fs.writeFileSync(path.join(root, "other.txt"), "untracked\n");
  const candidatePatch = execFileSync("git", ["diff", "--binary", "--full-index", "--", "README.md"], { cwd: root, encoding: "utf8" });
  assert.throws(() => captureWorktreeCandidate({ repositoryRoot: root, candidateFiles: ["README.md", "other.txt"], candidatePatch }), /CANDIDATE_ATTRIBUTION_INVALID/);
  assert.equal(fs.readFileSync(path.join(root, "other.txt"), "utf8"), "untracked\n");
});

test("commitCandidate runs the lot quality gate before attribution and blocks on new findings", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(root, "README.md"), "candidate\n");
  const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["README.md"] });
  t.after(() => candidate.cleanup());
  let gateArgs;
  assert.throws(() => commitCandidateImpl({
    repositoryRoot: root,
    candidate,
    runPreCommit: false,
    runCommand: (_executable, args) => { gateArgs = args; return { status: 1, stderr: "complexity: README.md:4" }; },
  }), /DEPLOY_LOT_QUALITY_DELTA_FAILED.*complexity: README\.md:4/s);
  assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), baseSha);
  assert.deepEqual(gateArgs.slice(1), ["--base-ref=" + baseSha, "--files=README.md"]);
});

test("snapshot creation and verification reject unsafe filesystem entries", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(root, "README.md"), "staged change\n");
  execFileSync("git", ["add", "--", "README.md"], { cwd: root });
  const registry = path.join(root, ".git", "cleanmymap-commit-attribution");
  fs.writeFileSync(registry, "not a directory", { flag: "wx" });
  assert.throws(() => preserveCallerIndexBeforeRecovery({ repositoryRoot: root, candidate: { baseSha, candidateFiles: ["README.md"], callerIndexEnv: process.env } }), /DIRECTORY_UNSAFE/);
  assert.equal(fs.readFileSync(registry, "utf8"), "not a directory");
  assert.throws(() => verifyCallerIndexRecoverySnapshot(path.join(root, "README.md")), /DIRECTORY_UNSAFE/);
  const snapshot = path.join(root, "snapshot");
  fs.mkdirSync(snapshot);
  fs.mkdirSync(path.join(snapshot, "manifest.json"));
  assert.throws(() => verifyCallerIndexRecoverySnapshot(snapshot), /FILE_UNSAFE/);
});

test("publication refuses reconciliation outside the verified staged snapshot", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(root, "README.md"), "candidate change\n");
  fs.writeFileSync(path.join(root, "other.txt"), "foreign staged change\n");
  execFileSync("git", ["add", "--", "other.txt"], { cwd: root });
  const candidatePatch = execFileSync("git", ["diff", "--binary", "--full-index", "--", "README.md"], { cwd: root, encoding: "utf8" });
  const candidate = captureWorktreeCandidate({ repositoryRoot: root, candidateFiles: ["README.md"], candidatePatch });
  t.after(() => candidate.cleanup());
  const snapshot = preserveCallerIndexBeforeRecovery({ repositoryRoot: root, candidate: { baseSha, candidateFiles: ["other.txt"], callerIndexEnv: process.env } });
  for (const [paths, expected] of [[[], /RECONCILIATION_INVALID/], [["other.txt"], /RECONCILIATION_SCOPE/], [["README.md"], /RECONCILIATION_SNAPSHOT/]]) {
    assert.throws(() => commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false,
      callerIndexReconciliation: { snapshotDirectory: snapshot.snapshotDirectory, paths } }), expected);
  }
  assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), baseSha);
  assert.equal(execFileSync("git", ["show", ":other.txt"], { cwd: root, encoding: "utf8" }), "foreign staged change\n");
});

test("shared index snapshots preserve a staged deletion without reading a missing file", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  execFileSync("git", ["rm", "--", "README.md"], { cwd: root, stdio: "pipe" });
  const snapshot = preserveCallerIndexBeforeRecovery({ repositoryRoot: root, candidate: { baseSha, candidateFiles: ["README.md"], callerIndexEnv: process.env } });
  const proof = verifyCallerIndexRecoverySnapshot(snapshot.snapshotDirectory);
  assert.deepEqual(proof.manifest.worktreeSnapshots, [{ path: "README.md", state: "absent" }]);
  assert.equal(fs.existsSync(path.join(root, "README.md")), false);
});

test("shared index snapshots record symlink targets without following them", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const readme = path.join(root, "README.md");
  fs.writeFileSync(readme, "staged change\n");
  execFileSync("git", ["add", "--", "README.md"], { cwd: root });
  fs.unlinkSync(readme);
  try { fs.symlinkSync("missing-target", readme, "file"); }
  catch (error) {
    if (["EPERM", "EACCES", "ENOTSUP"].includes(error.code)) { t.skip("symlink creation unavailable"); return; }
    throw error;
  }
  const snapshot = preserveCallerIndexBeforeRecovery({ repositoryRoot: root, candidate: { baseSha, candidateFiles: ["README.md"], callerIndexEnv: process.env } });
  const proof = verifyCallerIndexRecoverySnapshot(snapshot.snapshotDirectory);
  const entry = proof.manifest.worktreeSnapshots[0];
  assert.equal(entry.state, "symlink");
  assert.equal(fs.readFileSync(path.join(snapshot.snapshotDirectory, ...entry.snapshot.split("/")), "utf8"), "missing-target");
});

function exactCandidatePatch(repositoryRoot, candidateFiles) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-explicit-patch-"));
  const indexPath = path.join(directory, "index");
  const env = { ...process.env, GIT_INDEX_FILE: indexPath };
  try {
    execFileSync("git", ["read-tree", "HEAD"], { cwd: repositoryRoot, env });
    try { execFileSync("git", ["add", "--", ...candidateFiles], { cwd: repositoryRoot, env }); }
    catch { return ""; }
    return execFileSync("git", ["diff", "--binary", "--full-index", "--cached", "HEAD", "--", ...candidateFiles], { cwd: repositoryRoot, env, encoding: "utf8" });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function captureCandidate(options) {
  const candidateFiles = options.candidateFiles ?? [];
  return captureWorktreeCandidate({ ...options, candidatePatch: options.candidatePatch ?? exactCandidatePatch(options.repositoryRoot, candidateFiles) });
}

function fakeGit({
  pushResults = [{ status: 0, stdout: "", stderr: "" }],
  local = "candidate",
  remote = "base",
  parents = { candidate: "base" },
  onFetch,
  onHeadRead,
  onPush,
  changedFiles = ["AGENTS.md"],
  commitFiles = {},
  pushDestinations = ["https://github.com/maxd4/CleanMyMap.git"],
} = {}) {
  const calls = [];
  const state = { local, branch: local, remote };
  const graph = new Map(Object.entries(parents));
  let headReads = 0;
  let pushIndex = 0;
  let pushDestinationReads = 0;

  const isAncestor = (ancestor, descendant) => {
    const visited = new Set();
    let current = descendant;
    while (current && !visited.has(current)) {
      if (current === ancestor) return true;
      visited.add(current);
      current = graph.get(current);
    }
    return false;
  };

  const runGitCommand = (args) => {
    calls.push(args);
    if (args[0] === "branch") return { status: 0, stdout: "main\n", stderr: "" };
    if (args[0] === "remote" && args[1] === "get-url" && args[2] === "--push" && args[3] === "--all" && args[4] === "origin") {
      pushDestinationReads += 1;
      const destinations = typeof pushDestinations === "function" ? pushDestinations(pushDestinationReads) : pushDestinations;
      return { status: 0, stdout: `${destinations.join("\n")}\n`, stderr: "" };
    }
    if (args[0] === "rev-parse" && args[1] === "--verify") return { status: 1, stdout: "", stderr: "" };
    if (args[0] === "fetch") {
      onFetch?.({ fetchCount: calls.filter((entry) => entry[0] === "fetch").length, state });
      return { status: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "rev-parse" && args[1] === "HEAD") {
      headReads += 1;
      onHeadRead?.({ headReads, state });
      return { status: 0, stdout: `${state.local}\n`, stderr: "" };
    }
    if (args[0] === "rev-parse" && args[1] === "refs/heads/main") {
      return { status: 0, stdout: `${state.branch}\n`, stderr: "" };
    }
    if (args[0] === "rev-parse" && args[1] === "origin/main") {
      return { status: 0, stdout: `${state.remote}\n`, stderr: "" };
    }
    if (args[0] === "merge-base" && args[1] === "--is-ancestor") {
      return { status: isAncestor(args[2], args[3]) ? 0 : 1, stdout: "", stderr: "" };
    }
    if (args[0] === "rev-list" && args[1] === "--reverse") {
      const [base, tip] = args[2].split("..");
      const commits = [];
      let current = tip;
      while (current && current !== base) {
        commits.unshift(current);
        current = graph.get(current);
      }
      return { status: current === base ? 0 : 1, stdout: `${commits.join("\n")}\n`, stderr: "" };
    }
    if (args[0] === "rev-list" && args[1] === "--parents") {
      const sha = args.at(-1);
      const parent = graph.get(sha);
      return { status: 0, stdout: `${sha}${parent ? ` ${parent}` : ""}\n`, stderr: "" };
    }
    if (args[0] === "show" && args[1] === "-s") {
      const sha = args.at(-1);
      const parent = graph.get(sha) ?? "";
      return { status: 0, stdout: [sha, parent, `tree-${sha}`, "Git Writer", "writer@example.invalid", "Committer", "committer@example.invalid", "2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z"].join("\0"), stderr: "" };
    }
    if (args[0] === "show" && args[1] === "--remerge-diff") return { status: 0, stdout: "", stderr: "" };
    if (args[0] === "diff-tree") {
      const sha = args.at(-2);
      const paths = commitFiles[sha] ?? changedFiles;
      return { status: 0, stdout: `${paths.join("\0")}\0`, stderr: "" };
    }
    if (args[0] === "merge" && args[1] === "--ff-only") {
      state.local = state.remote;
      state.branch = state.remote;
      return { status: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "read-tree" && args[1] === "-m" && args[2] === "-u") return { status: 0, stdout: "", stderr: "" };
    if (args[0] === "update-ref" && args[1] === "refs/heads/main") {
      if (state.branch !== args[3]) return { status: 1, stdout: "", stderr: "reference changed" };
      state.local = args[2];
      state.branch = args[2];
      return { status: 0, stdout: "", stderr: "" };
    }
    if (args[0] === "merge-tree" && args[1] === "--write-tree") return { status: 1, stdout: "CONFLICT (content): README.md", stderr: "" };
    if (args[0] === "push") {
      const result = pushResults[pushIndex] ?? pushResults.at(-1);
      pushIndex += 1;
      if (result.status === 0) state.remote = args[2].split(":", 1)[0];
      onPush?.({ pushIndex, state });
      return result;
    }
    throw new Error(`Unexpected fake git call: ${args.join(" ")}`);
  };

  return { calls, state, runGitCommand };
}

function publishMain(options = {}) {
  // State-machine fixtures stub attestation inventory; tests of the real
  // publication boundary use publishMainImpl without this override.
  return publishMainImpl({ verifyAttributions: () => [], verifyAuthorization: async () => ({ login: "publisher" }), reserveAttempt: () => {}, ...options });
}

function pushCalls(fake) {
  return fake.calls.filter((args) => args[0] === "push");
}

test("keeps the first attributed candidate when a later local writer advances before publication", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", foreign: "candidate" },
    onFetch: ({ fetchCount, state }) => {
      if (fetchCount === 2) { state.local = "foreign"; state.branch = "foreign"; }
    },
  });
  const result = await publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} });
  assert.equal(result, "candidate");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "foreign:refs/heads/main"]]);
});

test("rejects an unattested remote descendant after a successful push before checkout reconciliation", async () => {
  const fake = fakeGit({ parents: { candidate: "base", foreign: "candidate" }, onPush: ({ state }) => { state.remote = "foreign"; } });
  const verified = [];
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAttributions: ({ remoteSha, candidateSha }) => {
      verified.push([remoteSha, candidateSha]);
      if (remoteSha === "candidate" && candidateSha === "foreign") throw new Error("FOREIGN_UNATTESTED");
    },
    acquireFinalizationLock: () => ({ token: "test", nested: true, release() {} }),
  }), /FOREIGN_UNATTESTED/);
  assert.ok(verified.some(([base, tip]) => base === "candidate" && tip === "foreign"));
  assert.equal(fake.state.local, "candidate");
  assert.equal(fake.calls.some((args) => args[0] === "update-ref"), false);
});

test("DEPLOY refuses a substituted local descendant even with an unchanged remote base", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", foreign: "candidate" },
    onFetch: ({ fetchCount, state }) => {
      if (fetchCount === 2) { state.local = "foreign"; state.branch = "foreign"; }
    },
  });
  await assert.rejects(publishMain({ runGitCommand: fake.runGitCommand, expectedRemoteSha: "base", expectedCandidateSha: "candidate", sleep: async () => {} }), /DEPLOY.*CANDIDATE|validated DEPLOY candidate/i);
  assert.equal(pushCalls(fake).length, 0);
});

test("publication retry exhaustion survives a new publisher invocation", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-publish-budget-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fake = fakeGit({ pushResults: [{ status: 1, stdout: "", stderr: "rejected non-fast-forward" }] });
  const options = { repositoryRoot: root, runGitCommand: fake.runGitCommand, maxAttempts: 2, sleep: async () => {}, reserveAttempt: reservePublicationAttempt };
  await assert.rejects(publishMain(options), /failed|exhausted|budget/i);
  assert.equal(pushCalls(fake).length, 2);
  await assert.rejects(publishMain(options), /budget|exhausted/i);
  assert.equal(pushCalls(fake).length, 2, "restarting the command must not reset the budget");
});

test("publication retry exhaustion survives foreign remote base advances across invocations", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-publish-foreign-budget-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = fakeGit({ remote: "base-1", parents: { candidate: "base-1" }, pushResults: [{ status: 1, stdout: "", stderr: "rejected non-fast-forward" }] });
  const options = { repositoryRoot: root, attributedCandidateSha: "candidate", runGitCommand: first.runGitCommand, maxAttempts: 2, sleep: async () => {}, reserveAttempt: reservePublicationAttempt };
  await assert.rejects(publishMain(options), /failed|exhausted|budget/i);
  assert.equal(pushCalls(first).length, 2);

  const second = fakeGit({ remote: "base-2", parents: { candidate: "base-2" } });
  await assert.rejects(publishMain({ ...options, runGitCommand: second.runGitCommand }), /PUBLISH_ATTEMPT_BUDGET_EXHAUSTED/);
  assert.equal(pushCalls(second).length, 0, "a foreign remote base advance must not reset the lot push budget");
});

test("reconciliation retry exhaustion survives restarting before any push", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reconcile-budget-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fake = fakeGit({ pushResults: [{ status: 1, stderr: "permission denied" }], parents: { candidate: "base", foreign: "candidate" }, onFetch: ({ fetchCount, state }) => {
    if (fetchCount === 2) { state.local = "foreign"; state.branch = "foreign"; }
  } });
  const options = { repositoryRoot: root, runGitCommand: fake.runGitCommand, maxAttempts: 2, reserveAttempt: reservePublicationAttempt };
  await assert.rejects(publishMain(options), /permission denied/);
  assert.equal(pushCalls(fake).length, 1);
  const restarted = fakeGit({ local: "foreign", parents: { candidate: "base", foreign: "candidate", next: "foreign" }, onFetch: ({ fetchCount, state }) => {
    if (fetchCount === 2) { state.local = "next"; state.branch = "next"; }
  } });
  await assert.rejects(publishMain({ ...options, runGitCommand: restarted.runGitCommand }), /PUBLISH_ATTEMPT_BUDGET_EXHAUSTED/);
  assert.equal(pushCalls(restarted).length, 0);
});

test("refuses an unverified local advance and a divergent local replacement", async () => {
  for (const [foreign, parent] of [["foreign", "candidate"], ["foreign", "other"]]) {
    const fake = fakeGit({ parents: { candidate: "base", [foreign]: parent }, onFetch: ({ fetchCount, state }) => {
      if (fetchCount === 2) { state.local = foreign; state.branch = foreign; }
    } });
    await assert.rejects(publishMain({ runGitCommand: fake.runGitCommand, verifyAttributions: ({ remoteSha, candidateSha }) => {
      if (remoteSha === "candidate" && candidateSha === foreign) throw new Error("LOCAL_UNATTESTED");
    } }), /LOCAL_UNATTESTED|PUBLISH_LOCAL_CANDIDATE_DIVERGED/);
    assert.equal(pushCalls(fake).length, 0);
  }
});

test("explicit attributed identity survives an already published foreign descendant", async () => {
  const fake = fakeGit({ local: "foreign", remote: "foreign", parents: { candidate: "base", foreign: "candidate" } });
  const result = await publishMain({ runGitCommand: fake.runGitCommand, attributedCandidateSha: "candidate" });
  assert.equal(result, "candidate");
  assert.equal(pushCalls(fake).length, 0);
});

test("keeps the task identity when a foreign technical candidate is published during finalization", async () => {
  const fake = fakeGit({ parents: { candidate: "base", foreign: "candidate" }, onFetch: ({ fetchCount, state }) => {
    if (fetchCount === 2) { state.local = "foreign"; state.branch = "foreign"; }
    if (fetchCount === 4) state.remote = "foreign";
  } });
  assert.equal(await publishMain({ runGitCommand: fake.runGitCommand }), "candidate");
  assert.equal(pushCalls(fake).length, 0);
});

test("DEPLOY refuses a validated prefix substitution", async () => {
  const fake = fakeGit({ parents: { candidate: "prior", prior: "base" } });
  await assert.rejects(publishMain({ runGitCommand: fake.runGitCommand, expectedRemoteSha: "base", expectedCandidateSha: "candidate",
    coverageGate: () => ({ publishCandidateSha: "prior" }) }), /DEPLOY_CANDIDATE_CHANGED/);
  assert.equal(pushCalls(fake).length, 0);
});

test("publishes exactly the immutable candidate SHA with an explicit refspec", async () => {
  const fake = fakeGit({
    local: "candidate",
    remote: "base",
    parents: { candidate: "base" },
  });

  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    backoffMs: 1,
    acquireFinalizationLock: () => ({ token: "immutable-candidate-test", nested: false, release() {} }),
  });

  assert.equal(published, "candidate");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
  assert.equal(fake.state.local, "candidate");
  assert.equal(fake.state.remote, "candidate");
  assert.equal(fake.calls.some((args) => ["reset", "stash", "clean"].includes(args[0])), false);
});

test("keeps state-machine fixtures independent from attribution while preserving validation failures", async () => {
  const noAllowlist = fakeGit();
  const published = await publishMain({ runGitCommand: noAllowlist.runGitCommand, sleep: async () => {} });
  assert.equal(published, "candidate");
  assert.equal(pushCalls(noAllowlist).length, 1);
  const foreign = fakeGit({ commitFiles: { candidate: ["AGENTS.md", "foreign.txt"] } });
  const publishedForeign = await publishMain({ runGitCommand: foreign.runGitCommand, sleep: async () => {} });
  assert.equal(publishedForeign, "candidate");
  assert.equal(pushCalls(foreign).length, 1);
  const invalid = fakeGit();
  await assert.rejects(publishMain({ runGitCommand: invalid.runGitCommand, coverageGate: () => { throw new Error("SECURITY_VALIDATION_FAILED: fixture"); }, sleep: async () => {} }), /SECURITY_VALIDATION_FAILED/);
  assert.equal(pushCalls(invalid).length, 0);
});

test("refuses the real publication path when a candidate commit has no attestation", async () => {
  const root = fixtureRepository();
  const remote = `${root}-origin.git`;
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", remote]);
    execFileSync("git", ["remote", "add", "origin", remote], { cwd: root });
    execFileSync("git", ["push", "--quiet", "-u", "origin", "main"], { cwd: root });
    const emptyHooks = path.join(root, "empty-hooks");
    fs.mkdirSync(emptyHooks);
    execFileSync("git", ["config", "core.hooksPath", emptyHooks], { cwd: root });
    const publishedBase = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    fs.writeFileSync(path.join(root, "apps", "web", "src", "unattested.ts"), "export const value = true;\n");
    execFileSync("git", ["add", "--", "apps/web/src/unattested.ts"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "unattested candidate"], { cwd: root });
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const parentSha = execFileSync("git", ["rev-parse", `${candidateSha}^`], { cwd: root, encoding: "utf8" }).trim();
    const treeSha = execFileSync("git", ["rev-parse", `${candidateSha}^{tree}`], { cwd: root, encoding: "utf8" }).trim();
    assert.throws(() => prepareCommitAttributionIntent({
      repositoryRoot: root,
      parentSha,
      treeSha,
      files: ["apps/web/src/unattested.ts"],
      scope: "retroactive fixture",
    }), /PUBLISH_ATTRIBUTION_INTENT_LATE/);

    await assert.rejects(
      publishMainImpl({
        repositoryRoot: root,
        runGitCommand: (args) => {
          const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
          return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
        },
        verifyAuthorization: async () => ({ login: "publisher" }),
        acquireFinalizationLock: () => ({ token: "unattested-candidate", nested: false, release() {} }),
      }),
      /PUBLISH_ATTRIBUTION_MISSING:.*Local chain origin\/main\.\.main .*no fully attested prefix.*Do not fabricate a retroactive attestation.*recover:unpublished-chain.*--dry-run/s,
    );

    assert.equal(execFileSync("git", ["--git-dir", remote, "rev-parse", "refs/heads/main"], { encoding: "utf8" }).trim(), publishedBase);
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidateSha);
  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remote, { recursive: true });
  }
});

test("real publisher pushes two attested commits and preserves the unattested descendant", async (t) => {
  const root = fixtureRepository();
  const remote = `${root}-origin.git`;
  t.after(() => {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remote, { recursive: true });
  });
  execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", remote]);
  execFileSync("git", ["remote", "add", "origin", remote], { cwd: root });
  execFileSync("git", ["push", "--quiet", "-u", "origin", "main"], { cwd: root });
  const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

  fs.writeFileSync(path.join(root, "apps", "web", "src", "attested-one.ts"), "export const value = 'first';\n");
  const firstCandidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/attested-one.ts"] });
  const { commitSha: firstAttested } = commitCandidate({ repositoryRoot: root, candidate: firstCandidate, commitMessage: "first attested lot", runPreCommit: false });
  firstCandidate.cleanup();
  fs.writeFileSync(path.join(root, "apps", "web", "src", "attested-two.ts"), "export const value = 'second';\n");
  const secondCandidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/attested-two.ts"] });
  const { commitSha: attestedPrefix } = commitCandidate({ repositoryRoot: root, candidate: secondCandidate, commitMessage: "second attested lot", runPreCommit: false });
  secondCandidate.cleanup();

  fs.writeFileSync(path.join(root, "unattested.md"), "created without a pre-commit intent\n");
  execFileSync("git", ["add", "--", "unattested.md"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "unattested descendant"], { cwd: root });
  const unattestedTip = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const runGitCommand = (args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
    return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };

  const published = await publishMainImpl({
    repositoryRoot: root,
    runGitCommand,
    verifyAuthorization: async () => ({ login: "publisher" }),
    acquireFinalizationLock: () => ({ token: "real-prefix-attribution-test", nested: false, release() {} }),
    sleep: async () => {},
    log: () => {},
  });

  const remoteTip = execFileSync("git", ["--git-dir", remote, "rev-parse", "refs/heads/main"], { encoding: "utf8" }).trim();
  assert.equal(published, attestedPrefix);
  assert.equal(remoteTip, attestedPrefix);
  assert.doesNotThrow(() => execFileSync("git", ["merge-base", "--is-ancestor", firstAttested, remoteTip], { cwd: root, stdio: "ignore" }));
  assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), unattestedTip);
  assert.doesNotThrow(() => execFileSync("git", ["merge-base", "--is-ancestor", baseSha, remoteTip], { cwd: root, stdio: "ignore" }));
  assert.notEqual(remoteTip, unattestedTip);
});

test("secondary provenance projection failures do not undo a successful push", async () => {
  const fake = fakeGit();
  const result = await publishMain({
    repositoryRoot: path.join(os.tmpdir(), "missing-cleanmymap-attribution-repository"),
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: async () => ({ login: "publisher" }),
    sleep: async () => {},
    log: () => {},
  });
  assert.equal(result, "candidate");
  assert.equal(pushCalls(fake).length, 1);
});

test("authenticates the effective push URL instead of the fetch URL", async () => {
  const fake = fakeGit({ pushDestinations: ["https://github.com/another-owner/another-repo.git"] });
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: verifyGitHubPushAuthorization,
    sleep: async () => {},
  }), /PUBLISH_AUTH_REMOTE_UNSUPPORTED/);
  assert.ok(fake.calls.some((args) => args.join(" ") === "remote get-url --push --all origin"));
  assert.equal(pushCalls(fake).length, 0);
});

test("blocks if the effective push destination changes during authorization", async () => {
  const fake = fakeGit({
    pushDestinations: (read) => [read === 1
      ? "https://github.com/maxd4/CleanMyMap.git"
      : "https://github.com/another-owner/another-repo.git"],
  });
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
  }), /PUBLISH_PUSH_DESTINATION_CHANGED/);
  assert.equal(pushCalls(fake).length, 0);
});

test("refuses multiple effective push destinations before authorization or push", async () => {
  const fake = fakeGit({
    pushDestinations: [
      "https://github.com/maxd4/CleanMyMap.git",
      "https://github.com/mirror/CleanMyMap.git",
    ],
  });
  let authorizationCalls = 0;
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: async () => { authorizationCalls += 1; },
  }), /PUBLISH_PUSH_DESTINATION_AMBIGUOUS/);
  assert.equal(authorizationCalls, 0);
  assert.equal(pushCalls(fake).length, 0);
});

test("publishes validated commits from multiple writers using Git object paths", async () => {
  const fake = fakeGit({ parents: { first: "base", second: "first", candidate: "second" }, changedFiles: [], commitFiles: { first: ["AGENTS.md"], second: ["CHATGPT.md"], candidate: ["scripts/AGENTS.md"] } });
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
  });

  assert.equal(published, "candidate");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
  assert.equal(fake.calls.filter((args) => args[0] === "diff-tree").length, 0);
});

test("inspects every real commit so a foreign add-then-delete cannot disappear from the net diff", async () => {
  const root = fixtureRepository();
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-origin-"));
  const origin = path.join(bare, "origin.git");
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", origin]);
    git(["remote", "add", "origin", origin]);
    git(["push", "--quiet", "-u", "origin", "main"]);
    const remoteSha = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(root, "lot-a.md"), "lot a\n");
    git(["add", "--", "lot-a.md"]);
    git(["commit", "--quiet", "-m", "lot A"]);
    const lotASha = git(["rev-parse", "HEAD"]);
    assert.equal(git(["diff-tree", "--no-commit-id", "--name-only", "-r", lotASha]), "lot-a.md");
    fs.writeFileSync(path.join(root, "foreign.txt"), "temporary foreign change\n");
    git(["add", "--", "foreign.txt"]);
    git(["commit", "--quiet", "-m", "foreign add"]);
    const foreignSha = git(["rev-parse", "HEAD"]);
    assert.equal(git(["diff-tree", "--no-commit-id", "--name-only", "-r", foreignSha]), "foreign.txt");
    fs.rmSync(path.join(root, "foreign.txt"));
    fs.writeFileSync(path.join(root, "lot-b.md"), "lot b\n");
    git(["add", "--", "lot-b.md"]);
    git(["add", "-u", "--", "foreign.txt"]);
    git(["commit", "--quiet", "-m", "lot B and foreign revert"]);
    const lotBSha = git(["rev-parse", "HEAD"]);
    assert.equal(git(["diff", "--name-only", `${remoteSha}..${lotBSha}`]).includes("foreign.txt"), false);

    const runGitCommand = (args) => {
      const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
      return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    };
    const published = await publishMain({
      runGitCommand,
      verifyAuthorization: async () => ({ login: "publisher" }),
      sleep: async () => {},
    });
    assert.equal(published, lotBSha);
    assert.equal(git(["rev-parse", "origin/main"]), lotBSha);
  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(bare, { recursive: true });
  }
});

test("records already converged refs without issuing an empty push", async () => {
  const fake = fakeGit({ local: "base", remote: "base", parents: { base: "root" } });
  let authorizationCalls = 0;
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    expectedRemoteSha: "outdated-reference",
    verifyAuthorization: async () => { authorizationCalls += 1; },
  });

  assert.equal(published, "base");
  assert.equal(pushCalls(fake).length, 0);
  assert.equal(fake.calls.filter((args) => args[0] === "fetch").length, 1);
  assert.equal(authorizationCalls, 0);
});

test("ignores an attribution whose commit is already behind the fetched remote", async () => {
  const fake = fakeGit({ local: "candidate", remote: "published", parents: { candidate: "published" } });
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: async () => ({ login: "publisher" }),
    sleep: async () => {},
  });
  assert.equal(published, "candidate");
  assert.equal(pushCalls(fake).length, 1);
});

test("publishes when supplementary coverage is blocked and preserves actual failures", async () => {
  const fake = fakeGit({
    local: "candidate",
    remote: "base",
    parents: { candidate: "base" },
  });
  let gateCalls = 0;
  const messages = [];

  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    log: (message) => messages.push(message),
    verifyAuthorization: async () => ({ login: "publisher" }),
    coverageGate: ({ candidateSha, baseRef }) => {
      gateCalls += 1;
      assert.equal(candidateSha, "candidate");
      assert.equal(baseRef, "base");
      throw new Error("Coverage proof is missing for enforced web scope.");
    },
  });
  assert.equal(published, "candidate");
  assert.equal(gateCalls, 1);
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
  assert.ok(messages.some((message) => message.includes("PUBLISH_VALIDATION_BLOCKED")));

  const failed = fakeGit({ local: "candidate", remote: "base", parents: { candidate: "base" } });
  await assert.rejects(
    publishMain({
      runGitCommand: failed.runGitCommand,
      sleep: async () => {},
      verifyAuthorization: async () => ({ login: "publisher" }),
      coverageGate: () => { throw new Error("FAIL: changed behavior assertion failed"); },
    }),
    /FAIL: changed behavior assertion failed/,
  );
  assert.equal(pushCalls(failed).length, 0);
});

test("publisher runs final-candidate coverage with the exact base and candidate", () => {
  const calls = [];
  const result = runCandidateCoverageGate({
    candidateSha: "final-candidate-sha",
    baseRef: "origin-base-sha",
    repositoryRoot: "C:/repo",
    runCommand: (_command, args, options) => {
      calls.push({ args, options });
      if (args[0].endsWith("coverage-publication.mjs") && args.includes("--print-web-runtime-files")) {
        return { status: 0, stdout: '["apps/web/src/lib/example.ts"]', stderr: "" };
      }
      return { status: 0, stdout: "", stderr: "" };
    },
  });
  assert.deepEqual(result, {
    candidateSha: "final-candidate-sha",
    baseRef: "origin-base-sha",
    files: ["apps/web/src/lib/example.ts"],
  });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ args }) => args.some((arg) => arg === "--candidate-ref=final-candidate-sha" || arg === "--ref=final-candidate-sha")));
  assert.ok(calls.every(({ args }) => args.some((arg) => arg === "--base-ref=origin-base-sha")));
  assert.ok(calls[1].args.join(" ").includes("run-targeted-web-coverage.mjs"));
  assert.equal(calls[0].options.env.CMM_COVERAGE_BASE_SHA, "origin-base-sha");
});

test("publisher refuses a failed final candidate coverage run", () => {
  let calls = 0;
  assert.throws(() => runCandidateCoverageGate({
    candidateSha: "undercovered-final",
    baseRef: "base",
    runCommand: (_command, args) => {
      calls += 1;
      return args.includes("--print-web-runtime-files")
        ? { status: 0, stdout: '["apps/web/src/secret.ts"]', stderr: "" }
        : { status: 1, stdout: "COVERAGE_PUBLICATION_GATE_BLOCKED", stderr: "" };
    },
  }), /Final candidate behavioral and V8 validation failed/);
  assert.equal(calls, 2);
});

test("publisher does not scan historical prefixes after infrastructure failures", () => {
  let calls = 0;
  assert.throws(() => runCandidateCoverageGate({
    candidateSha: "infra-failure-candidate",
    baseRef: "base",
    runCommand: (_command, args) => {
      calls += 1;
      return args.includes("--print-web-runtime-files")
        ? { status: 0, stdout: '["apps/web/src/example.ts"]', stderr: "" }
        : { status: 1, stdout: "HOST_ENVIRONMENT: network unavailable", stderr: "" };
    },
  }), /HOST_ENVIRONMENT: network unavailable/);
  assert.equal(calls, 2, "scope and candidate checks run, historical prefixes are skipped");
});

test("publishes independent same-file hunks and leaves the failing descendant local", async () => {
  const fake = fakeGit({
    local: "tip",
    parents: { first: "base", good: "first", blocked: "good", tip: "blocked" },
    commitFiles: { first: ["apps/web/src/page.tsx"], good: ["apps/web/src/page.tsx"], blocked: ["apps/web/src/page.tsx"], tip: ["scripts/AGENTS.md"] },
  });
  const validated = [];
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    coverageGate: ({ candidateSha }) => {
      validated.push(candidateSha);
      if (candidateSha === "tip") return { publishCandidateSha: "good" };
      throw new Error("must not revalidate a selected prefix");
    },
    verifyAuthorization: async ({ candidateSha }) => ({ login: "publisher", candidateSha }),
    sleep: async () => {},
  });

  assert.equal(published, "good");
  assert.deepEqual(validated, ["tip"]);
  assert.deepEqual(pushCalls(fake), [["push", "origin", "good:refs/heads/main"]]);
  assert.equal(fake.state.local, "tip");
  assert.equal(fake.state.branch, "tip");
  assert.equal(fake.state.remote, "good");
});

test("candidate gate stops at the first failing prefix and keeps later commits out", () => {
  const root = fixtureRepository();
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const base = git(["rev-parse", "HEAD"]);
  const commit = (file, contents, message) => {
    const absolute = path.join(root, ...file.split("/"));
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, contents);
    execFileSync("git", ["add", "--", file], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", message], { cwd: root });
    return git(["rev-parse", "HEAD"]);
  };
  const valid = commit("docs.md", "valid\n", "valid lot");
  const secondValid = commit("docs-2.md", "another valid lot\n", "second valid lot");
  const blocked = commit("apps/web/src/page.tsx", "export const value = 'blocked';\n", "blocked lot");
  const tip = commit("tail.md", "later\n", "later lot");
  const checked = [];
  const runCommand = (_executable, args) => {
    const refArgument = args.find((argument) => argument.startsWith("--candidate-ref=") || argument.startsWith("--ref="));
    const ref = refArgument.slice(refArgument.indexOf("=") + 1);
    checked.push(ref);
    const isScope = args.includes("--print-web-runtime-files");
    if (isScope) return { status: 0, stdout: JSON.stringify(ref === valid ? [] : ["apps/web/src/page.tsx"]), stderr: "" };
    const isBehavioral = args.includes("scripts/ci/run-dynamic-candidate-check.mjs");
    return { status: isBehavioral && (ref === blocked || ref === tip) ? 1 : 0, stdout: "", stderr: "" };
  };

  const result = runCandidateCoverageGate({ candidateSha: tip, baseRef: base, repositoryRoot: root, runCommand });
  assert.equal(result.publishCandidateSha, secondValid);
  assert.equal(result.blockedCandidateSha, tip);
  assert.equal(result.blockedAtSha, blocked);
  assert.ok(checked.includes(secondValid));
  assert.ok(checked.includes(blocked));
  assert.equal(checked.includes(valid), false, "the newest passing prefix makes validation of its ancestors unnecessary");
  assert.equal(checked.filter((sha) => sha === tip).length, 2);
  assert.equal(git(["rev-parse", "HEAD"]), tip);
  fs.rmSync(root, { recursive: true, force: true });
});

test("accepts only the configured main update bypass and still verifies convergence", async () => {
  let authorizationCalls = 0;
  const fake = fakeGit({
    pushResults: [{ status: 0, stdout: "remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref.", stderr: "" }],
    onPush: () => assert.equal(authorizationCalls, 1, "authorization must be verified before push"),
  });
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    verifyAuthorization: async ({ pushUrl, targetRef }) => {
      authorizationCalls += 1;
      assert.equal(pushUrl, "https://github.com/maxd4/CleanMyMap.git");
      assert.equal(targetRef, "refs/heads/main");
    },
  });
  assert.equal(published, "candidate");
  assert.equal(fake.state.remote, "candidate");
  assert.equal(authorizationCalls, 1);
});

test("authorization failure blocks before any effective push", async () => {
  const fake = fakeGit();
  await assert.rejects(publishMain({
    runGitCommand: fake.runGitCommand,
    verifyAuthorization: async () => { throw new Error("PUBLISH_AUTH_UPDATE_BYPASS_UNAUTHORIZED:25034548"); },
  }), /PUBLISH_AUTH_UPDATE_BYPASS_UNAUTHORIZED/);
  assert.equal(pushCalls(fake).length, 0);
});

test("rejects bypass acknowledgements for another rule, another ref, or additional violations", () => {
  assert.equal(validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref."), true);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot delete this branch."), /PUSH_BYPASS_UNEXPECTED_RULES/);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref.\nremote: - Required status check failed."), /PUSH_BYPASS_UNEXPECTED_RULES/);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/other:\nremote: - Cannot update this protected ref."), /PUSH_BYPASS_UNEXPECTED_REF/);
  assert.throws(() => validatePushBypassAcknowledgement("Bypassed rule violations for refs/heads/main"), /PUSH_BYPASS_MALFORMED/);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: no violation details"), /PUSH_BYPASS_UNEXPECTED_RULES/);
  assert.throws(() => validatePushBypassAcknowledgement("remote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref.\nremote: Bypassed rule violations for refs/heads/main:\nremote: - Cannot update this protected ref."), /PUSH_BYPASS_MALFORMED/);
});

test("blocks a new local commit created between candidate capture and push", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", local2: "candidate" },
    onHeadRead: ({ headReads, state }) => {
      if (headReads === 2) {
        state.local = "local2";
        state.branch = "local2";
      }
    },
  });

  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} }),
    /Local main changed immediately before push.*candidate candidate.*Reconcile/,
  );
  assert.equal(pushCalls(fake).length, 0);
});

test("recognizes publication without touching a new local commit created after push", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", local2: "candidate" },
    onPush: ({ state }) => {
      state.local = "local2";
      state.branch = "local2";
    },
  });

  assert.equal(await publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} }), "candidate");
  assert.equal(fake.state.local, "local2");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
});

test("reconciles a compatible remote fast-forward after the candidate push", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", remote2: "candidate" },
    onPush: ({ state }) => {
      state.remote = "remote2";
    },
  });

  const validated = [];
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    coverageGate: ({ candidateSha }) => { validated.push(candidateSha); },
    sleep: async () => {},
    backoffMs: 1,
    acquireFinalizationLock: () => ({ token: "post-push-fast-forward-test", nested: true, release() {} }),
  });

  assert.equal(published, "candidate", "the task result remains its attributed candidate after a foreign descendant is reconciled");
  assert.deepEqual(validated, ["candidate"], "a compatible foreign advancement does not rerun candidate validation");
  assert.equal(fake.state.local, "remote2");
  assert.equal(fake.state.remote, "remote2");
  assert.deepEqual(pushCalls(fake), [["push", "origin", "candidate:refs/heads/main"]]);
  assert.ok(fake.calls.some((args) => args[0] === "update-ref" && args[1] === "refs/heads/main"));
});

test("recognizes an already published task candidate beneath repeated compatible remote advances", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", remote2: "candidate", remote3: "remote2" },
    onFetch: ({ fetchCount, state }) => {
      if (fetchCount === 2) state.remote = "remote2";
      if (fetchCount === 3) state.remote = "remote3";
    },
  });
  const validated = [];
  const result = await publishMain({
    runGitCommand: fake.runGitCommand,
    coverageGate: ({ candidateSha }) => { validated.push(candidateSha); },
    sleep: async () => {},
    acquireFinalizationLock: () => ({ token: "pre-push-advance-test", nested: true, release() {} }),
  });
  assert.equal(result, "candidate");
  assert.equal(fake.state.local, "remote3");
  assert.equal(fake.state.remote, "remote3");
  assert.deepEqual(validated, ["candidate"]);
  assert.equal(pushCalls(fake).length, 0);
});

test("stops after the configured transient push attempts are exhausted", async () => {
  const fake = fakeGit({
    pushResults: [
      { status: 1, stdout: "", stderr: "rejected non-fast-forward" },
      { status: 1, stdout: "", stderr: "rejected non-fast-forward" },
    ],
  });
  let sleeps = 0;
  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, maxAttempts: 2, sleep: async () => { sleeps += 1; } }),
    /Publication retries exhausted|git push candidate candidate:refs\/heads\/main failed/,
  );
  assert.equal(pushCalls(fake).length, 2);
  assert.equal(sleeps, 1);
  assert.equal(fake.state.remote, "base");
});

test("keeps bounded retries for a transient concurrent push rejection", async () => {
  const fake = fakeGit({
    pushResults: [
      { status: 1, stdout: "", stderr: "rejected non-fast-forward" },
      { status: 0, stdout: "", stderr: "" },
    ],
  });

  let locked = false;
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => { assert.equal(locked, false, "retry backoff must not hold finalization lock"); },
    backoffMs: 1,
    acquireFinalizationLock: () => {
      locked = true;
      return { token: "retry-lock-token", release: () => { locked = false; } };
    },
  });

  assert.equal(published, "candidate");
  assert.deepEqual(pushCalls(fake), [
    ["push", "origin", "candidate:refs/heads/main"],
    ["push", "origin", "candidate:refs/heads/main"],
  ]);
  assert.equal(fake.calls.filter((args) => args[0] === "fetch").length, 5);
});

test("revalidates a compatible local advance while keeping the attributed candidate", async () => {
  const fake = fakeGit({
    parents: { candidate: "base", local2: "candidate" },
    onHeadRead: ({ headReads, state }) => {
      if (headReads === 3) {
        state.local = "local2";
        state.branch = "local2";
      }
    },
  });

  const validatedCandidates = [];
  const published = await publishMain({
    runGitCommand: fake.runGitCommand,
    sleep: async () => {},
    backoffMs: 1,
    coverageGate: ({ candidateSha }) => {
      validatedCandidates.push(candidateSha);
    },
    attributedCandidateSha: "candidate",
  });
  assert.equal(published, "candidate");
  assert.deepEqual(validatedCandidates, ["candidate", "local2"]);
  assert.deepEqual(pushCalls(fake), [["push", "origin", "local2:refs/heads/main"]]);
});

test("runs behavioral and authorization checks before acquiring the finalization lock", async () => {
  const fake = fakeGit();
  let locked = false;
  const callsUnderLock = [];
  const published = await publishMain({
    runGitCommand: (args) => {
      if (locked) callsUnderLock.push(args[0]);
      return fake.runGitCommand(args);
    },
    attributedCommits: [{ commitSha: "candidate", files: ["AGENTS.md"] }],
    coverageGate: () => assert.equal(locked, false, "long validation must not hold finalization lock"),
    verifyAuthorization: async () => {
      assert.equal(locked, false, "remote authorization checks must not hold finalization lock");
      return { login: "publisher" };
    },
    acquireFinalizationLock: () => {
      assert.equal(locked, false);
      locked = true;
      return { token: "test-finalization-token", release: () => { locked = false; } };
    },
  });

  assert.equal(published, "candidate");
  assert.equal(locked, false, "finalization lock is released after push verification");
  assert.ok(callsUnderLock.includes("fetch"));
  assert.ok(callsUnderLock.includes("push"));
});

test("reports content conflicts for divergent main without force-pushing", async () => {
  const fake = fakeGit({
    local: "candidate",
    remote: "diverged",
    parents: { candidate: "base", diverged: "base" },
  });

  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} }),
    /PUBLISH_CONTENT_CONFLICT/,
  );
  assert.equal(pushCalls(fake).length, 0);
  assert.equal(fake.calls.some((args) => args.includes("--force")), false);
});

test("fast-forward reconciliation updates checkout and index while preserving unrelated work", async () => {
  const fake = fakeGit({ local: "base", remote: "remote", parents: { remote: "base" } });
  let lockAcquisitions = 0;
  await publishMain({
    runGitCommand: fake.runGitCommand,
    attributedCommits: [{ commitSha: "remote", files: ["AGENTS.md"] }],
    acquireFinalizationLock: () => { lockAcquisitions += 1; return { token: "fast-forward-test", nested: false, release() {} }; },
  });
  assert.equal(lockAcquisitions, 1);
  assert.deepEqual(fake.state, { local: "remote", branch: "remote", remote: "remote" });
  assert.ok(fake.calls.some((args) => args[0] === "read-tree" && args[1] === "-m" && args[2] === "-u" && args[3] === "base" && args[4] === "remote"));
  assert.ok(fake.calls.some((args) => args[0] === "update-ref" && args[1] === "refs/heads/main"));
  assert.equal(fake.calls.some((args) => args[0] === "merge" && args[1] === "--ff-only"), false);
});

test("retries only an explicit transient index.lock failure during checkout reconciliation", async () => {
  const fake = fakeGit({ local: "base", remote: "remote", parents: { remote: "base" } });
  let indexLockFailures = 0;
  await publishMain({
    runGitCommand: (args) => {
      if (args[0] === "read-tree" && indexLockFailures++ === 0) {
        return { status: 128, stdout: "", stderr: "fatal: Unable to create '.git/index.lock': File exists" };
      }
      return fake.runGitCommand(args);
    },
    attributedCommits: [{ commitSha: "remote", files: ["AGENTS.md"] }],
    acquireFinalizationLock: () => ({ token: "index-lock-retry-test", nested: false, release() {} }),
  });
  assert.equal(indexLockFailures, 2);
  assert.deepEqual(fake.state, { local: "remote", branch: "remote", remote: "remote" });
});

test("does not retry a semantic checkout conflict as an index lock contention", async () => {
  const fake = fakeGit({ local: "base", remote: "remote", parents: { remote: "base" } });
  let readTreeCalls = 0;
  await assert.rejects(publishMain({
    runGitCommand: (args) => {
      if (args[0] === "read-tree") {
        readTreeCalls += 1;
        return { status: 1, stdout: "", stderr: "error: Your local changes would be overwritten by checkout." };
      }
      return fake.runGitCommand(args);
    },
    acquireFinalizationLock: () => ({ token: "semantic-conflict-test", nested: false, release() {} }),
  }), /PUBLISH_CHECKOUT_RECONCILIATION_FAILED/);
  assert.equal(readTreeCalls, 1);
  assert.deepEqual(fake.state, { local: "base", branch: "base", remote: "remote" });
});

test("recovers checkout and index when the main ref CAS loses to a compatible concurrent advance", async () => {
  const root = fixtureRepository();
  const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-cas-origin-"));
  const bare = path.join(remoteRoot, "origin.git");
  const remoteClone = path.join(remoteRoot, "writer");
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", bare]);
    execFileSync("git", ["remote", "add", "origin", bare], { cwd: root });
    execFileSync("git", ["push", "origin", "main"], { cwd: root });
    execFileSync("git", ["clone", "--quiet", bare, remoteClone]);
    execFileSync("git", ["config", "user.name", "Remote writer"], { cwd: remoteClone });
    execFileSync("git", ["config", "user.email", "remote@example.invalid"], { cwd: remoteClone });
    fs.writeFileSync(path.join(remoteClone, "remote.md"), "compatible remote change\n");
    execFileSync("git", ["add", "--", "remote.md"], { cwd: remoteClone });
    execFileSync("git", ["commit", "--quiet", "-m", "remote fast-forward"], { cwd: remoteClone });
    execFileSync("git", ["push", "origin", "main"], { cwd: remoteClone });

    let raced = false;
    let concurrentSha = "";
    const runGitCommand = (args) => {
      try {
        if (args[0] === "update-ref" && args[1] === "refs/heads/main" && !raced) {
          raced = true;
          execFileSync("git", ["fetch", "origin"], { cwd: root, stdio: "ignore" });
          const indexDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-cas-index-"));
          const indexPath = path.join(indexDirectory, "index");
          const gitEnv = { ...process.env, GIT_INDEX_FILE: indexPath };
          execFileSync("git", ["read-tree", args[2]], { cwd: root, env: gitEnv });
          const blobSha = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, input: "compatible concurrent local advance\n", encoding: "utf8" }).trim();
          execFileSync("git", ["update-index", "--add", "--cacheinfo", "100644", blobSha, "cas-race.md"], { cwd: root, env: gitEnv });
          const treeSha = execFileSync("git", ["write-tree"], { cwd: root, env: gitEnv, encoding: "utf8" }).trim();
          concurrentSha = execFileSync("git", ["commit-tree", treeSha, "-p", args[2], "-m", "concurrent compatible local advance"], { cwd: root, encoding: "utf8" }).trim();
          removePathWithRetry(indexDirectory, { recursive: true });
          execFileSync("git", ["update-ref", "refs/heads/main", concurrentSha, args[3]], { cwd: root });
        }
        return { status: 0, stdout: execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" };
      } catch (error) {
        return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" };
      }
    };

    await assert.rejects(publishMain({
      repositoryRoot: root,
      runGitCommand,
      acquireFinalizationLock: () => ({ token: "cas-recovery-test", nested: false, release() {} }),
    }), /Local main advanced during fast-forward; checkout and index were reconciled to/);

    assert.ok(raced, "the ref must advance after checkout materialization and before the expected-old-value update");
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), concurrentSha);
    assert.equal(execFileSync("git", ["rev-parse", "refs/heads/main"], { cwd: root, encoding: "utf8" }).trim(), concurrentSha);
    assert.equal(execFileSync("git", ["write-tree"], { cwd: root, encoding: "utf8" }).trim(), execFileSync("git", ["rev-parse", `${concurrentSha}^{tree}`], { cwd: root, encoding: "utf8" }).trim());
    assert.equal(fs.readFileSync(path.join(root, "remote.md"), "utf8").replaceAll("\r\n", "\n"), "compatible remote change\n");
    assert.equal(fs.readFileSync(path.join(root, "cas-race.md"), "utf8").replaceAll("\r\n", "\n"), "compatible concurrent local advance\n");
    assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim(), "");
  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remoteRoot, { recursive: true });
  }
});

test("fast-forward reconciliation refuses to mutate the shared checkout without its finalization lock", async () => {
  const fake = fakeGit({ local: "base", remote: "remote", parents: { remote: "base" } });
  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand }),
    /PUBLISH_FINALIZATION_LOCK_REQUIRED/,
  );
  assert.deepEqual(fake.state, { local: "base", branch: "base", remote: "remote" });
  assert.equal(fake.calls.some((args) => args[0] === "read-tree"), false);
});

test("fast-forward materializes remote-only files without disturbing dirty local state or the next commit", async () => {
  const root = fixtureRepository();
  const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-ff-origin-"));
  const bare = path.join(remoteRoot, "origin.git");
  const remoteClone = path.join(remoteRoot, "writer");
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", bare]);
    execFileSync("git", ["remote", "add", "origin", bare], { cwd: root });
    execFileSync("git", ["push", "origin", "main"], { cwd: root });
    const taskCandidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    execFileSync("git", ["clone", "--quiet", bare, remoteClone]);
    execFileSync("git", ["config", "user.name", "Remote writer"], { cwd: remoteClone });
    execFileSync("git", ["config", "user.email", "remote@example.invalid"], { cwd: remoteClone });
    fs.writeFileSync(path.join(remoteClone, "remote.md"), "remote fast-forward lot\n");
    execFileSync("git", ["add", "remote.md"], { cwd: remoteClone });
    execFileSync("git", ["commit", "--quiet", "-m", "remote fast-forward lot"], { cwd: remoteClone });
    execFileSync("git", ["push", "origin", "main"], { cwd: remoteClone });
    fs.writeFileSync(path.join(root, "staged.txt"), "staged foreign\n");
    execFileSync("git", ["add", "--", "staged.txt"], { cwd: root });
    fs.writeFileSync(path.join(root, "README.md"), "unstaged foreign\n");
    fs.writeFileSync(path.join(root, "untracked.txt"), "untracked foreign\n");
    const runGitCommand = (args) => {
      try { return { status: 0, stdout: execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
    };

    const reconciled = await publishMain({
      repositoryRoot: root,
      runGitCommand,
      acquireFinalizationLock: () => ({ token: "fast-forward-integration-test", nested: false, release() {} }),
    });
    const remoteSha = execFileSync("git", ["rev-parse", "origin/main"], { cwd: root, encoding: "utf8" }).trim();
    assert.equal(reconciled, taskCandidateSha, "publisher reports the session candidate, not an unrelated remote descendant");
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), remoteSha);
    assert.equal(fs.readFileSync(path.join(root, "remote.md"), "utf8").replaceAll("\r\n", "\n"), "remote fast-forward lot\n");
    const stagedPaths = execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: root, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    const unstagedPaths = execFileSync("git", ["diff", "--name-only"], { cwd: root, encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    assert.deepEqual(stagedPaths, ["staged.txt"]);
    assert.deepEqual(unstagedPaths, ["README.md"]);
    assert.equal(execFileSync("git", ["ls-files", "--error-unmatch", "remote.md"], { cwd: root, encoding: "utf8" }).trim(), "remote.md");
    assert.equal(fs.readFileSync(path.join(root, "untracked.txt"), "utf8"), "untracked foreign\n");

    fs.writeFileSync(path.join(root, "follow-up.md"), "next local lot\n");
    const followUpIndex = path.join(root, ".git", "follow-up-index");
    const followUpEnv = { ...process.env, GIT_INDEX_FILE: followUpIndex };
    execFileSync("git", ["read-tree", "HEAD"], { cwd: root, env: followUpEnv });
    execFileSync("git", ["add", "--", "follow-up.md"], { cwd: root, env: followUpEnv });
    execFileSync("git", ["commit", "--quiet", "-m", "follow up after fast-forward"], { cwd: root, env: followUpEnv });
    assert.equal(execFileSync("git", ["show", "HEAD:remote.md"], { cwd: root, encoding: "utf8" }).replaceAll("\r\n", "\n"), "remote fast-forward lot\n");
    assert.ok(execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: root, encoding: "utf8" }).includes("staged.txt"));
  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remoteRoot, { recursive: true });
  }
});

test("refuses a merge candidate when the mandatory attribution registry is unavailable", async () => {
  const root = fixtureRepository();
  const remoteRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-publish-origin-"));
  const bare = path.join(remoteRoot, "origin.git");
  const remoteClone = path.join(remoteRoot, "writer");
  try {
    execFileSync("git", ["init", "--bare", "--initial-branch=main", "--quiet", bare]);
    execFileSync("git", ["remote", "add", "origin", bare], { cwd: root });
    execFileSync("git", ["push", "origin", "main"], { cwd: root });
    execFileSync("git", ["clone", "--quiet", bare, remoteClone]);
    execFileSync("git", ["config", "user.name", "Remote writer"], { cwd: remoteClone });
    execFileSync("git", ["config", "user.email", "remote@example.invalid"], { cwd: remoteClone });
    fs.writeFileSync(path.join(remoteClone, "remote.md"), "remote lot\n");
    const candidateDirectory = path.join(remoteClone, "documentation", "specs", "pages-site-capture");
    fs.mkdirSync(path.join(candidateDirectory, "candidates"), { recursive: true });
    fs.writeFileSync(path.join(candidateDirectory, "README_CODEX.md"), "received candidate\n");
    fs.writeFileSync(path.join(candidateDirectory, "CANDIDATE.manifest.json"), "{}\n");
    fs.writeFileSync(path.join(candidateDirectory, "candidates", "pages-site-1-tooling.patch"), "+ \n");
    execFileSync("git", ["add", "--", "remote.md", "documentation/specs/pages-site-capture"], { cwd: remoteClone });
    execFileSync("git", ["commit", "--quiet", "-m", "remote lot"], { cwd: remoteClone });
    execFileSync("git", ["push", "origin", "main"], { cwd: remoteClone });
    fs.writeFileSync(path.join(root, "local.md"), "local lot\n");
    execFileSync("git", ["add", "local.md"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "local lot"], { cwd: root });
    const localSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const remoteSha = execFileSync("git", ["rev-parse", "origin/main"], { cwd: remoteClone, encoding: "utf8" }).trim();
    fs.writeFileSync(path.join(root, "staged.txt"), "staged foreign\n");
    execFileSync("git", ["add", "staged.txt"], { cwd: root });
    fs.writeFileSync(path.join(root, "README.md"), "unstaged foreign\n");
    fs.writeFileSync(path.join(root, "untracked.txt"), "untracked foreign\n");
    fs.writeFileSync(path.join(root, ".git", "cleanmymap-commit-attribution"), "registry unavailable\n");
    const publisherLogs = [];
    const runGitCommand = (args) => {
      try { return { status: 0, stdout: execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
      catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
    };

    await assert.rejects(publishMain({
      repositoryRoot: root,
      runGitCommand,
      mergeTreeDropPaths: ["documentation/specs/pages-site-capture"],
      coverageGate: () => {},
      verifyAuthorization: async () => ({ login: "fixture-publisher" }),
      acquireFinalizationLock: () => ({ token: "fixture-lock", release() {} }),
      log: (message) => publisherLogs.push(message),
    }), /ENOTDIR|PUBLISH_ATTRIBUTION/);
    assert.deepEqual(publisherLogs, [`SESSION_CANDIDATE_SHA: ${localSha}; ATTRIBUTED_COMMITS: ${localSha}`]);
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), localSha);
    assert.equal(execFileSync("git", ["rev-parse", "origin/main"], { cwd: root, encoding: "utf8" }).trim(), remoteSha);
    assert.equal(fs.readFileSync(path.join(root, "README.md"), "utf8"), "unstaged foreign\n");
    assert.equal(fs.readFileSync(path.join(root, "untracked.txt"), "utf8"), "untracked foreign\n");
    assert.ok(execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: root, encoding: "utf8" }).includes("staged.txt"));

  } finally {
    removePathWithRetry(root, { recursive: true });
    removePathWithRetry(remoteRoot, { recursive: true });
  }
});

test("does not retry a permission failure as a Git race", async () => {
  const fake = fakeGit({
    pushResults: [{ status: 1, stdout: "", stderr: "remote: permission denied" }],
  });

  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, sleep: async () => {} }),
    /permission denied/,
  );
  assert.equal(pushCalls(fake).length, 1);
});

test("captures staged, unstaged, and untracked attributed files in one exact tree", () => {
  const root = fixtureRepository();
  try {
    fs.writeFileSync(path.join(root, "staged.txt"), "staged\n");
    execFileSync("git", ["add", "--", "staged.txt"], { cwd: root });
    fs.writeFileSync(path.join(root, "README.md"), "unstaged\n");
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    const candidate = captureCandidate({
      repositoryRoot: root,
      candidateFiles: ["README.md", "staged.txt", "apps/web/src/page.tsx"],
    });
    const changed = execFileSync("git", ["diff", "--name-only", candidate.baseSha, candidate.candidateTreeSha], {
      cwd: root,
      encoding: "utf8",
    }).trim().split(/\r?\n/).filter(Boolean).sort((left, right) => left.localeCompare(right, "en"));
    assert.deepEqual(changed, ["README.md", "apps/web/src/page.tsx", "staged.txt"].sort((left, right) => left.localeCompare(right, "en")));
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("captures a binary rename and deletion as one exact attributed candidate", () => {
  const root = fixtureRepository();
  const source = "apps/web/src/old-logo.bin";
  const destination = "apps/web/src/new-logo.bin";
  try {
    const sourcePath = path.join(root, ...source.split("/"));
    fs.writeFileSync(sourcePath, Buffer.from([0, 255, 17, 128, 10]));
    execFileSync("git", ["add", "--", source], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "binary baseline"], { cwd: root });
    const baseSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    fs.renameSync(sourcePath, path.join(root, ...destination.split("/")));
    fs.rmSync(path.join(root, "README.md"));

    const candidate = captureCandidate({
      repositoryRoot: root,
      candidateFiles: ["README.md", source, destination],
    });
    try {
      const changes = execFileSync("git", ["diff", "--name-status", "--find-renames", baseSha, candidate.candidateTreeSha], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/);
      assert.ok(changes.some((line) => /^R100\s+apps\/web\/src\/old-logo\.bin\s+apps\/web\/src\/new-logo\.bin$/u.test(line)));
      assert.ok(changes.includes("D\tREADME.md"));
      assert.deepEqual(
        execFileSync("git", ["show", `${candidate.candidateTreeSha}:${destination}`], { cwd: root }),
        Buffer.from([0, 255, 17, 128, 10]),
      );
      assert.throws(() => execFileSync("git", ["cat-file", "-e", `${candidate.candidateTreeSha}:${source}`], { cwd: root, stdio: "ignore" }));
      const committed = commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });
      const queued = readPublicationQueue({ repositoryRoot: root }).find((item) => item.commitSha === committed.commitSha);
      assert.deepEqual(queued?.files, [destination, source, "README.md"]);
      assert.equal(execFileSync("git", ["rev-parse", `${committed.commitSha}^{tree}`], { cwd: root, encoding: "utf8" }).trim(), candidate.candidateTreeSha);
    } finally {
      candidate.cleanup();
    }
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("applies only the explicit attributed hunk while preserving a foreign hunk in the same file", () => {
  const root = fixtureRepository();
  const page = path.join(root, "apps", "web", "src", "page.tsx");
  try {
    fs.writeFileSync(page, "base one\nbase two\n");
    execFileSync("git", ["add", "--", "apps/web/src/page.tsx"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "page baseline"], { cwd: root });
    fs.writeFileSync(page, "candidate one\nforeign two\n");
    const candidatePatch = [
      "diff --git a/apps/web/src/page.tsx b/apps/web/src/page.tsx",
      "--- a/apps/web/src/page.tsx",
      "+++ b/apps/web/src/page.tsx",
      "@@ -1,2 +1,2 @@",
      "-base one",
      "+candidate one",
      " base two",
      "",
    ].join("\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"], candidatePatch });
    assert.equal(execFileSync("git", ["show", `${candidate.candidateTreeSha}:apps/web/src/page.tsx`], { cwd: root, encoding: "utf8" }), "candidate one\nbase two\n");
    commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });
    assert.equal(fs.readFileSync(page, "utf8"), "candidate one\nforeign two\n");
    assert.equal(execFileSync("git", ["show", "HEAD:apps/web/src/page.tsx"], { cwd: root, encoding: "utf8" }), "candidate one\nbase two\n");
    candidate.cleanup();
  } finally { removePathWithRetry(root, { recursive: true }); }
});

test("excludes staged, unstaged, and untracked foreign files while preserving them", () => {
  const root = fixtureRepository();
  try {
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    fs.writeFileSync(path.join(root, "README.md"), "foreign unstaged\n");
    fs.writeFileSync(path.join(root, "staged-foreign.txt"), "foreign staged\n");
    execFileSync("git", ["add", "--", "staged-foreign.txt"], { cwd: root });
    fs.writeFileSync(path.join(root, "untracked-foreign.txt"), "foreign untracked\n");
    const candidate = captureCandidate({
      repositoryRoot: root,
      candidateFiles: ["apps/web/src/page.tsx"],
    });
    const included = execFileSync("git", ["diff", "--name-only", candidate.baseSha, candidate.candidateTreeSha], {
      cwd: root,
      encoding: "utf8",
    }).trim().split(/\r?\n/).filter(Boolean);
    assert.deepEqual(included, ["apps/web/src/page.tsx"]);
    assert.equal(fs.readFileSync(path.join(root, "README.md"), "utf8"), "foreign unstaged\n");
    assert.equal(fs.readFileSync(path.join(root, "staged-foreign.txt"), "utf8"), "foreign staged\n");
    assert.equal(fs.readFileSync(path.join(root, "untracked-foreign.txt"), "utf8"), "foreign untracked\n");
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("captures two independent valid files while preserving an unrelated failing dirty file", () => {
  const root = fixtureRepository();
  try {
    const validA = "apps/web/src/valid-a.ts";
    const validB = "apps/web/src/valid-b.ts";
    const blocked = "apps/web/src/unresolved-issue.ts";
    for (const [file, contents] of [
      [validA, "export const validA = true;\n"],
      [validB, "export const validB = true;\n"],
      [blocked, "export const invalid = 'keep dirty';\n"],
    ]) {
      const absolute = path.join(root, ...file.split("/"));
      fs.writeFileSync(absolute, contents);
    }

    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: [validA, validB] });
    try {
      const included = execFileSync("git", ["diff", "--name-only", candidate.baseSha, candidate.candidateTreeSha], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/).sort();
      assert.deepEqual(included, [validA, validB].sort());
      assert.equal(fs.readFileSync(path.join(root, ...blocked.split("/")), "utf8"), "export const invalid = 'keep dirty';\n");
      assert.ok(execFileSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split(/\r?\n/).includes(blocked));
    } finally {
      candidate.cleanup();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("blocks generated candidate files without blocking unrelated dirty paths", () => {
  const root = fixtureRepository();
  try {
    fs.writeFileSync(path.join(root, "README.md"), "unrelated dirty\n");
    fs.mkdirSync(path.join(root, "artifacts"), { recursive: true });
    fs.writeFileSync(path.join(root, "artifacts", "report.json"), "{}\n");
    assert.throws(
      () => captureCandidate({ repositoryRoot: root, candidateFiles: ["artifacts/report.json"] }),
      /GENERATED_ARTIFACT/,
    );
    assert.equal(fs.readFileSync(path.join(root, "README.md"), "utf8"), "unrelated dirty\n");
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("commits exactly the validated tree and derives paths from the Git commit", () => {
  const root = fixtureRepository();
  try {
    const file = path.join(root, "apps", "web", "src", "page.tsx");
    fs.writeFileSync(file, "export default null;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    const result = commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });
    assert.equal(execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim(), candidate.candidateTreeSha);
    assert.equal(execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: root, encoding: "utf8" }).trim(), "");
    assert.match(result.commitSha, /^[0-9a-f]{40}$/);
    const queued = readPublicationQueue({ repositoryRoot: root }).find((item) => item.commitSha === result.commitSha);
    assert.deepEqual(queued?.files, ["apps/web/src/page.tsx"]);
    assert.equal(queued?.parentSha, candidate.baseSha);
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("post-commit recovery never fabricates a missing attribution intent", () => {
  const root = fixtureRepository();
  try {
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    // Simulate interruption after git created the commit but before metadata recording.
    execFileSync("git", ["add", "--", "apps/web/src/page.tsx"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "interrupted"], { cwd: root });
    const recovered = recoverPostCommitAttribution({ repositoryRoot: root });
    assert.equal(recovered, execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim());
    assert.equal(readCommitProvenance({ repositoryRoot: root, commitSha: recovered }), null);
    const queued = readPublicationQueue({ repositoryRoot: root }).find((item) => item.commitSha === recovered);
    assert.equal(queued, undefined);
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("the isolated commit primitive records its exact tree and leaves V8 to the caller's validation policy", () => {
  const root = fixtureRepository();
  try {
    const file = path.join(root, "apps", "web", "src", "undercovered.ts");
    fs.writeFileSync(file, "export function choice(value) { return value ? 1 : 0; }\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/undercovered.ts"] });
    const commands = [];
    const result = commitCandidate({
      repositoryRoot: root,
      candidate,
      runCommand: (executable, args) => {
        commands.push([executable, args]);
        return { status: 0, stdout: "quick integrity/security checks passed", stderr: "" };
      },
    });
    assert.match(result.commitSha, /^[0-9a-f]{40}$/);
    assert.deepEqual(commands.map(([, args]) => args), [["run", "precommit:guard"]]);
    assert.equal(execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: root, encoding: "utf8" }).trim(), "");
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("rejects an isolated index whose complete diff exceeds its authorized paths before hooks or commit", () => {
  const root = fixtureRepository();
  try {
    const page = path.join(root, "apps", "web", "src", "page.tsx");
    const foreignRelative = "e2e/action-reconciliation-concurrency.mjs";
    const foreignPath = path.join(root, ...foreignRelative.split("/"));
    fs.mkdirSync(path.dirname(foreignPath), { recursive: true });
    fs.writeFileSync(page, "export default null;\n");
    fs.writeFileSync(foreignPath, "const setup = true;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    execFileSync("git", ["add", "--", foreignRelative], { cwd: root, env: candidate.indexEnv });
    candidate.candidateTreeSha = execFileSync("git", ["write-tree"], { cwd: root, env: candidate.indexEnv, encoding: "utf8" }).trim();
    let hookCalled = false;

    assert.throws(
      () => commitCandidate({ repositoryRoot: root, candidate, runCommand: () => { hookCalled = true; return { status: 0 }; } }),
      /DEPLOY_PUBLICATION_ATTRIBUTION_CHANGED/,
    );
    assert.equal(hookCalled, false);
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidate.baseSha);
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("serializes a second writer during pre-commit and prevents the historical foreign-path restoration", async () => {
  const root = fixtureRepository();
  let competitor;
  try {
    const foreignRelative = "e2e/action-reconciliation-concurrency.mjs";
    const foreignAbsolute = path.join(root, ...foreignRelative.split("/"));
    fs.mkdirSync(path.dirname(foreignAbsolute), { recursive: true });
    fs.writeFileSync(foreignAbsolute, "const setup = true;\nconst serverRole = true;\nconst unrelated = true;\n");
    execFileSync("git", ["add", "--", foreignRelative], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "fixture concurrent test setup"], { cwd: root });
    const sharedParent = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

    fs.writeFileSync(foreignAbsolute, "const setup = true;\nconst unrelated = true;\n");
    const ownedAbsolute = path.join(root, "apps", "web", "src", "page.tsx");
    fs.writeFileSync(ownedAbsolute, "export default null;\n");
    const parentCandidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    const moduleUrl = new URL("./publish-main.mjs", import.meta.url).href;
    const childSource = `
      import { captureWorktreeCandidate, commitCandidate } from ${JSON.stringify(moduleUrl)};
      const repositoryRoot = process.argv[1];
      const candidate = captureWorktreeCandidate({ repositoryRoot, candidateFiles: ["e2e/action-reconciliation-concurrency.mjs"], candidatePatch: process.env.CANDIDATE_PATCH });
      process.stdout.write(JSON.stringify({ ready: true, baseSha: candidate.baseSha }) + "\\n");
      for await (const _chunk of process.stdin) break;
      try {
        const result = commitCandidate({ repositoryRoot, candidate, commitMessage: "foreign action test candidate", runPreCommit: false });
        process.stdout.write(JSON.stringify({ result: result.commitSha }) + "\\n");
      } catch (error) {
        process.stdout.write(JSON.stringify({ error: error.code ?? "UNKNOWN", baseSha: candidate.baseSha, message: error.message }) + "\\n");
      } finally { candidate.cleanup(); }
    `;
    const competitorEnv = { ...process.env };
    delete competitorEnv.CMM_FINALIZATION_LOCK_TOKEN;
    competitorEnv.CANDIDATE_PATCH = exactCandidatePatch(root, [foreignRelative]);
    competitor = spawn(process.execPath, ["--input-type=module", "-e", childSource, root], { cwd: root, env: competitorEnv, stdio: ["pipe", "pipe", "inherit"] });
    let childOutput = "";
    const childReady = new Promise((resolve, reject) => {
      competitor.once("error", reject);
      competitor.stdout.on("data", (chunk) => {
        childOutput += chunk.toString();
        if (childOutput.includes('"ready":true')) resolve();
      });
    });
    await childReady;

    const parentResult = commitCandidate({
      repositoryRoot: root,
      candidate: parentCandidate,
      commitMessage: "attributed web candidate",
      runCommand: () => {
        competitor.stdin.end("go\n");
        return { status: 0, stdout: "multiprocess competitor started", stderr: "" };
      },
    });
    const child = await new Promise((resolve, reject) => {
      competitor.stdout.on("data", (chunk) => { childOutput += chunk.toString(); });
      competitor.once("error", reject);
      competitor.once("close", (code) => code === 0 ? resolve(childOutput) : reject(new Error(`competitor exited ${code}: ${childOutput}`)));
    });
    const childResult = child.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line)).at(-1);

    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), parentResult.commitSha);
    assert.equal(execFileSync("git", ["rev-list", "--parents", "-n", "1", parentResult.commitSha], { cwd: root, encoding: "utf8" }).trim().split(/\s+/)[1], sharedParent);
    assert.deepEqual(execFileSync("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", parentResult.commitSha], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/), ["apps/web/src/page.tsx"]);
    assert.match(execFileSync("git", ["show", `${parentResult.commitSha}:${foreignRelative}`], { cwd: root, encoding: "utf8" }), /const serverRole = true;/);
    assert.equal(childResult.error, "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE");
    assert.equal(childResult.baseSha, sharedParent);
    assert.deepEqual(execFileSync("git", ["diff", "--cached", "--name-only", "--", foreignRelative], { cwd: root, encoding: "utf8" }).trim(), "");
    assert.equal(execFileSync("git", ["diff", "--name-only", "--", foreignRelative], { cwd: root, encoding: "utf8" }).trim(), foreignRelative);
  } finally {
    if (competitor?.exitCode === null && competitor?.signalCode === null) {
      competitor.kill();
      await new Promise((resolve) => competitor.once("close", resolve));
    }
    removePathWithRetry(root, { recursive: true });
  }
});

test("revalidates the parent after a foreign commit lands inside the pre-commit hook", () => {
  const root = fixtureRepository();
  try {
    const foreignRelative = "e2e/action-reconciliation-concurrency.mjs";
    const foreignPath = path.join(root, ...foreignRelative.split("/"));
    fs.mkdirSync(path.dirname(foreignPath), { recursive: true });
    fs.writeFileSync(foreignPath, "const setup = true;\nconst serverRole = true;\nconst unrelated = true;\n");
    execFileSync("git", ["add", "--", foreignRelative], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "foreign action baseline"], { cwd: root });
    fs.writeFileSync(foreignPath, "const setup = true;\nconst unrelated = true;\n");
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    let foreignCommitSha = "";

    assert.throws(() => commitCandidate({
      repositoryRoot: root,
      candidate,
      runCommand: () => {
        execFileSync("git", ["add", "--", foreignRelative], { cwd: root });
        execFileSync("git", ["commit", "--quiet", "-m", "concurrent foreign deletion"], { cwd: root });
        foreignCommitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
        return { status: 0, stdout: "foreign process advanced main", stderr: "" };
      },
    }), (error) => error.code === "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE");

    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), foreignCommitSha);
    assert.deepEqual(execFileSync("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", foreignCommitSha], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/), [foreignRelative]);
    assert.doesNotMatch(execFileSync("git", ["show", `${foreignCommitSha}:${foreignRelative}`], { cwd: root, encoding: "utf8" }), /const serverRole = true;/);
    assert.throws(() => execFileSync("git", ["cat-file", "-e", `${foreignCommitSha}:apps/web/src/page.tsx`], { cwd: root, stdio: "ignore" }));
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("commits attributed files without consuming another writer's staged changes", () => {
  const root = fixtureRepository();
  try {
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    fs.writeFileSync(path.join(root, "foreign-staged.txt"), "preserve staged\n");
    execFileSync("git", ["add", "--", "foreign-staged.txt"], { cwd: root });
    fs.writeFileSync(path.join(root, "README.md"), "preserve unstaged\n");
    fs.writeFileSync(path.join(root, "foreign-untracked.txt"), "preserve untracked\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    const committed = commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });

    const committedPaths = execFileSync("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", committed.commitSha], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/);
    assert.deepEqual(committedPaths, ["apps/web/src/page.tsx"]);
    assert.match(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }), /A  foreign-staged\.txt/);
    assert.match(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }), / M README\.md/);
    assert.match(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }), /\?\? foreign-untracked\.txt/);
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("resynchronizes an obsolete staged revert when the worktree matches both base and candidate", () => {
  const root = fixtureRepository();
  const staleRelative = "foreign-stale-index.txt";
  const targetRelative = "apps/web/src/page.tsx";
  const stalePath = path.join(root, staleRelative);
  try {
    fs.writeFileSync(stalePath, "base content\n");
    execFileSync("git", ["add", "--", staleRelative], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "stale index baseline"], { cwd: root });

    fs.writeFileSync(stalePath, "obsolete staged revert\n");
    execFileSync("git", ["add", "--", staleRelative], { cwd: root });
    fs.writeFileSync(stalePath, "base content\n");
    assert.equal(execFileSync("git", ["status", "--porcelain", "--", staleRelative], { cwd: root, encoding: "utf8" }).slice(0, 2), "MM");

    fs.writeFileSync(path.join(root, ...targetRelative.split("/")), "export default null;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: [targetRelative] });
    try {
      const committed = commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });
      assert.equal(execFileSync("git", ["show", `${committed.commitSha}:${staleRelative}`], { cwd: root, encoding: "utf8" }), "base content\n");
      assert.equal(fs.readFileSync(stalePath, "utf8"), "base content\n");
      assert.equal(execFileSync("git", ["show", `:${staleRelative}`], { cwd: root, encoding: "utf8" }), "base content\n");
      assert.equal(execFileSync("git", ["status", "--porcelain", "--", staleRelative], { cwd: root, encoding: "utf8" }), "");
      assert.equal(execFileSync("git", ["diff", "--cached", "--name-only", "--", staleRelative], { cwd: root, encoding: "utf8" }), "");
    } finally {
      candidate.cleanup();
    }
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("refuses an overlapping staged hunk before committing the attributed path", () => {
  const root = fixtureRepository();
  try {
    const file = path.join(root, "apps", "web", "src", "shared.ts");
    fs.writeFileSync(file, "export const owner = 'candidate';\n");
    execFileSync("git", ["add", "--", "apps/web/src/shared.ts"], { cwd: root });
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/shared.ts"] });
    const otherWriterVersion = "export const owner = 'other-writer';\n";
    fs.writeFileSync(file, otherWriterVersion);
    execFileSync("git", ["add", "--", "apps/web/src/shared.ts"], { cwd: root });
    fs.writeFileSync(file, "export const owner = 'candidate';\n");

    assert.throws(() => commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false }), /CALLER_INDEX_REBASE_CONFLICT/);
    const stagedContent = execFileSync("git", ["show", ":apps/web/src/shared.ts"], { cwd: root, encoding: "utf8" });
    assert.throws(() => execFileSync("git", ["cat-file", "-e", "HEAD:apps/web/src/shared.ts"], { cwd: root, stdio: "ignore" }));
    assert.equal(stagedContent, otherWriterVersion);
    assert.equal(fs.readFileSync(file, "utf8"), "export const owner = 'candidate';\n");
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidate.baseSha);
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("reconciles an explicitly selected staged deletion from its immutable snapshot", () => {
  const root = fixtureRepository();
  const relative = "apps/web/src/recovered.ts";
  const foreign = "foreign-staged.txt";
  fs.writeFileSync(path.join(root, "apps", "web", "src", "recovered.ts"), "base\n");
  execFileSync("git", ["add", "--", relative], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "tracked recovery target"], { cwd: root });
  fs.writeFileSync(path.join(root, foreign), "keep this staged contribution\n");
  execFileSync("git", ["add", "--", foreign], { cwd: root });
  execFileSync("git", ["rm", "--cached", "--quiet", "--", relative], { cwd: root });
  fs.writeFileSync(path.join(root, "apps", "web", "src", "recovered.ts"), "candidate version\n");
  const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: [relative] });
  const recovery = preserveCallerIndexBeforeRecovery({ repositoryRoot: root, candidate, phase: "test staged deletion recovery" });
  try {
    assert.equal(recovery.valid, true);
    assert.deepEqual(recovery.manifest.stagedPaths, [relative]);
    assert.deepEqual(recovery.manifest.worktreeSnapshots.map((item) => item.path), [relative]);
    const result = commitCandidate({
      repositoryRoot: root,
      candidate,
      commitMessage: "recover selected staged deletion",
      runPreCommit: false,
      callerIndexReconciliation: { snapshotDirectory: recovery.snapshotDirectory, paths: [relative] },
    });
    assert.equal(execFileSync("git", ["show", `HEAD:${relative}`], { cwd: root, encoding: "utf8" }), "candidate version\n");
    assert.equal(fs.readFileSync(path.join(root, relative), "utf8"), "candidate version\n");
    assert.equal(execFileSync("git", ["show", `:${relative}`], { cwd: root, encoding: "utf8" }), "candidate version\n");
    assert.equal(execFileSync("git", ["show", `:${foreign}`], { cwd: root, encoding: "utf8" }), "keep this staged contribution\n");
    assert.ok(execFileSync("git", ["status", "--porcelain", "--", relative], { cwd: root, encoding: "utf8" }).length === 0);
    const committed = execFileSync("git", ["show", "-s", "--format=%B", result.commitSha], { cwd: root, encoding: "utf8" });
    const intent = committed.match(/CleanMyMap-Attribution-Intent: ([a-f0-9-]+)/)?.[1];
    assert.ok(intent);
    const attribution = readCommitAttributionIntent({ repositoryRoot: root, intentId: intent });
    assert.ok(attribution.evidence.some((item) => item.kind === "shared-index-path-reconciliation"
      && item.recoveryId === recovery.recoveryId && item.paths.includes(relative)));
    assert.equal(verifyCallerIndexRecoverySnapshot(recovery.snapshotDirectory).manifestSha256, recovery.manifestSha256);
  } finally {
    candidate.cleanup();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("refuses caller-index reconciliation when selected staged entries changed after the snapshot", () => {
  const root = fixtureRepository();
  const relative = "apps/web/src/recovered.ts";
  fs.writeFileSync(path.join(root, "apps", "web", "src", "recovered.ts"), "base\n");
  execFileSync("git", ["add", "--", relative], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "tracked recovery target"], { cwd: root });
  fs.writeFileSync(path.join(root, relative), "candidate version\n");
  execFileSync("git", ["add", "--", relative], { cwd: root });
  execFileSync("git", ["rm", "--cached", "--quiet", "--", relative], { cwd: root });
  const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: [relative] });
  const recovery = preserveCallerIndexBeforeRecovery({ repositoryRoot: root, candidate, phase: "test stale staged deletion snapshot" });
  try {
    execFileSync("git", ["add", "--", relative], { cwd: root });
    assert.throws(() => commitCandidate({
      repositoryRoot: root,
      candidate,
      runPreCommit: false,
      callerIndexReconciliation: { snapshotDirectory: recovery.snapshotDirectory, paths: [relative] },
    }), /CALLER_INDEX_RECONCILIATION_(?:STATUS|INDEX)/);
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidate.baseSha);
    assert.equal(execFileSync("git", ["show", `:${relative}`], { cwd: root, encoding: "utf8" }), "candidate version\n");
  } finally {
    candidate.cleanup();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("preserves unknown PAGE-SITE index hunks, deletions, and recreated helpers before an incompatible recovery", () => {
  const root = fixtureRepository();
  const screenRoot = path.join(root, "documentation", "pages_site", "screen");
  const galleryRelative = "documentation/pages_site/screen/capture-gallery.mjs";
  const provenanceRelative = "documentation/pages_site/screen/capture-provenance.mjs";
  const runtimeRelative = "documentation/pages_site/screen/capture-runtime-proof.mjs";
  const actionRelative = "apps/web/src/action.ts";
  const galleryPath = path.join(root, ...galleryRelative.split("/"));
  const provenancePath = path.join(root, ...provenanceRelative.split("/"));
  const runtimePath = path.join(root, ...runtimeRelative.split("/"));
  const actionPath = path.join(root, ...actionRelative.split("/"));
  const policyLines = "export const captureChecks = ['confinement', 'webp', 'dimensions', 'viewport', 'attestation'];\n";
  let candidate;
  try {
    fs.mkdirSync(screenRoot, { recursive: true });
    const galleryBase = `${policyLines}export const galleryVersion = 'base';\n`;
    fs.writeFileSync(galleryPath, galleryBase);
    fs.writeFileSync(provenancePath, "export const runtimeAttestation = 'base';\n");
    fs.writeFileSync(runtimePath, "export const runtimeProof = 'base';\n");
    fs.writeFileSync(actionPath, "export const actionOwner = 'base';\n");
    execFileSync("git", ["add", "--", "documentation", "apps/web/src/action.ts"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "PAGE-SITE fixture baseline"], { cwd: root });

    const stagedGallery = `${policyLines}export const galleryVersion = 'unknown-staged-writer';\n`;
    fs.writeFileSync(galleryPath, stagedGallery);
    execFileSync("git", ["add", "--", galleryRelative], { cwd: root });
    fs.rmSync(provenancePath);
    fs.rmSync(runtimePath);
    execFileSync("git", ["add", "--update", "--", provenanceRelative, runtimeRelative], { cwd: root });
    fs.writeFileSync(actionPath, "export const actionOwner = 'foreign-staged';\n");
    execFileSync("git", ["add", "--", actionRelative], { cwd: root });

    const candidateGallery = `${policyLines}export const galleryVersion = 'PAGE-SITE candidate';\n`;
    fs.writeFileSync(galleryPath, candidateGallery);
    fs.writeFileSync(provenancePath, "export const runtimeAttestation = 'recreated with safe-path checks';\n");
    fs.writeFileSync(runtimePath, "export const runtimeProof = 'recreated with candidate attestation';\n");

    candidate = captureCandidate({
      repositoryRoot: root,
      candidateFiles: [galleryRelative, provenanceRelative, runtimeRelative],
    });
    const indexPath = path.join(root, ".git", "index");
    const originalIndex = fs.readFileSync(indexPath);
    const originalStage = execFileSync("git", ["diff", "--cached", "--binary", "--full-index", "HEAD", "--", galleryRelative, provenanceRelative, runtimeRelative], { cwd: root });
    const originalActionStage = execFileSync("git", ["diff", "--cached", "--binary", "--full-index", "HEAD", "--", actionRelative], { cwd: root });
    const result = () => commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });

    assert.throws(result, (error) => {
      assert.equal(error.code, "DEPLOY_PUBLICATION_CALLER_INDEX_REBASE_CONFLICT");
      assert.ok(error.conflictPaths.includes(galleryRelative));
      assert.equal(error.preservedSharedIndex, true);
      return true;
    });

    const recoveryRoot = path.join(root, ".git", "cleanmymap-commit-attribution", "caller-index-recoveries");
    const recoveryId = fs.readdirSync(recoveryRoot).at(-1);
    const recoveryDirectory = path.join(recoveryRoot, recoveryId);
    const proof = verifyCallerIndexRecoverySnapshot(recoveryDirectory);
    assert.equal(proof.manifest.ownerAttribution, "UNKNOWN_PREEXISTING");
    assert.deepEqual(proof.manifest.stagedPaths, [galleryRelative, provenanceRelative, runtimeRelative].sort());
    assert.deepEqual(fs.readFileSync(path.join(recoveryDirectory, "index.snapshot")), originalIndex);
    assert.deepEqual(fs.readFileSync(path.join(recoveryDirectory, "staged.patch")), originalStage);
    assert.deepEqual(
      fs.readFileSync(path.join(recoveryDirectory, ...proof.manifest.worktreeSnapshots.find(({ path: file }) => file === provenanceRelative).snapshot.split("/"))),
      Buffer.from("export const runtimeAttestation = 'recreated with safe-path checks';\n"),
    );
    assert.deepEqual(
      fs.readFileSync(path.join(recoveryDirectory, ...proof.manifest.worktreeSnapshots.find(({ path: file }) => file === runtimeRelative).snapshot.split("/"))),
      Buffer.from("export const runtimeProof = 'recreated with candidate attestation';\n"),
    );
    assert.match(fs.readFileSync(path.join(recoveryDirectory, ...proof.manifest.worktreeSnapshots.find(({ path: file }) => file === galleryRelative).snapshot.split("/")), "utf8"), /confinement.*webp.*dimensions.*viewport.*attestation/u);
    assert.deepEqual(fs.readFileSync(indexPath), originalIndex, "rejected recovery must leave the live index byte-for-byte unchanged");
    assert.deepEqual(execFileSync("git", ["diff", "--cached", "--binary", "--full-index", "HEAD", "--", galleryRelative, provenanceRelative, runtimeRelative], { cwd: root }), originalStage);
    assert.deepEqual(execFileSync("git", ["diff", "--cached", "--binary", "--full-index", "HEAD", "--", actionRelative], { cwd: root }), originalActionStage);
    assert.equal(execFileSync("git", ["show", `:${actionRelative}`], { cwd: root, encoding: "utf8" }), "export const actionOwner = 'foreign-staged';\n");
    assert.deepEqual(candidate.candidateFiles.filter((file) => file.startsWith("apps/web/")), []);
    assert.equal(fs.readFileSync(galleryPath, "utf8"), candidateGallery);
    assert.equal(fs.readFileSync(provenancePath, "utf8"), "export const runtimeAttestation = 'recreated with safe-path checks';\n");
    assert.equal(fs.readFileSync(runtimePath, "utf8"), "export const runtimeProof = 'recreated with candidate attestation';\n");
  } finally {
    candidate?.cleanup();
    removePathWithRetry(root, { recursive: true });
  }
});

test("rebases a compatible staged hunk from an unknown writer without asking for ownership", () => {
  const root = fixtureRepository();
  const relative = "apps/web/src/page.tsx";
  const absolute = path.join(root, ...relative.split("/"));
  try {
    fs.writeFileSync(absolute, "base one\nkeep two\nkeep three\nkeep four\nbase five\nkeep six\n");
    execFileSync("git", ["add", "--", relative], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "page baseline"], { cwd: root });
    fs.writeFileSync(absolute, "base one\nkeep two\nkeep three\nkeep four\nforeign five\nkeep six\n");
    execFileSync("git", ["add", "--", relative], { cwd: root });
    fs.writeFileSync(absolute, "candidate one\nkeep two\nkeep three\nkeep four\nforeign five\nkeep six\n");
    const candidatePatch = [
      `diff --git a/${relative} b/${relative}`,
      `--- a/${relative}`,
      `+++ b/${relative}`,
      "@@ -1,6 +1,6 @@",
      "-base one",
      "+candidate one",
      " keep two",
      " keep three",
      " keep four",
      " base five",
      " keep six",
      "",
    ].join("\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: [relative], candidatePatch });
    const committed = commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });
    assert.equal(execFileSync("git", ["show", `${committed.commitSha}:${relative}`], { cwd: root, encoding: "utf8" }), "candidate one\nkeep two\nkeep three\nkeep four\nbase five\nkeep six\n");
    assert.equal(execFileSync("git", ["show", `:${relative}`], { cwd: root, encoding: "utf8" }), "candidate one\nkeep two\nkeep three\nkeep four\nforeign five\nkeep six\n");
    assert.match(execFileSync("git", ["diff", "--cached", "--", relative], { cwd: root, encoding: "utf8" }), /foreign five/);
    assert.equal(execFileSync("git", ["status", "--porcelain", "--", relative], { cwd: root, encoding: "utf8" }).trim(), "M  apps/web/src/page.tsx");
    const provenance = readPublicationQueue({ repositoryRoot: root }).find(({ commitSha }) => commitSha === committed.commitSha);
    assert.ok(provenance, "the committed candidate has a publication attribution record");
    const recoveryEvidence = provenance.evidence.filter(({ kind }) => kind === "shared-index-preservation-snapshot");
    assert.ok(recoveryEvidence.length >= 1, "autonomous recovery records its preservation proof without assigning ownership");
    assert.ok(recoveryEvidence.every(({ ownerAttribution }) => ownerAttribution === "UNKNOWN_PREEXISTING"));
    for (const evidence of recoveryEvidence) {
      const recoveryDirectory = path.join(root, ".git", "cleanmymap-commit-attribution", "caller-index-recoveries", evidence.recoveryId);
      const snapshot = verifyCallerIndexRecoverySnapshot(recoveryDirectory);
      assert.equal(snapshot.manifest.stagedPaths.includes(relative), true);
      assert.equal(snapshot.manifest.ownerAttribution, "UNKNOWN_PREEXISTING");
      assert.equal(snapshot.manifest.stagedPatch.sha256, evidence.stagedPatchSha256);
    }
    candidate.cleanup();
  } finally { removePathWithRetry(root, { recursive: true }); }
});

test("rechecks and preserves a conflicting staged hunk that arrives after initial preflight", () => {
  const root = fixtureRepository();
  const relative = "apps/web/src/page.tsx";
  const absolute = path.join(root, ...relative.split("/"));
  try {
    fs.writeFileSync(absolute, "base line\nbase line\n");
    execFileSync("git", ["add", "--", relative], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "page baseline"], { cwd: root });
    fs.writeFileSync(absolute, "candidate line\nbase line\n");
    const candidatePatch = [
      `diff --git a/${relative} b/${relative}`,
      `--- a/${relative}`,
      `+++ b/${relative}`,
      "@@ -1,2 +1,2 @@",
      "-base line",
      "+candidate line",
      " base line",
      "",
    ].join("\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: [relative], candidatePatch });
    const result = () => commitCandidate({
      repositoryRoot: root,
      candidate,
      runPreCommit: true,
      runCommand: () => {
        fs.writeFileSync(absolute, "foreign line\nbase line\n");
        execFileSync("git", ["add", "--", relative], { cwd: root });
        fs.writeFileSync(absolute, "candidate line\nbase line\n");
        return { status: 0, stdout: "guard passed", stderr: "" };
      },
    });

    assert.throws(result, (error) => {
      assert.equal(error.code, "DEPLOY_PUBLICATION_CALLER_INDEX_REBASE_CONFLICT");
      assert.deepEqual(error.conflictPaths, [relative]);
      assert.equal(error.baseSha, candidate.baseSha);
      assert.equal(error.candidateTreeSha, candidate.candidateTreeSha);
      assert.deepEqual(error.candidateFiles, [relative]);
      assert.equal(error.candidateIsolated, true);
      assert.equal(error.preservedSharedIndex, true);
      assert.equal(error.retryable, false);
      return true;
    });
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidate.baseSha);
    assert.equal(execFileSync("git", ["show", `:${relative}`], { cwd: root, encoding: "utf8" }), "foreign line\nbase line\n");
    assert.equal(fs.readFileSync(absolute, "utf8"), "candidate line\nbase line\n");
    assert.equal(fs.existsSync(path.join(root, ".git", "index.lock")), false);
    candidate.cleanup();
  } finally { removePathWithRetry(root, { recursive: true }); }
});

test("rechecks and merges a compatible staged hunk arriving after initial preflight", () => {
  const root = fixtureRepository();
  const relative = "apps/web/src/page.tsx";
  const absolute = path.join(root, ...relative.split("/"));
  try {
    fs.writeFileSync(absolute, "base one\nkeep two\nkeep three\nkeep four\nbase five\nkeep six\n");
    execFileSync("git", ["add", "--", relative], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "page baseline"], { cwd: root });
    fs.writeFileSync(absolute, "candidate one\nkeep two\nkeep three\nkeep four\nforeign five\nkeep six\n");
    const candidatePatch = [
      `diff --git a/${relative} b/${relative}`,
      `--- a/${relative}`,
      `+++ b/${relative}`,
      "@@ -1,6 +1,6 @@",
      "-base one",
      "+candidate one",
      " keep two",
      " keep three",
      " keep four",
      " base five",
      " keep six",
      "",
    ].join("\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: [relative], candidatePatch });
    const committed = commitCandidate({
      repositoryRoot: root,
      candidate,
      runPreCommit: true,
      runCommand: () => {
        fs.writeFileSync(absolute, "base one\nkeep two\nkeep three\nkeep four\nforeign five\nkeep six\n");
        execFileSync("git", ["add", "--", relative], { cwd: root });
        fs.writeFileSync(absolute, "candidate one\nkeep two\nkeep three\nkeep four\nforeign five\nkeep six\n");
        return { status: 0, stdout: "guard passed", stderr: "" };
      },
    });

    assert.equal(execFileSync("git", ["show", `${committed.commitSha}:${relative}`], { cwd: root, encoding: "utf8" }), "candidate one\nkeep two\nkeep three\nkeep four\nbase five\nkeep six\n");
    assert.equal(execFileSync("git", ["show", `:${relative}`], { cwd: root, encoding: "utf8" }), "candidate one\nkeep two\nkeep three\nkeep four\nforeign five\nkeep six\n");
    assert.equal(fs.readFileSync(absolute, "utf8"), "candidate one\nkeep two\nkeep three\nkeep four\nforeign five\nkeep six\n");
    assert.equal(fs.existsSync(path.join(root, ".git", "index.lock")), false);
    candidate.cleanup();
  } finally { removePathWithRetry(root, { recursive: true }); }
});

test("waits for a temporary caller-index lock and completes candidate commit", async () => {
  const root = fixtureRepository();
  const lockPath = path.join(root, ".git", "index.lock");
  let lockOwner;
  try {
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    lockOwner = spawn(process.execPath, ["-e", `const fs=require('node:fs'); const file=process.argv[1]; const fd=fs.openSync(file,'wx',0o600); fs.writeSync(fd,'other-writer-lock\\n'); process.stdout.write('READY'); setTimeout(()=>{fs.closeSync(fd);fs.unlinkSync(file);process.exit(0)},180);`, lockPath], { stdio: ["ignore", "pipe", "ignore"] });
    await new Promise((resolve, reject) => {
      lockOwner.once("error", reject);
      lockOwner.stdout.once("data", resolve);
    });
    const committed = commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });
    await new Promise((resolve) => lockOwner.once("close", resolve));
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), committed.commitSha);
    assert.equal(fs.existsSync(lockPath), false);
    candidate.cleanup();
  } finally {
    if (lockOwner?.exitCode === null && lockOwner?.signalCode === null) {
      lockOwner.kill();
      await new Promise((resolve) => lockOwner.once("close", resolve));
    }
    try { fs.unlinkSync(lockPath); } catch { /* fixture cleanup below */ }
    removePathWithRetry(root, { recursive: true });
  }
});

test("caller-index lock timeout diagnoses unknown ownership without deleting the lock", () => {
  const root = fixtureRepository();
  const lockPath = path.join(root, ".git", "index.lock");
  try {
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    fs.writeFileSync(lockPath, "foreign owner\n", { flag: "wx" });
    assert.throws(() => commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false, callerIndexLockTimeoutMs: 120 }), (error) => {
      assert.equal(error.code, "DEPLOY_PUBLICATION_CALLER_INDEX_TIMEOUT");
      assert.equal(error.ownerKnown, false);
      assert.equal(error.retryable, true);
      assert.match(error.message, /contention=persistent; owner=unknown/);
      assert.match(error.message, /Foreign lock preserved/);
      return true;
    });
    assert.equal(fs.readFileSync(lockPath, "utf8"), "foreign owner\n");
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidate.baseSha);
    candidate.cleanup();
  } finally { removePathWithRetry(root, { recursive: true }); }
});

test("revalidates the candidate after a foreign caller-index lock is released", async () => {
  const root = fixtureRepository();
  const lockPath = path.join(root, ".git", "index.lock");
  let releaseProcess;
  try {
    const candidatePath = path.join(root, "apps", "web", "src", "page.tsx");
    fs.writeFileSync(candidatePath, "candidate\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    fs.writeFileSync(lockPath, "foreign owner\n", { flag: "wx" });
    releaseProcess = spawn(process.execPath, ["-e", `const fs=require('node:fs');setTimeout(()=>{fs.writeFileSync(process.argv[2],'changed during lock wait\\n');fs.unlinkSync(process.argv[1])},120)`, lockPath, candidatePath], { stdio: "ignore" });
    assert.throws(() => commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false, callerIndexLockTimeoutMs: 3_000 }), /DEPLOY_PUBLICATION_CANDIDATE_CHANGED/);
    await new Promise((resolve, reject) => { releaseProcess.once("error", reject); releaseProcess.once("close", resolve); });
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), candidate.baseSha);
    candidate.cleanup();
  } finally {
    if (releaseProcess?.exitCode === null && releaseProcess?.signalCode === null) releaseProcess.kill();
    removePathWithRetry(root, { recursive: true });
  }
});

test("strict publication refuses a remote change before pushing", async () => {
  const fake = fakeGit({ local: "candidate", remote: "other", parents: { candidate: "base", other: "base" } });
  await assert.rejects(
    publishMain({ runGitCommand: fake.runGitCommand, expectedRemoteSha: "base", sleep: async () => {} }),
    /origin\/main changed during DEPLOY publication/,
  );
  assert.equal(pushCalls(fake).length, 0);
});
