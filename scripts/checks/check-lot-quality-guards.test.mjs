import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { detectNewDeadExports, detectNewImportCycles, searchSourceFilesByName } from "./lot-quality-import-graph.mjs";
import { evaluateCoverageFloor, runCoverageFloor } from "./lot-quality-coverage.mjs";
import { compareBaselineTightening } from "./lot-quality-baseline.mjs";
import { runLotLint, runUnusedVars } from "./lot-quality-style.mjs";

function repository(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lot-quality-guards-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Quality fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "quality@example.invalid"], { cwd: root });
  return root;
}

function write(root, file, text) {
  const absolute = path.join(root, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, text);
}

function baseCommit(root, files) {
  execFileSync("git", ["add", "--", ...files], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "base"], { cwd: root });
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}

test("unused-vars detects imports, destructured bindings and locals in selected scripts", async (t) => {
  const root = repository(t);
  const file = "scripts/target.mjs";
  write(root, file, "import { readFile as unusedImport } from 'node:fs';\nconst { unusedBinding, usedBinding } = { unusedBinding: 1, usedBinding: 2 };\nconst unusedLocal = 3;\nexport const result = usedBinding;\n");
  const report = await runUnusedVars({ root, files: [file] });
  assert.equal(report.status, "FAIL");
  assert.match(report.findings.map((item) => item.reason).join(" "), /unusedImport/);
  assert.match(report.findings.map((item) => item.reason).join(" "), /unusedBinding/);
  assert.match(report.findings.map((item) => item.reason).join(" "), /unusedLocal/);
});

test("unused-vars passes a used import, destructuring and local", async (t) => {
  const root = repository(t);
  const file = "scripts/target.mjs";
  write(root, file, "import { basename } from 'node:path';\nconst { value } = { value: basename('a') };\nexport const result = value;\n");
  const report = await runUnusedVars({ root, files: [file] });
  assert.equal(report.status, "PASS");
  assert.deepEqual(report.findings, []);
});

test("unused-vars applies TypeScript rules to .mts configuration files", async (t) => {
  const root = repository(t);
  const file = "apps/web/vitest.config.mts";
  write(root, file, "const unusedConfig = true;\nexport const config = {};\n");
  const report = await runUnusedVars({ root, files: [file] });
  assert.equal(report.status, "FAIL");
  assert.match(report.findings.map((item) => item.reason).join(" "), /unusedConfig/);
  assert.deepEqual(report.measuredFiles, [file]);
});

test("targeted lint reports errors and ignores paths outside workspace lint scope", async (t) => {
  const root = repository(t);
  write(root, "apps/web/src/value.ts", "export const value = 1;\n");
  const errors = await runLotLint({ root, files: ["apps/web/src/value.ts", "scripts/checks/tool.mjs"],
    workspaceLintRunner: async ({ files }) => ({ measurementStatus: "MEASURED", measuredFiles: files,
      findings: [{ file: files[0], line: 12, ruleId: "max-lines", message: "too long", severity: "warning", workspace: "web" }] }),
  });
  assert.equal(errors.status, "FAIL");
  assert.equal(errors.findings[0].family, "lint");
  const notApplicable = await runLotLint({ root, files: ["scripts/checks/tool.mjs"] });
  assert.equal(notApplicable.status, "NOT_APPLICABLE");
});

test("runs script and workspace lint concurrently for a mixed selected lot", async (t) => {
  const root = repository(t);
  const runtimeFile = "apps/web/src/value.ts";
  const scriptFile = "scripts/checks/tool.mjs";
  write(root, runtimeFile, "export const value = 1;\n");
  write(root, scriptFile, "export const tool = 1;\n");
  let scriptStarted = false;
  let workspaceStarted = false;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const resultPromise = runLotLint({ root, files: [runtimeFile, scriptFile],
    scriptLintRunner: async () => {
      scriptStarted = true;
      await gate;
      return { status: "PASS", findings: [], measuredFiles: [scriptFile] };
    },
    workspaceLintRunner: async () => {
      workspaceStarted = true;
      await gate;
      return { findings: [], measuredFiles: [runtimeFile] };
    },
  });
  await Promise.resolve();
  assert.equal(scriptStarted, true);
  assert.equal(workspaceStarted, true);
  release();
  assert.equal((await resultPromise).status, "PASS");
});

