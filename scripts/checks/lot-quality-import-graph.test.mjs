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
