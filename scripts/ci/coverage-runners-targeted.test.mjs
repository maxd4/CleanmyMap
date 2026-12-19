import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { nodeCoverageCommands, runNodeCoverage } from "./run-node-coverage.mjs";
import { runMobileCoverage } from "./run-mobile-coverage.mjs";
import { runPythonCoverage } from "./run-python-coverage.mjs";

test("targeted runner entry points reject invalid selections without starting full suites", () => {
  for (const scope of ["node", "mobile", "python"]) {
    const result = spawnSync(process.execPath, [path.join("scripts/ci", `run-${scope}-coverage.mjs`), "--files=bad"],
      { encoding: "utf8", timeout: 20000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /INVALID_TARGET_FILE/);
  }
});

test("coverage runners propagate process startup and publication failures", () => {
  const identity = () => ({ verified: false });
  const active = { suspension: { active: false } };
  const unavailable = () => ({ status: null, error: new Error("unavailable") });
  assert.equal(runNodeCoverage({ candidateIdentity: identity, spawn: unavailable, coveragePolicy: active }), 1);
  assert.equal(runMobileCoverage({ candidateIdentity: identity, spawn: unavailable, coveragePolicy: active }), 1);
  assert.equal(runPythonCoverage({ candidateIdentity: identity, spawn: unavailable, coveragePolicy: active }), 1);
  let count = 0;
  const failPublication = () => ({ status: ++count === 1 ? 0 : 7 });
  assert.equal(runNodeCoverage({ candidateIdentity: identity, spawn: failPublication, coveragePolicy: active }), 7);
  count = 0;
  assert.equal(runMobileCoverage({ candidateIdentity: identity, spawn: failPublication, coveragePolicy: active }), 7);
  count = 0;
  assert.equal(runPythonCoverage({ candidateIdentity: identity, spawn: failPublication, coveragePolicy: active }), 7);
});

test("default candidate identity is resolved before suspended behavioral execution", () => {
  const keys = ["CMM_DYNAMIC_CANDIDATE_SHA", "CANDIDATE_SHA"];
  const saved = keys.map((key) => process.env[key]);
  try {
    for (const key of keys) delete process.env[key];
    for (const run of [runNodeCoverage, runMobileCoverage, runPythonCoverage]) {
      let calls = 0;
      assert.equal(run({ spawn: () => { calls++; return { status: 0 }; }, coveragePolicy: { suspension: { active: true } } }), 0);
      assert.equal(calls, 1);
    }
  } finally {
    keys.forEach((key, index) => {
      if (saved[index] === undefined) delete process.env[key];
      else process.env[key] = saved[index];
    });
  }
});

test("Node coverage distinguishes platform commands, failed tests and failed publication", () => {
  const [posix] = nodeCoverageCommands({ platform: "linux", npmExecutable: "npm", c8Executable: "c8" });
  assert.deepEqual(posix.args.slice(-3), ["npm", "run", "test:scripts"]);
  const [windows] = nodeCoverageCommands({ platform: "win32", npmExecutable: "custom-npm", c8Executable: "c8" });
  assert.deepEqual(windows.args.slice(-3), ["custom-npm", "run", "test:scripts"]);
  const options = { candidateIdentity: () => ({ verified: true }), platform: "linux", npmExecutable: "npm",
    coveragePolicy: { suspension: { active: false } } };
  assert.equal(runNodeCoverage({ ...options, spawn: () => ({ status: 3 }) }), 3);
  let count = 0;
  assert.equal(runNodeCoverage({ ...options, spawn: () => ++count === 1
    ? { status: 0 } : { status: null, error: new Error("publication unavailable") } }), 1);
  assert.equal(runNodeCoverage({ ...options, coveragePolicy: { suspension: { active: true } },
    spawn: () => ({ status: null, error: new Error("tests unavailable") }) }), 1);
});