test("targeted lint and V8 coverage skip deleted runtime paths", async (t) => {
  const root = repository(t);
  const liveFile = "apps/web/src/live.ts";
  const deletedFile = "apps/web/src/deleted.ts";
  const vitestConfig = "apps/mobile/vitest.config.ts";
  write(root, liveFile, "export const live = 1;\n");
  let lintedFiles;
  const lint = await runLotLint({ root, files: [liveFile, deletedFile, vitestConfig], workspaceLintRunner: async ({ files }) => {
    lintedFiles = files;
    return { measuredFiles: files, findings: [] };
  } });
  assert.equal(lint.status, "PASS");
  assert.deepEqual(lintedFiles, [liveFile]);

  let coveredFiles;
  const coverage = await runCoverageFloor({ root, files: [liveFile, deletedFile, vitestConfig], vitestRunner: async ({ args, cwd, files }) => {
    coveredFiles = files;
    const reportPath = args.find((arg) => arg.startsWith("--outputFile=")).slice("--outputFile=".length);
    const coveragePath = args.find((arg) => arg.startsWith("--coverage.reportsDirectory=")).slice("--coverage.reportsDirectory=".length);
    fs.mkdirSync(path.dirname(path.resolve(cwd, reportPath)), { recursive: true });
    fs.mkdirSync(path.resolve(cwd, coveragePath), { recursive: true });
    fs.writeFileSync(path.resolve(cwd, reportPath), JSON.stringify({ testResults: [{ name: "live.test.ts" }] }));
    fs.writeFileSync(path.resolve(cwd, coveragePath, "coverage-summary.json"), JSON.stringify({
      [path.resolve(root, liveFile)]: { lines: { covered: 5, total: 10 }, statements: { covered: 5, total: 10 } },
    }));
    return { status: 0 };
  } });
  assert.equal(coverage.status, "PASS");
  assert.deepEqual(lintedFiles, [liveFile]);
  assert.deepEqual(coveredFiles, [liveFile]);
  assert.deepEqual(coverage.measuredFiles, [liveFile]);
});

test("cycles blocks a new reachable import cycle and accepts an unchanged cycle", (t) => {
  const root = repository(t);
  const a = "apps/web/src/a.ts";
  const b = "apps/web/src/b.ts";
  write(root, a, "export const a = 1;\n");
  write(root, b, "export const b = 1;\n");
  const baseRef = baseCommit(root, [a, b]);
  write(root, a, "import { b } from './b'; export const a = b;\n");
  write(root, b, "import { a } from './a'; export const b = a;\n");
  const added = detectNewImportCycles({ root, files: [a, b], baseRef });
  assert.equal(added.status, "FAIL");
  assert.match(added.findings[0].reason, /new cycle/);
  execFileSync("git", ["add", "--", a, b], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "cycle"], { cwd: root });
  const unchanged = detectNewImportCycles({ root, files: [a, b], baseRef: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim() });
  assert.equal(unchanged.status, "PASS");
});

test("dead-code delta blocks a new unused export and accepts a direct consumer", (t) => {
  const root = repository(t);
  const source = "apps/web/src/value.ts";
  write(root, source, "export const oldValue = 1;\n");
  const baseRef = baseCommit(root, [source]);
  write(root, source, "export const oldValue = 1;\nexport function newValue() { return 2; }\n");
  const dead = detectNewDeadExports({ root, files: [source], baseRef, searchRunner: searchSourceFilesByName });
  assert.equal(dead.status, "FAIL");
  assert.equal(dead.findings[0].value, "newValue");
  write(root, "apps/web/src/consumer.ts", "import { newValue } from './value'; export const result = newValue();\n");
  const used = detectNewDeadExports({ root, files: [source], baseRef, searchRunner: searchSourceFilesByName });
  assert.equal(used.status, "PASS");
});

test("dead-code delta accepts exports consumed by the Next app page runtime", (t) => {
  const root = repository(t);
  write(root, "README.md", "baseline\n");
  const baseRef = baseCommit(root, ["README.md"]);
  const page = "apps/web/src/app/(app)/admin/relations-institutionnelles/page.tsx";
  write(root, page, "export const dynamic = 'force-dynamic';\nexport const metadata = { robots: { index: false } };\nexport default function Page() { return null; }\n");
  const result = detectNewDeadExports({ root, files: [page], baseRef, searchRunner: searchSourceFilesByName });
  assert.equal(result.status, "PASS");
  assert.deepEqual(result.findings, []);
});

