import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { detectNewImportCycles } from "./lot-quality-import-graph.mjs";

function createRepository(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-lot-cycles-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "CleanMyMap test"], { cwd: root });
  execFileSync("git", ["config", "user.email", "test@example.invalid"], { cwd: root });
  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  }
  execFileSync("git", ["add", "--all"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "test baseline"], { cwd: root });
  return root;
}

test("does not assign an existing dependency cycle to an unchanged attributed entry", (t) => {
  const root = createRepository(t, {
    "src/entry.ts": 'import "./module-a";\n',
    "src/module-a.ts": 'import "./module-b";\n',
    "src/module-b.ts": 'import "./module-a";\n',
  });

  const report = detectNewImportCycles({ root, files: ["src/entry.ts"], baseRef: "HEAD" });

  assert.equal(report.status, "PASS");
  assert.deepEqual(report.findings, []);
});

test("blocks a new cycle that includes an attributed file", (t) => {
  const root = createRepository(t, {
    "src/entry.ts": 'import "./module-a";\n',
    "src/module-a.ts": "export const value = 1;\n",
  });
  fs.writeFileSync(path.join(root, "src/module-a.ts"), 'import "./entry";\nexport const value = 1;\n');

  const report = detectNewImportCycles({ root, files: ["src/entry.ts", "src/module-a.ts"], baseRef: "HEAD" });

  assert.equal(report.status, "FAIL");
  assert.equal(report.findings.length, 1);
  assert.match(report.findings[0].reason, /new cycle/);
});

test("does not report a cycle made only of explicit type imports", (t) => {
  const root = createRepository(t, {
    "src/entry.ts": 'import type { ModuleValue } from "./module-a";\nexport type EntryValue = ModuleValue;\n',
    "src/module-a.ts": 'import type { EntryValue } from "./entry";\nexport type ModuleValue = EntryValue;\n',
  });
  fs.writeFileSync(path.join(root, "src/entry.ts"), 'import type { ModuleValue } from "./module-a";\nexport type EntryValue = ModuleValue | null;\n');

  const report = detectNewImportCycles({ root, files: ["src/entry.ts"], baseRef: "HEAD" });

  assert.equal(report.status, "PASS");
  assert.deepEqual(report.findings, []);
});

test("blocks a runtime cycle even when its imports also carry type specifiers", (t) => {
  const root = createRepository(t, {
    "src/entry.ts": 'import { type ModuleType, moduleValue } from "./module-a";\nexport const selected = moduleValue;\nexport type EntryType = ModuleType;\n',
    "src/module-a.ts": 'export type ModuleType = string;\nexport const moduleValue = 1;\n',
  });
  fs.writeFileSync(path.join(root, "src/module-a.ts"), 'import { type EntryType, selected } from "./entry";\nexport type ModuleType = EntryType;\nexport const moduleValue = selected;\n');

  const report = detectNewImportCycles({ root, files: ["src/entry.ts", "src/module-a.ts"], baseRef: "HEAD" });

  assert.equal(report.status, "FAIL");
  assert.equal(report.findings.length, 1);
  assert.match(report.findings[0].reason, /new cycle/);
});

test("ignores a cycle created only by a non-attributed worktree dependency", (t) => {
  const root = createRepository(t, {
    "src/entry.ts": 'import "./dependency-a";\nexport const selected = false;\n',
    "src/dependency-a.ts": "export const value = 1;\n",
  });
  fs.writeFileSync(path.join(root, "src/entry.ts"), 'import "./dependency-a";\nexport const selected = true;\n');
  fs.writeFileSync(path.join(root, "src/dependency-a.ts"), 'import "./entry";\nexport const value = 1;\n');

  const report = detectNewImportCycles({ root, files: ["src/entry.ts"], baseRef: "HEAD" });

  assert.equal(report.status, "PASS");
  assert.deepEqual(report.findings, []);
});

test("blocks a candidate cycle even when unrelated worktree files also contain a cycle", (t) => {
  const root = createRepository(t, {
    "src/entry.ts": 'import "./module-a";\nexport const value = 1;\n',
    "src/module-a.ts": "export const value = 1;\n",
    "src/foreign-a.ts": "export const foreignA = 1;\n",
    "src/foreign-b.ts": "export const foreignB = 2;\n",
  });
  fs.writeFileSync(path.join(root, "src/entry.ts"), 'import "./module-a";\nexport const value = 2;\n');
  fs.writeFileSync(path.join(root, "src/module-a.ts"), 'import "./entry";\nexport const value = 1;\n');
  fs.writeFileSync(path.join(root, "src/foreign-a.ts"), 'import "./foreign-b";\nexport const foreignA = 1;\n');
  fs.writeFileSync(path.join(root, "src/foreign-b.ts"), 'import "./foreign-a";\nexport const foreignB = 2;\n');

  const report = detectNewImportCycles({ root, files: ["src/entry.ts", "src/module-a.ts"], baseRef: "HEAD" });

  assert.equal(report.status, "FAIL");
  assert.equal(report.findings.length, 1);
  assert.match(report.findings[0].reason, /new cycle/);
  assert.ok(report.findings[0].value.includes(path.join(root, "src", "entry.ts")));
});
