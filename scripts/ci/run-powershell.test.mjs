import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import {
  buildPowerShellArguments,
  resolvePowerShellExecutable,
  runPowerShell,
} from "./run-powershell.mjs";

test("selects Windows PowerShell on Windows and PowerShell Core elsewhere", () => {
  assert.equal(resolvePowerShellExecutable({ platform: "win32" }), "powershell.exe");
  assert.equal(resolvePowerShellExecutable({ platform: "linux" }), "pwsh");
  assert.equal(resolvePowerShellExecutable({ platform: "darwin" }), "pwsh");
  assert.equal(resolvePowerShellExecutable({ platform: "win32", core: true }), "pwsh");
});

test("passes script paths and Unicode/space-containing arguments without shell parsing", () => {
  assert.deepEqual(buildPowerShellArguments([
    "scripts/checks/check_changed_quick.ps1",
    "-StagedOnly",
    "rapport été clair.txt",
  ]), [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    "scripts/checks/check_changed_quick.ps1", "-StagedOnly", "rapport été clair.txt",
  ]);
  assert.throws(() => buildPowerShellArguments([]), /Usage:/);
});

test("invokes the platform shell directly and preserves its exit code", async () => {
  const calls = [];
  const result = await runPowerShell(["scripts/ci/pre_commit_guard.ps1", "-Mode", "FULL"], {
    platform: "darwin",
    cwd: "/repo",
    spawnImpl: (command, args, options) => {
      calls.push({ command, args, options });
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 7, null));
      return child;
    },
  });
  assert.equal(result.code, 7);
  assert.equal(calls[0].command, "pwsh");
  assert.deepEqual(calls[0].args.slice(-3), ["scripts/ci/pre_commit_guard.ps1", "-Mode", "FULL"]);
  assert.equal(calls[0].options.shell, false);
  assert.equal(calls[0].options.cwd, "/repo");
});
