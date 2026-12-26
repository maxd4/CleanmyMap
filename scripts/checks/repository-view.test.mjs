import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  createFilesystemRepositoryView,
  createGitRepositoryView,
  createIndexRepositoryView,
  partitionGitBlobBatches,
} from "./repository-view.mjs";

function writeFile(root, relativePath, content) {
  const target = path.join(root, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function createRecordingGitExecutor() {
  const batches = [];
  const commands = [];
  const gitExecutor = (command, args, options) => {
    commands.push(args);
    if (args[0] === "cat-file" && args[1] === "--batch") {
      batches.push(Buffer.from(options.input));
    }
    return execFileSync(command, args, options);
  };
  return { batches, commands, gitExecutor };
}

test("Git repository view reads the committed tree and ignores dirty/untracked files", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-repository-view-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFile(root, "README.md", "committed\n");
  writeFile(root, "documentation/active.md", "active\n");
  execFileSync("git", ["add", "--", "."], { cwd: root });
  execFileSync("git", [
    "-c", "user.name=Codex test", "-c", "user.email=codex-test",
    "commit", "-qm", "fixture",
  ], { cwd: root });
  const ref = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

  writeFile(root, "README.md", "dirty\n");
  writeFile(root, "documentation/parallel.md", "parallel\n");

  const gitView = createGitRepositoryView(ref, root);
  assert.equal(gitView.readText("README.md"), "committed\n");
  assert.equal(gitView.exists("documentation/active.md"), true);
  assert.equal(gitView.exists("documentation/parallel.md"), false);
  assert.deepEqual(gitView.rootFiles(), ["README.md"]);
  assert.deepEqual(gitView.rootDirectories(), ["documentation"]);
  assert.deepEqual(gitView.listPathsUnder("documentation"), ["documentation/active.md"]);

  const filesystemView = createFilesystemRepositoryView(root);
  assert.equal(filesystemView.readText("README.md"), "dirty\n");
  assert.equal(filesystemView.exists("documentation/parallel.md"), true);
});

test("Git repository view gives large tracked-tree listings a bounded output buffer", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-repository-view-large-tree-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let observedBuffer = 0;
  const output = Buffer.from(`${"x".repeat(1_048_727)}\0`, "utf8");
  const gitExecutor = (_command, args, options) => {
    assert.equal(args[0], "ls-tree");
    observedBuffer = options.maxBuffer;
    return output;
  };
  const view = createGitRepositoryView("candidate", root, { gitExecutor });
  assert.deepEqual(view.listFiles(), []);
  assert.ok(observedBuffer >= output.length);
  assert.ok(observedBuffer <= 32 * 1024 * 1024);
});

test("filesystem repository view excludes ignored local artifacts while retaining tracked files", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-repository-view-ignored-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFile(root, ".gitignore", "tmp/\n");
  writeFile(root, "README.md", "tracked\n");
  writeFile(root, "tmp/generated.log", "local\n");

  const view = createFilesystemRepositoryView(root);
  assert.deepEqual(view.listFiles(), [".gitignore", "README.md"]);
  assert.deepEqual(view.rootDirectories(), []);
  assert.equal(view.exists("tmp/generated.log"), false);
});

test("Git repository view reads bounded blob batches without leaving the ref", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-repository-view-batches-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFile(root, "README.md", "one");
  writeFile(root, "documentation/active.md", "two");
  writeFile(root, "src/entry.ts", "three");
  execFileSync("git", ["add", "--", "."], { cwd: root });
  execFileSync("git", [
    "-c", "user.name=Codex test", "-c", "user.email=codex-test",
    "commit", "-qm", "bounded batches",
  ], { cwd: root });
  const ref = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

  writeFile(root, "README.md", "dirty README\n");
  writeFile(root, "documentation/untracked.md", "untracked\n");

  const forcedBatches = partitionGitBlobBatches([
    { objectId: "one", size: 3 },
    { objectId: "two", size: 3 },
    { objectId: "three", size: 5 },
  ], 6);
  assert.deepEqual(forcedBatches.map(({ contentBytes }) => contentBytes), [6, 5]);

  const recorder = createRecordingGitExecutor();
  const gitView = createGitRepositoryView(ref, root, { batchContentTargetBytes: 6, gitExecutor: recorder.gitExecutor });
  assert.deepEqual(gitView.listFiles(), ["README.md", "documentation/active.md", "src/entry.ts"]);
  assert.equal(recorder.batches.length, 0);
  assert.equal(gitView.readText("README.md"), "one");
  assert.equal(gitView.readText("documentation/active.md"), "two");
  assert.equal(gitView.readText("src/entry.ts"), "three");
  assert.deepEqual(recorder.batches.map((input) => input.toString("utf8").trim().split(/\r?\n/).length), [2, 1]);
  assert.equal(gitView.exists("documentation/untracked.md"), false);
  assert.equal(gitView.isFile("documentation/untracked.md"), false);
  assert.equal(gitView.isDirectory("documentation"), true);
  assert.deepEqual(gitView.rootFiles(), ["README.md"]);
  assert.deepEqual(gitView.rootDirectories(), ["documentation", "src"]);
  assert.deepEqual(gitView.listPathsUnder("documentation"), ["documentation/active.md"]);

  const filesystemView = createFilesystemRepositoryView(root);
  assert.equal(filesystemView.readText("README.md"), "dirty README\n");
  assert.equal(filesystemView.exists("documentation/untracked.md"), true);
});

