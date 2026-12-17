import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

import { nodeCoverageCommands, runNodeCoverage } from "./run-node-coverage.mjs";

test("Node coverage preflight runs before c8 and publication with the canonical command", () => {
  assert.deepEqual(nodeCoverageCommands({ c8Executable: "c8-test", npmExecutable: "npm-test" }), [{
    executable: "c8-test",
    args: [
      "--all",
      "--src", "scripts",
      "--src", "apps/web/scripts",
      "--exclude", "scripts/**/*.test.*",
      "--exclude", "apps/web/scripts/**/*.test.*",
      "--exclude", "scripts/coverage/**",
      "--exclude", "apps/web/scripts/coverage/**",
      "--reporter=lcov",
      "--reporter=json-summary",
      "--reports-dir=scripts/coverage",
      "npm-test",
      "run",
      "test:scripts",
    ],
  }]);
  if (process.platform === "win32") {
    const [defaultCommand] = nodeCoverageCommands();
    assert.equal(defaultCommand.executable, process.execPath);
    const require = createRequire(import.meta.url);
    assert.equal(defaultCommand.args[0], path.join(path.dirname(require.resolve("c8/package.json")), "bin", "c8.js"));
  }
});

test("Node coverage failure in preflight prevents c8, test:scripts, and publication", () => {
  const calls = [];
  const result = runNodeCoverage({
    spawn: (...args) => {
      calls.push(args);
      return { status: 0 };
    },
    candidateIdentity: () => {
      throw new Error("Git worktree candidate inventory failed");
    },
    c8Executable: "c8-test",
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  });
  assert.equal(result, 1);
  assert.equal(calls.length, 0);
});

test("suspended Node coverage runs the behavioral suite with exact candidate identity", () => {
  const calls = [];
  const identity = {
    version: 1,
    method: "git-tree-v1",
    candidateSha: "a".repeat(40),
    candidateScope: "CI_CANDIDATE",
    scope: "node",
    sourceTreeSha: "b".repeat(40),
    relevantDirtyFiles: [],
    verified: true,
  };
  const spawn = (executable, args, options) => {
    calls.push({ executable, args, options });
    return { status: 0 };
  };

  assert.equal(runNodeCoverage({
    spawn,
    candidateIdentity: () => identity,
    c8Executable: "c8-test",
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  }), 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].executable, "npm-test");
  assert.deepEqual(calls[0].args, ["run", "test:scripts"]);
  assert.deepEqual(JSON.parse(calls[0].options.env.CMM_COVERAGE_CANDIDATE_IDENTITY), identity);
});

test("Windows Node coverage invokes the npm CLI through Node instead of spawning npm.cmd", () => {
  const calls = [];
  const identity = {
    version: 1,
    method: "git-tree-v1",
    candidateSha: "a".repeat(40),
    candidateScope: "CI_CANDIDATE",
    scope: "node",
    sourceTreeSha: "b".repeat(40),
    relevantDirtyFiles: [],
    verified: true,
  };
  assert.equal(runNodeCoverage({
    spawn: (executable, args, options) => { calls.push({ executable, args, options }); return { status: 0 }; },
    candidateIdentity: () => identity,
    nodeExecutable: "node-test.exe",
    npmExecutable: "npm.cmd",
    npmCliPath: "npm-cli-test.js",
    platform: "win32",
  }), 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].executable, "node-test.exe");
  assert.deepEqual(calls[0].args, ["npm-cli-test.js", "run", "test:scripts"]);
  const [coverageCommand] = nodeCoverageCommands({
    c8Executable: "c8-test",
    npmExecutable: "npm.cmd",
    npmCliPath: "npm-cli-test.js",
    nodeExecutable: "node-test.exe",
    platform: "win32",
  });
  assert.deepEqual(coverageCommand.args.slice(-4), ["node-test.exe", "npm-cli-test.js", "run", "test:scripts"]);
});

test("Windows Node coverage reports a missing npm CLI without attempting npm.cmd", () => {
  const calls = [];
  assert.equal(runNodeCoverage({
    spawn: (...args) => { calls.push(args); return { status: 0 }; },
    candidateIdentity: () => ({ verified: true }),
    nodeExecutable: path.join(process.cwd(), "missing-node.exe"),
    npmExecutable: "npm.cmd",
    npmCliPath: null,
    platform: "win32",
  }), 1);
  assert.equal(calls.length, 0);
});

test("active Node coverage instruments the behavioral suite and writes publication proof", () => {
  const calls = [];
  assert.equal(runNodeCoverage({
    spawn: (executable, args) => { calls.push({ executable, args }); return { status: 0 }; },
    candidateIdentity: () => null,
    coveragePolicy: { suspension: { active: false } },
    c8Executable: "c8-test",
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  }), 0);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].executable, "c8-test");
  assert.ok(calls[0].args.includes("test:scripts"));
  assert.deepEqual(calls[1], { executable: "node-test", args: ["scripts/checks/write-coverage-publication-proof.mjs", "--scope=node"] });
});

test("Node WORKTREE_LIVE diagnostics run without being promoted to exact proof", () => {
  const calls = [];
  const identity = {
    version: 1,
    method: "git-tree-v1",
    candidateSha: "a".repeat(40),
    candidateScope: "WORKTREE",
    scope: "node",
    sourceTreeSha: "b".repeat(40),
    relevantDirtyFiles: ["scripts/ci/dirty.mjs"],
    verified: false,
  };
  assert.equal(runNodeCoverage({
    spawn: (...args) => {
      calls.push(args);
      return { status: 0 };
    },
    candidateIdentity: () => identity,
    c8Executable: "c8-test",
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  }), 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2].env.CMM_COVERAGE_CANDIDATE_IDENTITY, undefined);
});

test("Node behavioral test failures remain blocking during the V8 suspension", () => {
  assert.equal(runNodeCoverage({
    spawn: () => ({ status: 2 }),
    candidateIdentity: () => null,
    npmExecutable: "npm-test",
  }), 2);
});

test("Node informative --measure mode produces coverage and proof even during suspension", () => {
  const calls = [];
  assert.equal(runNodeCoverage({
    spawn: (executable, args) => { calls.push({ executable, args }); return { status: 0 }; },
    candidateIdentity: () => null,
    coveragePolicy: { suspension: { active: true } },
    measure: true,
    c8Executable: "c8-test",
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  }), 0);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].executable, "c8-test");
  assert.deepEqual(calls[1], { executable: "node-test", args: ["scripts/checks/write-coverage-publication-proof.mjs", "--scope=node"] });
});
