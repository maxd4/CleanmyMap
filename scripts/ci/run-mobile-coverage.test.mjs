import assert from "node:assert/strict";
import test from "node:test";

import { runMobileCoverage } from "./run-mobile-coverage.mjs";

test("suspended Mobile mode keeps behavior tests and omits V8 proof production", () => {
  const calls = [];
  const identity = { verified: true, scope: "mobile", candidateSha: "a".repeat(40) };
  const result = runMobileCoverage({
    spawn: (executable, args, options) => { calls.push({ executable, args, identity: options.env.CMM_COVERAGE_CANDIDATE_IDENTITY }); return { status: 0 }; },
    candidateIdentity: () => identity,
    coveragePolicy: { suspension: { active: true } },
    platform: "linux",
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  });
  assert.equal(result, 0);
  assert.deepEqual(calls, [{ executable: "npm-test", args: ["run", "test", "-w", "apps/mobile"], identity: JSON.stringify(identity) }]);
});

test("active Mobile mode produces coverage and exact candidate evidence", () => {
  const calls = [];
  const identity = { verified: true, scope: "mobile", candidateSha: "b".repeat(40) };
  const result = runMobileCoverage({
    spawn: (executable, args, options) => { calls.push({ executable, args, identity: options.env.CMM_COVERAGE_CANDIDATE_IDENTITY }); return { status: 0 }; },
    candidateIdentity: () => identity,
    coveragePolicy: { suspension: { active: false } },
    platform: "linux",
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  });
  assert.equal(result, 0);
  assert.deepEqual(calls, [
    { executable: "npm-test", args: ["run", "test:coverage", "-w", "apps/mobile"], identity: JSON.stringify(identity) },
    { executable: "node-test", args: ["scripts/checks/write-coverage-evidence.mjs", "--scope=mobile"], identity: JSON.stringify(identity) },
  ]);
});

test("Mobile candidate identity failures block both coverage modes before tests", () => {
  const calls = [];
  for (const active of [true, false]) {
    assert.equal(runMobileCoverage({
      spawn: (...args) => { calls.push(args); return { status: 0 }; },
      candidateIdentity: () => { throw new Error("candidate identity mismatch"); },
      coveragePolicy: { suspension: { active } },
      npmExecutable: "npm-test",
    }), 1);
  }
  assert.equal(calls.length, 0);
});

test("Windows invokes npm's JavaScript CLI through Node instead of spawning npm.cmd directly", () => {
  const calls = [];
  const result = runMobileCoverage({
    spawn: (executable, args) => { calls.push({ executable, args }); return { status: 0 }; },
    candidateIdentity: () => ({ verified: true, scope: "mobile" }),
    coveragePolicy: { suspension: { active: true } },
    platform: "win32",
    npmExecutable: "npm.cmd",
    npmCliPath: "C:/node/npm-cli.js",
    nodeExecutable: "node-test",
  });
  assert.equal(result, 0);
  assert.deepEqual(calls, [{
    executable: "node-test",
    args: ["C:/node/npm-cli.js", "run", "test", "-w", "apps/mobile"],
  }]);
});

test("Mobile informative --measure mode produces coverage and evidence even during suspension", () => {
  const calls = [];
  const identity = { verified: true, scope: "mobile", candidateSha: "c".repeat(40) };
  const result = runMobileCoverage({
    spawn: (executable, args) => { calls.push({ executable, args }); return { status: 0 }; },
    candidateIdentity: () => identity,
    coveragePolicy: { suspension: { active: true } },
    platform: "linux",
    measure: true,
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  });
  assert.equal(result, 0);
  assert.deepEqual(calls, [
    { executable: "npm-test", args: ["run", "test:coverage", "-w", "apps/mobile"] },
    { executable: "node-test", args: ["scripts/checks/write-coverage-evidence.mjs", "--scope=mobile"] },
  ]);
});
