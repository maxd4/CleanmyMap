import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const hookPath = path.join(repositoryRoot, ".githooks", "commit-msg");

function resolveHookShell() {
  if (process.platform !== "win32") return { executable: "sh", pathEntries: [] };
  let gitRoot = null;
  for (const directory of process.env.PATH?.split(path.delimiter) ?? []) {
    if (!existsSync(path.join(directory, "git.exe"))) continue;
    let candidate = path.resolve(directory);
    for (let depth = 0; depth < 4; depth += 1) {
      if (existsSync(path.join(candidate, "bin", "sh.exe"))) {
        gitRoot = candidate;
        break;
      }
      candidate = path.dirname(candidate);
    }
    if (gitRoot) break;
  }
  if (!gitRoot) throw new Error("Git for Windows sh.exe was not found on PATH");
  return {
    executable: path.join(gitRoot, "bin", "sh.exe"),
    pathEntries: [path.join(gitRoot, "usr", "bin")],
  };
}

function runHook(message) {
  const directory = mkdtempSync(path.join(tmpdir(), "cleanmymap-commit-msg-"));
  try {
    const messagePath = path.join(directory, "COMMIT_EDITMSG");
    writeFileSync(messagePath, message, "utf8");
    const shell = resolveHookShell();
    const result = spawnSync(shell.executable, [hookPath, messagePath], {
      cwd: repositoryRoot,
      encoding: "utf8",
      windowsHide: true,
      env: { ...process.env, PATH: [...shell.pathEntries, process.env.PATH ?? ""].join(path.delimiter) },
    });
    return result;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("commit-msg rejects a missing attribution trailer with the publication instruction", () => {
  const result = runHook("fix: example\n\nNo intent trailer\n");

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /CleanMyMap-Attribution-Intent/);
  assert.match(result.stderr, /npm run publish:main/);
});

test("commit-msg accepts one UUID attribution trailer, including CRLF messages", () => {
  const result = runHook("fix: example\r\n\r\nCleanMyMap-Attribution-Intent: 00000000-0000-4000-8000-000000000001\r\n");

  assert.equal(result.status, 0, result.stderr);
});

test("commit-msg rejects duplicate attribution trailers", () => {
  const result = runHook([
    "fix: example",
    "",
    "CleanMyMap-Attribution-Intent: 00000000-0000-4000-8000-000000000001",
    "CleanMyMap-Attribution-Intent: 00000000-0000-4000-8000-000000000002",
    "",
  ].join("\n"));

  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /unique trailer/);
});

test("commit-msg rejects a malformed UUID trailer", () => {
  const result = runHook("fix: example\n\nCleanMyMap-Attribution-Intent: not-a-uuid\n");

  assert.equal(result.status, 1, result.stderr);
});

test("the tracked hook is an executable POSIX shell script", () => {
  const source = readFileSync(hookPath, "utf8");
  assert.match(source, /^#!\/bin\/sh\n/);
  assert.doesNotMatch(source, /^\s*(?:awk|sed|grep|node|npm|npx)\s/m);
});
