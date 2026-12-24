import assert from "node:assert/strict";
import test from "node:test";
import { packageManagerInvocation } from "./package-manager-invocation.mjs";

test("POSIX package managers stay direct and Windows npm wrappers use Node CLI without a shell", () => {
  assert.deepEqual(packageManagerInvocation({ name: "npm", platform: "linux" }), { executable: "npm", prefixArgs: [] });
  assert.deepEqual(packageManagerInvocation({
    name: "npm", platform: "win32", nodeExecutable: "C:\\Node\\node.exe", executable: "npm.cmd",
    packageManagerCliPath: "C:\\Node\\node_modules\\npm\\bin\\npm-cli.js", fileExists: () => true,
  }), {
    executable: "C:\\Node\\node.exe",
    prefixArgs: ["C:\\Node\\node_modules\\npm\\bin\\npm-cli.js"],
  });
});

test("Windows npx resolves its sibling CLI and refuses missing adapters instead of using a shell", () => {
  const invocation = packageManagerInvocation({
    name: "npx", platform: "win32", nodeExecutable: "C:\\Node\\node.exe", executable: "npx.cmd",
    packageManagerCliPath: "C:\\Node\\node_modules\\npm\\bin\\npm-cli.js",
    fileExists: (candidate) => candidate.endsWith("npx-cli.js"),
  });
  assert.deepEqual(invocation, {
    executable: "C:\\Node\\node.exe",
    prefixArgs: ["C:\\Node\\node_modules\\npm\\bin\\npx-cli.js"],
  });
  assert.throws(() => packageManagerInvocation({ name: "npx", platform: "win32", executable: "npx.cmd", fileExists: () => false }), /PACKAGE_MANAGER_CLI_UNAVAILABLE/);
});
