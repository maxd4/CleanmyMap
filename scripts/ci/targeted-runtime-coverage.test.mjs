import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  executeTargeted, normalizeTargetFiles, resolvePythonExecutable, runCoverageEntryPoint, runTargetedRuntimeCoverage, selectTargetedTests,
  targetedCoverageArguments, targetedCoverageCommand, targetedNodeTestEnvironment, validateTargetedRuntimeCoverage,
} from "./targeted-runtime-coverage.mjs";
import { findReusableWebCoverageProof } from "./coverage-publication.mjs";

test("coverage entry point separates targeted diagnostics from the default runner", () => {
  const calls = [];
  const priorReuseSetting = process.env.CMM_COVERAGE_REUSE_SCAN;
  let observedRunCache;
  const options = {
    scope: "node", repositoryRoot: ".", prepareBudget: (value) => calls.push(value),
    runDefault: (value) => {
      calls.push(value);
      observedRunCache = process.env.CMM_COVERAGE_REUSE_SCAN_CACHE;
      return 7;
    },
    runTargeted: (value) => { calls.push(value); return { status: "ATTESTED" }; },
    log: (value) => calls.push(value), reportError: (value) => calls.push(value),
  };
  assert.equal(runCoverageEntryPoint({ ...options, argv: ["--measure"] }), 7);
  assert.deepEqual(calls.splice(0), [{ root: "." }, { measure: true }]);
  assert.match(path.basename(observedRunCache), /^cleanmymap-coverage-reuse-/);
  assert.equal(fs.existsSync(observedRunCache), false);
  let noReuseObserved = false;
  assert.equal(runCoverageEntryPoint({
    ...options,
    argv: ["--no-reuse-scan"],
    runDefault: () => {
      noReuseObserved = process.env.CMM_COVERAGE_REUSE_SCAN === "false";
      return 0;
    },
  }), 0);
  assert.equal(noReuseObserved, true);
  assert.equal(process.env.CMM_COVERAGE_REUSE_SCAN, priorReuseSetting);
  calls.length = 0;
  assert.equal(runCoverageEntryPoint({ ...options, argv: ["--files=scripts/a.mjs"] }), 0);
  assert.deepEqual(calls[0], { root: "." });
  assert.deepEqual(calls[1].files, ["scripts/a.mjs"]);
  calls.length = 0;
  assert.equal(runCoverageEntryPoint({ ...options, argv: ["--files=scripts/a.mjs"],
    runTargeted: () => { throw new Error("failed"); } }), 1);
  assert.deepEqual(calls, [{ root: "." }, "failed"]);
  let started = false;
  assert.equal(runCoverageEntryPoint({ ...options, argv: ["--files=scripts/a.mjs"],
    prepareBudget: () => { throw new Error("budget exhausted"); },
    runTargeted: () => { started = true; }, reportError: () => {} }), 1);
  assert.equal(started, false);
  assert.equal(runCoverageEntryPoint({ ...options, argv: ["--fast"], reportError: (message) => calls.push(message) }), 1);
  assert.equal(calls.at(-1), "INVALID_TARGETED_COVERAGE_MODE");
});

test("reusable proof directory index is shared for repeated checks in one run", () => {
  const publicationRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-proof-index-"));
  const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const messages = [];
  const log = console.log;
  try {
    console.log = (message) => messages.push(String(message));
    assert.equal(findReusableWebCoverageProof(process.cwd(), candidateSha, publicationRoot), null);
    assert.equal(findReusableWebCoverageProof(process.cwd(), candidateSha, publicationRoot), null);
  } finally {
    console.log = log;
    fs.rmSync(publicationRoot, { recursive: true, force: true });
  }
  assert.equal(messages.filter((message) => message.includes("cache=RUN_INDEX_HIT")).length, 1);
});

