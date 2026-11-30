import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { gitExecutable } from "./git-executable.mjs";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LOCK_MODULE_URL = pathToFileURL(path.join(REPOSITORY_ROOT, "scripts/ci/publication-finalization-lock.mjs")).href;
const GIT_MODULE_URL = pathToFileURL(path.join(REPOSITORY_ROOT, "scripts/ci/git-executable.mjs")).href;

function git(root, args, options = {}) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
}

function runNode(script, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ["ignore", "pipe", "pipe"], ...options });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("three independent processes commit during long validation, preserve foreign staging, and race pushes safely", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-three-writers-"));
  const bare = `${root}-remote.git`;
  const hooks = path.join(root, "test-hooks");
  const ready = path.join(root, "long-validation-ready");
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(bare, { recursive: true, force: true });
  });
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(hooks);
  git(root, ["init", "--quiet", "--initial-branch=main"]);
  git(root, ["config", "user.name", "Three Writer Test"]);
  git(root, ["config", "user.email", "three-writers@example.invalid"]);
  git(root, ["config", "core.hooksPath", hooks]);
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  git(root, ["add", "README.md"]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  const baseSha = git(root, ["rev-parse", "HEAD"]);
  git(root, ["init", "--bare", "--quiet", bare]);
  git(root, ["remote", "add", "origin", bare]);
  git(root, ["push", "--quiet", "origin", "main"]);
  fs.writeFileSync(path.join(root, "foreign-staged.txt"), "staged by an unrelated writer\n");
  git(root, ["add", "--", "foreign-staged.txt"]);

  const workerPath = path.join(root, "writer.mjs");
  fs.writeFileSync(workerPath, `
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { acquirePublicationFinalizationLock } from ${JSON.stringify(LOCK_MODULE_URL)};
import { gitExecutable } from ${JSON.stringify(GIT_MODULE_URL)};
const root = process.env.TEST_REPOSITORY_ROOT;
const name = process.argv[2];
const gate = process.argv[3];
const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
const git = (args, extra = {}) => execFileSync(gitExecutable(), args, { cwd: root, env: { ...env, ...extra }, stdio: "ignore" });
if (gate === "slow") {
  const deadline = Date.now() + 10000;
  while (!fs.existsSync(process.env.TEST_LONG_VALIDATION_READY) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  if (!fs.existsSync(process.env.TEST_LONG_VALIDATION_READY)) throw new Error("timed out waiting for independent commits");
  let count = 0;
  while (count < 3 && Date.now() < deadline) {
    count = Number(execFileSync(gitExecutable(), ["rev-list", "--count", "HEAD"], { cwd: root, encoding: "utf8" }).trim());
    if (count < 3) await new Promise((resolve) => setTimeout(resolve, 20));
  }
  if (count < 3) throw new Error("long validation prevented independent writers from committing (observed " + count + ")");
  fs.writeFileSync(process.env.TEST_LONG_VALIDATION_READY, "validated-after-other-writers");
}
const indexPath = path.join(root, ".writer-" + name + ".index");
const indexEnv = { GIT_INDEX_FILE: indexPath };
git(["read-tree", "HEAD"], indexEnv);
fs.writeFileSync(path.join(root, name + ".txt"), name + " owned content\\n");
git(["add", "--", name + ".txt"], indexEnv);
const lock = acquirePublicationFinalizationLock({ repositoryRoot: root, candidateSha: name });
try {
  process.env.CMM_FINALIZATION_LOCK_TOKEN = lock.token;
  git(["read-tree", "HEAD"], indexEnv);
  git(["add", "--", name + ".txt"], indexEnv);
  git(["-c", "user.name=Three Writer Test", "-c", "user.email=three-writers@example.invalid", "commit", "--quiet", "-m", name], indexEnv);
} finally {
  lock.release();
}
`);

  const workerEnv = { ...process.env, TEST_REPOSITORY_ROOT: root, GIT_OPTIONAL_LOCKS: "0" };
  const longWriter = runNode(workerPath, ["writer-c", "slow"], { cwd: root, env: { ...workerEnv, TEST_LONG_VALIDATION_READY: ready } });
  const writers = [
    runNode(workerPath, ["writer-a", "fast"], { cwd: root, env: workerEnv }),
    runNode(workerPath, ["writer-b", "fast"], { cwd: root, env: workerEnv }),
  ];
  const fastResults = await Promise.all(writers);
  assert.deepEqual(fastResults.map(({ code }) => code), [0, 0], JSON.stringify(fastResults));
  fs.writeFileSync(ready, "independent writers committed");
  const slowResult = await longWriter;
  assert.equal(slowResult.code, 0, `${slowResult.stdout}\n${slowResult.stderr}`);
  assert.equal(git(root, ["rev-list", "--count", "HEAD"]), "4");
  const stagedAfterCommits = git(root, ["diff", "--cached", "--name-only"]).split(/\r?\n/).filter(Boolean);
  assert.ok(stagedAfterCommits.includes("foreign-staged.txt"));
  const writerCommits = git(root, ["rev-list", "--reverse", `${baseSha}..HEAD`]).split(/\r?\n/).filter(Boolean);
  assert.equal(writerCommits.length, 3);
  for (const commitSha of writerCommits) {
    const committedPaths = git(root, ["diff-tree", "--no-commit-id", "--name-only", "-r", commitSha]).split(/\r?\n/).filter(Boolean);
    assert.equal(committedPaths.length, 1);
    assert.match(committedPaths[0], /^writer-[abc]\.txt$/);
    assert.notEqual(committedPaths[0], "foreign-staged.txt");
  }

  const pushWorkerPath = path.join(root, "push-worker.mjs");
  fs.writeFileSync(pushWorkerPath, `
import { spawnSync } from "node:child_process";
import { gitExecutable } from ${JSON.stringify(GIT_MODULE_URL)};
const run = (args) => spawnSync(gitExecutable(), args, { cwd: process.env.TEST_REPOSITORY_ROOT, encoding: "utf8" });
for (let attempt = 0; attempt < 4; attempt += 1) {
  const fetch = run(["fetch", "origin", "main"]);
  if (fetch.status !== 0) { process.stderr.write(fetch.stderr || "fetch failed"); process.exit(fetch.status ?? 1); }
  const remote = run(["rev-parse", "origin/main"]);
  const head = run(["rev-parse", "HEAD"]);
  if (remote.status !== 0 || head.status !== 0) process.exit(2);
  if (remote.stdout.trim() === head.stdout.trim()) process.exit(0);
  const ancestor = run(["merge-base", "--is-ancestor", remote.stdout.trim(), head.stdout.trim()]);
  if (ancestor.status !== 0) { process.stderr.write("remote advanced incompatibly"); process.exit(3); }
  const push = run(["push", "origin", "HEAD:refs/heads/main"]);
  if (push.status === 0) process.exit(0);
}
process.stderr.write("push remained contended after bounded retries");
process.exit(1);
`);
  const pushResults = await Promise.all([
    runNode(pushWorkerPath, [], { cwd: root, env: workerEnv }),
    runNode(pushWorkerPath, [], { cwd: root, env: workerEnv }),
  ]);
  assert.deepEqual(pushResults.map(({ code }) => code), [0, 0], JSON.stringify(pushResults));
  assert.equal(git(bare, ["rev-parse", "refs/heads/main"]), git(root, ["rev-parse", "HEAD"]));
  assert.equal(git(root, ["rev-parse", "HEAD^" ]).length, 40);
  assert.equal(baseSha.length, 40);
});