test("index repository view reads only staged content and ignores dirty/untracked files", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-repository-index-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFile(root, "README.md", "committed\n");
  writeFile(root, "documentation/active.md", "active\n");
  execFileSync("git", ["add", "--", "."], { cwd: root });
  execFileSync("git", [
    "-c", "user.name=Codex test", "-c", "user.email=codex-test",
    "commit", "-qm", "index fixture",
  ], { cwd: root });

  writeFile(root, "README.md", "dirty\n");
  writeFile(root, "documentation/active.md", "staged\n");
  writeFile(root, "documentation/untracked.md", "untracked\n");
  execFileSync("git", ["add", "--", "documentation/active.md"], { cwd: root });

  const indexView = createIndexRepositoryView(root);
  assert.equal(indexView.readText("README.md"), "committed\n");
  assert.equal(indexView.readText("documentation/active.md"), "staged\n");
  assert.equal(indexView.blobId("documentation/active.md"), execFileSync("git", ["rev-parse", ":documentation/active.md"], { cwd: root, encoding: "utf8" }).trim());
  assert.equal(indexView.exists("documentation/untracked.md"), false);
  assert.deepEqual(indexView.listPathsUnder("documentation"), [
    "documentation/active.md",
  ]);
});

test("index repository view reads staged blobs in batches instead of spawning once per file", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-repository-index-batches-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  for (let index = 0; index < 12; index += 1) writeFile(root, `apps/web/supabase/migrations/${index}.sql`, `select ${index};\n`);
  execFileSync("git", ["add", "--", "."], { cwd: root });
  execFileSync("git", ["-c", "user.name=Codex test", "-c", "user.email=codex-test", "commit", "-qm", "index batch fixture"], { cwd: root });
  const recorder = createRecordingGitExecutor();
  const view = createIndexRepositoryView(root, { gitExecutor: recorder.gitExecutor });

  assert.equal(view.listFiles("apps/web/supabase/migrations").length, 12);
  assert.equal(view.readText("apps/web/supabase/migrations/0.sql"), "select 0;\n");
  assert.equal(recorder.commands.filter((args) => args[0] === "show").length, 0);
  assert.equal(recorder.commands.filter((args) => args[0] === "cat-file" && args[1].startsWith("--batch-check=")).length, 1);
  assert.equal(recorder.batches.length, 1);
  assert.equal(recorder.batches[0].toString("utf8").trim().split(/\r?\n/).length, 12);
});

test("Git repository view opens trees above 64 MiB and reads blobs lazily from the commit", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-repository-view-lazy-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  execFileSync("git", ["init", "-q"], { cwd: root });
  const largeContent = Buffer.alloc(65 * 1024 * 1024, 65);
  writeFile(root, "large.bin", largeContent);
  writeFile(root, "src/entry.ts", "export const committed = true;\n");
  execFileSync("git", ["add", "--", "."], { cwd: root });
  execFileSync("git", [
    "-c", "user.name=Codex test", "-c", "user.email=codex-test",
    "commit", "-qm", "lazy blobs",
  ], { cwd: root });
  const ref = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

  writeFile(root, "src/entry.ts", "dirty = true;\n");
  writeFile(root, "untracked.ts", "export const untracked = true;\n");

  const recorder = createRecordingGitExecutor();
  const gitView = createGitRepositoryView(ref, root, {
    batchContentTargetBytes: 32 * 1024 * 1024,
    gitExecutor: recorder.gitExecutor,
  });
  assert.equal(gitView.exists("large.bin"), true);
  assert.equal(recorder.batches.length, 0);
  assert.equal(gitView.readText("src/entry.ts"), "export const committed = true;\n");
  assert.equal(recorder.batches.length, 1);
  assert.equal(recorder.batches[0].toString("utf8").trim().split(/\r?\n/).length, 1);
  assert.equal(gitView.readBinary("large.bin").length, largeContent.length);
  assert.equal(recorder.batches.length, 2);
  assert.equal(recorder.batches[1].toString("utf8").trim().split(/\r?\n/).length, 1);
  assert.equal(gitView.exists("untracked.ts"), false);
  assert.equal(gitView.readText("src/entry.ts"), "export const committed = true;\n");
});