test("direct targeted execution bounds both Python processes and reports timeouts", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "targeted-timeout-"));
  try {
    const options = { repositoryRoot: root, scope: "python", targets: ["maintenance/python/src/value.py"],
      selection: { tests: ["maintenance/python/tests/test_value.py"] }, reportRoot: root, pythonExecutable: "python" };
    for (const timeoutAt of [1, 2]) {
      let calls = 0;
      const spawn = (_executable, _args, options) => {
        assert.equal(options.timeout, 120_000);
        return ++calls === timeoutAt ? { error: Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }) } : { status: 0 };
      };
      assert.throws(() => executeTargeted({ ...options, spawn }), timeoutAt === 1
        ? /TARGETED_COVERAGE_TIMEOUT/ : /TARGETED_COVERAGE_XML_TIMEOUT/);
      assert.equal(calls, timeoutAt);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("targeted commands restrict instrumentation and reject unsafe targets", () => {
  assert.deepEqual(targetedCoverageArguments(["--measure", "--files=scripts/a.mjs,scripts/b.mjs"]),
    ["scripts/a.mjs", "scripts/b.mjs"]);
  assert.equal(targetedCoverageArguments(["--measure"]), null);
  assert.throws(() => normalizeTargetFiles(["scripts/../secret.mjs"], "node"));
  assert.throws(() => normalizeTargetFiles(["scripts/a.test.mjs"], "node"));
  assert.throws(() => normalizeTargetFiles([], "mobile"));
  const command = targetedCoverageCommand({
    scope: "mobile", files: ["apps/mobile/src/a.ts"], selection: {}, reportRoot: "reports",
  });
  assert.ok(command.args.includes("related"));
  assert.ok(command.args.includes("--coverage.include=src/a.ts"));
  assert.ok(!command.args.includes("test:coverage"));
});

