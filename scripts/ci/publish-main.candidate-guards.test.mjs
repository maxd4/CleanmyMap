import * as support from "./publish-main.test-support.mjs";
const { assert, execFileSync, spawn, spawnSync, fs, os, path, test, captureWorktreeCandidate, commitCandidateImpl, diagnosePhantomCallerIndexDeletions, makeCandidateRevalidationError, publishMainImpl, preserveCallerIndexBeforeRecovery, runCandidateCoverageGate, validatePushBypassAcknowledgement, verifyCallerIndexRecoverySnapshot, acquirePublicationFinalizationLock, verifyGitHubPushAuthorization, removePathWithRetry, prepareCommitAttributionIntent, readCommitAttributionIntent, readCommitProvenance, readPublicationQueue, recoverPostCommitAttribution, reservePublicationAttempt, commitCandidate, fixtureRepository, exactCandidatePatch, captureCandidate, fakeGit, publishMain, pushCalls } = support;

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
