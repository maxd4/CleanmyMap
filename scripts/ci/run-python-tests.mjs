#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { PYTHON_MAINTENANCE_MINIMUM_VERSION, resolvePythonExecutable } from "./python-executable.mjs";

const root = process.cwd();
const requestedTests = process.argv.slice(2);
const pytestTargets = requestedTests.length > 0 ? requestedTests : ["maintenance/python/tests"];

let python;
try {
  python = resolvePythonExecutable({ root, minimumVersion: PYTHON_MAINTENANCE_MINIMUM_VERSION });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}

if (python) {
  const result = spawnSync(
    python,
    ["-m", "pytest", "-q", ...pytestTargets],
    { stdio: "inherit", cwd: root, windowsHide: true },
  );

  if (result.error) {
    console.error(`Python test runner unavailable: ${result.error.message}`);
    process.exitCode = 2;
  } else {
    process.exitCode = result.status ?? 2;
  }
}
