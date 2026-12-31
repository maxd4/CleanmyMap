import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { pythonCoverageCommands, resolvePythonExecutable, runPythonCoverage } from "./run-python-coverage.mjs";

const root = path.resolve(import.meta.dirname, "../..");

test("Python coverage imports without resolving npm packages", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-python-coverage-no-typescript-"));
  const loader = path.join(temporary, "block-node-packages-loader.mjs");
  fs.writeFileSync(loader, `export async function resolve(specifier, context, nextResolve) {
  if (!specifier.startsWith("node:") && !specifier.startsWith(".") && !specifier.startsWith("file:")) {
    throw new Error("npm package resolution is unavailable in this lane: " + specifier);
  }
  return nextResolve(specifier, context);
}\n`);
  try {
    const coverageModule = pathToFileURL(path.join(root, "scripts/ci/run-python-coverage.mjs")).href;
    const result = spawnSync(process.execPath, [
      "--no-warnings",
      `--experimental-loader=${pathToFileURL(loader).href}`,
      "--input-type=module",
      "-e",
      `await import(${JSON.stringify(coverageModule)})`,
    ], { cwd: root, encoding: "utf8", windowsHide: true });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

test("Python coverage prefers the declared Windows virtual environment on every host", () => {
  const windowsRoot = path.win32.resolve("C:\\repo");
  const executable = resolvePythonExecutable({
    platform: "win32",
    root: windowsRoot,
    fileExists: (candidate) => candidate.endsWith(path.win32.join(".venv", "Scripts", "python.exe")),
    spawn: () => ({ status: 0, stdout: JSON.stringify({ executable: "C:\\repo\\maintenance\\python\\.venv\\Scripts\\python.exe", version: [3, 14, 3] }) }),
  });
  assert.equal(executable, path.win32.join(windowsRoot, "maintenance", "python", ".venv", "Scripts", "python.exe"));
});

test("Python coverage prefers the declared POSIX virtual environment", () => {
  const expectedExecutable = path.join(root, "maintenance", "python", ".venv", "bin", "python");
  const executable = resolvePythonExecutable({
    platform: "linux",
    root,
    fileExists: (candidate) => candidate.endsWith(path.join(".venv", "bin", "python")),
    spawn: () => ({ status: 0, stdout: JSON.stringify({ executable: expectedExecutable, version: [3, 14, 3] }) }),
  });
  assert.equal(executable, expectedExecutable);
});

test("Python coverage rejects unsupported fallback interpreters when no local environment exists", () => {
  assert.throws(() => resolvePythonExecutable({
    platform: "linux",
    root,
    fileExists: () => false,
    spawn: () => ({ status: null, error: Object.assign(new Error("not found"), { code: "ENOENT" }) }),
  }), /PYTHON_EXECUTABLE_UNAVAILABLE/);
});

test("Python coverage delegates to the locked coverage and pytest modules", () => {
  const commands = pythonCoverageCommands({ pythonExecutable: "python-test" });
  assert.deepEqual(commands[0], {
    executable: "python-test",
    args: [
      "-m", "coverage", "run", "--branch",
      "--source=maintenance/python/src,maintenance/python/scripts",
      "--data-file=maintenance/python/.coverage.sonar",
      "-m", "pytest", "-q", "maintenance/python/tests",
    ],
  });
  assert.deepEqual(commands[1], {
    executable: "python-test",
    args: ["-m", "coverage", "xml", "--data-file=maintenance/python/.coverage.sonar", "-o", "maintenance/python/coverage.xml"],
  });
});

test("suspended Python coverage runs behavioral pytest without generating V8 reports", () => {
  const calls = [];
  const spawn = (executable, args) => {
    calls.push({ executable, args });
    return { status: 0 };
  };
  assert.equal(runPythonCoverage({ spawn, pythonExecutable: "python-test", nodeExecutable: "node-test", candidateIdentity: () => null }), 0);
  assert.deepEqual(calls, [
    { executable: "python-test", args: ["-m", "pytest", "-q", "maintenance/python/tests"] },
  ]);
});

test("active Python coverage measures behavioral pytest and writes publication proof", () => {
  const calls = [];
  assert.equal(runPythonCoverage({
    spawn: (executable, args) => { calls.push({ executable, args }); return { status: 0 }; },
    pythonExecutable: "python-test",
    nodeExecutable: "node-test",
    candidateIdentity: () => null,
    coveragePolicy: { suspension: { active: false } },
  }), 0);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], pythonCoverageCommands({ pythonExecutable: "python-test" })[0]);
  assert.deepEqual(calls[1], pythonCoverageCommands({ pythonExecutable: "python-test" })[1]);
  assert.deepEqual(calls[2], { executable: "node-test", args: ["scripts/checks/write-coverage-publication-proof.mjs", "--scope=python"] });
});

