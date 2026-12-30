import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { analyzeQualityGaming, collectChangedRecords } from "./check-quality-gaming.mjs";

function record(file, addedLines, { beforeText = "", afterText = addedLines.join("\n"), deletedLines = [], addedBlocks = [addedLines] } = {}) {
  return { path: file, beforeText, afterText, addedLines, deletedLines, addedBlocks };
}

function has(report, family, code) {
  return report.findings.some((finding) => finding.family === family && finding.code === code);
}

test("detects a trivial operator wrapper while retaining a real multi-branch transformation", () => {
  const wrapper = record("apps/web/src/lib/value.ts", ["export const nullableAmount = (v: number | null | undefined) => v ?? null;"]);
  const report = analyzeQualityGaming([wrapper]);
  assert.equal(has(report, "complexity/functionLength", "trivial-operator-wrapper"), true);

  const business = record("apps/web/src/lib/value.ts", [
    "export function normalizeMission(value) {",
    "  if (value === null) return { status: 'missing' };",
    "  if (value < 0) return { status: 'invalid' };",
    "  const rounded = Math.round(value * 100) / 100;",
    "  return { status: 'ready', amount: Math.max(0, rounded) };",
    "}",
  ]);
  assert.equal(has(analyzeQualityGaming([business]), "complexity/functionLength", "trivial-operator-wrapper"), false);
});

test("signals a modified function at the maintained complexity ceiling and ignores a small function", () => {
  const branches = Array.from({ length: 19 }, (_, index) => `  if (value === ${index}) result += ${index};`);
  const near = record("apps/web/src/services/mission-status.ts", ["function normalizeStatus(value) {", "  let result = 0;", ...branches, "  return result;", "}"]);
  assert.equal(has(analyzeQualityGaming([near]), "complexity/functionLength", "near-complexity-threshold"), true);

  const small = record("apps/web/src/services/mission-status.ts", ["function normalizeStatus(value) {", "  if (!value) return null;", "  return value.trim();", "}"]);
  assert.equal(has(analyzeQualityGaming([small]), "complexity/functionLength", "near-complexity-threshold"), false);
});

test("signals compressed additions without flagging readable multi-line control flow", () => {
  const compressed = record("apps/web/src/components/value.tsx", ["const node = <div><span>A</span><span>B</span><span>C</span></div>; const value = 2; const next = value + 1;"]);
  assert.equal(has(analyzeQualityGaming([compressed]), "complexity/functionLength", "compressed-source-line"), true);

  const readable = record("apps/web/src/components/value.tsx", ["const value = 2;", "const next = value + 1;", "return <div>{next}</div>;"]);
  assert.equal(has(analyzeQualityGaming([readable]), "complexity/functionLength", "compressed-source-line"), false);

  const props = record("apps/web/src/components/value.tsx", [`const control = <Button aria-label="${"readable attribute ".repeat(12)}" onClick={handleClick} />;`]);
  assert.equal(has(analyzeQualityGaming([props]), "complexity/functionLength", "compressed-source-line"), false);
});

test("blocks added code lines over 220 characters while ignoring comments and literal text", () => {
  const attributes = Array.from({ length: 16 }, (_, index) => `data-property-${index}="x"`).join(" ");
  const compactJsx = `const node = <Panel ${attributes} />;`;
  assert.ok(compactJsx.length > 220);
  const finding = analyzeQualityGaming([record("apps/web/src/components/value.tsx", [compactJsx])]).findings.find((item) =>
    item.code === "compressed-source-line");
  assert.ok(finding);
  assert.equal(finding.line, 1);
  assert.match(finding.message, /caractères de code/);

  const url = `const docs = "${"https://docs.example.invalid/route/".repeat(10)}";`;
  const literal = `const label = "${"long interface text ".repeat(12)}";`;
  const comment = `// ${"documentation-only text ".repeat(12)}`;
  assert.ok(url.length > 220 && literal.length > 220 && comment.length > 220);
  assert.equal(analyzeQualityGaming([record("apps/web/src/components/value.tsx", [url, literal, comment])])
    .findings.some((item) => item.code === "compressed-source-line"), false);
});