test("coverage floor distinguishes not applicable, unmeasured, exact floor and below-floor", () => {
  assert.equal(evaluateCoverageFloor({ files: ["scripts/checks/tool.mjs"] }).status, "NOT_APPLICABLE");
  const file = "apps/web/src/lib/value.ts";
  assert.equal(evaluateCoverageFloor({ files: [file], testsFound: false }).status, "NOT_MEASURED");
  const summary = (lines, statements = lines) => ({
    [path.resolve(file)]: {
      lines: { covered: lines, total: 100 },
      statements: { covered: statements, total: 100 },
      branches: { covered: 1, total: 4 },
      functions: { covered: 5, total: 10 },
    },
  });
  assert.equal(evaluateCoverageFloor({ files: [file], coverageSummary: summary(50) }).status, "PASS");
  const low = evaluateCoverageFloor({ files: [file], coverageSummary: summary(49) });
  assert.equal(low.status, "FAIL");
  assert.equal(low.findings.length, 2);
  assert.match(low.findings[0].reason, /ajouter ou corriger un test directement lié/);
  assert.deepEqual(low.measurements[0].metrics.branches, { covered: 1, total: 4, pct: 25 });
  assert.deepEqual(low.measurements[0].metrics.functions, { covered: 5, total: 10, pct: 50 });
});

test("coverage runner invokes related V8 tests for only the selected runtime file", async (t) => {
  const root = repository(t);
  const file = "apps/web/src/lib/value.ts";
  write(root, file, "export const value = 1;\n");
  let command;
  const report = await runCoverageFloor({ root, files: [file], vitestRunner: async ({ args, cwd, files, timeout }) => {
    command = { args, cwd, files, timeout };
    const reportPath = args.find((arg) => arg.startsWith("--outputFile=")).slice("--outputFile=".length);
    const coveragePath = args.find((arg) => arg.startsWith("--coverage.reportsDirectory=")).slice("--coverage.reportsDirectory=".length);
    const absoluteSource = path.resolve(root, file);
    fs.mkdirSync(path.dirname(path.resolve(cwd, reportPath)), { recursive: true });
    fs.mkdirSync(path.resolve(cwd, coveragePath), { recursive: true });
    fs.writeFileSync(path.resolve(cwd, reportPath), JSON.stringify({ testResults: [{ name: "value.test.ts" }] }));
    fs.writeFileSync(path.resolve(cwd, coveragePath, "coverage-summary.json"), JSON.stringify({
      [absoluteSource]: { lines: { covered: 50, total: 100 }, statements: { covered: 50, total: 100 } },
    }));
    return { status: 0 };
  } });
  assert.equal(report.status, "PASS");
  assert.deepEqual(command.files, [file]);
  assert.equal(command.args.includes("related"), true);
  assert.equal(command.args.includes("--maxWorkers=2"), true);
  assert.equal(command.args.some((arg) => arg.startsWith("--coverage.include=")), true);
  assert.equal(command.args.some((arg) => arg.includes("value.test.ts")), false);
  assert.equal(command.timeout, 600_000);
});

test("coverage runner batches larger runtime lots and aggregates every measured file", async (t) => {
  const root = repository(t);
  const files = Array.from({ length: 11 }, (_, index) => `apps/web/src/lib/value-${index}.ts`);
  for (const file of files) write(root, file, `export const value${files.indexOf(file)} = 1;\n`);
  const calls = [];
  const timeouts = [];
  const report = await runCoverageFloor({ root, files, vitestRunner: async ({ args, cwd, files: batchFiles, timeout }) => {
    calls.push(batchFiles);
    timeouts.push(timeout);
    const reportPath = args.find((arg) => arg.startsWith("--outputFile=")).slice("--outputFile=".length);
    const coveragePath = args.find((arg) => arg.startsWith("--coverage.reportsDirectory=")).slice("--coverage.reportsDirectory=".length);
    const coverageSummary = Object.fromEntries(batchFiles.map((file) => [path.resolve(root, file), {
      lines: { covered: 5, total: 10 }, statements: { covered: 5, total: 10 },
    }]));
    fs.mkdirSync(path.dirname(path.resolve(cwd, reportPath)), { recursive: true });
    fs.mkdirSync(path.resolve(cwd, coveragePath), { recursive: true });
    fs.writeFileSync(path.resolve(cwd, reportPath), JSON.stringify({ testResults: batchFiles.map((file) => ({ name: `${file}.test.ts` })) }));
    fs.writeFileSync(path.resolve(cwd, coveragePath, "coverage-summary.json"), JSON.stringify(coverageSummary));
    return { status: 0 };
  } });

  assert.deepEqual(calls.map((batch) => batch.length), [4, 4, 3]);
  assert.deepEqual(timeouts, [600_000, 600_000, 600_000]);
  assert.deepEqual(calls.flat(), files);
  assert.equal(report.status, "PASS");
  assert.deepEqual(report.measuredFiles, files);
});

