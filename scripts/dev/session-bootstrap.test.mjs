import assert from "node:assert/strict";
import test from "node:test";
import { collectGitResumeContext } from "./session-bootstrap.mjs";

test("bootstrap resume context comes from branch, refs, concise log and worktree status", () => {
  const calls = [];
  const context = collectGitResumeContext("fixture-root", (args, root) => {
    calls.push({ args, root });
    const key = args.join(" ");
    return new Map([
      ["branch --show-current", "main"],
      ["rev-parse HEAD", "head-sha"],
      ["rev-parse origin/main", "origin-sha"],
      ["log -5 --oneline origin/main", "origin-sha published lot"],
      ["status --short --branch", "## main\n M unrelated.ts"],
    ]).get(key);
  });

  assert.deepEqual(context, {
    head: "head-sha",
    originMain: "origin-sha",
    log: "origin-sha published lot",
    status: "## main\n M unrelated.ts",
  });
  assert.deepEqual(calls.map(({ args }) => args), [
    ["branch", "--show-current"],
    ["rev-parse", "HEAD"],
    ["rev-parse", "origin/main"],
    ["log", "-5", "--oneline", "origin/main"],
    ["status", "--short", "--branch"],
  ]);
  assert.ok(calls.every(({ root }) => root === "fixture-root"));
});

test("bootstrap rejects a branch outside the main-only shared checkout", () => {
  assert.throws(() => collectGitResumeContext("fixture-root", () => "feature"), /requires branch main/);
});
