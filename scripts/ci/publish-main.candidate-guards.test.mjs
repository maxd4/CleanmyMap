import { performance } from "node:perf_hooks";
import * as support from "./publish-main.test-support.mjs";
import {
  acquireCallerIndexLock,
  findStaleNoopCallerIndexPaths,
  releaseCallerIndexLock,
  synchronizeCallerIndex,
} from "./publish-main-caller-index.mjs";

const {
  assert,
  execFileSync,
  fs,
  os,
  path,
  test,
  captureWorktreeCandidate,
  commitCandidateImpl,
  diagnosePhantomCallerIndexDeletions,
  makeCandidateRevalidationError,
  preserveCallerIndexBeforeRecovery,
  verifyCallerIndexRecoverySnapshot,
  acquirePublicationFinalizationLock,
  removePathWithRetry,
  commitCandidate,
  fixtureRepository,
  captureCandidate,
} = support;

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

test("only exact regular D plus untracked homonyms qualify as stale no-op deletions", async (t) => {
  const cases = [
    { name: "changed bytes", mutate: (_root, file) => fs.writeFileSync(file, "different disk bytes\n") },
    { name: "missing worktree file", mutate: (_root, file) => fs.unlinkSync(file) },
    {
      name: "symlink homonym",
      mutate: (root, file) => {
        fs.unlinkSync(file);
        fs.writeFileSync(path.join(root, "symlink-target.txt"), "base content\n");
        try { fs.symlinkSync("symlink-target.txt", file, "file"); }
        catch (error) {
          if (["EPERM", "EACCES", "ENOTSUP"].includes(error.code)) return false;
          throw error;
        }
        return true;
      },
    },
    {
      name: "different executable mode",
      skip: process.platform === "win32",
      executableBaseline: true,
      mutate: (_root, file) => fs.chmodSync(file, 0o644),
    },
    {
      name: "candidate tree changed the tracked blob",
      candidateChangesTarget: true,
      mutate: (_root, file) => fs.writeFileSync(file, "candidate content\n"),
    },
    { name: "candidate tree changed the tracked mode", candidateChangesMode: true, mutate: () => {} },
  ];

  for (const scenario of cases) {
    await t.test(scenario.name, (subtest) => {
      if (scenario.skip) { subtest.skip("Windows does not expose POSIX executable-bit changes."); return; }
      const root = fixtureRepository();
      const relative = "foreign-stale-delete.txt";
      const file = path.join(root, relative);
      let candidate;
      try {
        fs.writeFileSync(file, "base content\n");
        if (scenario.executableBaseline) fs.chmodSync(file, 0o755);
        execFileSync("git", ["add", "--", relative], { cwd: root });
        execFileSync("git", ["commit", "--quiet", "-m", "stale delete negative baseline"], { cwd: root });
        execFileSync("git", ["rm", "--cached", "--quiet", "--", relative], { cwd: root });
        const mutationAccepted = scenario.mutate(root, file);
        if (mutationAccepted === false) { subtest.skip("Symbolic-link creation is unavailable on this host."); return; }

        const candidateFiles = scenario.candidateChangesTarget || scenario.candidateChangesMode ? [relative] : ["apps/web/src/page.tsx"];
        if (!scenario.candidateChangesTarget && !scenario.candidateChangesMode) fs.writeFileSync(path.join(root, ...candidateFiles[0].split("/")), "export default null;\n");
        if (scenario.candidateChangesMode) {
          const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mode-candidate-"));
          const env = { ...process.env, GIT_INDEX_FILE: path.join(directory, "index") };
          try {
            execFileSync("git", ["read-tree", "HEAD"], { cwd: root, env });
            execFileSync("git", ["add", "--", relative], { cwd: root, env });
            execFileSync("git", ["update-index", "--chmod=+x", "--", relative], { cwd: root, env });
            const candidatePatch = execFileSync("git", ["diff", "--cached", "--binary", "--full-index", "HEAD", "--", relative], { cwd: root, env, encoding: "utf8" });
            candidate = captureWorktreeCandidate({ repositoryRoot: root, candidateFiles, candidatePatch });
          } finally {
            fs.rmSync(directory, { recursive: true, force: true });
          }
        } else {
          candidate = captureCandidate({ repositoryRoot: root, candidateFiles });
        }
        const indexBefore = fs.readFileSync(path.join(root, ".git", "index"));
        assert.deepEqual(findStaleNoopCallerIndexPaths(root, candidate, candidate.candidateTreeSha), new Set());
        assert.deepEqual(fs.readFileSync(path.join(root, ".git", "index")), indexBefore);
        if (scenario.name === "missing worktree file") assert.equal(fs.existsSync(file), false);
        else if (scenario.name === "symlink homonym") assert.equal(fs.lstatSync(file).isSymbolicLink(), true);
        else if (!scenario.candidateChangesTarget) assert.ok(fs.existsSync(file));
      } finally {
        candidate?.cleanup();
        removePathWithRetry(root, { recursive: true });
      }
    });
  }
});

