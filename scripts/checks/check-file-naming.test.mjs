import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";

import {
  classifyFile,
  findNamingReviewCandidates,
  findNamingViolations,
  rankNamingReviewCandidates,
  runNamingCheck,
  summarizeTrackedFiles,
  validateNaming,
} from "./check-file-naming.mjs";

function fixtureBaseline(exceptions = []) { return { version: 1, exceptions }; }

function writeFile(root, relativePath, content = "fixture\n") {
  const target = path.join(root, ...relativePath.split("/"));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

test("classifies the requested fixture categories and reserved names", () => {
  assert.equal(classifyFile("app/page.tsx"), "Next reserved");
  assert.equal(classifyFile("app/route.ts"), "Next reserved");
  assert.equal(classifyFile("src/my-feature.ts"), "TS/TSX");
  assert.equal(classifyFile("src/my-feature.test.ts"), "tests");
  assert.equal(classifyFile("src/my-feature.test.tsx"), "tests");
  assert.equal(classifyFile("src/my-feature.helpers.test.ts"), "tests");
  assert.equal(classifyFile("e2e/fixtures/smoke-public.spec.ts"), "tests");
  assert.equal(classifyFile("e2e/support/smoke-public.spec.ts"), "tests");
  assert.equal(classifyFile("tests/support/persistence-helper.ts"), "test support");
  assert.equal(classifyFile("__tests__/support/api-route-mocks.ts"), "test support");
  assert.equal(classifyFile("src/route.test.helpers.ts"), "test support");
  assert.equal(classifyFile("apps/web/src/app/api/email/test/route.ts"), "Next reserved");
  assert.equal(classifyFile("src/ActionStepLocation.tsx"), "TS/TSX");
  assert.equal(classifyFile("maintenance/python_module.py"), "Python");
  assert.equal(classifyFile("apps/web/supabase/migrations/20261014000000_add_table.sql"), "migrations SQL");
  assert.equal(classifyFile("generated/vendor/BadName.tsx"), "generated/vendor");
});

test("the baseline accepts the legacy fixture while new violations fail", () => {
  const baseline = fixtureBaseline([{ path: "src/ActionStepLocation.tsx", rule: "ts-tsx-kebab-case", observedStyle: "PascalCase", reason: "legacy fixture" }]);
  const trackedFiles = [
    "app/page.tsx", "app/route.ts", "src/my-feature.ts", "src/my-feature.test.ts",
    "src/ActionStepLocation.tsx", "maintenance/python_module.py",
    "apps/web/supabase/migrations/20261014000000_add_table.sql", "generated/vendor/BadName.tsx",
    "config/package.json", "documentation/Naming Notes.md",
  ];
  const accepted = validateNaming({ trackedFiles, baseline });
  assert.deepEqual(accepted.newViolations, []);
  assert.deepEqual(accepted.staleExceptions, []);
  assert.equal(accepted.accepted.length, 1);
  const newViolation = validateNaming({ trackedFiles: [...trackedFiles, "src/NewFeature.ts"], baseline });
  assert.deepEqual(newViolation.newViolations.map(({ path: file }) => file), ["src/NewFeature.ts"]);
});

test("a removed exception cannot allow the same violation to reappear", () => {
  const result = validateNaming({ trackedFiles: ["src/ActionStepLocation.tsx"], baseline: fixtureBaseline() });
  assert.deepEqual(result.newViolations.map(({ path: file }) => file), ["src/ActionStepLocation.tsx"]);
});

test("baseline paths keep Git path separators and case significant", () => {
  const result = validateNaming({
    trackedFiles: ["src/actionStepLocation.tsx"],
    baseline: fixtureBaseline([{ path: "src/ActionStepLocation.tsx", rule: "ts-tsx-kebab-case", observedStyle: "PascalCase", reason: "legacy fixture" }]),
  });
  assert.deepEqual(result.newViolations.map(({ path: file }) => file), ["src/actionStepLocation.tsx"]);
});

test("the scanner reads only Git-tracked files", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-file-naming-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeFile(root, "src/my-feature.ts");
  writeFile(root, "src/NewFeature.ts");
  const baselinePath = path.join(root, "baseline.json");
  fs.writeFileSync(baselinePath, JSON.stringify(fixtureBaseline()));
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "--", "src/my-feature.ts", "baseline.json"], { cwd: root });
  execFileSync("git", ["-c", "user.name=Codex test", "-c", "user.email=codex-test", "commit", "-qm", "fixture"], { cwd: root });
  const result = runNamingCheck({ root, baselinePath });
  assert.deepEqual(result.newViolations, []);
  assert.equal(result.trackedFiles.includes("src/NewFeature.ts"), false);
});

