import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyRepositoryFile,
  filterPathsByQualityScope,
  normalizeQualityScope,
  productScopeForPath,
  qualityScopeRoots,
  scopeMetadata,
} from "./quality-scope.mjs";
import { duplicationRuntimeForPath } from "./duplication-policy.mjs";
import { isInstrumentableCoveragePath } from "./coverage-policy.mjs";
import { classifyFile as classifyNamingFile } from "./check-file-naming.mjs";
import { classifyFileKind as classifyTopHeavyFileKind } from "./top-heavy-measurement.mjs";

test("quality scopes are closed and expose distinct application roots", () => {
  assert.deepEqual(qualityScopeRoots("web"), ["apps/web/src"]);
  assert.deepEqual(qualityScopeRoots("mobile"), ["apps/mobile"]);
  assert.deepEqual(qualityScopeRoots("all"), ["apps/web/src", "apps/mobile"]);
  assert.throws(() => normalizeQualityScope("desktop"), /web\|mobile\|all/);
});

test("application scope filtering never absorbs shared or another application", () => {
  const files = [
    "apps/web/src/page.tsx",
    "apps/mobile/features/tracking/map.tsx",
    "scripts/checks/quality-scope.mjs",
    "e2e/map.spec.ts",
    "documentation/development/testing-quality.md",
  ];
  assert.deepEqual(filterPathsByQualityScope(files, "web"), ["apps/web/src/page.tsx"]);
  assert.deepEqual(filterPathsByQualityScope(files, "mobile"), ["apps/mobile/features/tracking/map.tsx"]);
  assert.deepEqual(filterPathsByQualityScope(files, "all"), files);
  assert.equal(productScopeForPath("scripts/checks/quality-scope.mjs"), "shared");
  assert.deepEqual(scopeMetadata("mobile").transverse, []);
  assert.ok(scopeMetadata("all").transverse.includes("e2e"));
});

test("classifyRepositoryFile unifies product, runtime, nature, criticality and responsibility across consumers", () => {
  // apps/web/src/lib/data with executable logic vs pure static data
  const libDataExec = classifyRepositoryFile("apps/web/src/lib/data/service.ts", {
    content: "export function fetchItems() { return [1, 2, 3]; }\n",
  });
  assert.equal(libDataExec.product, "web");
  assert.equal(libDataExec.runtime, "web");
  assert.equal(libDataExec.nature, "executable");
  assert.equal(classifyTopHeavyFileKind("apps/web/src/lib/data/service.ts", "export function fetchItems() { return [1, 2, 3]; }\n"), "runtime");
  assert.equal(isInstrumentableCoveragePath("src/lib/data/service.ts", { scope: "web" }), true);

  // Without content, path containing data/config/constants/types is NEVER assumed to be static-data
  assert.equal(classifyRepositoryFile("apps/web/src/lib/constants/rules.ts").nature, "executable");
  assert.equal(classifyRepositoryFile("apps/web/src/lib/types/domain.ts").nature, "executable");
  assert.equal(classifyRepositoryFile("apps/web/src/lib/config/env-map.ts").nature, "executable");
  assert.equal(classifyTopHeavyFileKind("apps/web/src/lib/data/query.ts"), "runtime");

  // Pure static data with content inspection
  const staticData = classifyRepositoryFile("apps/mobile/data/catalog.ts", {
    content: "export const CATALOG = [{ id: 1, label: 'Paris' }] as const;\n",
  });
  assert.equal(staticData.nature, "static-data");
  assert.equal(classifyTopHeavyFileKind("apps/mobile/data/catalog.ts", "export const CATALOG = [{ id: 1 }] as const;\n"), "data/config");

  // Colocalized test helpers
  const helper = classifyRepositoryFile("apps/web/src/lib/actions/action.test-helper.ts");
  assert.equal(helper.product, "web");
  assert.equal(helper.runtime, "web");
  assert.equal(helper.nature, "test-support");
  assert.equal(classifyNamingFile("apps/web/src/lib/actions/action.test-helper.ts"), "test support");
  assert.equal(isInstrumentableCoveragePath("src/lib/actions/action.test-helper.ts", { scope: "web" }), false);

  // E2E concurrency scripts and Node scripts
  const e2eConcurrency = classifyRepositoryFile("e2e/action-buddy-concurrency.mjs");
  assert.equal(e2eConcurrency.product, "transversal");
  assert.equal(e2eConcurrency.runtime, "node");
  assert.equal(e2eConcurrency.nature, "executable");
  assert.equal(duplicationRuntimeForPath("e2e/action-buddy-concurrency.mjs"), "node");

  const webScript = classifyRepositoryFile("apps/web/scripts/reconcile.mjs");
  assert.equal(webScript.product, "web");
  assert.equal(webScript.runtime, "node");
  assert.equal(webScript.nature, "executable");
  assert.equal(duplicationRuntimeForPath("apps/web/scripts/reconcile.mjs"), "node");
  assert.equal(isInstrumentableCoveragePath("apps/web/scripts/reconcile.mjs", { scope: "node" }), true);

  // Windows paths, Next.js conventions, SQL, Python, generated, type declarations
  const winNext = classifyRepositoryFile("apps\\web\\src\\app\\api\\auth\\route.ts");
  assert.equal(winNext.product, "web");
  assert.equal(winNext.runtime, "web");
  assert.equal(winNext.nature, "executable");
  assert.equal(winNext.isNextReserved, true);
  assert.equal(winNext.criticality, "critical");
  assert.equal(classifyNamingFile("apps\\web\\src\\app\\api\\auth\\route.ts"), "Next reserved");

  const migration = classifyRepositoryFile("apps/web/supabase/migrations/20261217000000_rls.sql");
  assert.equal(migration.runtime, "postgresql");
  assert.equal(migration.nature, "migration");
  assert.equal(migration.criticality, "critical");
  assert.equal(classifyNamingFile("apps/web/supabase/migrations/20261217000000_rls.sql"), "migrations SQL");

  const pyTest = classifyRepositoryFile("maintenance/python/tests/test_metrics.py");
  assert.equal(pyTest.runtime, "python");
  assert.equal(pyTest.nature, "test");
  assert.equal(duplicationRuntimeForPath("maintenance/python/tests/test_metrics.py"), "python");
  assert.equal(isInstrumentableCoveragePath("tests/test_metrics.py", { scope: "python" }), false);

  const dts = classifyRepositoryFile("apps/web/src/types/global.d.ts");
  assert.equal(dts.nature, "type-declaration");
  assert.equal(isInstrumentableCoveragePath("src/types/global.d.ts", { scope: "web" }), false);

  const gen = classifyRepositoryFile("apps/web/src/generated/client.ts");
  assert.equal(gen.nature, "generated");
  assert.equal(classifyNamingFile("apps/web/src/generated/client.ts"), "generated/vendor");
  assert.equal(classifyTopHeavyFileKind("apps/web/src/generated/client.ts"), "generated");
});
