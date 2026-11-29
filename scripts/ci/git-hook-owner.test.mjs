import assert from "node:assert/strict";
import test from "node:test";
import {
  findGitAncestorPid,
  parseProcessTable,
  readProcessTable,
} from "./git-hook-owner.mjs";

test("resolves a Git process through npm and PowerShell children", () => {
  const processes = [
    { pid: 80, ppid: 1, name: "git.exe" },
    { pid: 81, ppid: 80, name: "sh.exe" },
    { pid: 82, ppid: 81, name: "npm.exe" },
    { pid: 83, ppid: 82, name: "pwsh.exe" },
  ];
  assert.equal(findGitAncestorPid(processes, 82), 80);
  assert.equal(findGitAncestorPid(processes, 83), 80);
});

test("parses POSIX and Windows process listings and fails closed without a Git ancestor", () => {
  assert.deepEqual(parseProcessTable("  31  20 git\n  32  31 pwsh\n", "linux"), [
    { pid: 31, ppid: 20, name: "git" },
    { pid: 32, ppid: 31, name: "pwsh" },
  ]);
  assert.deepEqual(parseProcessTable('[{"ProcessId":31,"ParentProcessId":20,"Name":"git.exe"}]', "win32"), [
    { pid: 31, ppid: 20, name: "git.exe" },
  ]);
  assert.equal(findGitAncestorPid([{ pid: 42, ppid: 1, name: "node" }], 42), 0);
});

test("uses platform-native process inventory commands", () => {
  const commands = [];
  const execFileSyncImpl = (command, args) => {
    commands.push({ command, args });
    return "[]";
  };
  readProcessTable({ platform: "darwin", execFileSyncImpl });
  readProcessTable({ platform: "linux", execFileSyncImpl });
  readProcessTable({ platform: "win32", execFileSyncImpl });
  assert.deepEqual(commands.map(({ command }) => command), ["ps", "ps", "powershell.exe"]);
});