test("the scanner ignores tracked paths deleted from the current worktree", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-file-naming-deleted-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  writeFile(root, "src/legacyFeature.ts");
  const baselinePath = path.join(root, "baseline.json");
  fs.writeFileSync(baselinePath, JSON.stringify(fixtureBaseline()));
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "--", "src/legacyFeature.ts", "baseline.json"], { cwd: root });
  execFileSync("git", ["-c", "user.name=Codex test", "-c", "user.email=codex-test", "commit", "-qm", "fixture"], { cwd: root });
  fs.rmSync(path.join(root, "src/legacyFeature.ts"));

  const result = runNamingCheck({ root, baselinePath });
  assert.deepEqual(result.newViolations, []);
  assert.equal(result.trackedFiles.includes("src/legacyFeature.ts"), false);
});

test("test support is not executable while real tests keep the suffix contract", () => {
  const result = findNamingViolations([
    "tests/my-feature.test.ts",
    "tests/my-feature.test.tsx",
    "src/my-feature.helpers.test.ts",
    "tests/support/persistence-helper.ts",
    "__tests__/support/api-route-mocks.ts",
    "src/route.test.helpers.ts",
    "tests/my-feature.spec.ts",
  ]);
  assert.deepEqual(result.map(({ path: file }) => file), ["tests/my-feature.spec.ts"]);
});

test("Playwright specs remain executable inside fixture and support directories", () => {
  const result = findNamingViolations([
    "e2e/fixtures/smoke-public.spec.ts",
    "e2e/support/smoke-public.spec.ts",
    "e2e/fixtures/route.test.helpers.ts",
    "tests/support/persistence-helper.ts",
    "__tests__/support/api-route-mocks.ts",
    "src/route.test.helpers.ts",
  ]);
  assert.deepEqual(result, [
  ]);
  assert.deepEqual(findNamingViolations([
    "e2e/learn-sentrainer-authenticated.spec.ts",
    "e2e/learn-vulgarisation-browser.spec.ts",
    "e2e/visual-regression-primitives.spec.ts",
  ]), []);
  assert.deepEqual(findNamingViolations(["tests/smoke-public.spec.ts"]), [
    { path: "tests/smoke-public.spec.ts", rule: "test-suffix", observedStyle: "legacy-test-name" },
  ]);
});

test("new executable and support naming violations remain blocking", () => {
  const result = findNamingViolations([
    "tests/NewFeature.ts",
    "tests/support/NewHelper.ts",
  ]);
  assert.deepEqual(result, [
    { path: "tests/NewFeature.ts", rule: "test-suffix", observedStyle: "legacy-test-name" },
    { path: "tests/support/NewHelper.ts", rule: "test-support-kebab-case", observedStyle: "PascalCase" },
  ]);
});

test("a removed support exception cannot allow a non-kebab support name to reappear", () => {
  const result = validateNaming({
    trackedFiles: ["tests/support/NewHelper.ts"],
    baseline: fixtureBaseline(),
  });
  assert.deepEqual(result.newViolations.map(({ path: file }) => file), ["tests/support/NewHelper.ts"]);
});

