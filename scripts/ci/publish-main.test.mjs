import * as support from "./publish-main.test-support.mjs";
import { logPushHookTimings } from "./publish-main.mjs";
const {
  assert,
  execFileSync,
  spawn,
  fs,
  path,
  test,
  preserveCallerIndexBeforeRecovery,
  verifyCallerIndexRecoverySnapshot,
  removePathWithRetry,
  readCommitAttributionIntent,
  readCommitProvenance,
  readPublicationQueue,
  recoverPostCommitAttribution,
  commitCandidate: rawCommitCandidate,
  fixtureRepository,
  exactCandidatePatch,
  captureCandidate,
  fakeGit,
  publishMain,
  pushCalls,
} = support;

test("push timing diagnostics surface pre-push substeps only when enabled", () => {
  const output = [
    "GUARD_STEP_SECONDS: secret audit = 0.355",
    "PREPUSH_TOTAL_SECONDS: 1.757",
    "STATIC_CANDIDATE_PREPARATION_SECONDS: 0.002",
    "ordinary hook output",
  ].join("\n");
  const logs = [];

  assert.equal(logPushHookTimings(output, (line) => logs.push(line), false), 0);
  assert.deepEqual(logs, []);
  assert.equal(logPushHookTimings(output, (line) => logs.push(line), true), 3);
  assert.deepEqual(logs, [
    "PUBLISH_HOOK_TIMING: GUARD_STEP_SECONDS: secret audit = 0.355",
    "PUBLISH_HOOK_TIMING: PREPUSH_TOTAL_SECONDS: 1.757",
    "PUBLISH_HOOK_TIMING: STATIC_CANDIDATE_PREPARATION_SECONDS: 0.002",
  ]);
});

function commitCandidate(options = {}) {
  const runCommand = options.runCommand ?? (() => ({ status: 0, stdout: "LOT_QUALITY_EVIDENCE_JSON={\"exemptedFindings\":[]}\n", stderr: "" }));
  return rawCommitCandidate({ ...options, runCommand: (executable, args, ...rest) => {
    const result = runCommand(executable, args, ...rest);
    if (args?.[0]?.endsWith("check-lot-quality-delta.mjs") && result?.status === 0) {
      const output = String(result.stdout ?? "");
      const evidenceLine = output.split(/\r?\n/).find((line) => line.startsWith("LOT_QUALITY_EVIDENCE_JSON="));
      if (evidenceLine) {
        const evidence = JSON.parse(evidenceLine.slice("LOT_QUALITY_EVIDENCE_JSON=".length));
        if (!Array.isArray(evidence.warnings)) {
          result.stdout = output.replace(evidenceLine, `LOT_QUALITY_EVIDENCE_JSON=${JSON.stringify({ ...evidence, warnings: [] })}`);
        }
      } else {
        result.stdout = `${output}${output.endsWith("\n") || !output ? "" : "\n"}LOT_QUALITY_EVIDENCE_JSON={\"exemptedFindings\":[],\"warnings\":[]}\n`;
      }
    }
    return result;
  } });
}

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
      runCommand: (executable, args, env) => {
        commands.push([executable, args, env]);
        const warnings = [{ family: "complexity", file: "apps/web/src/undercovered.ts", metric: "complexity" }];
        const evidence = { exemptedFindings: [], warnings };
        return { status: 0, stdout: `quick integrity/security checks passed\nLOT_QUALITY_EVIDENCE_JSON=${JSON.stringify(evidence)}\n`, stderr: "" };
      },
    });
    assert.match(result.commitSha, /^[0-9a-f]{40}$/);
    assert.deepEqual(commands[0][1].slice(0, 2), ["diff", "--check"]);
    assert.equal(commands[0][1][2], candidate.baseSha);
    assert.equal(commands[0][1][3], candidate.candidateTreeSha);
    assert.match(commands[1][1][0], /scripts[\\/]checks[\\/]check-lot-quality-delta\.mjs$/);
    assert.deepEqual(commands[1][1].slice(1), [
      `--base-ref=${candidate.baseSha}`,
      "--files=apps/web/src/undercovered.ts",
      "--top-heavy-review-margin-exemption=isolated publisher unit fixture",
    ]);
    assert.deepEqual(commands[2][1], ["run", "precommit:guard"]);
    assert.match(commands[2][2].CMM_FINALIZATION_LOCK_TOKEN, /^[0-9a-f-]{36}$/i);
    const queued = readPublicationQueue({ repositoryRoot: root }).find(({ commitSha }) => commitSha === result.commitSha);
    assert.deepEqual(queued.evidence.find(({ kind }) => kind === "lot-quality-delta").warnings, [
      { family: "complexity", file: "apps/web/src/undercovered.ts", metric: "complexity" },
    ]);
    assert.equal(execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: root, encoding: "utf8" }).trim(), "");
    candidate.cleanup();
  } finally {
    removePathWithRetry(root, { recursive: true });
  }
});

