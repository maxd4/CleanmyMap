import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { collectRuffResults, filterInformationalSarif, runQualityLint, sarif, selectLintFiles } from "./quality-lint-sarif.mjs";

test("selects only supported changed lint paths", () => {
  assert.deepEqual(selectLintFiles([
    "scripts/a.mjs", "documentation/pages_site/screen/a.mjs",
    "apps/web/a.mjs", "maintenance/python/tests/test_a.py", "other/a.py",
  ]), {
    eslint: ["scripts/a.mjs", "documentation/pages_site/screen/a.mjs"],
    ruff: ["maintenance/python/tests/test_a.py"],
  });
});

test("removes only explicitly non-actionable informational SARIF results", () => {
  const results = [
    { level: "note", properties: { actionable: false } },
    { level: "note", properties: { actionable: false, "security-severity": "8.0" } },
    { level: "note", properties: { actionable: false }, fixes: [{}] },
    { level: "warning", properties: { actionable: false } },
    { level: "note" },
  ];
  assert.deepEqual(filterInformationalSarif({ runs: [{ results }] }).runs[0].results, results.slice(1));
});

test("no changed Python files requires no Ruff installation and produces empty SARIF", () => {
  const selected = selectLintFiles(["apps/web/example.py", "maintenance/python/readme.md"]);
  const { results, noqaFailed } = collectRuffResults(selected.ruff, { python: "missing-python" });
  assert.equal(noqaFailed, false);
  assert.deepEqual(sarif("ruff", results).runs[0].results, []);
});

