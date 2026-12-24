import assert from "node:assert/strict";
import test from "node:test";
import { pythonExecutableCandidates, resolvePythonRuntime } from "./python-executable.mjs";

const python = (executable, version = [3, 14, 1]) => ({
  status: 0,
  stdout: JSON.stringify({ executable, version }),
  stderr: "",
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
    spawn: (executable, args) => {
      calls.push({ executable, args });
      if (executable !== "py") return { status: null, error: Object.assign(new Error("not found"), { code: "ENOENT" }) };
      return python("C:\\Python314\\python.exe");
    },
  });

  assert.equal(runtime.executable, "C:\\Python314\\python.exe");
  assert.equal(runtime.source, "py -3");
  assert.deepEqual(calls.at(-1).args.slice(0, 1), ["-3"]);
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