test("quality gaming compares a base ref with the current worktree candidate", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-gaming-worktree-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Quality fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "quality@example.invalid"], { cwd: root });
  const file = "apps/web/src/value.tsx";
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), "export const value = 1;\n");
  execFileSync("git", ["add", "--", file], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "base"], { cwd: root });
  const baseRef = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const code = `const node = <Panel ${Array.from({ length: 16 }, (_, index) => `data-property-${index}="x"`).join(" ")} />;`;
  fs.writeFileSync(path.join(root, file), `${code}\n`);

  const records = collectChangedRecords({ baseRef, files: [file] }, root);
  assert.equal(has(analyzeQualityGaming(records), "complexity/functionLength", "compressed-source-line"), true);
});

test("quality gaming includes explicitly selected untracked files as additions", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-gaming-untracked-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Quality fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "quality@example.invalid"], { cwd: root });
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  execFileSync("git", ["add", "--", "README.md"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "base"], { cwd: root });
  const baseRef = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const file = "scripts/new-module.mjs";
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  const compressed = `export const result = 1; ${"const value = result; ".repeat(12)}`;
  fs.writeFileSync(path.join(root, file), `${compressed}\n`);

  const records = collectChangedRecords({ baseRef, files: [file] }, root);
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "A");
  assert.equal(records[0].beforeText, "");
  assert.equal(records[0].afterText, `${compressed}\n`);
  assert.equal(has(analyzeQualityGaming(records), "complexity/functionLength", "compressed-source-line"), true);
});

test("a renamed file only analyzes its actual content delta", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-gaming-rename-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Quality fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "quality@example.invalid"], { cwd: root });
  const from = "src/legacy.ts";
  const to = "src/canonical.ts";
  const legacy = [
    "export async function legacyRead() {",
    "  try {",
    "    return await Promise.resolve(1);",
    "  } catch {",
    "    return undefined;",
    "  }",
    "}",
  ].join("\n") + "\n";
  fs.mkdirSync(path.dirname(path.join(root, from)), { recursive: true });
  fs.writeFileSync(path.join(root, from), legacy);
  execFileSync("git", ["add", "--all"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "base"], { cwd: root });
  const baseRef = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  fs.renameSync(path.join(root, from), path.join(root, to));

  const records = collectChangedRecords({ baseRef, files: [from, to] }, root);

  assert.deepEqual(records, []);
});

test("a new quality-gaming pattern remains blocking inside a renamed file", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-gaming-rename-addition-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Quality fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "quality@example.invalid"], { cwd: root });
  const from = "src/legacy.ts";
  const to = "src/canonical.ts";
  const before = [
    "export async function legacyRead() {",
    "  return await Promise.resolve(1);",
    "}",
    "export const note = 'keep this source stable';",
    "export const marker = 1;",
    "export const anotherMarker = 2;",
    "export const finalMarker = 3;",
  ].join("\n") + "\n";
  fs.mkdirSync(path.dirname(path.join(root, from)), { recursive: true });
  fs.writeFileSync(path.join(root, from), before);
  execFileSync("git", ["add", "--all"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "base"], { cwd: root });
  const baseRef = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  fs.renameSync(path.join(root, from), path.join(root, to));
  fs.appendFileSync(path.join(root, to), "export const hidden = Promise.resolve(1).catch(() => undefined);\n");

  const records = collectChangedRecords({ baseRef, files: [from, to] }, root);
  const report = analyzeQualityGaming(records);

  assert.equal(records.length, 1);
  assert.equal(records[0].status, "R");
  assert.equal(has(report, "type-safety/ASYNC_SAFETY", "swallowed-catch"), true);
});