test("the isolated commit primitive fails closed when quality evidence is missing", () => {
  const root = fixtureRepository();
  try {
    fs.writeFileSync(path.join(root, "apps", "web", "src", "missing-evidence.ts"), "export const value = true;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/missing-evidence.ts"] });
    try {
      assert.throws(() => rawCommitCandidate({ repositoryRoot: root, candidate, runPreCommit: false,
        runCommand: () => ({ status: 0, stdout: "gate exited without its JSON proof", stderr: "" }) }),
      /DEPLOY_LOT_QUALITY_EVIDENCE_INVALID: publisher received no machine-readable quality evidence/);
    } finally { candidate.cleanup(); }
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
      () => commitCandidate({ repositoryRoot: root, candidate, runCommand: (_executable, args) => {
        if (args[0] !== "diff") hookCalled = true;
        return { status: 0 };
      } }),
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
      runCommand: (_executable, args) => {
        if (args[0] === "run" && args[1] === "precommit:guard") competitor.stdin.end("go\n");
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
      runCommand: (_executable, args) => {
        if (args[0] === "run" && args[1] === "precommit:guard") {
          execFileSync("git", ["add", "--", foreignRelative], { cwd: root });
          execFileSync("git", ["commit", "--quiet", "-m", "concurrent foreign deletion"], { cwd: root });
          foreignCommitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
        }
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

test("resynchronizes an exact staged deletion with its untracked homonym without changing disk bytes", () => {
  const root = fixtureRepository();
  const staleRelative = "foreign-stale-delete.txt";
  const stalePath = path.join(root, staleRelative);
  const expectedBytes = Buffer.from("unchanged disk content\n", "utf8");
  try {
    fs.writeFileSync(stalePath, expectedBytes);
    if (process.platform !== "win32") fs.chmodSync(stalePath, 0o755);
    execFileSync("git", ["add", "--", staleRelative], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "stale delete baseline"], { cwd: root });
    execFileSync("git", ["rm", "--cached", "--quiet", "--", staleRelative], { cwd: root });
    const before = execFileSync("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", staleRelative], { cwd: root, encoding: "utf8" });
    assert.match(before, /^D  foreign-stale-delete\.txt\0\?\? foreign-stale-delete\.txt\0$/u);

    fs.writeFileSync(path.join(root, "apps", "web", "src", "page.tsx"), "export default null;\n");
    const candidate = captureCandidate({ repositoryRoot: root, candidateFiles: ["apps/web/src/page.tsx"] });
    try {
      const committed = commitCandidate({ repositoryRoot: root, candidate, runPreCommit: false });
      assert.deepEqual(fs.readFileSync(stalePath), expectedBytes);
      assert.equal(execFileSync("git", ["status", "--porcelain=v1", "-z", "--", staleRelative], { cwd: root, encoding: "utf8" }), "");
      const indexEntry = execFileSync("git", ["ls-files", "--stage", "--", staleRelative], { cwd: root, encoding: "utf8" }).trim();
      assert.match(indexEntry, new RegExp(`^${process.platform === "win32" ? "100644" : "100755"} [0-9a-f]+ 0\\tforeign-stale-delete\\.txt$`, "u"));
      assert.equal(execFileSync("git", ["show", `${committed.commitSha}:${staleRelative}`], { cwd: root, encoding: "utf8" }), expectedBytes.toString("utf8"));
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
