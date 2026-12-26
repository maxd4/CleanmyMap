import assert from "node:assert/strict";
import test from "node:test";
import { collectGitResumeContext, main, summarizeWorktreeStatus } from "./session-bootstrap.mjs";

test("bootstrap resume context comes from branch, refs, concise log and bounded porcelain status", () => {
  const calls = [];
  const context = collectGitResumeContext("fixture-root", (args, root) => {
    calls.push({ args, root });
    const key = args.join(" ");
    return new Map([
      ["branch --show-current", "main"],
      ["rev-parse HEAD", "head-sha"],
      ["rev-parse origin/main", "origin-sha"],
      ["log -5 --oneline origin/main", "origin-sha published lot"],
      ["status --porcelain=v1 -z --untracked-files=all", " M unrelated.ts\0?? new.ts\0"],
    ]).get(key);
  });

  assert.deepEqual(context, {
    head: "head-sha",
    originMain: "origin-sha",
    log: "origin-sha published lot",
    status: "WORKTREE_FILES total=2 tracked=1 staged=0 unstaged=1 untracked=1\nWORKTREE_STATUS showing=2/2 omitted=0\n M \"unrelated.ts\"\n?? \"new.ts\"",
    worktree: {
      entries: [{ code: " M", file: "unrelated.ts" }, { code: "??", file: "new.ts" }],
      tracked: 1,
      staged: 0,
      unstaged: 1,
      untracked: 1,
      omitted: 0,
      text: "WORKTREE_FILES total=2 tracked=1 staged=0 unstaged=1 untracked=1\nWORKTREE_STATUS showing=2/2 omitted=0\n M \"unrelated.ts\"\n?? \"new.ts\"",
    },
  });
  assert.deepEqual(calls.map(({ args }) => args), [
    ["branch", "--show-current"],
    ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    ["rev-parse", "HEAD"],
    ["rev-parse", "origin/main"],
    ["log", "-5", "--oneline", "origin/main"],
  ]);
  assert.ok(calls.every(({ root }) => root === "fixture-root"));
});

test("bootstrap rejects a branch outside the main-only shared checkout", () => {
  assert.throws(() => collectGitResumeContext("fixture-root", () => "feature"), /requires branch main/);
});

test("worktree status preserves exact counts and reports omitted display entries", () => {
  const raw = [
    "M  staged.ts", " M unstaged.ts", "MM both.ts", "?? new one.ts", "?? new-two.ts",
  ].join("\0");
  const summary = summarizeWorktreeStatus(raw, 2);

  assert.equal(summary.entries.length, 5);
  assert.equal(summary.tracked, 3);
  assert.equal(summary.staged, 2);
  assert.equal(summary.unstaged, 2);
  assert.equal(summary.untracked, 2);
  assert.equal(summary.omitted, 3);
  assert.match(summary.text, /total=5 tracked=3 staged=2 unstaged=2 untracked=2/);
  assert.match(summary.text, /showing=2\/5 omitted=3/);
  assert.doesNotMatch(summary.text, /both\.ts/);
});

test("bootstrap --with-budget runs and reports the budget in one output", () => {
  const calls = [];
  const output = [];
  const runGit = (args) => new Map([
    ["branch --show-current", "main"],
    ["rev-parse HEAD", "head-sha"],
    ["rev-parse origin/main", "origin-sha"],
    ["log -5 --oneline origin/main", "origin-sha published lot"],
    ["status --porcelain=v1 -z --untracked-files=all", ""],
  ]).get(args.join(" "));
  const result = main(["--with-budget"], {
    root: "fixture-root",
    mustExist: () => {},
    runGit,
    runBudget: (root) => {
      calls.push(root);
      return { status: 0, stdout: "CONTEXT_BUDGET=PASS checks=3 warnings=0", stderr: "" };
    },
    resolvePython: () => ({ version: [3, 14, 0], source: "fixture" }),
    log: (line) => output.push(line),
    warn: (line) => output.push(line),
  });

  assert.equal(result.exitCode, 0);
  assert.deepEqual(calls, ["fixture-root"]);
  assert.ok(output.some((line) => line === "SESSION_BUDGET=PASS"));
  assert.ok(output.some((line) => line === "CONTEXT_BUDGET=PASS checks=3 warnings=0"));
  assert.ok(output.some((line) => line.startsWith("HEAD=head-sha")));
  assert.ok(output.some((line) => line.startsWith("ORIGIN_MAIN=origin-sha")));
});

test("bootstrap without --with-budget stays non-blocking and does not run budget", () => {
  const output = [];
  const result = main([], {
    root: "fixture-root",
    mustExist: () => {},
    runGit: (args) => new Map([
      ["branch --show-current", "main"],
      ["rev-parse HEAD", "head-sha"],
      ["rev-parse origin/main", "origin-sha"],
      ["log -5 --oneline origin/main", "origin-sha published lot"],
      ["status --porcelain=v1 -z --untracked-files=all", ""],
    ]).get(args.join(" ")),
    runBudget: () => { throw new Error("budget should not run"); },
    resolvePython: () => ({ version: [3, 14, 0], source: "fixture" }),
    log: (line) => output.push(line),
    warn: (line) => output.push(line),
  });

  assert.equal(result.exitCode, 0);
  assert.ok(output.some((line) => line.startsWith("HEAD=head-sha")));
  assert.ok(output.every((line) => !line.startsWith("SESSION_BUDGET=")));
});

test("bootstrap --with-budget returns failure when the budget check fails", () => {
  const result = main(["--with-budget"], {
    root: "fixture-root",
    mustExist: () => {},
    runGit: (args) => new Map([
      ["branch --show-current", "main"],
      ["rev-parse HEAD", "head-sha"],
      ["rev-parse origin/main", "origin-sha"],
      ["log -5 --oneline origin/main", ""],
      ["status --porcelain=v1 -z --untracked-files=all", ""],
    ]).get(args.join(" ")),
    runBudget: () => ({ status: 1, stdout: "CONTEXT_BUDGET=FAIL", stderr: "" }),
    resolvePython: () => ({ version: [3, 14, 0], source: "fixture" }),
    log: () => {},
    warn: () => {},
  });

  assert.equal(result.exitCode, 1);
});
