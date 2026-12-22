import assert from "node:assert/strict";
import fs from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  discoverScriptTestFiles,
  EXCLUSIVE_SCRIPT_TEST_FILES,
  environmentForBatch,
  parseJUnitTimingSummary,
  partitionScriptTestFiles,
  runScriptTests,
  selectDevelopmentScriptTests,
  SCRIPT_TEST_ROOTS,
} from "./run-script-tests.mjs";
import { gitExecutable, trustedCommandEnvironment } from "./git-executable.mjs";
import { temporaryRepositoryEnvironment } from "./test-repository-environment.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("selection follows ESM URL imports and retains paths created by test fixtures", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-selector-url-"));
  try {
    const write = writeFixtureFile.bind(null, root);
    write("scripts/consumer.test.mjs", 'import "./module.mjs?variant#fragment";\nspawnSync("node", ["scripts/generated.ts"]);\n');
    write("scripts/module.mjs", "export const value = 1;\n");
    write("scripts/other.test.mjs", 'import "./other.mjs";\n');
    write("scripts/other.mjs", "export const other = 1;\n");
    const allFiles = ["scripts/consumer.test.mjs", "scripts/other.test.mjs"];
    for (const changedFile of ["scripts/module.mjs", "scripts/generated.ts"]) {
      assert.deepEqual(selectDevelopmentScriptTests({ root, allFiles, changedFiles: [changedFile], includeIncomplete: true }), {
        files: ["scripts/consumer.test.mjs"],
        reason: "transitive imports and statically consumed resources",
      });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function writeFixtureFile(root, file, content) {
  const target = path.join(root, ...file.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

test("the runner selects the candidate, isolates child environments and propagates batch failures", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runner-batches-"));
  try {
    const environment = temporaryRepositoryEnvironment();
    delete environment.NODE_TEST_CONTEXT;
    const git = (...args) => execFileSync(gitExecutable(), args, {
      cwd: root, encoding: "utf8", env: trustedCommandEnvironment(environment), windowsHide: true,
    }).trim();
    const write = writeFixtureFile.bind(null, root);
    const check = 'import test from "node:test"; import assert from "node:assert/strict"; test("isolated", () => { assert.equal(process.env.CMM_DYNAMIC_CANDIDATE_SHA, undefined); assert.equal(process.env.GIT_DIR, undefined); assert.equal(process.env.KEEP_ME, "yes"); });\n';
    write("scripts/ci/selected.test.mjs", check);
    write("scripts/ci/run-validation-mode.test.mjs", check);
    write("scripts/ci/unrelated.test.mjs", 'import test from "node:test"; test("unrelated", () => { if (process.env.FIXTURE_FAIL) throw Error("fixture failure"); });\n');
    fs.mkdirSync(path.join(root, "apps/web/scripts"), { recursive: true });
    git("init", "--quiet", "--template=");
    git("add", "--", "scripts");
    git("-c", "user.name=Runner fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "base");
    const base = git("rev-parse", "HEAD");
    write("scripts/ci/selected.test.mjs", `${check}// candidate change\n`);
    write("scripts/ci/run-validation-mode.test.mjs", `${check}// candidate change\n`);
    git("add", "--", "scripts/ci/selected.test.mjs", "scripts/ci/run-validation-mode.test.mjs");
    git("-c", "user.name=Runner fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "candidate");
    const candidate = git("rev-parse", "HEAD");
    const logs = [];
    const source = { ...environment, CMM_NODE_TEST_MODE: "DEVELOPMENT", CMM_NODE_TEST_BASE_SHA: base,
      CMM_DYNAMIC_CANDIDATE_SHA: candidate, GIT_DIR: "foreign", KEEP_ME: "yes", FIXTURE_FAIL: "1" };
    assert.equal(runScriptTests({ root, environment: source, log: (line) => logs.push(line) }), 0);
    assert.ok(logs.some((line) => /development_selection=transitive.*selected=2\/3/.test(line)));
    assert.ok(logs.some((line) => /batch=exclusive.*status=PASS/.test(line)));
    logs.length = 0;
    assert.equal(runScriptTests({ root, environment: { ...source, CMM_NODE_TEST_MODE: "FULL" }, log: (line) => logs.push(line) }), 1);
    assert.ok(logs.some((line) => /batch=parallel.*status=FAIL/.test(line)));
    assert.ok(logs.some((line) => /batch=exclusive.*status=PASS/.test(line)));
    assert.ok(logs.some((line) => /child_processes=2 status=FAIL/.test(line)));
    logs.length = 0;
    assert.equal(runScriptTests({ root, environment: { ...source, CMM_NODE_TEST_BASE_SHA: "invalid", FIXTURE_FAIL: "" }, log: (line) => logs.push(line) }), 0);
    assert.ok(logs.some((line) => /development_selection=full-suite fallback: Candidate base\/candidate SHA/.test(line)));
    assert.equal(source.GIT_DIR, "foreign");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("DEVELOPMENT follows module aliases, require resolution and executable resources, and rejects unsafe graphs", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runner-graph-"));
  const root = path.join(temporary, "repository");
  const write = writeFixtureFile.bind(null, root);
  try {
    write("scripts/ci/consumer.test.mjs", 'import "./consumer.ts";\n');
    write("scripts/ci/other.test.mjs", 'import "node:test";\n');
    write("scripts/ci/consumer.ts", [
      'import { value } from "@/lib/value";',
      'export { value } from "./shared";',
      'import data = require("./data.json");',
      'const external = require.resolve("typescript"); require(external);',
      'const local = require("./shared"); const loaded = import("./lazy.mjs");',
      'const contract = new URL("../../documentation/contract.md", import.meta.url);',
      'readFileSync(contract); readRepoFile("documentation/other.md");',
      'readFile(path.join("documentation", "joined.txt"));',
      'spawn(process.execPath, ["--script=scripts/ci/tool.mjs"]);',
    ].join("\n"));
    write("apps/web/src/lib/value.ts", "export const value = 1;\n");
    write("scripts/ci/shared.mjs", "export const value = 1;\n");
    write("scripts/ci/lazy.mjs", "export const loaded = true;\n");
    write("scripts/ci/tool.mjs", "export const tool = true;\n");
    write("scripts/ci/data.json", "{}\n");
    const allFiles = ["scripts/ci/consumer.test.mjs", "scripts/ci/other.test.mjs"];
    for (const changedFile of ["apps/web/src/lib/value.ts", "scripts/ci/shared.mjs", "scripts/ci/lazy.mjs",
      "scripts/ci/data.json", "documentation/contract.md", "documentation/other.md", "documentation/joined.txt", "scripts/ci/tool.mjs"]) {
      assert.deepEqual(selectDevelopmentScriptTests({ root, allFiles, changedFiles: [changedFile] }), {
        files: [allFiles[0]], reason: "transitive imports and statically consumed resources",
      }, changedFile);
    }
    fs.writeFileSync(path.join(temporary, "outside.mjs"), "export const outside = true;\n");
    for (const source of ['import "@/missing";', 'import "~/unknown";', 'import "../../../outside.mjs";', 'import {']) {
      write("scripts/ci/consumer.ts", source);
      const result = selectDevelopmentScriptTests({ root, allFiles, changedFiles: ["scripts/ci/unrelated.mjs"] });
      assert.deepEqual(result.files, allFiles);
      assert.match(result.reason, /dependency graph incomplete; full suite fallback/);
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

function collectHistoricalGlobsIndependently(root, readDirectory = fs.readdirSync) {
  const expectedPatterns = [
    /^scripts\/.+\.test\.(?:mjs|js)$/,
    /^apps\/web\/scripts\/.+\.test\.(?:mjs|js)$/,
  ];
  const results = [];
  function walk(dir) {
    let entries;
    try {
      entries = readDirectory(dir, { withFileTypes: true });
    } catch (error) {
      // A child directory can disappear after its parent has been listed.
      if (dir !== root && error.code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "coverage" || entry.name === ".git") {
          continue;
        }
        walk(path.join(dir, entry.name));
        continue;
      }
      const rel = path.relative(root, path.join(dir, entry.name)).replaceAll("\\", "/");
      if (expectedPatterns.some((pattern) => pattern.test(rel))) {
        results.push(rel);
      }
    }
  }
  walk(root);
  return results.sort((a, b) => a.localeCompare(b, "en"));
}

const repositoryPackage = JSON.parse(
  await readFile(new URL("../../package.json", import.meta.url), "utf8"),
);
const testScriptsCommand = repositoryPackage.scripts["test:scripts"];

test("the canonical Node runner covers root and Web script tests", () => {
  assert.match(testScriptsCommand, /node (?:--experimental-strip-types )?scripts\/ci\/run-script-tests\.mjs/);
  assert.deepEqual([...SCRIPT_TEST_ROOTS], ["scripts", "apps/web/scripts"]);

  const discovered = discoverScriptTestFiles();
  const { parallelFiles, exclusiveFiles } = partitionScriptTestFiles(discovered);
  assert.ok(discovered.length > 0);
  assert.equal(parallelFiles.length + exclusiveFiles.length, discovered.length);
  assert.deepEqual(
    [...new Set([...parallelFiles, ...exclusiveFiles])].sort((a, b) => a.localeCompare(b, "en")),
    discovered,
  );
  for (const exclusive of EXCLUSIVE_SCRIPT_TEST_FILES) {
    assert.ok(discovered.includes(exclusive), `Missing exclusive test file: ${exclusive}`);
  }
});

test("the canonical runner explicitly includes the restore backup test path", () => {
  const discovered = discoverScriptTestFiles();
  assert.ok(discovered.some((file) => file.startsWith("apps/web/scripts/") && file.includes("restore")));
});

test("JUnit timing telemetry groups tests by suite without treating skipped tests as passes", () => {
  const report = [
    '<testsuites><testcase name="fast" time="0.25" classname="test" file="C:\\repo\\scripts\\fast.test.mjs"></testcase>',
    '<testcase name="skipped" time="0" classname="test" file="C:\\repo\\scripts\\fast.test.mjs"><skipped/></testcase>',
    '<testcase name="slow" time="1.5" classname="test" file="C:\\repo\\scripts\\nested\\slow.test.mjs"><failure message="assertion"/></testcase></testsuites>',
  ].join("");
  const timing = parseJUnitTimingSummary(report, "C:\\repo");

  assert.equal(timing.tests, 3);
  assert.equal(timing.failed, 1);
  assert.equal(timing.skipped, 1);
  assert.deepEqual(timing.suites.map(({ path: suitePath }) => suitePath), [
    "scripts/nested/slow.test.mjs",
    "scripts/fast.test.mjs",
  ]);
  assert.equal(timing.suites[1].testCaseSeconds, 0.25);
  assert.equal(timing.suites[1].skipped, 1);
});

test("JUnit telemetry counts cases without file/time attributes and normalizes Windows paths on POSIX", () => {
  const report = [
    '<testcase name="windows" time="0.5" file="C:\\repo\\scripts\\one.test.mjs"></testcase>',
    '<testcase name="unattributed"></testcase>',
  ].join("");
  const timing = parseJUnitTimingSummary(report, "C:\\repo");

  assert.equal(timing.tests, 2);
  assert.equal(timing.suites.find(({ path: suitePath }) => suitePath.includes("one.test.mjs")).path, "scripts/one.test.mjs");
  assert.ok(timing.suites.some(({ path: suitePath, tests }) => suitePath === "(unknown suite)" && tests === 1));
});

test("the installed Node JUnit reporter emits one counted case for every executed test", () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-junit-fixture-"));
  try {
    const fixturePath = path.join(fixtureRoot, "report.test.mjs");
    fs.writeFileSync(fixturePath, [
      'import test from "node:test";',
      'test("first", () => {});',
      'test("skipped", { skip: true }, () => {});',
      'test("third", () => {});',
    ].join("\n"));
    const childEnvironment = { ...process.env };
    delete childEnvironment.NODE_TEST_CONTEXT;
    const report = spawnSync(process.execPath, ["--test", "--test-reporter=junit", "--test-reporter-destination=stdout", fixturePath], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 30000,
      env: childEnvironment,
    });
    assert.equal(report.status, 0, report.stderr);
    const timing = parseJUnitTimingSummary(`${report.stdout ?? ""}${report.stderr ?? ""}`);
    assert.equal(timing.tests, 3, `${report.stdout ?? ""}\n${report.stderr ?? ""}`);
    assert.equal(timing.skipped, 1);
    assert.equal(timing.failed, 0);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("DEVELOPMENT selects tests through transitive static imports and falls back on incomplete graphs", () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runner-dependency-fixture-"));
  try {
    const files = {
      "scripts/ci/a.test.mjs": 'import "./helper.mjs";\n',
      "scripts/ci/b.test.mjs": 'import "./unrelated.mjs";\n',
      "scripts/ci/helper.mjs": 'import "../checks/shared.mjs";\n',
      "scripts/checks/shared.mjs": "export const shared = true;\n",
      "scripts/ci/unrelated.mjs": "export const other = true;\n",
    };
    for (const [relative, content] of Object.entries(files)) {
      const target = path.join(fixtureRoot, ...relative.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }

    assert.deepEqual(
      selectDevelopmentScriptTests({ allFiles: ["scripts/ci/a.test.mjs", "scripts/ci/b.test.mjs"], changedFiles: ["scripts/checks/shared.mjs"], root: fixtureRoot }),
      { files: ["scripts/ci/a.test.mjs"], reason: "transitive imports and statically consumed resources" },
    );
    assert.equal(selectDevelopmentScriptTests({ allFiles: ["scripts/ci/a.test.mjs"], changedFiles: ["package-lock.json"], root: fixtureRoot }).files.length, 1);
    assert.equal(selectDevelopmentScriptTests({ allFiles: ["scripts/ci/a.test.mjs"], changedFiles: [], root: fixtureRoot }).reason, "no changed-file proof; full suite fallback");
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("DEVELOPMENT keeps directly changed tests and falls back for configuration or infrastructure changes", () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runner-direct-and-config-fixture-"));
  try {
    for (const [relative, content] of Object.entries({
      "scripts/ci/changed.test.mjs": 'import "./shared.mjs";\n',
      "scripts/ci/other.test.mjs": 'import "./other.mjs";\n',
      "scripts/ci/shared.mjs": "export const value = true;\n",
      "scripts/ci/other.mjs": "export const value = false;\n",
      "scripts/ci/runner-bootstrap.mjs": "export const configured = true;\n",
    })) {
      const target = path.join(fixtureRoot, ...relative.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    const allFiles = ["scripts/ci/changed.test.mjs", "scripts/ci/other.test.mjs"];

    assert.deepEqual(
      selectDevelopmentScriptTests({ allFiles, changedFiles: ["scripts/ci/changed.test.mjs"], root: fixtureRoot }),
      { files: ["scripts/ci/changed.test.mjs"], reason: "transitive imports and statically consumed resources" },
    );
    assert.deepEqual(
      selectDevelopmentScriptTests({ allFiles, changedFiles: ["scripts/ci/changed.test.mjs", "scripts/AGENTS.md", "documentation/development/TESTING.md"], root: fixtureRoot }),
      { files: ["scripts/ci/changed.test.mjs"], reason: "transitive imports and statically consumed resources" },
    );
    assert.deepEqual(
      selectDevelopmentScriptTests({ allFiles, changedFiles: ["scripts/AGENTS.md"], root: fixtureRoot }),
      { files: allFiles, reason: "no affected test proven; full suite fallback" },
    );
    assert.deepEqual(
      selectDevelopmentScriptTests({ allFiles, changedFiles: ["package.json"], root: fixtureRoot }),
      { files: allFiles, reason: "configuration change requires full suite" },
    );
    assert.deepEqual(
      selectDevelopmentScriptTests({ allFiles, changedFiles: ["scripts/ci/runner-bootstrap.mjs"], root: fixtureRoot }),
      { files: allFiles, reason: "no affected test proven; full suite fallback" },
    );
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("DEVELOPMENT selects tests that statically consume changed documentation and data outside imports", () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runner-resource-fixture-"));
  try {
    const files = {
      "scripts/ci/docs.test.mjs": 'import { readFileSync } from "node:fs";\nconst contractPath = new URL("../../documentation/specs/contract.md", import.meta.url);\nreadFileSync(contractPath, "utf8");\n',
      "scripts/ci/data.test.mjs": 'import fs from "node:fs";\nimport path from "node:path";\nfs.readFileSync(path.join(repoRoot, "apps/web/scripts/contract.json"), "utf8");\n',
      "scripts/ci/unrelated.test.mjs": 'import "./helper.mjs";\n',
      "scripts/ci/helper.mjs": "export const value = true;\n",
      "documentation/specs/contract.md": "Current contract\n",
      "apps/web/scripts/contract.json": "{}\n",
    };
    for (const [relative, content] of Object.entries(files)) {
      const target = path.join(fixtureRoot, ...relative.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    const allFiles = ["scripts/ci/docs.test.mjs", "scripts/ci/data.test.mjs", "scripts/ci/unrelated.test.mjs"];
    assert.deepEqual(selectDevelopmentScriptTests({ allFiles, changedFiles: ["documentation/specs/contract.md"], root: fixtureRoot }), {
      files: ["scripts/ci/docs.test.mjs"], reason: "transitive imports and statically consumed resources",
    });
    fs.rmSync(path.join(fixtureRoot, "documentation/specs/contract.md"));
    assert.deepEqual(selectDevelopmentScriptTests({ allFiles, changedFiles: ["documentation/specs/contract.md"], root: fixtureRoot }), {
      files: ["scripts/ci/docs.test.mjs"], reason: "transitive imports and statically consumed resources",
    });
    assert.deepEqual(selectDevelopmentScriptTests({ allFiles, changedFiles: ["apps/web/scripts/contract.json"], root: fixtureRoot }), {
      files: ["scripts/ci/data.test.mjs"], reason: "transitive imports and statically consumed resources",
    });
    assert.equal(selectDevelopmentScriptTests({ allFiles, changedFiles: ["documentation/unconsumed.md"], root: fixtureRoot }).reason, "no affected test proven; full suite fallback");
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("DEVELOPMENT selects hook-policy for a mixed AGENTS.md and independent-script change", () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runner-mixed-governance-fixture-"));
  try {
    const files = {
      "scripts/ci/hook-policy.test.mjs": 'import { spawnSync } from "node:child_process";\nasync function readRepoFile(path) { return await import("node:fs/promises").then(({ readFile }) => readFile(path, "utf8")); }\nawait readRepoFile("AGENTS.md");\nspawnSync(process.execPath, ["--script=scripts/ci/pre_push_guard.ps1"]);\n',
      "scripts/ci/independent.test.mjs": 'import "./independent.mjs";\n',
      "scripts/ci/independent.mjs": "export const value = true;\n",
      "scripts/ci/pre_push_guard.ps1": "fixture guard\n",
      "AGENTS.md": "Current rules\n",
    };
    for (const [relative, content] of Object.entries(files)) {
      const target = path.join(fixtureRoot, ...relative.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    const allFiles = ["scripts/ci/hook-policy.test.mjs", "scripts/ci/independent.test.mjs"];
    assert.deepEqual(selectDevelopmentScriptTests({ allFiles, changedFiles: ["AGENTS.md", "scripts/ci/independent.mjs"], root: fixtureRoot }), {
      files: allFiles,
      reason: "transitive imports and statically consumed resources",
    });
    assert.deepEqual(selectDevelopmentScriptTests({ allFiles, changedFiles: ["scripts/ci/pre_push_guard.ps1"], root: fixtureRoot }), {
      files: ["scripts/ci/hook-policy.test.mjs"],
      reason: "transitive imports and statically consumed resources",
    });
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("DEVELOPMENT selects the direct consumer of committed architecture fixtures", () => {
  const allFiles = ["scripts/checks/architecture-import-boundary.test.mjs", "scripts/ci/unrelated.test.mjs"];
  assert.deepEqual(selectDevelopmentScriptTests({
    allFiles,
    changedFiles: ["scripts/checks/fixtures/architecture-import-boundary/web/tsconfig.json"],
    root: REPO_ROOT,
  }), {
    files: allFiles,
    reason: "configuration change requires full suite",
  });
});

test("DEVELOPMENT falls back to the full suite for non-literal dynamic and unresolved local imports", () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runner-unknown-import-fixture-"));
  try {
    const files = {
      "scripts/ci/dynamic.test.mjs": 'import "./dynamic.mjs";\n',
      "scripts/ci/unresolved.test.mjs": 'import "./unresolved.mjs";\n',
      "scripts/ci/other.test.mjs": 'import "./other.mjs";\n',
      "scripts/ci/dynamic.mjs": 'const target = "./shared.mjs"; await import(target);\n',
      "scripts/ci/unresolved.mjs": 'import "./missing-local-module.mjs";\n',
      "scripts/ci/other.mjs": "export const value = false;\n",
      "scripts/ci/shared.mjs": "export const value = true;\n",
    };
    for (const [relative, content] of Object.entries(files)) {
      const target = path.join(fixtureRoot, ...relative.split("/"));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
    const allFiles = ["scripts/ci/dynamic.test.mjs", "scripts/ci/unresolved.test.mjs", "scripts/ci/other.test.mjs"];

    for (const changedFile of ["scripts/ci/shared.mjs", "scripts/ci/missing-local-module.mjs"]) {
      const selected = selectDevelopmentScriptTests({ allFiles, changedFiles: [changedFile], root: fixtureRoot });
      assert.deepEqual(selected.files, allFiles);
      assert.match(selected.reason, /dependency graph incomplete; full suite fallback/);
    }
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("test batches isolate repository overrides without changing the parent identity", () => {
  const source = {
    CMM_DYNAMIC_CANDIDATE_SHA: "candidate",
    CMM_DYNAMIC_CANDIDATE_ROOT: "tree",
    CMM_CANONICAL_REPO_ROOT: "repository",
    CMM_VALIDATION_SCOPE: "DYNAMIC_CANDIDATE",
    CMM_NODE_TEST_BASE_SHA: "base",
    CANDIDATE_SHA: "ci-candidate",
    GIT_DIR: "git-dir",
    GIT_WORK_TREE: "git-tree",
    GIT_INDEX_FILE: "git-index",
    KEEP_ME: "yes",
  };
  for (const family of ["exclusive", "parallel"]) {
    assert.deepEqual(environmentForBatch(family, source), { KEEP_ME: "yes" });
  }
  assert.equal(source.CMM_DYNAMIC_CANDIDATE_SHA, "candidate");
  assert.equal(source.GIT_INDEX_FILE, "git-index");
  assert.ok(EXCLUSIVE_SCRIPT_TEST_FILES.has("scripts/ci/run-validation-mode.test.mjs"));
  assert.ok(partitionScriptTestFiles(discoverScriptTestFiles()).exclusiveFiles.includes("scripts/ci/run-validation-mode.test.mjs"));
});

test("discoverScriptTestFiles matches an independent inventory of the four historical globs without duplicates", () => {
  const discovered = discoverScriptTestFiles(REPO_ROOT);
  const independent = collectHistoricalGlobsIndependently(REPO_ROOT);
  assert.equal(new Set(discovered).size, discovered.length);
  assert.deepEqual(discovered, independent);
  assert.ok(discovered.some((file) => file.endsWith(".test.mjs")));
  assert.ok(discovered.some((file) => file.startsWith("apps/web/scripts/")));
});

test("the independent inventory tolerates a disappearing child directory and propagates other errors", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-inventory-race-"));
  const disappearing = path.join(root, "scripts", "temporary");
  try {
    writeFixtureFile(root, "scripts/kept.test.mjs", "");
    writeFixtureFile(root, "scripts/temporary/removed.test.mjs", "");
    const readDirectory = (dir, options) => {
      if (dir === disappearing) fs.rmSync(disappearing, { recursive: true });
      return fs.readdirSync(dir, options);
    };
    assert.deepEqual(collectHistoricalGlobsIndependently(root, readDirectory), ["scripts/kept.test.mjs"]);
    assert.equal(fs.existsSync(disappearing), false);
    const denied = Object.assign(new Error("access denied"), { code: "EACCES" });
    assert.throws(() => collectHistoricalGlobsIndependently(root, (dir, options) => {
      if (dir !== root) throw denied;
      return fs.readdirSync(dir, options);
    }), (error) => error === denied);
    const missingRoot = Object.assign(new Error("missing root"), { code: "ENOENT" });
    assert.throws(() => collectHistoricalGlobsIndependently(root, () => { throw missingRoot; }),
      (error) => error === missingRoot);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("CI test temporary directories do not fall back to the repository", () => {
  const ciRoot = path.join(REPO_ROOT, "scripts/ci");
  const files = fs.readdirSync(ciRoot, { recursive: true })
    .filter((file) => /\.test\.(?:mjs|js)$/.test(file));
  const unsafeTemporaryRoot = /\bmkdtemp(?:Sync)?\s*\(\s*(?:path\.)?(?:join|resolve)\s*\(\s*(?:process\.env\.(?:TEMP|TMP)\b|["']\.["'])/;
  for (const file of files) {
    assert.doesNotMatch(fs.readFileSync(path.join(ciRoot, file), "utf8"), unsafeTemporaryRoot, file);
  }
});

test("discoverScriptTestFiles covers all four historical globs and excludes node_modules and coverage in a fixture tree", () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runner-fixture-"));
  try {
    const filesToCreate = [
      "scripts/alpha.test.mjs",
      "scripts/nested/beta.test.js",
      "apps/web/scripts/gamma.test.mjs",
      "apps/web/scripts/nested/delta.test.js",
      "scripts/node_modules/ignored.test.mjs",
      "scripts/coverage/ignored.test.js",
      "apps/web/scripts/node_modules/ignored.test.js",
      "apps/web/scripts/coverage/ignored.test.mjs",
      "scripts/helper.mjs",
      "apps/web/scripts/helper.ts",
    ];
    for (const relPath of filesToCreate) {
      const absPath = path.join(fixtureRoot, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, "// fixture\n", "utf8");
    }

    const discovered = discoverScriptTestFiles(fixtureRoot);
    assert.deepEqual(discovered, [
      "apps/web/scripts/gamma.test.mjs",
      "apps/web/scripts/nested/delta.test.js",
      "scripts/alpha.test.mjs",
      "scripts/nested/beta.test.js",
    ]);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});
