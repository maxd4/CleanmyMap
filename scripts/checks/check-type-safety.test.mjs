import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

import { analyzeTypeSafetySources, isolatedTypedBatches, runTypeSafetyAudit } from "./check-type-safety.mjs";
import { isTypedWorkerMemoryFailure, typeSafetyBatchPolicy } from "./type-safety-batch-policy.mjs";

test("resource policy bounds batches and recognizes only memory failures", () => {
  const low = typeSafetyBatchPolicy({ availableBytes: 512 * 1024 ** 2 });
  const high = typeSafetyBatchPolicy({ availableBytes: 32 * 1024 ** 3 });
  assert.ok(low.batchSize < high.batchSize);
  assert.equal(high.batchSize, 256);
  assert.equal(high.batchesPerWorker, 16);
  assert.throws(() => typeSafetyBatchPolicy({ batchSize: 0 }), /positive integer/);
  assert.equal(isTypedWorkerMemoryFailure({ stderr: "JavaScript heap out of memory" }), true);
  assert.equal(isTypedWorkerMemoryFailure({ signal: "SIGABRT", stderr: "invalid config" }), false);
});

test("reused programs preserve imported types, parsing failures and exceptions across batch boundaries", async () => {
  const project = fixtureProject();
  try {
    const sources = {
      "types.ts": "export const payload: any = JSON.parse('{}');",
      "first.ts": "import { payload } from './types'; export function first(): string { return payload.value; }",
      "second.ts": "import { payload } from './types'; export function second(): string { return payload(); }",
      "broken.ts": "export const = ;",
      "documented.ts": "// @ts-expect-error -- fixture contract\nconst value: string = 1;",
    };
    const files = Object.entries(sources).map(([name, source]) => {
      const absolutePath = path.join(project.root, name);
      fs.writeFileSync(absolutePath, source);
      return { path: name, absolutePath, source, workspace: "web", fixture: true };
    });
    fs.writeFileSync(path.join(project.root, "tsconfig.json"), JSON.stringify({
      compilerOptions: { strict: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true },
      include: ["*.ts"],
    }));
    const input = {
      root: project.root, files, webBatchSize: 1,
      projects: [{ workspace: "web", workspaceRoot: process.cwd(), eslintCwd: project.root,
        tsconfigPath: path.join(project.root, "tsconfig.json"),
        ruleIds: ["@typescript-eslint/no-unsafe-assignment", "@typescript-eslint/no-unsafe-call",
          "@typescript-eslint/no-unsafe-member-access", "@typescript-eslint/no-unsafe-return"] }],
    };
    const legacy = await analyzeTypeSafetySources({ ...input, executionMode: "legacy" });
    const bounded = await analyzeTypeSafetySources({ ...input, executionMode: "bounded" });
    for (const key of ["status", "measurementStatus", "findings", "exceptions", "diagnostics", "coverage"]) {
      assert.deepEqual(bounded[key], legacy[key], key);
    }
    assert.ok(bounded.findings.some((finding) => finding.file === "second.ts" && finding.ruleId === "@typescript-eslint/no-unsafe-call"));
    assert.ok(bounded.diagnostics.some((diagnostic) => diagnostic.code === "PARSER_FAILED"));
    assert.ok(bounded.exceptions.some((exception) => exception.file === "documented.ts"));
    const count = (report) => report.execution.workers.flatMap((worker) => worker.batches)
      .reduce((sum, batch) => sum + batch.programInitializations, 0);
    assert.ok(count(bounded) < count(legacy), `programs: ${count(bounded)} vs ${count(legacy)}`);
    let attempts = 0;
    const retried = await analyzeTypeSafetySources({ ...input, webBatchSize: 2, typedWorkerRunner(options) {
      if (attempts++ === 0) throw Object.assign(new Error("simulated heap out of memory"), { memoryFailure: true });
      return isolatedTypedBatches(options);
    } });
    assert.equal(retried.execution.retries.length, 1);
    assert.equal(retried.execution.retries[0].batchSize, 1);
    assert.deepEqual(retried.findings, legacy.findings);
    assert.deepEqual(retried.diagnostics, legacy.diagnostics);
    const recycled = await analyzeTypeSafetySources({ ...input, typedWorkerRunner(options) {
      return isolatedTypedBatches({ ...options, policy: { ...options.policy, rssBudgetBytes: 1 } });
    } });
    assert.equal(recycled.execution.workers.length, files.length);
    assert.deepEqual(recycled.findings, legacy.findings);
    assert.deepEqual(recycled.exceptions, legacy.exceptions);
    await assert.rejects(analyzeTypeSafetySources({ ...input, typedWorkerRunner() {
      throw new Error("invalid worker configuration");
    } }), /invalid worker configuration/);
  } finally { fs.rmSync(project.root, { recursive: true, force: true }); }
});

function fixtureProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-type-safety-"));
  const sourcePath = path.join(root, "fixture.ts");
  const source = `
async function floating(): Promise<void> {
  Promise.resolve();
}

async function handled(): Promise<string> {
  return await Promise.resolve("ok");
}

function misused(condition: Promise<boolean>): boolean {
  if (condition) return true;
  [1].forEach(async () => { await Promise.resolve(); });
  return false;
}

function unsafe(): string {
  const raw: any = JSON.parse("{}");
  const assigned: string = raw;
  raw.value;
  raw();
  return raw;
}

function documentedFireAndForget(): void {
  // fire-and-forget -- the caller intentionally does not await telemetry
  void Promise.resolve();
}

function undocumentedFireAndForget(): void {
  void Promise.resolve();
}

function commentedWithoutVoid(): void {
  // fire-and-forget -- telemetry intentionally detached
  Promise.resolve();
}

// eslint-disable-next-line @typescript-eslint/no-floating-promises -- telemetry is intentionally detached
void Promise.resolve();

// eslint-disable-next-line @typescript-eslint/no-floating-promises
void Promise.resolve();

// @ts-expect-error -- fixture intentionally exercises a documented exception
const documentedException: string = 1;

// @ts-ignore
const undocumentedSuppression: string = 2;
`;
  fs.writeFileSync(sourcePath, source, "utf8");
  fs.writeFileSync(path.join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true }, include: ["fixture.ts"] }), "utf8");
  return { root, sourcePath, source };
}

function fixtureFile(project, workspace = "mobile") {
  return {
    path: "fixture.ts",
    absolutePath: project.sourcePath,
    source: project.source,
    workspace,
    tracked: false,
    gitStatus: "",
    fixture: true,
  };
}

function fixtureWorkspaceRoot(project, typescriptVersion) {
  const workspaceRoot = path.join(project.root, `workspace-${typescriptVersion}`);
  const typescriptPackageRoot = path.join(workspaceRoot, "node_modules", "typescript");
  fs.mkdirSync(typescriptPackageRoot, { recursive: true });
  fs.writeFileSync(path.join(typescriptPackageRoot, "package.json"), JSON.stringify({ version: typescriptVersion }), "utf8");
  return workspaceRoot;
}

