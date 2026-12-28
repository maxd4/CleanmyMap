import assert from "node:assert/strict";
import test from "node:test";

import {
  FILE_KIND_POLICY,
  getDistanceToReview,
  isInPreventiveZone,
  isAboveHard,
  isAboveReview,
  isExcludedGeneratedRow,
} from "./top-heavy-policy.mjs";
import { classifyFileKind, collectMeasuredRows, HEAVY_FILE_EXTENSIONS, isRegenerableGeneratedFile, TOP_HEAVY_SCAN_ROOTS } from "./top-heavy-measurement.mjs";

function row(kind, lines, bytes, generated = false) {
  return { file: `fixture-${kind}`, kind, lines, bytes, generated };
}

test("la politique expose les seuils REVIEW/HARD propres à chaque KIND", () => {
  assert.deepEqual(FILE_KIND_POLICY.runtime.review, { lines: 600, bytes: 45 * 1024 });
  assert.deepEqual(FILE_KIND_POLICY.runtime.hard, { lines: 1000, bytes: 60 * 1024 });
  assert.deepEqual(FILE_KIND_POLICY.test.review, { lines: 1200, bytes: 65 * 1024 });
  assert.deepEqual(FILE_KIND_POLICY.test.hard, { lines: 1500, bytes: 80 * 1024 });
  assert.deepEqual(FILE_KIND_POLICY["data/config"].review, { lines: 800, bytes: 50 * 1024 });
  assert.deepEqual(FILE_KIND_POLICY["data/config"].hard, { lines: 1500, bytes: 80 * 1024 });
});

test("top-heavy couvre scripts/e2e/maintenance/python, conserve mobile/features et exclut vendor, docs, artefacts et caches", () => {
  assert.deepEqual(TOP_HEAVY_SCAN_ROOTS, ["apps/web/src", "apps/mobile", "scripts", "e2e", "maintenance/python"]);
  for (const extension of [".mjs", ".js", ".ps1", ".py", ".ts", ".tsx"]) assert.ok(HEAVY_FILE_EXTENSIONS.has(extension));
  const files = [
    "scripts/tool.mjs", "scripts/tool.js", "scripts/tool.ps1", "e2e/example.spec.ts", "maintenance/python/src/example.py",
    "apps/mobile/features/example.ts", "apps/mobile/vendor/package/index.ts", "documentation/guide.md",
    "scripts/artifacts/output.ts", "scripts/.cache/output.ts", "scripts/node_modules/pkg/index.ts", "scripts/.next/out.ts",
  ];
  const view = { listFiles: (root) => files.filter((file) => file.startsWith(`${root}/`)), readBinary: () => Buffer.from("x\n") };
  const measured = collectMeasuredRows(view, TOP_HEAVY_SCAN_ROOTS).map(({ file }) => file);
  assert.deepEqual(measured.sort(), ["apps/mobile/features/example.ts", "e2e/example.spec.ts", "maintenance/python/src/example.py", "scripts/tool.js", "scripts/tool.mjs", "scripts/tool.ps1"].sort());
});

test("la classification couvre Web et mobile sans déduire un monolithe de la taille", () => {
  assert.equal(classifyFileKind("apps/web/src/lib/feature.ts"), "runtime");
  assert.equal(classifyFileKind("apps/mobile/features/actions/feature.tsx"), "runtime");
  assert.equal(classifyFileKind("apps/mobile/tests/feature.test.ts"), "test");
  assert.equal(classifyFileKind("apps/mobile/data/catalog.ts"), "runtime");
  assert.equal(classifyFileKind("apps/mobile/data/catalog.ts", "export const CATALOG = [{ id: 1 }] as const;\n"), "data/config");
  assert.equal(classifyFileKind("apps/web/src/lib/data/service.ts", "export function loadData() { return 1; }\n"), "runtime");
  assert.equal(classifyFileKind("apps/mobile/generated/schema.ts"), "generated");
  assert.equal(isRegenerableGeneratedFile("apps/mobile/generated/schema.ts", "// @generated\n"), true);
  assert.equal(isRegenerableGeneratedFile("apps/mobile/generated/manual.ts", "export const value = 1;\n"), false);
});