test("detects net top-heavy displacement into a neighbor approaching REVIEW", () => {
  const sourceBefore = Array.from({ length: 120 }, (_, index) => `const sourceLine${index} = ${index};`).join("\n");
  const sourceAfter = Array.from({ length: 90 }, (_, index) => `const sourceLine${index} = ${index};`).join("\n");
  const helperBefore = Array.from({ length: 570 }, (_, index) => `const helperLine${index} = ${index};`).join("\n");
  const helperAfter = `${helperBefore}\n${Array.from({ length: 25 }, (_, index) => `const movedLine${index} = ${index};`).join("\n")}`;
  const report = analyzeQualityGaming([
    record("apps/web/src/reports/source.ts", [], { beforeText: sourceBefore, afterText: sourceAfter, deletedLines: Array(30).fill("removed") }),
    record("apps/web/src/reports/source-helper.ts", Array(25).fill("added"), { beforeText: helperBefore, afterText: helperAfter }),
  ]);
  assert.equal(has(report, "top-heavy", "neighbor-helper-displacement"), true);

  const farHelper = record("apps/web/src/reports/source-helper.ts", Array(25).fill("added"), { beforeText: "small", afterText: Array(100).fill("small").join("\n") });
  assert.equal(has(analyzeQualityGaming([
    record("apps/web/src/reports/source.ts", [], { beforeText: sourceBefore, afterText: sourceAfter, deletedLines: Array(30).fill("removed") }), farHelper,
  ]), "top-heavy", "neighbor-helper-displacement"), false);
});

test("detects identifier-normalized clones but not different behavior", () => {
  const cloneA = [
    "export function calculateAlpha(input) {",
    "  if (input.active) {",
    "    input.record('alpha');",
    "    return input.amount + 1;",
    "  }",
    "  return 0;",
  ];
  const cloneB = cloneA.map((line) => line.replaceAll("Alpha", "Beta").replaceAll("alpha", "beta"));
  assert.equal(has(analyzeQualityGaming([
    record("apps/web/src/lib/alpha.ts", cloneA),
    record("apps/web/src/lib/beta.ts", cloneB),
  ]), "duplication", "normalized-added-clone"), true);

  const distinct = cloneA.map((line) => line.replace("return input.amount + 1", "return Math.max(0, input.amount - 5)"));
  assert.equal(has(analyzeQualityGaming([
    record("apps/web/src/lib/alpha.ts", cloneA),
    record("apps/web/src/lib/beta.ts", distinct),
  ]), "duplication", "normalized-added-clone"), false);
});

test("detects artificial dead-code consumers and defined-only tests", () => {
  const fake = record("apps/web/src/lib/value.test.ts", ["void unusedExport;", "expect(unusedExport).toBeDefined();"]);
  const report = analyzeQualityGaming([fake]);
  assert.equal(has(report, "dead-code", "artificial-void-consumer"), true);
  assert.equal(has(report, "dead-code", "defined-only-test"), true);

  const behavioral = record("apps/web/src/lib/value.test.ts", ["expect(normalize(-1)).toEqual({ status: 'invalid' });"]);
  assert.equal(analyzeQualityGaming([behavioral]).findings.some((finding) => finding.family === "dead-code"), false);

  const reexport = record("apps/web/src/lib/index.ts", ["export { helper } from './helper';"]);
  const fakeImport = record("apps/web/src/lib/index.test.ts", ["import { helper } from './index';", "void helper;"]);
  assert.equal(has(analyzeQualityGaming([reexport, fakeImport]), "dead-code", "re-export-with-fake-consumer"), true);

  const intentionalCalls = record("apps/web/src/lib/effects.ts", ["void load();", "void client.refresh();"]);
  assert.equal(analyzeQualityGaming([intentionalCalls]).findings.some((finding) => finding.family === "dead-code"), false);
});

test("detects type suppressions and swallowed catches, but accepts logged rethrows and justified exceptions", () => {
  const unsafe = record("apps/web/src/lib/value.ts", [
    "const forced = payload as unknown as Value;",
    "const present = payload!.value;",
    "const result = request().catch(() => null);",
    "try { await run(); } catch {}",
  ]);
  const unsafeReport = analyzeQualityGaming([unsafe]);
  assert.equal(has(unsafeReport, "type-safety/ASYNC_SAFETY", "type-suppression"), true);
  assert.equal(has(unsafeReport, "type-safety/ASYNC_SAFETY", "non-null-assertion"), true);
  assert.equal(has(unsafeReport, "type-safety/ASYNC_SAFETY", "swallowed-catch"), true);
  assert.equal(has(unsafeReport, "type-safety/ASYNC_SAFETY", "empty-catch"), true);

  const safe = record("apps/web/src/lib/value.ts", [
    "try { await run(); } catch (err) {",
    "  logger.error(err);",
    "  throw err;",
    "}",
    "// compatibility reason: historical payload shape is documented",
    "const documented = payload as any;",
  ]);
  assert.equal(analyzeQualityGaming([safe]).findings.some((finding) => finding.family === "type-safety/ASYNC_SAFETY"), false);
});

