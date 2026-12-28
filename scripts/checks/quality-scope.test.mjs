import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
  assert.equal(staticData.runtimeDataModule, false);
  assert.equal(classifyTopHeavyFileKind("apps/mobile/data/catalog.ts", "export const CATALOG = [{ id: 1 }] as const;\n"), "data/config");

  const quizBank = classifyRepositoryFile("apps/web/data/environmental-quiz-bank.ts", {
    content: "export const QUESTIONS = [{ id: 'q1' }] as const;\n",
  });
  assert.equal(quizBank.nature, "static-data");
  assert.equal(quizBank.runtimeDataModule, true);
  const consumedWebData = classifyRepositoryFile("apps/web/src/data/content/giec-reports.ts", {
    content: "export const GIEC_REPORTS = [{ id: 'ar6' }] as const;\n",
  });
  assert.equal(consumedWebData.nature, "static-data");
  assert.equal(consumedWebData.runtimeDataModule, true);
  assert.equal(classifyRepositoryFile("apps/web/data/catalog.json").runtimeDataModule, false);
  assert.equal(classifyRepositoryFile("apps/web/src/data/catalog.ts").runtimeDataModule, false);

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

test("static declarations allow a type-only marker but keep executable content as runtime", () => {
  const actionTypesContent = fs.readFileSync("apps/web/src/lib/actions/types.ts", "utf8");
  const actionTypes = classifyRepositoryFile("apps/web/src/lib/actions/types.ts", {
    content: actionTypesContent,
  });
  assert.equal(actionTypes.nature, "static-data");
  assert.equal(classifyTopHeavyFileKind("apps/web/src/lib/actions/types.ts", actionTypesContent), "data/config");

  for (const executableContent of [
    "export function loadData() { return []; }",
    "export const loadData = () => fetch('/api/data');",
    "export const value = 1; fetch('/api/data');",
  ]) {
    assert.equal(
      classifyRepositoryFile("apps/web/src/data/sample.data.ts", { content: executableContent }).nature,
      "executable",
    );
  }

  const paths = [
    "apps/web/src/app/learn/ressources/learn-ressources-client.data.ts",
    "apps/web/src/lib/partners/paris-cleanwalk-network.data.ts",
  ];
  for (const file of paths) {
    const content = fs.readFileSync(file, "utf8");
    assert.equal(classifyRepositoryFile(file, { content }).nature, "executable");
  }
});

test("CI scope job reads COVERAGE_ENFORCEMENT_SUSPENDED and classifies paths without node_modules installed", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-ci-scope-no-nm-"));
  try {
    for (const dirRel of ["scripts/checks", "scripts/ci"]) {
      const srcDir = path.resolve(dirRel);
      const dstDir = path.join(tmpRoot, ...dirRel.split("/"));
      fs.mkdirSync(dstDir, { recursive: true });
      for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith(".mjs") && !entry.name.endsWith(".test.mjs")) {
          fs.copyFileSync(path.join(srcDir, entry.name), path.join(dstDir, entry.name));
        }
      }
    }

    const out = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        [
          "import { COVERAGE_ENFORCEMENT_SUSPENDED, isInstrumentableCoveragePath } from './scripts/checks/coverage-policy.mjs';",
          "import { duplicationRuntimeForPath } from './scripts/checks/duplication-policy.mjs';",
          "import { classifyFile } from './scripts/checks/check-file-naming.mjs';",
          "if (typeof COVERAGE_ENFORCEMENT_SUSPENDED !== 'boolean') throw new Error('missing flag');",
          "if (isInstrumentableCoveragePath('src/lib/authz.ts', { scope: 'web' }) !== true) throw new Error('cov failed');",
          "if (duplicationRuntimeForPath('scripts/checks/quality-scope.mjs') !== 'node') throw new Error('dup failed');",
          "if (classifyFile('apps/web/src/app/page.tsx') !== 'Next reserved') throw new Error('naming failed');",
          "console.log(COVERAGE_ENFORCEMENT_SUSPENDED ? 'true' : 'false');",
        ].join(" "),
      ],
      { cwd: tmpRoot, encoding: "utf8" },
    ).trim();
    assert.ok(out === "true" || out === "false");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