test("the gate compares the exact commits, skips deletions and writes SARIF before failure", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "cleanmymap-lint-git-"));
  const gitEnvironment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const git = (...args) => execFileSync("git", args, { cwd: directory, env: gitEnvironment, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commit = (parent) => {
    git("add", "--all");
    const tree = git("write-tree");
    const sha = git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", "fixture");
    git("update-ref", "HEAD", sha);
    return sha;
  };
  const output = (tool) => JSON.parse(readFileSync(path.join(directory, `artifacts/ci/quality-static/${tool}.sarif`), "utf8"));
  try {
    git("init", "-q");
    const pythonRoot = path.join(directory, "maintenance/python");
    mkdirSync(path.join(pythonRoot, "scripts"), { recursive: true });
    copyFileSync("maintenance/python/ruff.toml", path.join(pythonRoot, "ruff.toml"));
    copyFileSync("maintenance/python/scripts/check_noqa.py", path.join(pythonRoot, "scripts/check_noqa.py"));
    writeFileSync(path.join(pythonRoot, "historical.py"), 'value = f"hello"\n');
    writeFileSync(path.join(pythonRoot, "deleted.py"), 'value = f"hello"\n');
    const base = commit();
    rmSync(path.join(pythonRoot, "deleted.py"));
    mkdirSync(path.join(directory, "scripts"));
    writeFileSync(path.join(directory, "scripts/good.mjs"), "export const answer = 42;\nexport function missing(value) { return (value ?? null) === null; }\n");
    const clean = commit(base);
    const environment = { GITHUB_OUTPUT: path.join(directory, "output"), GITHUB_STEP_SUMMARY: path.join(directory, "summary"), QUALITY_PYTHON: "missing-python" };
    await assert.rejects(runQualityLint("invalid", clean, { directory, environment }), /valid base/);
    await assert.rejects(runQualityLint(base, base, { directory, environment }), /does not match/);
    assert.equal(await runQualityLint(base, clean, { directory, environment }), true);
    assert.deepEqual(output("ruff").runs[0].results, []);
    assert.deepEqual(output("eslint").runs[0].results, []);
    writeFileSync(path.join(directory, "scripts/good.mjs"), "export function cleanup() { try { return 1; } finally { return 2; } }\n");
    const warning = commit(clean);
    assert.equal(await runQualityLint(clean, warning, { directory, environment }), false);
    assert.ok(output("eslint").runs[0].results.some((result) => result.ruleId === "no-unsafe-finally" && result.level === "error"));
    writeFileSync(path.join(directory, "scripts/good.mjs"), "export const equal = 1 == \"1\";\n");
    const loose = commit(warning);
    assert.equal(await runQualityLint(warning, loose, { directory, environment }), false);
    assert.ok(output("eslint").runs[0].results.some((result) => result.ruleId === "eqeqeq" && result.level === "error"));
    writeFileSync(path.join(directory, "scripts/good.mjs"), "export const = ;\n");
    const bad = commit(loose);
    assert.equal(await runQualityLint(loose, bad, { directory, environment }), false);
    assert.equal(output("eslint").runs[0].results[0].level, "error");
    assert.match(readFileSync(environment.GITHUB_OUTPUT, "utf8"), /produced=true/);
    assert.throws(() => collectRuffResults(["maintenance/python/historical.py"], { directory, python: "missing-python" }));
    const python = process.env.QUALITY_PYTHON ?? "python";
    if (spawnSync(python, ["-m", "ruff", "--version"]).status === 0) {
      writeFileSync(path.join(pythonRoot, "bad.py"), 'value = f"hello"\n');
      const badPython = commit(bad);
      const pythonEnvironment = { ...environment, QUALITY_PYTHON: python };
      assert.equal(await runQualityLint(bad, badPython, { directory, environment: pythonEnvironment, ruffOnly: true }), false);
      assert.equal(output("ruff").runs[0].results[0].ruleId, "F541");
      writeFileSync(path.join(pythonRoot, "bad.py"), "value = 1  # noqa: F541\n");
      const badNoqa = commit(badPython);
      assert.equal(await runQualityLint(badPython, badNoqa, { directory, environment: pythonEnvironment, ruffOnly: true }), false);
      assert.deepEqual(output("ruff").runs[0].results.map((result) => result.ruleId), ["RUF100"]);
      assert.throws(() => collectRuffResults(["maintenance/python/bad.py"], { directory: path.join(directory, "scripts"), python }), /config|Ruff/i);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("Ruff checks changed files and preserves the test assertion exception", (context) => {
  const python = process.env.QUALITY_PYTHON ?? "python";
  const available = spawnSync(python, ["-m", "ruff", "--version"], { encoding: "utf8" }).status === 0;
  if (!available && !process.env.QUALITY_REQUIRE_RUFF) {
    context.skip("Ruff is not installed");
    return;
  }
  assert.equal(available, true, "Ruff must be installed for this integration test");
  const directory = mkdtempSync(path.join(os.tmpdir(), "cleanmymap-ruff-test-"));
  try {
    const root = path.join(directory, "maintenance/python");
    mkdirSync(path.join(root, "tests"), { recursive: true });
    mkdirSync(path.join(root, "scripts"));
    copyFileSync("maintenance/python/ruff.toml", path.join(root, "ruff.toml"));
    copyFileSync("maintenance/python/scripts/check_noqa.py", path.join(root, "scripts/check_noqa.py"));
    writeFileSync(path.join(root, "clean.py"), 'print("clean")\n');
    writeFileSync(path.join(root, "tests/test_assert.py"), "assert True\n");
    writeFileSync(path.join(root, "historical.py"), 'import requests\nrequests.get("https://example.com")\n');
    writeFileSync(path.join(root, "bad.py"), 'import requests\nrequests.get("https://example.com")\nvalue = f"hello"\nif True: print(value)\nfor item in range(3):\n    print("x")\nvalues = sorted(list(set([2, 1])))\nassert value\n');
    const clean = collectRuffResults(["maintenance/python/clean.py", "maintenance/python/tests/test_assert.py"], { directory, python });
    assert.deepEqual(clean, { results: [], noqaFailed: false });
    const bad = collectRuffResults(["maintenance/python/bad.py"], { directory, python });
    assert.equal(bad.noqaFailed, false);
    for (const code of ["E701", "F541", "B007", "S113", "C414", "S101"]) {
      assert.ok(bad.results.some((result) => result.ruleId === code), code);
    }
    assert.ok(bad.results.every((result) => result.locations[0].physicalLocation.artifactLocation.uri === "maintenance/python/bad.py"));
    assert.equal(sarif("ruff", bad.results).version, "2.1.0");
    assert.ok(collectRuffResults(["maintenance/python/tests/test_assert.py"], { directory, python }).results.length === 0);
    const fromPythonRoot = spawnSync(python, ["-m", "ruff", "check", ".", "--config", "ruff.toml", "--output-format", "json"], {
      cwd: root, encoding: "utf8",
    });
    assert.equal(fromPythonRoot.status, 1);
    const localFindings = JSON.parse(fromPythonRoot.stdout);
    assert.ok(localFindings.some((result) => result.code === "C414"));
    assert.ok(localFindings.some((result) => result.code === "S101"));
    assert.ok(localFindings.every((result) => !result.filename.endsWith("test_assert.py")));
    assert.ok(collectRuffResults(["maintenance/python/historical.py"], { directory, python }).results.some((result) => result.ruleId === "S113"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
