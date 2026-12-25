import assert from "node:assert/strict";
import test from "node:test";
import {
  PYTHON_AST_MINIMUM_VERSION,
  PYTHON_MAINTENANCE_MINIMUM_VERSION,
  pythonExecutableCandidates,
  resolvePythonRuntime,
} from "./python-executable.mjs";

const python = (executable, version = [3, 14, 1]) => ({
  status: 0,
  stdout: JSON.stringify({ executable, version }),
  stderr: "",
});

test("Python minimums remain 3.9 for AST analysis and 3.14 for maintenance", () => {
  assert.deepEqual(PYTHON_AST_MINIMUM_VERSION, [3, 9]);
  assert.deepEqual(PYTHON_MAINTENANCE_MINIMUM_VERSION, [3, 14]);
});

test("Python candidates are platform-aware and prefer the repository environment", () => {
  assert.deepEqual(pythonExecutableCandidates({
    platform: "win32", root: "C:\\repo", fileExists: (file) => file.endsWith("Scripts\\python.exe"),
  }).map((entry) => entry.label), ["maintenance-python-venv", "python.exe", "python", "py -3", "python3"]);
  assert.deepEqual(pythonExecutableCandidates({
    platform: "linux", root: "/repo", fileExists: () => false,
  }).map((entry) => entry.label), ["python3", "python"]);
});

test("a compatible Python is selected when python3 is unavailable", () => {
  const calls = [];
  const runtime = resolvePythonRuntime({
    platform: "linux",
    root: "/repo",
    minimumVersion: [3, 9],
    fileExists: () => false,
    spawn: (executable, args, options) => {
      calls.push({ executable, args, options });
      if (executable === "python3") return { status: null, error: Object.assign(new Error("not found"), { code: "ENOENT" }) };
      return python("/usr/bin/python", [3, 11, 9]);
    },
  });

  assert.equal(runtime.executable, "/usr/bin/python");
  assert.deepEqual(runtime.version, [3, 11, 9]);
  assert.deepEqual(calls.map((entry) => entry.executable), ["python3", "python"]);
  assert.equal(calls.every((entry) => entry.options.shell === false), true);
});

test("the Windows Python launcher is used when standard aliases are unavailable", () => {
  const calls = [];
  const runtime = resolvePythonRuntime({
    platform: "win32",
    root: "C:\\repo",
    minimumVersion: [3, 14],
    fileExists: () => false,
    spawn: (executable, args, options) => {
      calls.push({ executable, args, options });
      if (executable !== "py") return { status: null, error: Object.assign(new Error("not found"), { code: "ENOENT" }) };
      return python("C:\\Python314\\python.exe");
    },
  });

  assert.equal(runtime.executable, "C:\\Python314\\python.exe");
  assert.equal(runtime.source, "py -3");
  assert.deepEqual(calls.map(({ executable, args }) => [executable, args[0]]), [
    ["python.exe", "-c"], ["python", "-c"], ["py", "-3"],
  ]);
  assert.equal(calls.every(({ options }) => options.shell === false && options.cwd === "C:\\repo"), true);
});

test("all Windows interpreters below the maintenance minimum are rejected in candidate order", () => {
  const calls = [];
  assert.throws(() => resolvePythonRuntime({
    platform: "win32",
    root: "C:\\repo",
    minimumVersion: [3, 14],
    fileExists: () => false,
    spawn: (executable, args, options) => {
      calls.push({ executable, args, options });
      return python(`C:\\Python\\${executable}`, [3, 13, 9]);
    },
  }), /PYTHON_EXECUTABLE_UNAVAILABLE: Python 3\.14 or newer is required; tried python\.exe \(3\.13\.9\), python \(3\.13\.9\), py -3 \(3\.13\.9\), python3 \(3\.13\.9\)/);
  assert.deepEqual(calls.map(({ executable, args }) => [executable, args[0]]), [
    ["python.exe", "-c"], ["python", "-c"], ["py", "-3"], ["python3", "-c"],
  ]);
  assert.equal(calls.every(({ options }) => options.shell === false && options.cwd === "C:\\repo"), true);
  assert.equal(calls.every(({ args }) => args.at(-2) === "-c"), true);
});

test("unsupported interpreters are rejected and a later compatible candidate may win", () => {
  const runtime = resolvePythonRuntime({
    platform: "linux",
    root: "/repo",
    minimumVersion: [3, 14],
    fileExists: () => false,
    spawn: (executable) => executable === "python3" ? python("/usr/bin/python3", [3, 11, 9]) : python("/opt/python314/bin/python", [3, 14, 2]),
  });

  assert.equal(runtime.executable, "/opt/python314/bin/python");
  assert.deepEqual(runtime.version, [3, 14, 2]);
  assert.throws(() => resolvePythonRuntime({
    platform: "linux", root: "/repo", minimumVersion: [3, 14], fileExists: () => false,
    spawn: () => python("/usr/bin/python3", [3, 11, 9]),
  }), /PYTHON_EXECUTABLE_UNAVAILABLE: Python 3\.14 or newer is required/);
});
