import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runCandidateCoverageGate } from "./publish-main.mjs";

const MAX_FALLBACK_COVERAGE_VALIDATIONS = 4;

function createHistory(commitCount) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-prefix-selection-"));
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git(["init", "--quiet", "--initial-branch=main"]);
  git(["config", "core.autocrlf", "false"]);
  git(["config", "user.name", "Prefix selection test"]);
  git(["config", "user.email", "prefix-selection@example.invalid"]);
  fs.writeFileSync(path.join(root, "base.md"), "base\n");
  git(["add", "--", "base.md"]);
  git(["commit", "--quiet", "-m", "base"]);
  const baseRef = git(["rev-parse", "HEAD"]);
  const commits = [];

  for (let index = 1; index <= commitCount; index += 1) {
    const relative = `prefix-${index}.md`;
    fs.writeFileSync(path.join(root, relative), `prefix ${index}\n`);
    git(["add", "--", relative]);
    git(["commit", "--quiet", "-m", `prefix ${index}`]);
    commits.push(git(["rev-parse", "HEAD"]));
  }

  return { root, git, baseRef, commits, candidateSha: commits.at(-1) };
}

function coverageCommand(statusBySha, checkedShas) {
  return (_executable, args) => {
    const refArgument = args.find((argument) => argument.startsWith("--candidate-ref=") || argument.startsWith("--ref="));
    const sha = refArgument.slice(refArgument.indexOf("=") + 1);
    if (args.includes("--print-web-runtime-files")) {
      checkedShas.push(sha);
      return { status: 0, stdout: JSON.stringify(["apps/web/src/page.tsx"]), stderr: "" };
    }
    return { status: statusBySha.get(sha) === "PASS" ? 0 : 1, stdout: "candidate validation result", stderr: "" };
  };
}

test("selects the latest passing prefix in a PASS → FAIL → PASS → FAIL history", () => {
  const history = createHistory(4);
  try {
    const [first, second, third, tip] = history.commits;
    const checked = [];
    const result = runCandidateCoverageGate({
      candidateSha: history.candidateSha,
      baseRef: history.baseRef,
      repositoryRoot: history.root,
      runCommand: coverageCommand(new Map([
        [first, "PASS"],
        [second, "FAIL"],
        [third, "PASS"],
        [tip, "FAIL"],
      ]), checked),
    });

    assert.equal(result.publishCandidateSha, third);
    assert.equal(result.blockedCandidateSha, tip);
    assert.equal(result.blockedAtSha, tip);
    assert.deepEqual(checked, [tip, third]);
    assert.equal(history.git(["rev-parse", "HEAD"]), tip);
  } finally {
    fs.rmSync(history.root, { recursive: true, force: true });
  }
});

test("bounds fallback candidate validations and checks the newest prefixes first", () => {
  const history = createHistory(9);
  try {
    const checked = [];
    assert.throws(() => runCandidateCoverageGate({
      candidateSha: history.candidateSha,
      baseRef: history.baseRef,
      repositoryRoot: history.root,
      runCommand: coverageCommand(new Map(), checked),
    }), /Final candidate behavioral and V8 validation failed/);

    assert.deepEqual(checked, [
      history.commits[8],
      history.commits[7],
      history.commits[6],
      history.commits[5],
      history.commits[4],
    ]);
    assert.equal(checked.length, MAX_FALLBACK_COVERAGE_VALIDATIONS + 1);
    assert.equal(history.git(["rev-parse", "HEAD"]), history.candidateSha);
  } finally {
    fs.rmSync(history.root, { recursive: true, force: true });
  }
});

test("skips divergent pre-merge commits and selects the latest publishable prefix without changing the checkout", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-prefix-merge-selection-"));
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const isAncestor = (ancestor, descendant) => spawnSync("git", ["merge-base", "--is-ancestor", ancestor, descendant], { cwd: root }).status === 0;
  const writeCommit = (file, contents, message) => {
    fs.writeFileSync(path.join(root, file), contents);
    git(["add", "--", file]);
    git(["commit", "--quiet", "-m", message]);
    return git(["rev-parse", "HEAD"]);
  };

  try {
    git(["init", "--quiet", "--initial-branch=main"]);
    git(["config", "core.autocrlf", "false"]);
    git(["config", "user.name", "Prefix selection test"]);
    git(["config", "user.email", "prefix-selection@example.invalid"]);
    fs.writeFileSync(path.join(root, "base.md"), "base\n");
    git(["add", "--", "base.md"]);
    git(["commit", "--quiet", "-m", "base"]);
    git(["branch", "remote-main"]);

    const divergentOne = writeCommit("local-one.md", "local one\n", "local before remote advance one");
    const divergentTwo = writeCommit("local-two.md", "local two\n", "local before remote advance two");
    git(["checkout", "--quiet", "remote-main"]);
    const remoteSha = writeCommit("remote.md", "remote\n", "remote advances");
    git(["checkout", "--quiet", "main"]);
    git(["merge", "--no-ff", "--no-edit", "remote-main"]);
    const mergeSha = git(["rev-parse", "HEAD"]);
    const latestPublishablePrefix = writeCommit("after-merge.md", "validated prefix\n", "post-merge valid lot");
    const candidateSha = writeCommit("tip.md", "blocked tip\n", "post-merge blocked lot");
    const foreignPath = "foreign files/Étranger.txt";
    fs.mkdirSync(path.dirname(path.join(root, foreignPath)), { recursive: true });
    fs.writeFileSync(path.join(root, foreignPath), "preserve me\n");

    assert.equal(isAncestor(remoteSha, divergentOne), false);
    assert.equal(isAncestor(remoteSha, divergentTwo), false);
    const checked = [];
    const result = runCandidateCoverageGate({
      candidateSha,
      baseRef: remoteSha,
      repositoryRoot: root,
      runCommand: coverageCommand(new Map([
        [candidateSha, "FAIL"],
        [latestPublishablePrefix, "PASS"],
        [mergeSha, "PASS"],
        [divergentOne, "PASS"],
        [divergentTwo, "PASS"],
      ]), checked),
    });

    assert.equal(result.publishCandidateSha, latestPublishablePrefix);
    assert.equal(result.blockedAtSha, candidateSha);
    assert.deepEqual(checked, [candidateSha, latestPublishablePrefix]);
    assert.equal(isAncestor(remoteSha, result.publishCandidateSha), true);
    assert.equal(git(["rev-parse", "HEAD"]), candidateSha);
    assert.equal(fs.readFileSync(path.join(root, foreignPath), "utf8"), "preserve me\n");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
