import assert from "node:assert/strict";
import test from "node:test";

import { buildVitestArguments } from "./targeted-web-coverage-command.mjs";

test("targeted Vitest paths and V8 includes use the derived src-relative file once", () => {
  const arguments_ = buildVitestArguments({ fullSuite: false, files: ["src/lib/reports/report.ts"] });

  assert.deepEqual(arguments_.slice(0, 3), ["vitest", "related", "src/lib/reports/report.ts"]);
  assert.ok(arguments_.includes("--coverage.include=src/lib/reports/report.ts"));
  assert.ok(!arguments_.some((argument) => argument.includes("src/src/")));
});

test("FULL uses the global Vitest run and does not invent a changed-file allowlist", () => {
  const arguments_ = buildVitestArguments({ fullSuite: true, files: [] });

  assert.deepEqual(arguments_.slice(0, 2), ["vitest", "run"]);
  assert.ok(!arguments_.some((argument) => argument.startsWith("--coverage.include=")));
});
