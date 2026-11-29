import assert from "node:assert/strict";
import test from "node:test";
import {
  parsePosixProcessInventory,
  readProcessInventory,
  redactCommandLine,
} from "./report-local-dev-processes.mjs";

test("parses POSIX process columns while retaining the command arguments", () => {
  assert.deepEqual(parsePosixProcessInventory(
    "  102  91 node /repo/scripts/dev/dev-with-fallback-port.mjs --port 3010\n  103 102 next next dev --hostname 127.0.0.1\n",
  ), [
    { ProcessId: 102, ParentProcessId: 91, Name: "node", CommandLine: "/repo/scripts/dev/dev-with-fallback-port.mjs --port 3010" },
    { ProcessId: 103, ParentProcessId: 102, Name: "next", CommandLine: "next dev --hostname 127.0.0.1" },
  ]);
});

test("uses the native ps dialect on Linux and macOS", () => {
  const calls = [];
  const execFileSyncImpl = (command, args) => {
    calls.push({ command, args });
    return "12 1 node node next dev\n";
  };
  assert.equal(readProcessInventory({ platform: "linux", execFileSyncImpl })[0].ProcessId, 12);
  assert.equal(readProcessInventory({ platform: "darwin", execFileSyncImpl })[0].ProcessId, 12);
  assert.deepEqual(calls, [
    { command: "ps", args: ["-eo", "pid=,ppid=,comm=,args="] },
    { command: "ps", args: ["-axo", "pid=,ppid=,comm=,args="] },
  ]);
});

test("redacts secrets from local command-line diagnostics", () => {
  const apiKey = ["sk", "_live", "123"].join("");
  const queryKey = ["to", "ken"].join("");
  const queryValue = ["abc", "123"].join("");
  const redactedUrl = `https://example.test/?${queryKey}=[REDACTED]`;
  assert.equal(
    redactCommandLine(`node server.js --api-key=${apiKey} https://example.test/?${queryKey}=${queryValue}`),
    `node server.js --api-key=[REDACTED] ${redactedUrl}`,
  );
});