test("a process interrupted while holding the publication lock is recovered only after exit", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-lock-interruption-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, ["init", "--quiet", "--initial-branch=main"]);
  const workerPath = path.join(root, "interrupt.mjs");
  fs.writeFileSync(workerPath, `
import { acquirePublicationFinalizationLock } from ${JSON.stringify(LOCK_MODULE_URL)};
const lock = acquirePublicationFinalizationLock({ repositoryRoot: process.env.TEST_REPOSITORY_ROOT, candidateSha: "interrupted" });
console.log(lock.file);
`);
  const interrupted = await runNode(workerPath, [], { cwd: root, env: { ...process.env, TEST_REPOSITORY_ROOT: root } });
  assert.equal(interrupted.code, 0, interrupted.stderr);
  const recoveredWorker = path.join(root, "recover.mjs");
  fs.writeFileSync(recoveredWorker, `
import { acquirePublicationFinalizationLock } from ${JSON.stringify(LOCK_MODULE_URL)};
const lock = acquirePublicationFinalizationLock({ repositoryRoot: process.env.TEST_REPOSITORY_ROOT, candidateSha: "recovered", timeoutMs: 5000 });
console.log(lock.owner.candidateSha);
lock.release();
`);
  const recovered = await runNode(recoveredWorker, [], { cwd: root, env: { ...process.env, TEST_REPOSITORY_ROOT: root } });
  assert.equal(recovered.code, 0, recovered.stderr);
  assert.match(recovered.stdout, /recovered/);
});
