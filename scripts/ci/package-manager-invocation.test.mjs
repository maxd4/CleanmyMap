import assert from "node:assert/strict";
import process from "node:process";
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
  assert.throws(() => packageManagerInvocation({
    name: "npx", platform: "win32", executable: "npx.cmd", packageManagerCliPath: "", fileExists: () => false,
  }), /PACKAGE_MANAGER_CLI_UNAVAILABLE/);
});

test("Windows npx derives an absolute sibling CLI from npm_execpath on any host", () => {
  const previous = process.env.npm_execpath;
  process.env.npm_execpath = "C:\\Node\\node_modules\\npm\\bin\\npm-cli.js";
  try {
    assert.deepEqual(packageManagerInvocation({
      name: "npx", platform: "win32", nodeExecutable: "C:\\Node\\node.exe", executable: "npx.cmd",
    }), {
      executable: "C:\\Node\\node.exe",
      prefixArgs: ["C:\\Node\\node_modules\\npm\\bin\\npx-cli.js"],
    });
  } finally {
    if (previous === undefined) delete process.env.npm_execpath;
    else process.env.npm_execpath = previous;
  }
});

test("Windows npm and npx fallback paths use win32 composition and retain the Node launcher", () => {
  const checked = [];
  for (const [name, executable, cliName] of [["npm", "npm.cmd", "npm-cli.js"], ["npx", "npx.cmd", "npx-cli.js"]]) {
    const invocation = packageManagerInvocation({
      name,
      platform: "win32",
      nodeExecutable: "C:\\Node\\node.exe",
      executable,
      packageManagerCliPath: "",
      fileExists: (candidate) => { checked.push(candidate); return true; },
    });
    assert.deepEqual(invocation, {
      executable: "C:\\Node\\node.exe",
      prefixArgs: [`C:\\Node\\node_modules\\npm\\bin\\${cliName}`],
    });
  }
  assert.deepEqual(checked, [
    "C:\\Node\\node_modules\\npm\\bin\\npm-cli.js",
    "C:\\Node\\node_modules\\npm\\bin\\npx-cli.js",
  ]);
});