test("detects a dynamic import replacing the removed static import in the diff", () => {
  const swap = record("apps/web/src/lib/loader.ts", ["const domain = await import('@/lib/domain');"], {
    deletedLines: ["import { readDomain } from '@/lib/domain';"],
  });
  assert.equal(has(analyzeQualityGaming([swap]), "cycles/architecture-boundary", "dynamic-static-import-swap"), true);

  const independent = record("apps/web/src/lib/loader.ts", ["const optional = await import('@/lib/optional');"]);
  assert.equal(has(analyzeQualityGaming([independent]), "cycles/architecture-boundary", "dynamic-static-import-swap"), false);

  const acrossFiles = analyzeQualityGaming([
    record("apps/web/src/lib/fileA.ts", [], {
      afterText: "export const value = 1;",
      deletedLines: ["import { readDomain } from '@/lib/domain';"],
    }),
    record("apps/web/src/lib/fileB.ts", ["const domain = await import('@/lib/domain');"]),
  ]);
  assert.equal(has(acrossFiles, "cycles/architecture-boundary", "dynamic-static-import-swap"), false);
});

test("parses JSX before detecting changed non-null assertions in .jsx files", () => {
  const jsx = record("apps/web/src/components/value.jsx", [
    "const Value = ({ payload }) => <span>{payload!.value}</span>;",
  ]);
  assert.equal(has(analyzeQualityGaming([jsx]), "type-safety/ASYNC_SAFETY", "non-null-assertion"), true);
});

test("detects active documentation exclusions and large section loss without relocation", () => {
  const deleted = ["## Active section", ...Array.from({ length: 25 }, (_, index) => `Historical detail ${index}.`)];
  const exclusion = record("documentation/development/quality-fix-rigor.md", ["Exclude documentation/development/quality-fix-rigor.md from the active docs list."]);
  const lostSection = record("documentation/development/testing-quality-audits.md", [], { deletedLines: deleted });
  const report = analyzeQualityGaming([exclusion, lostSection]);
  assert.equal(has(report, "documentation-maintainability", "active-doc-exclusion"), true);
  assert.equal(has(report, "documentation-maintainability", "large-section-without-visible-move"), true);

  const satellite = record("documentation/development/testing-quality-audits-history.md", ["## Active section", "Historical detail moved."]);
  assert.equal(has(analyzeQualityGaming([lostSection, satellite]), "documentation-maintainability", "large-section-without-visible-move"), false);

  const archived = record("documentation/index.md", ["Archive documentation/history/2023.md."]);
  assert.equal(has(analyzeQualityGaming([archived]), "documentation-maintainability", "active-doc-exclusion"), false);
});

test("qualifies candidate spec removal separately and recognizes an owner handoff", () => {
  const file = "documentation/specs/example/README_CODEX.md";
  const beforeText = `Statut : CANDIDATE\n\n## Scope and compatibility\n${"Candidate details for owner transfer.\n".repeat(24)}`;
  const removed = record(file, [], { beforeText, afterText: "", deletedLines: beforeText.split("\n") });
  const signal = analyzeQualityGaming([removed]);
  assert.equal(has(signal, "documentation-maintainability", "candidate-doc-removed-check-owners"), true);
  assert.equal(has(signal, "documentation-maintainability", "large-section-without-visible-move"), false);

  const owner = record("documentation/specs/README.md", [`Removed candidate details now live in ${file}.`]);
  assert.equal(has(analyzeQualityGaming([removed, owner]), "documentation-maintainability", "candidate-doc-removed-check-owners"), false);

  const current = record("documentation/specs/active.md", [], { beforeText: "Status: CURRENT\n## Active\n", afterText: "", deletedLines: ["Status: CURRENT", "## Active", ...Array.from({ length: 22 }, (_, i) => `Details ${i}`)] });
  assert.equal(has(analyzeQualityGaming([current]), "documentation-maintainability", "large-section-without-visible-move"), true);
});

