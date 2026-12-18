import assert from "node:assert/strict";
import test from "node:test";
import { filterInformationalSarif, selectLintFiles } from "./quality-lint-sarif.mjs";

test("selects only supported changed lint paths", () => {
  assert.deepEqual(selectLintFiles([
    "scripts/a.mjs", "documentation/pages_site/screen/a.mjs",
    "apps/web/a.mjs", "maintenance/python/tests/test_a.py", "other/a.py",
  ]), {
    eslint: ["scripts/a.mjs", "documentation/pages_site/screen/a.mjs"],
    ruff: ["maintenance/python/tests/test_a.py"],
  });
});

test("removes only explicitly non-actionable informational SARIF results", () => {
  const results = [
    { level: "note", properties: { actionable: false } },
    { level: "note", properties: { actionable: false, "security-severity": "8.0" } },
    { level: "note", properties: { actionable: false }, fixes: [{}] },
    { level: "warning", properties: { actionable: false } },
    { level: "note" },
  ];
  assert.deepEqual(filterInformationalSarif({ runs: [{ results }] }).runs[0].results, results.slice(1));
});
