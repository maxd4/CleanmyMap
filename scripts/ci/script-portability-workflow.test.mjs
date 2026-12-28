import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "../..");

test("portable script contracts use a separate filtered multi-OS workflow", () => {
  const portable = fs.readFileSync(path.join(root, ".github/workflows/script-portability.yml"), "utf8");
  const e2e = fs.readFileSync(path.join(root, ".github/workflows/e2e-supabase.yml"), "utf8");
  assert.match(portable, /^name: script-portability$/m);
  assert.match(portable, /push:\s*\n\s+branches:\s*\[main\]/);
  assert.match(portable, /workflow_dispatch:/);
  assert.match(portable, /cancel-in-progress:\s*true/);
  assert.match(portable, /os:\s*\[windows-latest, ubuntu-latest, macos-latest\]/);
  assert.match(portable, /permissions:\s*\n\s+contents: read/);
  for (const requiredPath of [".github/workflows/script-portability.yml", "package.json", "package-lock.json", "scripts/dev/dev-with-fallback-port.mjs"]) {
    assert.ok(portable.includes(requiredPath), `portable workflow path missing ${requiredPath}`);
  }
  assert.match(portable, /npm run test:portable:scripts/);
  assert.match(portable, /audit:repository-tree:self-test/);
  assert.doesNotMatch(e2e, /script-portability:|portable_scripts_relevant|npm run test:portable:scripts/);
  assert.match(e2e, /!scripts\/dev\/dev-with-fallback-port\.mjs/);
  assert.match(e2e, /!scripts\/ci\/select-e2e-sql-plan\.test\.mjs/);
});