test("revalidates a stale D plus untracked homonym under the caller-index lock", () => {
  const root = fixtureRepository();
  const relative = "foreign-stale-delete-race.txt";
  const file = path.join(root, relative);
  let candidate;
  let callerIndexLock;
  try {
    fs.writeFileSync(file, "base content\n");
    execFileSync("git", ["add", "--", relative], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "stale delete race baseline"], { cwd: root });
    execFileSync("git", ["rm", "--cached", "--quiet", "--", relative], { cwd: root });
    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    const stalePaths = findStaleNoopCallerIndexPaths(root, candidate, candidate.candidateTreeSha);
    assert.deepEqual([...stalePaths], [relative]);
    const candidateCommit = execFileSync("git", ["commit-tree", candidate.candidateTreeSha, "-p", candidate.baseSha, "-m", "index race candidate"], { cwd: root, encoding: "utf8" }).trim();

    fs.writeFileSync(file, "changed after preflight\n");
    const indexBefore = fs.readFileSync(path.join(root, ".git", "index"));
    callerIndexLock = acquireCallerIndexLock(root, candidate);
    assert.throws(
      () => synchronizeCallerIndex(root, candidate, candidateCommit, callerIndexLock, new Set(), stalePaths),
      /CALLER_INDEX_REBASE_CONFLICT/,
    );
    assert.deepEqual(fs.readFileSync(path.join(root, ".git", "index")), indexBefore);
    assert.equal(fs.readFileSync(file, "utf8"), "changed after preflight\n");
    assert.match(execFileSync("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", relative], { cwd: root, encoding: "utf8" }), /^D  foreign-stale-delete-race\.txt\0\?\? foreign-stale-delete-race\.txt\0$/u);
  } finally {
    if (callerIndexLock && !callerIndexLock.consumed) releaseCallerIndexLock(callerIndexLock);
    candidate?.cleanup();
    removePathWithRetry(root, { recursive: true });
  }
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
  const readmePath = path.join(root, "README.md");
  const originalReadme = fs.readFileSync(readmePath, "utf8");
  fs.writeFileSync(readmePath, "advanced\n");
  git("add", "--", "README.md");
  git("commit", "--quiet", "-m", "advance parent");
  fs.writeFileSync(readmePath, originalReadme);
  git("add", "--", "README.md");
  git("commit", "--quiet", "-m", "restore parent file");
  const advanced = git("rev-parse", "HEAD");
  const overlap = makeCandidateRevalidationError(root, base, advanced, ["README.md"]);
  assert.equal(overlap.code, "DEPLOY_PUBLICATION_CANDIDATE_PATH_CONFLICT");
  assert.deepEqual(overlap.advancedPaths, ["README.md"]);
  const independent = makeCandidateRevalidationError(root, base, advanced, ["other.txt"]);
  assert.equal(independent.code, "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE");
  assert.match(independent.message, /disjoint paths.*revalidate/i);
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
  const commandOrder = [];
  assert.throws(() => commitCandidateImpl({
    repositoryRoot: root,
    candidate,
    runPreCommit: false,
    runCommand: (_executable, args) => {
      if (args[0] === "diff" && args[1] === "--check") { commandOrder.push("diff-check"); return { status: 0, stdout: "", stderr: "" }; }
      commandOrder.push("quality");
      gateArgs = args;
      return { status: 1, stderr: "complexity: README.md:4" };
    },
  }), /DEPLOY_LOT_QUALITY_DELTA_FAILED.*complexity: README\.md:4/s);
  assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(), baseSha);
  assert.deepEqual(commandOrder, ["diff-check", "quality"]);
  assert.deepEqual(gateArgs.slice(1), ["--base-ref=" + baseSha, "--files=README.md"]);
});

test("commitCandidate rejects candidate whitespace before invoking lot quality", (t) => {
  const root = fixtureRepository();
  t.after(() => removePathWithRetry(root, { recursive: true }));
  fs.writeFileSync(path.join(root, "README.md"), "candidate with blank EOF\n\n");
  const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["README.md"] });
  t.after(() => candidate.cleanup());
  let qualityCalled = false;
  let diffCheckMs = 0;

  assert.throws(() => commitCandidateImpl({
    repositoryRoot: root,
    candidate,
    runPreCommit: false,
    runCommand: (executable, args, env) => {
      if (args[0] === "diff" && args[1] === "--check") {
        const startedAt = performance.now();
        const result = support.spawnSync(executable, args, { cwd: root, env, encoding: "utf8", windowsHide: true });
        diffCheckMs = performance.now() - startedAt;
        return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
      }
      qualityCalled = true;
      return { status: 0, stdout: "LOT_QUALITY_EVIDENCE_JSON={\"exemptedFindings\":[],\"warnings\":[]}\n", stderr: "" };
    },
  }), /DEPLOY_PUBLICATION_DIFF_CHECK_FAILED.*blank line at EOF/s);

  assert.equal(qualityCalled, false);
  assert.ok(diffCheckMs < 1_000, `isolated candidate whitespace check took ${diffCheckMs.toFixed(1)} ms`);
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