test("coverage runner reports the failed related test from Vitest JSON output", async (t) => {
  const root = repository(t);
  const file = "apps/web/src/lib/value.ts";
  const failingTest = path.resolve(root, "apps/web/src/components/value.test.tsx");
  write(root, file, "export const value = 1;\n");
  const report = await runCoverageFloor({ root, files: [file], vitestRunner: async ({ args, cwd }) => {
    const reportPath = args.find((arg) => arg.startsWith("--outputFile=")).slice("--outputFile=".length);
    fs.mkdirSync(path.dirname(path.resolve(cwd, reportPath)), { recursive: true });
    fs.writeFileSync(path.resolve(cwd, reportPath), JSON.stringify({ testResults: [{
      name: failingTest,
      status: "failed",
      assertionResults: [{
        status: "failed",
        fullName: "value remains available",
        failureMessages: [`AssertionError: expected 0 to be 1\n    at ${failingTest}:12:3`],
      }],
    }] }));
    return { status: 1, stdout: "JSON report written", stderr: "" };
  } });

  assert.equal(report.status, "FAIL");
  assert.match(report.findings[0].reason, /apps\/web\/src\/components\/value\.test\.tsx:12/);
  assert.match(report.findings[0].reason, /value remains available/);
  assert.match(report.findings[0].reason, /expected 0 to be 1/);
});

test("coverage runner returns NOT_MEASURED when no directly linked test runs", async (t) => {
  const root = repository(t);
  const file = "apps/web/src/lib/value.ts";
  write(root, file, "export const value = 1;\n");
  const report = await runCoverageFloor({ root, files: [file], vitestRunner: async ({ args, cwd }) => {
    const reportPath = args.find((arg) => arg.startsWith("--outputFile=")).slice("--outputFile=".length);
    fs.mkdirSync(path.dirname(path.resolve(cwd, reportPath)), { recursive: true });
    fs.writeFileSync(path.resolve(cwd, reportPath), JSON.stringify({ testResults: [] }));
    return { status: 0 };
  } });
  assert.equal(report.status, "FAIL");
  assert.equal(report.findings[0].value, "NOT_MEASURED");
});

test("baseline tightening accepts only reductions and removals", () => {
  const file = "scripts/checks/complexity-baseline.json";
  const before = JSON.stringify({ entries: [
    { metric: "complexity", path: "a.ts", functionIdentity: "a", ceiling: 12 },
    { metric: "complexity", path: "b.ts", functionIdentity: "b", ceiling: 8 },
  ] });
  const tightened = JSON.stringify({ entries: [{ metric: "complexity", path: "a.ts", functionIdentity: "a", ceiling: 10 }] });
  const pass = compareBaselineTightening(file, before, tightened);
  assert.equal(pass.status, "PASS");
  assert.equal(pass.lowered.length, 1);
  assert.equal(pass.removed.length, 1);
  assert.equal(compareBaselineTightening(file, before, JSON.stringify({ entries: [
    { metric: "complexity", path: "a.ts", functionIdentity: "a", ceiling: 13 },
    { metric: "complexity", path: "c.ts", functionIdentity: "c", ceiling: 5 },
  ] })).status, "FAIL");

  const heavyFile = "scripts/checks/heavy-files-baseline.json";
  const heavyBefore = JSON.stringify({ allowed: [], review: [{ path: "a.ts", maxLines: 500, maxBytes: 12000 }] });
  const heavyTightened = JSON.stringify({ allowed: [], review: [{ path: "a.ts", maxLines: 450, maxBytes: 10000 }] });
  assert.equal(compareBaselineTightening(heavyFile, heavyBefore, heavyTightened).status, "PASS");
  assert.equal(compareBaselineTightening(heavyFile, heavyBefore,
    JSON.stringify({ allowed: [], review: [{ path: "a.ts", maxLines: 500, maxBytes: 12001 }] })).status, "FAIL");
});