test("les tests restent sous REVIEW jusqu'à leurs seuils exacts", () => {
  assert.equal(isAboveReview(row("test", 1200, 65 * 1024)), false);
  assert.equal(isAboveReview(row("test", 1201, 65 * 1024)), true);
  assert.equal(isAboveReview(row("test", 500, 65 * 1024)), false);
  assert.equal(isAboveReview(row("test", 500, 65 * 1024 + 1)), true);
  assert.equal(isAboveHard(row("test", 1500, 80 * 1024)), false);
  assert.equal(isAboveHard(row("test", 1501, 80 * 1024)), true);
});

test("generated n'est exclu que lorsque sa régénérabilité est prouvée", () => {
  const generated = row("generated", 3000, 100 * 1024, true);
  const unverified = row("generated", 1001, 50 * 1024, false);

  assert.equal(isExcludedGeneratedRow(generated), true);
  assert.equal(isAboveReview(generated), false);
  assert.equal(isAboveHard(generated), false);
  assert.equal(isExcludedGeneratedRow(unverified), false);
  assert.equal(isAboveHard(unverified), true);
});

test("runtime REVIEW et HARD respectent les bornes lignes et octets", () => {
  assert.equal(isAboveReview(row("runtime", 599, 10_000)), false);
  assert.equal(isAboveReview(row("runtime", 600, 10_000)), false);
  assert.equal(isAboveReview(row("runtime", 601, 10_000)), true);
  assert.equal(isAboveReview(row("runtime", 200, 45 * 1024)), false);
  assert.equal(isAboveReview(row("runtime", 200, 45 * 1024 + 1)), true);
  assert.equal(isAboveHard(row("runtime", 1000, 10_000)), false);
  assert.equal(isAboveHard(row("runtime", 1001, 10_000)), true);
  assert.equal(isAboveHard(row("runtime", 200, 60 * 1024)), false);
  assert.equal(isAboveHard(row("runtime", 200, 60 * 1024 + 1)), true);
});

test("test REVIEW respecte séparément les bornes lignes et octets", () => {
  assert.equal(isAboveReview(row("test", 1199, 10_000)), false);
  assert.equal(isAboveReview(row("test", 1200, 10_000)), false);
  assert.equal(isAboveReview(row("test", 1201, 10_000)), true);
  assert.equal(isAboveReview(row("test", 500, 65 * 1024)), false);
  assert.equal(isAboveReview(row("test", 500, 65 * 1024 + 1)), true);
});

test("la surveillance runtime est informative aux bornes 300 et avant REVIEW", () => {
  assert.equal(isInPreventiveZone(row("runtime", 299, 10_000)), false);
  assert.equal(isInPreventiveZone(row("runtime", 300, 10_000)), true);
  assert.equal(isInPreventiveZone(row("runtime", 599, 10_000)), true);
  assert.equal(isInPreventiveZone(row("runtime", 600, 10_000)), true);
  assert.equal(isInPreventiveZone(row("runtime", 601, 10_000)), false);
  assert.deepEqual(getDistanceToReview(row("runtime", 300, 10_000)), { lines: 300, bytes: 45 * 1024 - 10_000 });
});

test("la surveillance des tests est informative aux bornes 600 et avant REVIEW", () => {
  assert.equal(isInPreventiveZone(row("test", 599, 10_000)), false);
  assert.equal(isInPreventiveZone(row("test", 600, 10_000)), true);
  assert.equal(isInPreventiveZone(row("test", 1199, 10_000)), true);
  assert.equal(isInPreventiveZone(row("test", 1200, 10_000)), true);
  assert.equal(isInPreventiveZone(row("test", 1201, 10_000)), false);
});

test("data/config reste surveillé qualitativement sans seuil numérique préventif", () => {
  assert.equal(FILE_KIND_POLICY["data/config"].preventive, null);
  assert.equal(isInPreventiveZone(row("data/config", 799, 10_000)), false);
  assert.equal(isInPreventiveZone(row("data/config", 800, 10_000)), false);
});

test("les seuils REVIEW/HARD en octets restent indépendants du niveau préventif", () => {
  const runtimeReviewByBytes = row("runtime", 200, 45 * 1024 + 1);
  const runtimeHardByBytes = row("runtime", 200, 60 * 1024 + 1);
  assert.equal(isInPreventiveZone(runtimeReviewByBytes), false);
  assert.equal(isAboveReview(runtimeReviewByBytes), true);
  assert.equal(isAboveHard(runtimeHardByBytes), true);
});