test("bounded Web batches preserve typed findings, exceptions and coverage", async () => {
  const project = fixtureProject();
  try {
    const secondPath = path.join(project.root, "second.ts");
    const secondSource = "export function unsafe(value: any): string { value.member(); return value; }\n";
    fs.writeFileSync(secondPath, secondSource);
    fs.writeFileSync(path.join(project.root, "tsconfig.json"), JSON.stringify({
      compilerOptions: { strict: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true },
      include: ["*.ts"],
    }));
    const input = {
      root: project.root,
      files: [fixtureFile(project, "web"), {
        path: "second.ts", absolutePath: secondPath, source: secondSource, workspace: "web", fixture: true,
      }],
      projects: [{
        workspace: "web", workspaceRoot: process.cwd(), eslintCwd: project.root,
        tsconfigPath: path.join(project.root, "tsconfig.json"),
        ruleIds: ["@typescript-eslint/no-floating-promises", "@typescript-eslint/no-misused-promises",
          "@typescript-eslint/no-unsafe-assignment", "@typescript-eslint/no-unsafe-member-access",
          "@typescript-eslint/no-unsafe-call", "@typescript-eslint/no-unsafe-return"],
      }],
    };
    const reference = await analyzeTypeSafetySources({ ...input, eslintFactory: (options) => new ESLint(options) });
    const bounded = await analyzeTypeSafetySources({ ...input, webBatchSize: 1 });
    for (const key of ["status", "findings", "exceptions", "diagnostics", "coverage"]) {
      assert.deepEqual(bounded[key], reference[key], key);
    }
    assert.ok(bounded.findings.some((finding) => finding.file === "second.ts" && finding.ruleId === "@typescript-eslint/no-unsafe-call"));
    await assert.rejects(analyzeTypeSafetySources({ ...input, webBatchSize: 0 }), /positive integer/);
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("inventory measures tracked and untracked sources and reports an unavailable workspace", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "type-safety-inventory-"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const git = (...args) => execFileSync("git", args, { cwd: root, env, stdio: "pipe" });
  try {
    git("init");
    const web = path.join(root, "apps/web");
    fs.mkdirSync(path.join(web, "node_modules/typescript"), { recursive: true });
    fs.writeFileSync(path.join(web, "node_modules/typescript/package.json"), '{"version":"5.9.3"}');
    fs.mkdirSync(path.join(web, "src"), { recursive: true });
    fs.writeFileSync(path.join(web, "tsconfig.json"), JSON.stringify({
      compilerOptions: { strict: true, target: "ES2022", module: "ESNext" }, include: ["src/*.ts"],
    }));
    fs.writeFileSync(path.join(web, "src/tracked.ts"), "export const tracked = 1;\n");
    const deletedPath = path.join(web, "src/deleted.ts");
    fs.writeFileSync(deletedPath, "export const deleted = true;\n");
    fs.writeFileSync(path.join(web, "src/new.ts"), "export const value: any = 1;\n");
    fs.writeFileSync(path.join(root, ".gitignore"), "node_modules/\n");
    git("add", "apps/web/src/tracked.ts", "apps/web/src/deleted.ts");
    fs.rmSync(deletedPath);
    fs.mkdirSync(path.join(root, "apps/mobile"), { recursive: true });
    fs.writeFileSync(path.join(root, "apps/mobile/unsupported.ts"), "export const value = 1;\n");
    const report = await runTypeSafetyAudit({ root });
    assert.equal(report.status, "FAIL");
    assert.equal(report.summary.filesMeasured, 2);
    assert.ok(report.diagnostics.some((entry) => entry.code === "UNSUPPORTED_TYPESCRIPT_VERSION"));
    const webReport = await runTypeSafetyAudit({ root, scope: "web" });
    assert.equal(webReport.status, "PASS");
    assert.equal(webReport.measurementStatus, "MEASURED_NOT_RATCHETED");
    assert.equal(webReport.coverage[0].filesInScope, 3);
    assert.equal(webReport.coverage[0].filesMeasured, 2);
    assert.deepEqual(webReport.coverage[0].ignoredFilePaths, ["apps/web/src/deleted.ts"]);
    assert.equal(webReport.coverage[0].notMeasuredFileReasons["apps/web/src/deleted.ts"], "WORKTREE_SOURCE_MISSING");
    const cli = execFileSync(process.execPath, [
      fileURLToPath(new URL("./check-type-safety.mjs", import.meta.url)), "--scope=web",
    ], { cwd: root, env, encoding: "utf8" });
    assert.match(cli, /Type safety audit: \d+\/\d+ files typed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a failed isolated Web worker propagates its error", async () => {
  const project = fixtureProject();
  try {
    await assert.rejects(analyzeTypeSafetySources({
      root: project.root, files: [fixtureFile(project, "web")],
      projects: [{
        workspace: "web", workspaceRoot: process.cwd(), ignorePatterns: { length: 1 },
        tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: ["@typescript-eslint/no-floating-promises"],
      }],
    }), /Typed lint worker failed/);
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("an unparseable source cannot receive a documented fire-and-forget exception", async () => {
  const project = fixtureProject();
  try {
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [{ ...fixtureFile(project), source: "const = ;" }],
      projects: [{
        workspace: "mobile", workspaceRoot: process.cwd(), tsconfigPath: path.join(project.root, "tsconfig.json"),
        ruleIds: ["@typescript-eslint/no-floating-promises"],
      }],
      eslintFactory: () => ({ lintText: async () => [{ messages: [{
        ruleId: "@typescript-eslint/no-floating-promises", line: 1, column: 1, severity: 1, message: "floating",
      }] }] }),
    });
    assert.equal(report.findings.length, 1);
    assert.equal(report.exceptions.length, 0);
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("détecte TYPE_SAFETY et ASYNC_SAFETY sans confondre une promesse attendue", async () => {
  const project = fixtureProject();
  try {
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [fixtureFile(project)],
      projects: [{ workspace: "mobile", workspaceRoot: process.cwd(), eslintCwd: project.root, tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: [
        "@typescript-eslint/no-floating-promises",
        "@typescript-eslint/no-misused-promises",
        "@typescript-eslint/no-unsafe-assignment",
        "@typescript-eslint/no-unsafe-member-access",
        "@typescript-eslint/no-unsafe-call",
        "@typescript-eslint/no-unsafe-return",
        "@typescript-eslint/no-explicit-any",
      ] }],
    });
    const ruleIds = new Set(report.findings.map((finding) => finding.ruleId));
    assert.equal(report.status, "PASS");
    assert.equal(report.diagnostics.length, 0);
    assert.ok(ruleIds.has("@typescript-eslint/no-floating-promises"));
    assert.ok(ruleIds.has("@typescript-eslint/no-misused-promises"));
    assert.ok(ruleIds.has("@typescript-eslint/no-explicit-any"));
    assert.ok(ruleIds.has("@typescript-eslint/no-unsafe-assignment"));
    assert.ok(ruleIds.has("@typescript-eslint/no-unsafe-member-access"));
    assert.ok(ruleIds.has("@typescript-eslint/no-unsafe-call"));
    assert.ok(ruleIds.has("@typescript-eslint/no-unsafe-return"));
    assert.equal(report.exceptions.length, 3);
    assert.ok(report.exceptions.every((exception) => exception.documentedException));
    assert.ok(report.findings.some((finding) => finding.ruleId === "@typescript-eslint/no-floating-promises"));
    const commentedWithoutVoidLine = project.source.split(/\r?\n/).findIndex((line) => line.includes("fire-and-forget -- telemetry intentionally detached")) + 2;
    assert.ok(report.findings.some((finding) => finding.ruleId === "@typescript-eslint/no-floating-promises" && finding.line === commentedWithoutVoidLine));
    assert.ok(report.findings.some((finding) => finding.ruleId === "typescript/ignore"));
    assert.ok(report.findings.some((finding) => finding.ruleId === "eslint/suppression" && finding.message.includes("sans justification")));
    assert.ok(report.exceptions.some((exception) => exception.ruleId === "eslint/suppression" && exception.reason.includes("telemetry is intentionally detached")));
    assert.ok(report.findings.every((finding) => finding.line >= 1 && finding.column >= 1));
    assert.ok(report.findings.every((finding) => finding.status === "FIXTURE"));
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("analyse les fichiers depuis le disque sans exiger une copie source conservée dans l'inventaire", async () => {
  const project = fixtureProject();
  try {
    const file = fixtureFile(project);
    delete file.source;
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [file],
      projects: [{ workspace: "mobile", workspaceRoot: fixtureWorkspaceRoot(project, "5.9.3"), tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: ["@typescript-eslint/no-floating-promises"] }],
      eslintFactory: () => ({ lintText: async () => [{ ignored: false, messages: [] }] }),
    });
    assert.equal(report.summary.filesInScope, 1);
    assert.equal(report.summary.filesMeasured, 1);
    assert.equal(report.diagnostics.length, 0);
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("une fixture linéaire et correctement attendue reste propre", async () => {
  const project = fixtureProject();
  project.source = `
async function clean(): Promise<number> {
  const value = await Promise.resolve(1);
  return value;
}
`;
  fs.writeFileSync(project.sourcePath, project.source, "utf8");
  try {
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [fixtureFile(project)],
      projects: [{ workspace: "mobile", workspaceRoot: process.cwd(), eslintCwd: project.root, tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: [
        "@typescript-eslint/no-floating-promises", "@typescript-eslint/no-misused-promises", "@typescript-eslint/no-unsafe-assignment", "@typescript-eslint/no-unsafe-member-access", "@typescript-eslint/no-unsafe-call", "@typescript-eslint/no-unsafe-return", "@typescript-eslint/no-explicit-any",
      ] }],
    });
    assert.equal(report.status, "PASS");
    assert.equal(report.diagnostics.length, 0);
    assert.equal(report.findings.length, 0);
    assert.equal(report.summary.findingsByFamily.TYPE_SAFETY, 0);
    assert.equal(report.summary.findingsByFamily.ASYNC_SAFETY, 0);
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("refuse une couverture Web lorsque TypeScript est hors peer range", async () => {
  const project = fixtureProject();
  try {
    const unsupportedWorkspaceRoot = fixtureWorkspaceRoot(project, "7.0.2");
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [fixtureFile(project, "web")],
      projects: [{ workspace: "web", workspaceRoot: unsupportedWorkspaceRoot, eslintCwd: project.root, tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: ["@typescript-eslint/no-unsafe-assignment"] }],
    });
    assert.equal(report.status, "FAIL");
    assert.equal(report.measurementStatus, "MEASUREMENT_FAILED");
    assert.equal(report.coverage[0].effectiveCoverage, "UNSUPPORTED_CONFIGURATION");
    assert.equal(report.summary.filesMeasured, 0);
    assert.equal(report.diagnostics[0].code, "UNSUPPORTED_TYPESCRIPT_VERSION");
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("préserve la couverture Mobile par fichier malgré une configuration Web incompatible", async () => {
  const project = fixtureProject();
  const mobilePath = path.join(project.root, "mobile.ts");
  const webPath = path.join(project.root, "web.ts");
  const cleanMobile = `async function mobileClean(): Promise<number> { return await Promise.resolve(1); }\n`;
  fs.writeFileSync(mobilePath, cleanMobile, "utf8");
  fs.writeFileSync(webPath, "function webClean(value: any): string { return value; }\n", "utf8");
  fs.writeFileSync(path.join(project.root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler", noEmit: true }, include: ["*.ts"] }), "utf8");
  const baseFile = (sourcePath, filePath, workspace, source) => ({
    path: filePath,
    absolutePath: sourcePath,
    source,
    workspace,
    tracked: true,
    gitStatus: "",
    fixture: true,
  });
  try {
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [
        baseFile(webPath, "apps/web/src/web.ts", "web", fs.readFileSync(webPath, "utf8")),
        baseFile(mobilePath, "apps/mobile/mobile.ts", "mobile", cleanMobile),
      ],
      projects: [
        { workspace: "web", workspaceRoot: fixtureWorkspaceRoot(project, "7.0.2"), eslintCwd: project.root, tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: ["@typescript-eslint/no-unsafe-assignment"] },
        { workspace: "mobile", workspaceRoot: process.cwd(), eslintCwd: project.root, tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: ["@typescript-eslint/no-floating-promises", "@typescript-eslint/no-misused-promises"] },
      ],
    });
    const webCoverage = report.coverage.find((entry) => entry.workspace === "web");
    const mobileCoverage = report.coverage.find((entry) => entry.workspace === "mobile");
    assert.equal(report.status, "FAIL");
    assert.equal(webCoverage.effectiveCoverage, "UNSUPPORTED_CONFIGURATION");
    assert.deepEqual(webCoverage.measuredFilePaths, []);
    assert.deepEqual(mobileCoverage.measuredFilePaths, ["apps/mobile/mobile.ts"]);
    assert.deepEqual(report.summary.measuredFilePaths, ["apps/mobile/mobile.ts"]);
    assert.equal(report.summary.filesMeasured, 1);
    assert.equal(report.summary.filesWithTypedCoverage, 1);
    assert.ok(report.diagnostics.some((diagnostic) => diagnostic.code === "UNSUPPORTED_TYPESCRIPT_VERSION"));
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("ne déclare pas TYPED un fichier dont le parser échoue", async () => {
  const project = fixtureProject();
  project.source = "function broken( {\n";
  fs.writeFileSync(project.sourcePath, project.source, "utf8");
  try {
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [fixtureFile(project)],
      projects: [{ workspace: "mobile", workspaceRoot: process.cwd(), eslintCwd: project.root, tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: ["@typescript-eslint/no-floating-promises"] }],
    });
    const coverage = report.coverage[0];
    assert.equal(report.status, "FAIL");
    assert.equal(report.measurementStatus, "MEASUREMENT_FAILED");
    assert.equal(coverage.filesMeasured, 0);
    assert.deepEqual(coverage.measuredFilePaths, []);
    assert.deepEqual(coverage.failedFilePaths, ["fixture.ts"]);
    assert.equal(coverage.notMeasuredFileReasons["fixture.ts"], "PARSER_FAILED");
    assert.equal(report.summary.filesMeasured, 0);
    assert.equal(report.summary.filesWithTypedCoverage, 0);
    assert.ok(report.diagnostics.some((diagnostic) => diagnostic.code === "PARSER_FAILED"));
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("rattache une exception void à l'expression exacte du finding", async () => {
  const project = fixtureProject();
  project.source = `
function sameLine(): void {
  // fire-and-forget -- telemetry intentionally detached
  void Promise.resolve(); Promise.resolve();
}

function adjacentLines(): void {
  // fire-and-forget -- telemetry intentionally detached
  void Promise.resolve();
  Promise.resolve();
}
`;
  fs.writeFileSync(project.sourcePath, project.source, "utf8");
  try {
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [fixtureFile(project)],
      projects: [{ workspace: "mobile", workspaceRoot: process.cwd(), eslintCwd: project.root, tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: ["@typescript-eslint/no-floating-promises"] }],
    });
    const floatingFindings = report.findings.filter((finding) => finding.ruleId === "@typescript-eslint/no-floating-promises");
    assert.equal(report.diagnostics.length, 0);
    assert.equal(report.exceptions.length, 2);
    assert.equal(floatingFindings.length, 2);
    assert.ok(floatingFindings.every((finding) => finding.line >= 1 && finding.column >= 1));
    assert.equal(new Set(report.exceptions.map((exception) => exception.line)).size, 2);
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});

test("ne fabrique pas de couverture TYPED pour un fichier ignoré par ESLint", async () => {
  const project = fixtureProject();
  const ignoredPath = path.join(project.root, "ignored.ts");
  fs.writeFileSync(ignoredPath, "Promise.resolve();\n", "utf8");
  try {
    const report = await analyzeTypeSafetySources({
      root: project.root,
      files: [{ path: "ignored.ts", absolutePath: ignoredPath, source: fs.readFileSync(ignoredPath, "utf8"), workspace: "mobile", tracked: true, gitStatus: "" }],
      projects: [{ workspace: "mobile", workspaceRoot: process.cwd(), eslintCwd: project.root, tsconfigPath: path.join(project.root, "tsconfig.json"), ruleIds: ["@typescript-eslint/no-floating-promises"], ignorePatterns: ["**/ignored.ts"] }],
      eslintFactory: () => ({ lintText: async () => [{ ignored: true, messages: [] }] }),
    });
    const coverage = report.coverage[0];
    assert.equal(report.status, "FAIL");
    assert.equal(coverage.filesMeasured, 0);
    assert.deepEqual(coverage.measuredFilePaths, []);
    assert.deepEqual(coverage.ignoredFilePaths, ["ignored.ts"]);
    assert.equal(coverage.notMeasuredFileReasons["ignored.ts"], "ESLINT_IGNORED");
    assert.equal(report.summary.filesWithTypedCoverage, 0);
    assert.ok(report.diagnostics.some((diagnostic) => diagnostic.code === "ESLINT_IGNORED"));
  } finally {
    fs.rmSync(project.root, { recursive: true, force: true });
  }
});
