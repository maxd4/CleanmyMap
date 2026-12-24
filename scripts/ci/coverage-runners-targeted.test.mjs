import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { nodeCoverageCommands, runNodeCoverage } from "./run-node-coverage.mjs";
import { runMobileCoverage } from "./run-mobile-coverage.mjs";
import { resolvePythonExecutable, runPythonCoverage } from "./run-python-coverage.mjs";
import { runTargetedRuntimeCoverage, validateTargetedRuntimeCoverage } from "./targeted-runtime-coverage.mjs";

test("Python targeted evidence uses the producer's resolved virtual environment", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "targeted-python-proof-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file, content) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  try {
    write(".gitignore", "artifacts/\nmaintenance/python/.venv/\n__pycache__/\n");
    write("maintenance/python/src/value.py", "def value(): return 1\n");
    write("maintenance/python/tests/test_value.py", "from value import value\n");
    // A small coverage module exercises command selection and evidence without requiring pytest in this fixture.
    write("coverage.py", `import pathlib, sys\nargs = sys.argv[1:]\nif args[0] == 'xml':\n    pathlib.Path(args[args.index('-o') + 1]).write_text('<coverage/>')\n`);
    const repositoryPython = resolvePythonExecutable({ root: path.resolve(import.meta.dirname, "../..") });
    execFileSync(repositoryPython, ["-m", "venv", "--without-pip", path.join(root, "maintenance/python/.venv")], { timeout: 30000 });
    const executable = resolvePythonExecutable({ root });
    assert.notEqual(executable, "python");
    git("init", "-q");
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@localhost");
    git("add", ".");
    git("commit", "-qm", "fixture");
    const candidateSha = git("rev-parse", "HEAD");
    const options = { repositoryRoot: root, scope: "python", files: ["maintenance/python/src/value.py"] };
    assert.equal(runTargetedRuntimeCoverage(options).status, "ATTESTED");
    assert.equal(validateTargetedRuntimeCoverage({ ...options, candidateSha }).status, "PASS");
    assert.throws(() => runTargetedRuntimeCoverage({ ...options, pythonExecutable: process.execPath }), /PYTHON_EXECUTABLE_MISMATCH/);
    assert.throws(() => validateTargetedRuntimeCoverage({ ...options, candidateSha, pythonExecutable: "python" }), /PYTHON_EXECUTABLE_MISMATCH/);
    assert.throws(() => validateTargetedRuntimeCoverage({ ...options, candidateSha, pythonExecutable: process.execPath }), /PYTHON_EXECUTABLE_MISMATCH/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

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