test("Node coverage retains every selected file in one bounded, isolated c8 execution", () => {
  const tests = ["scripts/a.test.mjs", "scripts/b.test.mjs", "scripts/c.test.mjs", "scripts/d.test.mjs"];
  const command = targetedCoverageCommand({ scope: "node", files: ["scripts/a.mjs"],
    selection: { tests }, reportRoot: "reports" });
  assert.equal(command.executable, process.execPath);
  assert.match(command.args[0], /c8[\\/]bin[\\/]c8\.js$/);
  assert.ok(command.args.includes("--all"));
  assert.ok(command.args.includes("--include"));
  assert.ok(command.args.includes("--test"));
  assert.ok(command.args.includes("--test-concurrency=3"));
  assert.deepEqual(command.args.slice(-tests.length), tests);
  const slow = "scripts/checks/reception-gate.test.mjs";
  const scheduled = targetedCoverageCommand({ scope: "node", files: ["scripts/a.mjs"],
    selection: { tests: [...tests, slow] }, reportRoot: "reports" }).args.slice(-tests.length - 1);
  assert.deepEqual(scheduled, [slow, ...tests]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "targeted-node-timeout-"));
  try {
    assert.throws(() => executeTargeted({ repositoryRoot: root, scope: "node", targets: ["scripts/a.mjs"],
      selection: { tests }, reportRoot: root, spawn: (_executable, args, options) => {
        assert.deepEqual(args.slice(-tests.length), tests);
        assert.equal(options.timeout, 120_000);
        return { error: Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }) };
      } }), /TARGETED_COVERAGE_TIMEOUT/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("Node coverage isolates test fixtures from the materializer's Git shim and identity", () => {
  const candidate = path.resolve("temporary-candidate/tree");
  const shim = path.join(path.dirname(candidate), "git-shim");
  const environment = { PATH: [shim, "other-bin"].join(path.delimiter), KEEP: "value",
    CMM_DYNAMIC_CANDIDATE_ROOT: candidate, CMM_DYNAMIC_CANDIDATE_SHA: "a".repeat(40),
    CMM_CANONICAL_REPO_ROOT: "canonical", CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE" };
  const isolated = targetedNodeTestEnvironment(environment);
  assert.equal(isolated.KEEP, "value");
  assert.ok(isolated.PATH.split(path.delimiter).includes("other-bin"));
  assert.ok(!isolated.PATH.split(path.delimiter).includes(shim));
  for (const key of ["CMM_DYNAMIC_CANDIDATE_ROOT", "CMM_DYNAMIC_CANDIDATE_SHA", "CMM_CANONICAL_REPO_ROOT", "CMM_VALIDATION_SCOPE"]) {
    assert.equal(isolated[key], undefined);
    assert.ok(environment[key]);
  }
  assert.deepEqual(targetedNodeTestEnvironment({ PATH: "ordinary" }), { PATH: "ordinary" });
  assert.deepEqual(targetedNodeTestEnvironment({ PATH: "ordinary", NODE_TEST_CONTEXT: "child-v8" }), { PATH: "ordinary" });
});

test("Python selection follows imports and limits pytest to related tests", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "targeted-python-"));
  const pythonExecutable = resolvePythonExecutable({ root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..") });
  try {
    for (const [file, contents] of Object.entries({
      "src/pkg/a.py": "def value(): return 1\n",
      "src/pkg/b.py": "from pkg.a import value\n",
      "tests/test_b.py": "from pkg.b import value\n",
      "tests/test_other.py": "def test_other(): pass\n",
    })) {
      const target = path.join(root, "maintenance/python", file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents);
    }
    const files = ["maintenance/python/src/pkg/a.py"];
    const selection = selectTargetedTests({ repositoryRoot: root, scope: "python", files, pythonExecutable });
    assert.deepEqual(selection.tests, ["maintenance/python/tests/test_b.py"]);
    const command = targetedCoverageCommand({ repositoryRoot: root, scope: "python", files, selection, reportRoot: root, pythonExecutable });
    assert.ok(command.args.includes("maintenance/python/tests/test_b.py"));
    assert.ok(!command.args.includes("maintenance/python/tests"));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("Node targeted selection retains unclassified tests without selecting unrelated tests", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "targeted-node-graph-"));
  try {
    for (const [file, contents] of Object.entries({
      "scripts/ci/value.mjs": "export const value = 1;\n",
      "scripts/ci/value.test.mjs": "import { value } from './value.mjs';\n",
      "scripts/ci/unknown.test.mjs": "const target = './value.mjs'; await import(target);\n",
      "scripts/ci/other.test.mjs": "export const other = true;\n",
    })) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents);
    }
    fs.mkdirSync(path.join(root, "apps/web/scripts"), { recursive: true });
    const selection = selectTargetedTests({ repositoryRoot: root, scope: "node", files: ["scripts/ci/value.mjs"] });
    assert.deepEqual(selection.tests, ["scripts/ci/unknown.test.mjs", "scripts/ci/value.test.mjs"]);
    assert.match(selection.reason, /incomplete tests included conservatively/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("fast Node selection lists deferred integration suites and complete selection retains them", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "targeted-node-modes-"));
  try {
    for (const [file, contents] of Object.entries({
      "scripts/ci/value.mjs": "export const value = 1;\n",
      "scripts/ci/value.test.mjs": "import { value } from './value.mjs';\n",
      "scripts/ci/consumer.mjs": "export { value } from './value.mjs';\n",
      "scripts/ci/consumer.test.mjs": "import { value } from './consumer.mjs';\n",
      "scripts/ci/duplication-publication.test.mjs": "import { value } from './value.mjs';\n",
      "scripts/checks/reception-gate.test.mjs": "import { value } from '../ci/value.mjs';\n",
    })) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents);
    }
    fs.mkdirSync(path.join(root, "apps/web/scripts"), { recursive: true });
    const options = { repositoryRoot: root, scope: "node", files: ["scripts/ci/value.mjs"] };
    const complete = selectTargetedTests(options);
    const fast = selectTargetedTests({ ...options, mode: "fast" });
    assert.deepEqual(fast.tests, ["scripts/ci/value.test.mjs"]);
    assert.deepEqual([...fast.tests, ...fast.deferredTests].sort(), [...complete.tests].sort());
    assert.deepEqual(fast.deferredTests.sort(), ["scripts/checks/reception-gate.test.mjs", "scripts/ci/consumer.test.mjs", "scripts/ci/duplication-publication.test.mjs"]);
    assert.throws(() => selectTargetedTests({ ...options, scope: "mobile", files: ["apps/mobile/value.ts"], mode: "fast" }), /INVALID_TARGETED_COVERAGE_MODE/);
    assert.throws(() => selectTargetedTests({ ...options, mode: "unknown" }), /INVALID_TARGETED_COVERAGE_MODE/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("fast coverage is diagnostic and records deferred suites without issuing a proof", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "targeted-fast-proof-"));
  try {
    for (const [file, contents] of Object.entries({
      "scripts/ci/value.mjs": "export const value = 1;\n",
      "scripts/ci/value.test.mjs": "import test from 'node:test'; import assert from 'node:assert/strict'; import { value } from './value.mjs'; test('value', () => assert.equal(value, 1));\n",
      "scripts/ci/duplication-publication.test.mjs": "import { value } from './value.mjs';\n",
    })) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents);
    }
    fs.mkdirSync(path.join(root, "apps/web/scripts"), { recursive: true });
    const result = runTargetedRuntimeCoverage({ repositoryRoot: root, scope: "node", files: ["scripts/ci/value.mjs"], mode: "fast" });
    assert.equal(result.status, "DIAGNOSTIC_FAST");
    const recorded = JSON.parse(fs.readFileSync(path.join(result.reportRoot, "selection.json"), "utf8"));
    assert.deepEqual(recorded.selection.deferredTests, ["scripts/ci/duplication-publication.test.mjs"]);
    const coverage = JSON.parse(fs.readFileSync(path.join(result.reportRoot, "scripts/coverage/coverage-summary.json"), "utf8"));
    assert.ok(coverage.total.statements.covered > 0);
    assert.equal(fs.existsSync(path.join(root, "artifacts/validation/targeted-coverage/verified")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("Node targeted coverage binds reports to clean Git identity and detects tampering", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "targeted-node-"));
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    git(["init", "-q"]);
    git(["config", "user.name", "Fixture"]);
    git(["config", "user.email", "fixture@localhost"]);
    fs.mkdirSync(path.join(root, "scripts/checks"), { recursive: true });
    fs.mkdirSync(path.join(root, "apps/web/scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, ".gitignore"), "artifacts/\n");
    fs.writeFileSync(path.join(root, "scripts/checks/value.mjs"), "export const value = () => 1;\n");
    fs.writeFileSync(path.join(root, "scripts/checks/value.test.mjs"),
      "import { value } from './value.mjs'; import assert from 'node:assert/strict'; assert.equal(value(), 1);\n");
    git(["add", "."]);
    git(["commit", "-qm", "fixture"]);
    const candidateSha = git(["rev-parse", "HEAD"]);
    const files = ["scripts/checks/value.mjs"];
    const result = runTargetedRuntimeCoverage({ repositoryRoot: root, scope: "node", files });
    assert.equal(result.status, "ATTESTED");
    const options = { repositoryRoot: root, scope: "node", candidateSha, files };
    const verified = validateTargetedRuntimeCoverage(options);
    fs.appendFileSync(path.join(verified.root, "scripts/coverage/coverage-summary.json"), " ");
    assert.throws(() => validateTargetedRuntimeCoverage(options), /REPORT_MISMATCH/);
    fs.writeFileSync(path.join(root, files[0]), "export const value = () => 2;\n");
    assert.throws(() => validateTargetedRuntimeCoverage(options), /NOT_CLEAN/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