test("signals edits to gate baselines and policies, without flagging an application value", () => {
  const baseline = record("scripts/checks/complexity-baseline.json", ["  \"ceiling\": 21,"]);
  assert.equal(has(analyzeQualityGaming([baseline]), "integrity-of-quality-gates", "gate-owner-modified"), true);
  const suppression = record("apps/web/src/lib/value.ts", ["// eslint-disable-next-line complexity -- convenient"]);
  assert.equal(has(analyzeQualityGaming([suppression]), "integrity-of-quality-gates", "gate-owner-modified"), true);

  const application = record("apps/web/src/lib/quality.ts", ["const retryLimit = 21;"]);
  assert.equal(analyzeQualityGaming([application]).findings.some((finding) => finding.family === "integrity-of-quality-gates"), false);
});

test("accepts append-only top-heavy scan scope and treats policy tests as tests", () => {
  const beforeText = [
    'export const HEAVY_FILE_EXTENSIONS = new Set([".ts", ".js"]);',
    'export const TOP_HEAVY_SCAN_ROOTS = Object.freeze(["scripts", "e2e"]);',
    'export const VALUE = 600;',
  ].join("\n");
  const afterText = beforeText
    .replace('[".ts", ".js"]', '[".ts", ".js", ".py"]')
    .replace('["scripts", "e2e"]', '["scripts", "e2e", "maintenance/python"]');
  const expandedScope = record("scripts/checks/top-heavy-measurement.mjs", [".py", "maintenance/python"], {
    beforeText,
    afterText,
    deletedLines: ["old scope"],
  });
  assert.equal(has(analyzeQualityGaming([expandedScope]), "integrity-of-quality-gates", "gate-owner-modified"), false);

  const narrowedScope = record("scripts/checks/top-heavy-measurement.mjs", ["removed scope"], {
    beforeText,
    afterText: afterText.replace('"scripts", ', ""),
    deletedLines: ["scripts"],
  });
  assert.equal(has(analyzeQualityGaming([narrowedScope]), "integrity-of-quality-gates", "gate-owner-modified"), true);

  const changedThreshold = record("scripts/checks/top-heavy-measurement.mjs", [["export const VALUE = ", "599;"].join("")], {
    beforeText,
    afterText: afterText.replace("VALUE = 600", ["VALUE = ", "599"].join("")),
    deletedLines: [["export const VALUE = ", "600;"].join("")],
  });
  assert.equal(has(analyzeQualityGaming([changedThreshold]), "integrity-of-quality-gates", "gate-owner-modified"), true);

  const policyTest = record("scripts/checks/top-heavy-policy.test.mjs", ["assert.deepEqual(actual, expected);"]);
  assert.equal(has(analyzeQualityGaming([policyTest]), "integrity-of-quality-gates", "gate-owner-modified"), false);

  const policy = record("scripts/checks/top-heavy-policy.mjs", ["export const VALUE = 599;"]);
  assert.equal(has(analyzeQualityGaming([policy]), "integrity-of-quality-gates", "gate-owner-modified"), true);
});

test("accepts a complexity baseline tightened without additions or raised ceilings", () => {
  const file = "scripts/checks/complexity-baseline.json";
  const beforeText = JSON.stringify({ entries: [{ metric: "complexity", path: "apps/web/src/value.ts",
    functionIdentity: "named:value#1", ceiling: 12 }] });
  const afterText = JSON.stringify({ entries: [{ metric: "complexity", path: "apps/web/src/value.ts",
    functionIdentity: "named:value#1", ceiling: 8 }] });
  const tightened = record(file, ['"ceiling": 8'], { beforeText, afterText });
  assert.equal(has(analyzeQualityGaming([tightened]), "integrity-of-quality-gates", "gate-owner-modified"), false);

  const raised = record(file, ['"ceiling": 13'], { beforeText, afterText: afterText.replace('"ceiling":8', '"ceiling":13').replace('"ceiling": 8', '"ceiling": 13') });
  assert.equal(has(analyzeQualityGaming([raised]), "integrity-of-quality-gates", "gate-owner-modified"), true);
});
