import assert from "node:assert/strict";
import test from "node:test";

import { runMobileCoverage } from "./run-mobile-coverage.mjs";

test("suspended Mobile mode keeps behavior tests and omits V8 proof production", () => {
  const calls = [];
  const result = runMobileCoverage({
    spawn: (executable, args) => { calls.push({ executable, args }); return { status: 0 }; },
    candidateIdentity: () => null,
    coveragePolicy: { suspension: { active: true } },
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  });
  assert.equal(result, 0);
  assert.deepEqual(calls, [{ executable: "npm-test", args: ["run", "test", "-w", "apps/mobile"] }]);
});

test("active Mobile mode produces coverage and exact candidate evidence", () => {
  const calls = [];
  const result = runMobileCoverage({
    spawn: (executable, args) => { calls.push({ executable, args }); return { status: 0 }; },
    candidateIdentity: () => null,
    coveragePolicy: { suspension: { active: false } },
    npmExecutable: "npm-test",
    nodeExecutable: "node-test",
  });
  assert.equal(result, 0);
  assert.deepEqual(calls, [
    { executable: "npm-test", args: ["run", "test:coverage", "-w", "apps/mobile"] },
    { executable: "node-test", args: ["scripts/checks/write-coverage-evidence.mjs", "--scope=mobile"] },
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