test("enforces kebab-case, test-suffix, specialized test-support, and pytest conventions across .mjs/.cjs/.mts/.cts/.js/.py", () => {
  const valid = findNamingViolations([
    "scripts/checks/my-check.mjs",
    "scripts/checks/my-check.test.mjs",
    "scripts/checks/my-check.js",
    "scripts/checks/my-check.test.js",
    "scripts/checks/my-legacy.cjs",
    "scripts/checks/my-legacy.test.cjs",
    "apps/web/src/components/my-component.tsx",
    "apps/web/src/components/my-component.test.tsx",
    "apps/web/src/lib/helper.mts",
    "apps/web/src/lib/helper.test.mts",
    "apps/web/src/lib/common.cts",
    "apps/web/src/lib/common.test.cts",
    "apps/web/src/lib/contracts.d.ts",
    "apps/web/src/lib/contracts.d.mts",
    "apps/web/src/lib/contracts.d.cts",
    "apps/web/src/lib/component.jsx",
    "apps/web/src/lib/component.test.jsx",
    "apps/web/src/lib/actions/route.test-helpers.ts",
    "apps/web/src/lib/actions/route.test-fixtures.ts",
    "apps/web/src/lib/actions/route.test-mocks.ts",
    "maintenance/python/tests/test_metrics.py",
    "maintenance/python/tests/metrics_test.py",
    "maintenance/python/tests/conftest.py",
    "maintenance/python/tests/__init__.py",
  ]);
  assert.deepEqual(valid, []);

  const invalid = findNamingViolations([
    "scripts/checks/BadModule.mjs",
    "scripts/checks/BadModule.cjs",
    "scripts/checks/BadModule.js",
    "apps/web/src/lib/bad_module.mts",
    "apps/web/src/lib/BadTypes.d.ts",
    "apps/web/src/lib/BadTypes.d.mts",
    "apps/web/src/lib/BadTypes.d.cts",
    "apps/web/src/lib/BadTest.test.mjs",
    "maintenance/python/tests/helper.py",
    "maintenance/python/src/BadPython.py",
  ]);
  assert.deepEqual(invalid, [
    { path: "apps/web/src/lib/bad_module.mts", rule: "ts-tsx-kebab-case", observedStyle: "snake_case" },
    { path: "apps/web/src/lib/BadTest.test.mjs", rule: "test-suffix", observedStyle: "legacy-test-name" },
    { path: "apps/web/src/lib/BadTypes.d.cts", rule: "ts-tsx-kebab-case", observedStyle: "exception" },
    { path: "apps/web/src/lib/BadTypes.d.mts", rule: "ts-tsx-kebab-case", observedStyle: "exception" },
    { path: "apps/web/src/lib/BadTypes.d.ts", rule: "ts-tsx-kebab-case", observedStyle: "PascalCase" },
    { path: "maintenance/python/src/BadPython.py", rule: "python-snake-case", observedStyle: "PascalCase" },
    { path: "maintenance/python/tests/helper.py", rule: "python-pytest-naming", observedStyle: "non-pytest-name" },
    { path: "scripts/checks/BadModule.cjs", rule: "ts-tsx-kebab-case", observedStyle: "PascalCase" },
    { path: "scripts/checks/BadModule.js", rule: "ts-tsx-kebab-case", observedStyle: "PascalCase" },
    { path: "scripts/checks/BadModule.mjs", rule: "ts-tsx-kebab-case", observedStyle: "PascalCase" },
  ]);
});

test("findNamingReviewCandidates flags legacy test-support suffixes and summarizes categories", () => {
  const files = [
    "apps/web/src/app/api/actions/route.test.harness.ts",
    "apps/web/src/app/api/actions/route.test-helpers.ts",
    "apps/web/src/lib/utils.ts",
  ];
  const candidates = findNamingReviewCandidates(files, {});
  assert.ok(candidates.some((c) => c.path === "apps/web/src/app/api/actions/route.test.harness.ts" && c.rule === "legacy-test-support-suffix"));
  assert.ok(!candidates.some((c) => c.path === "apps/web/src/app/api/actions/route.test-helpers.ts" && c.rule === "legacy-test-support-suffix"));
  assert.ok(candidates.some((c) => c.path === "apps/web/src/lib/utils.ts" && c.rule === "generic-basename"));

  const summary = summarizeTrackedFiles(files);
  assert.equal(summary["test support"], 2);
  assert.equal(summary["TS/TSX"], 1);
});

test("rankNamingReviewCandidates counts distinct importing files and sorts by impact", () => {
  const candidates = [
    { path: "apps/web/src/lib/five.ts", rule: "generic-basename" },
    { path: "apps/web/src/lib/one.ts", rule: "generic-basename" },
    { path: "apps/web/src/lib/zero.ts", rule: "generic-basename" },
  ];
  const sources = new Map([
    ["apps/web/src/lib/consumer-1.ts", 'import "./one";'],
    ["apps/web/src/lib/consumer-2.ts", 'const module = import("./five.ts");'],
    ["apps/web/src/lib/consumer-3.ts", 'const path = "apps/web/src/lib/five.ts";'],
    ["apps/web/src/lib/consumer-4.ts", 'const path = "@/lib/five";'],
    ["apps/web/src/lib/consumer-5.ts", 'export { value } from "./five";'],
    ["apps/web/src/lib/consumer-6.ts", 'export * from "./five.ts";'],
  ]);
  const ranked = rankNamingReviewCandidates(candidates, [...sources.keys()], (file) => sources.get(file));
  assert.deepEqual(ranked.map(({ path: file, consumerCount }) => [file, consumerCount]), [
    ["apps/web/src/lib/zero.ts", 0],
    ["apps/web/src/lib/one.ts", 1],
    ["apps/web/src/lib/five.ts", 5],
  ]);
});
