import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { assertSafeDirectoryRoot, assertSafeExternalPath, openRegularFileNoFollowSync, readFileNoFollow, readFileNoFollowSync, removeDirectoryIfUnchangedSync, resolveLexicalPathWithinRoot, resolvePathWithinRoot, unlinkIfUnchangedSync } from "./safe-paths.mjs";

test("opens only existing regular files and leaves ownership with the caller", () => {
  const root = fixture();
  try {
    const file = path.join(root, "reports", "report.json");
    const { descriptor, stat } = openRegularFileNoFollowSync(file);
    try { assert.equal(stat.isFile(), true); assert.equal(fs.readFileSync(descriptor, "utf8"), "{}\n"); }
    finally { fs.closeSync(descriptor); }
    assert.throws(() => openRegularFileNoFollowSync(path.join(root, "missing")), (error) => error.code === "ENOENT");
    assert.throws(() => openRegularFileNoFollowSync(root));
    assert.throws(() => fs.openSync(file, "wx"), (error) => error.code === "EEXIST");
    assert.equal(fs.readFileSync(file, "utf8"), "{}\n");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-safe-paths-"));
  fs.mkdirSync(path.join(root, "reports"), { recursive: true });
  fs.writeFileSync(path.join(root, "reports", "report.json"), "{}\n", "utf8");
  return root;
}

test("accepts a real root and a confined relative artifact", () => {
  const root = fixture();
  try {
    assert.equal(assertSafeDirectoryRoot(root), root);
    assert.equal(resolvePathWithinRoot(root, "reports/report.json"), path.join(root, "reports", "report.json"));
    assert.equal(assertSafeExternalPath(root), root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("rejects traversal and absolute paths at a relative boundary", () => {
  const root = fixture();
  try {
    assert.throws(() => resolvePathWithinRoot(root, "../outside.json"), /escapes its .* root/);
    assert.throws(() => resolvePathWithinRoot(root, path.resolve(root, "outside.json")), /escapes its .* root/);
    assert.throws(() => assertSafeExternalPath(`${root}/../outside.json`), /traversal/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("rejects symlinked roots and entries before filesystem access", (t) => {
  const root = fixture();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-safe-paths-outside-"));
  try {
    const linkedRoot = path.join(root, "linked-root");
    const linkedEntry = path.join(root, "reports", "linked.json");
    try {
      fs.symlinkSync(root, linkedRoot, "junction");
      fs.symlinkSync(path.join(outside, "outside.json"), linkedEntry, "file");
    } catch (error) {
      t.skip(`symlink fixtures unavailable on this platform: ${error.message}`);
      return;
    }
    assert.throws(() => assertSafeDirectoryRoot(linkedRoot), /symbolic-link|redirected/);
    assert.throws(() => resolvePathWithinRoot(root, "reports/linked.json"), /symbolic-link/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("reads bounded files through one no-follow descriptor and rejects disappeared or linked paths", async (t) => {
  const root = fixture();
  const file = path.join(root, "reports", "read.json");
  const linked = path.join(root, "reports", "linked-read.json");
  fs.writeFileSync(file, "safe\n");
  try {
    assert.equal(readFileNoFollowSync(file, { maxBytes: 16 }).bytes.toString(), "safe\n");
    assert.equal((await readFileNoFollow(file, { maxBytes: 16 })).bytes.toString(), "safe\n");
    assert.throws(() => readFileNoFollowSync(file, { maxBytes: 2 }), /exceeds/);
    assert.throws(() => readFileNoFollowSync(path.join(root, "missing")), (error) => error.code === "ENOENT");
    try { fs.symlinkSync(file, linked, "file"); }
    catch (error) { t.skip(`symlink fixtures unavailable on this platform: ${error.message}`); return; }
    assert.throws(() => readFileNoFollowSync(linked), /symbolic-link|changed while opening/);
    await assert.rejects(readFileNoFollow(linked), /symbolic-link|changed while opening/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("does not return data from a path replaced after open", () => {
  const root = fixture();
  const file = path.join(root, "reports", "replace.json");
  const backup = `${file}.original`;
  const foreign = path.join(root, "foreign.json");
  fs.writeFileSync(file, "original\n");
  fs.writeFileSync(foreign, "foreign\n");
  const lstat = fs.lstatSync;
  let substituted = false;
  try {
    fs.lstatSync = function patchedLstat(candidate, ...args) {
      if (!substituted && path.resolve(String(candidate)) === file) {
        substituted = true;
        fs.renameSync(file, backup);
        fs.symlinkSync(foreign, file, "file");
      }
      return lstat.call(this, candidate, ...args);
    };
    assert.throws(() => readFileNoFollowSync(file), /symbolic-link|changed while opening/);
    assert.equal(fs.readFileSync(foreign, "utf8"), "foreign\n");
  } finally {
    fs.lstatSync = lstat;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("refuses to delete a foreign replacement while retaining its contents", (t) => {
  const root = fixture();
  const target = path.join(root, "reports", "owned-link");
  const foreign = path.join(root, "foreign.txt");
  try {
    fs.writeFileSync(foreign, "foreign resource\n");
    try { fs.symlinkSync(foreign, target, "file"); }
    catch (error) { t.skip(`symlink fixtures unavailable on this platform: ${error.message}`); return; }
    const replacement = path.join(root, "replacement.txt");
    fs.writeFileSync(replacement, "replacement resource\n", { encoding: "utf8", flag: "wx", mode: 0o600 });
    const expected = fs.lstatSync(target);
    fs.renameSync(target, `${target}.original`);
    fs.renameSync(replacement, target);
    assert.equal(unlinkIfUnchangedSync(target, expected, { label: "test resource", allowSymlink: true }), false);
    assert.equal(readFileNoFollowSync(target).bytes.toString(), "replacement resource\n");
    assert.equal(readFileNoFollowSync(foreign).bytes.toString(), "foreign resource\n");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("refuses to delete a foreign directory substituted for an artifact candidate", () => {
  const root = fixture();
  const candidate = path.join(root, "reports", "candidate");
  const foreign = path.join(root, "foreign-candidate");
  fs.mkdirSync(candidate);
  fs.mkdirSync(foreign);
  fs.writeFileSync(path.join(foreign, "keep.txt"), "foreign directory\n");
  const expected = fs.lstatSync(candidate);
  try {
    fs.rmdirSync(candidate);
    fs.renameSync(foreign, candidate);
    assert.equal(removeDirectoryIfUnchangedSync(candidate, expected, { label: "test candidate" }), false);
    assert.equal(fs.readFileSync(path.join(candidate, "keep.txt"), "utf8"), "foreign directory\n");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("validates portable path syntax before resolving even nonexistent entries", () => {
  const root = fixture();
  try {
    assert.equal(resolveLexicalPathWithinRoot(root, "future\\report.json"), path.join(root, "future", "report.json"));
    for (const invalid of ["", "a\0b", "/absolute", "C:\\outside", "\\\\server\\share", "a/../outside"]) {
      assert.throws(() => resolveLexicalPathWithinRoot(root, invalid));
    }
    assert.throws(() => assertSafeDirectoryRoot(path.join(root, "missing")), /Unsafe/);
    assert.throws(() => assertSafeDirectoryRoot(path.join(root, "reports", "report.json")), /real directory/);
    assert.throws(() => assertSafeExternalPath("a/../b"), /traversal/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("removes only the unchanged file contents and directory identity", () => {
  const root = fixture();
  const file = path.join(root, "reports", "report.json");
  const directory = path.join(root, "reports");
  try {
    const flags = fs.constants.O_RDWR | (process.platform === "win32" ? 0 : (fs.constants.O_NOFOLLOW ?? 0));
    const descriptor = fs.openSync(file, flags);
    let stat;
    let original;
    try {
      stat = fs.fstatSync(descriptor);
      assert.equal(stat.isFile(), true);
      original = fs.readFileSync(descriptor);
      const replacement = Buffer.from("changed");
      fs.writeSync(descriptor, replacement, 0, replacement.length, 0);
      fs.ftruncateSync(descriptor, replacement.length);
    } finally { fs.closeSync(descriptor); }
    assert.equal(unlinkIfUnchangedSync(file, stat, { expectedBytes: original }), false);
    const changed = readFileNoFollowSync(file);
    assert.equal(changed.bytes.toString("utf8"), "changed");
    assert.equal(unlinkIfUnchangedSync(file, changed.stat, { expectedBytes: changed.bytes }), true);
    assert.equal(fs.existsSync(file), false);
    assert.equal(removeDirectoryIfUnchangedSync(directory, fs.lstatSync(directory)), true);
    assert.equal(fs.existsSync(directory), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("asynchronous bounded reads reject directories, oversized files and missing paths", async () => {
  const root = fixture();
  try {
    await assert.rejects(readFileNoFollow(root), /Unsafe/);
    await assert.rejects(readFileNoFollow(path.join(root, "reports", "report.json"), { maxBytes: 1 }), /exceeds/);
    await assert.rejects(readFileNoFollow(path.join(root, "missing")), { code: "ENOENT" });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
