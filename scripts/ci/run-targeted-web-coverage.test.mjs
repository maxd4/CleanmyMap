import assert from "node:assert/strict";
import test from "node:test";

import { buildVitestArguments } from "./targeted-web-coverage-command.mjs";

test("targeted Vitest paths and V8 includes use the derived src-relative file once", () => {
  const arguments_ = buildVitestArguments({ fullSuite: false, files: ["src/lib/reports/report.ts"] });

  assert.deepEqual(arguments_.slice(0, 3), ["vitest", "related", "src/lib/reports/report.ts"]);
  assert.ok(arguments_.includes("--coverage.include=src/lib/reports/report.ts"));
  assert.ok(!arguments_.some((argument) => argument.includes("src/src/")));
});

test("targeted V8 escapes literal route-group parentheses", () => {
  const arguments_ = buildVitestArguments({ fullSuite: false, files: ["src/app/(app)/reports/page-orchestration.tsx"] });

  assert.deepEqual(arguments_.slice(1, 3), ["related", "src/app/(app)/reports/page-orchestration.tsx"]);
  assert.ok(arguments_.includes("--coverage.include=src/app/\\(app\\)/reports/page-orchestration.tsx"));
});

test("FULL uses the global Vitest run and does not invent a changed-file allowlist", () => {
  const arguments_ = buildVitestArguments({ fullSuite: true, files: [] });

  assert.deepEqual(arguments_.slice(0, 2), ["vitest", "run"]);
  assert.ok(!arguments_.some((argument) => argument.startsWith("--coverage.include=")));
});

test("suspended V8 still runs targeted behavioral tests without a coverage provider", () => {
  const arguments_ = buildVitestArguments({ fullSuite: false, files: ["src/lib/reports/report.ts"], coverage: false });
  assert.deepEqual(arguments_.slice(0, 3), ["vitest", "related", "src/lib/reports/report.ts"]);
  assert.ok(!arguments_.includes("--coverage"));
  assert.ok(arguments_.includes("--reporter=json"));
});