test("Python behavioral test failures remain blocking while coverage is suspended", () => {
  const calls = [];
  const spawn = (executable, args) => {
    calls.push({ executable, args });
    return { status: 3 };
  };

  assert.equal(runPythonCoverage({ spawn, pythonExecutable: "python-test", nodeExecutable: "node-test", candidateIdentity: () => null }), 3);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    executable: "python-test",
    args: ["-m", "pytest", "-q", "maintenance/python/tests"],
  });
});

test("Python coverage reports a missing interpreter without publishing partial evidence", () => {
  const calls = [];
  const spawn = (executable, args) => {
    calls.push({ executable, args });
    return { status: null, error: new Error("interpreter unavailable") };
  };

  assert.equal(runPythonCoverage({ spawn, pythonExecutable: "missing-python", nodeExecutable: "node-test", candidateIdentity: () => null }), 1);
  assert.equal(calls.length, 1);
});

test("Python coverage reports are not generated during the suspension", () => {
  const calls = [];
  const spawn = (executable, args) => {
    calls.push({ executable, args });
    return { status: 0 };
  };

  assert.equal(runPythonCoverage({ spawn, pythonExecutable: "python-test", nodeExecutable: "node-test", candidateIdentity: () => null }), 0);
  assert.equal(calls.length, 1);
});

test("Python behavioral failures still propagate", () => {
  const calls = [];
  const spawn = (executable, args) => {
    calls.push({ executable, args });
    return { status: 7 };
  };

  assert.equal(runPythonCoverage({ spawn, pythonExecutable: "python-test", nodeExecutable: "node-test", candidateIdentity: () => null }), 7);
  assert.equal(calls.length, 1);
});

test("Python coverage stops before instrumentation when the declared candidate is dirty", () => {
  let spawnCalls = 0;
  const result = runPythonCoverage({
    spawn: () => {
      spawnCalls += 1;
      return { status: 0 };
    },
    candidateIdentity: () => {
      throw new Error("dirty relevant source");
    },
    pythonExecutable: "python-test",
    nodeExecutable: "node-test",
  });
  assert.equal(result, 1);
  assert.equal(spawnCalls, 0);
});

test("Python coverage carries the verified candidate identity through publication", () => {
  const calls = [];
  const identity = {
    version: 1,
    method: "git-tree-v1",
    candidateSha: "a".repeat(40),
    candidateScope: "CI_CANDIDATE",
    scope: "python",
    sourceTreeSha: "b".repeat(40),
    relevantDirtyFiles: [],
    verified: true,
  };
  const spawn = (executable, args, options) => {
    calls.push({ executable, args, options });
    return { status: 0 };
  };
  assert.equal(runPythonCoverage({ spawn, candidateIdentity: () => identity, pythonExecutable: "python-test", nodeExecutable: "node-test" }), 0);
  assert.equal(JSON.parse(calls[0].options.env.CMM_COVERAGE_CANDIDATE_IDENTITY).sourceTreeSha, identity.sourceTreeSha);
});

test("Python informative --measure mode produces coverage.xml and proof even during suspension", () => {
  const calls = [];
  assert.equal(runPythonCoverage({
    spawn: (executable, args) => { calls.push({ executable, args }); return { status: 0 }; },
    pythonExecutable: "python-test",
    nodeExecutable: "node-test",
    candidateIdentity: () => null,
    coveragePolicy: { suspension: { active: true } },
    measure: true,
  }), 0);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], pythonCoverageCommands({ pythonExecutable: "python-test" })[0]);
  assert.deepEqual(calls[1], pythonCoverageCommands({ pythonExecutable: "python-test" })[1]);
  assert.deepEqual(calls[2], { executable: "node-test", args: ["scripts/checks/write-coverage-publication-proof.mjs", "--scope=python"] });
});
