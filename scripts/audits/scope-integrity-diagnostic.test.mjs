import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  BLIND_SPOT_CODES,
  SCOPE_INTEGRITY_TOOLS,
  formatScopeIntegrityReport,
  parseScopeIntegrityOptions,
  runScopeIntegrityDiagnostic,
  summarizeScopeIntegrityForIndex,
} from "./scope-integrity-diagnostic.mjs";
import { parseAuditMode, parseAuditScope, runQualityAudit } from "./run-quality-audit.mjs";
import { runCoverageDuplicationDiagnostic, formatCoverageDuplicationReport } from "./coverage-duplication-diagnostic.mjs";
import { buildQualityFileIndex } from "../reports/quality-file-index.mjs";
import { isPathAdmissibleForDuplicationScope } from "../checks/duplication-policy.mjs";
import { isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { classifyFile as classifyNamingFile } from "../checks/check-file-naming.mjs";

function makeMemoryView(fileMap) {
  const files = Object.keys(fileMap).sort();
  return {
    listFiles: () => files,
    readText: (file) => fileMap[file] ?? "",
    readBinary: (file) => Buffer.from(fileMap[file] ?? "", "utf8"),
  };
}

test("CLI parser supports scope-integrity with --scope, --base-ref, --files and --strict", () => {
  assert.equal(parseAuditMode(["scope-integrity"]), "scope-integrity");
  assert.equal(parseAuditScope(["scope-integrity", "--scope=node"], "scope-integrity"), "node");
  assert.equal(parseAuditScope(["scope-integrity", "--scope=python"], "scope-integrity"), "python");
  assert.throws(() => parseAuditScope(["scope-integrity", "--scope=unknown"], "scope-integrity"));
  assert.deepEqual(
    parseScopeIntegrityOptions([
      "scope-integrity",
      "--scope=web",
      "--base-ref=origin/main",
      "--files=apps/web/src/lib/a.ts,apps/web/src/lib/b.ts",
      "--strict",
    ]),
    {
      scope: "web",
      files: ["apps/web/src/lib/a.ts", "apps/web/src/lib/b.ts"],
      hasExplicitFiles: true,
      baseRef: "origin/main",
      strict: true,
    },
  );
});

test("matrix across extensions, paths, responsibilities and real analyzer outputs", async () => {
  const fileMap = {
    "apps/web/src/lib/authz.ts": "export function checkAuth() { return true; }\n",
    "apps/web/src/components/button.tsx": "export function Button() { return null; }\n",
    "apps/web/src/lib/data/runtime-logic.ts": "export function computeEmission(x: number) { if (x > 0) return x * 2; return 0; }\n",
    "apps/web/data/runtime-logic.ts": "export function computeLegacy(x: number) { if (x > 0) return x + 1; return 0; }\n",
    "apps/web/src/lib/data/static-table.ts": "export const EMISSION_FACTORS = { plastic: 2.5 } as const;\n",
    "apps/web/src/lib/authz.test.ts": "export function testAuth() {}\n",
    "apps/web/src/app/api/actions/route.test.helpers.ts": "export function makePayload() { return {}; }\n",
    "apps/mobile/App.tsx": "export default function App() { return null; }\n",
    "scripts/checks/quality-scope.mjs": "export function run() { return 1; }\n",
    "e2e/action-concurrency.mjs": "export async function runConcurrency() { return true; }\n",
    "e2e/smoke-public.spec.ts": "export const spec = true;\n",
    "maintenance/python/src/metrics.py": "def compute():\n    return 1\n",
    "apps/web/supabase/tests/rls.sql": "SELECT 1;\n",
    "apps/web/supabase/migrations/20261201000000_init.sql": "CREATE TABLE t (id int);\n",
    "apps/web/src/types/env.d.ts": "declare const X: string;\n",
    "apps/web/src/generated/client.ts": "// @generated\nexport const x = 1;\n",
  };

  // Verify real analyzer outputs match expectations
  assert.equal(isInstrumentableCoveragePath("apps/web/src/lib/authz.ts", { scope: "web" }), true);
  assert.equal(isInstrumentableCoveragePath("apps/web/src/types/env.d.ts", { scope: "web" }), false);
  assert.equal(isPathAdmissibleForDuplicationScope("apps/web/supabase/tests/rls.sql", "sql-tests"), true);
  assert.equal(classifyNamingFile("apps/web/src/app/api/actions/route.test.helpers.ts"), "test support");

  const report = await runScopeIntegrityDiagnostic({
    auditedSha: "a".repeat(40),
    view: makeMemoryView(fileMap),
    freshReports: {
      coverageMeasuredByScope: new Map([
        ["web", new Set(["apps/web/src/lib/authz.ts", "apps/web/src/components/button.tsx", "apps/web/src/lib/data/runtime-logic.ts"])],
        ["mobile", new Set(["apps/mobile/App.tsx"])],
        ["node", new Set(["scripts/checks/quality-scope.mjs"])],
        ["python", new Set(["maintenance/python/src/metrics.py"])],
      ]),
      duplicationMeasuredFiles: new Set(Object.keys(fileMap)),
      cyclesMeasuredFiles: null,
      maintainabilityMeasuredFiles: null,
      structureMeasuredFiles: null,
      knipMeasured: false,
      sqlProofFiles: new Set(["apps/web/supabase/tests/rls.sql"]),
    },
    policies: {
      knipWorkspaces: null,
    },
  });

  assert.equal(report.kind, "quality-scope-integrity");
  assert.equal(report.summary.totalFilesEvaluated, Object.keys(fileMap).length);
  for (const tool of SCOPE_INTEGRITY_TOOLS) {
    assert.ok(report.summary.toolCounts[tool]);
  }

  // Runtime code inside apps/web/src/lib/data/ is flagged as INCOMPATIBLE_MULTI_CATEGORY_SELECTION,
  // while runtime code inside apps/web/data/ is flagged as RUNTIME_CLASSIFIED_AS_FIXTURE_OR_DATA.
  const srcDataRuntimeRow = report.files.find((f) => f.path === "apps/web/src/lib/data/runtime-logic.ts");
  assert.equal(srcDataRuntimeRow.classification.nature, "executable");
  assert.equal(srcDataRuntimeRow.tools.duplication.divergence, BLIND_SPOT_CODES.INCOMPATIBLE_MULTI_CATEGORY_SELECTION);

  const webDataRuntimeRow = report.files.find((f) => f.path === "apps/web/data/runtime-logic.ts");
  assert.equal(webDataRuntimeRow.classification.nature, "executable");
  assert.equal(webDataRuntimeRow.tools.duplication.divergence, BLIND_SPOT_CODES.RUNTIME_CLASSIFIED_AS_FIXTURE_OR_DATA);

  // Colocalized test helper must be flagged if duplication runtime scope includes it
  const helperRow = report.files.find((f) => f.path === "apps/web/src/app/api/actions/route.test.helpers.ts");
  assert.equal(helperRow.classification.nature, "test-support");
  assert.equal(helperRow.tools.duplication.divergence, BLIND_SPOT_CODES.TEST_HELPER_CLASSIFIED_AS_RUNTIME);

  // Migrations and .d.ts must be EXCLUDED_JUSTIFIED for coverage and duplication
  const migrationRow = report.files.find((f) => f.path === "apps/web/supabase/migrations/20261201000000_init.sql");
  assert.equal(migrationRow.tools.coverage.status, "EXCLUDED_JUSTIFIED");
  assert.equal(migrationRow.tools.duplication.status, "EXCLUDED_JUSTIFIED");

  const dtsRow = report.files.find((f) => f.path === "apps/web/src/types/env.d.ts");
  assert.equal(dtsRow.tools.coverage.status, "EXCLUDED_JUSTIFIED");
  assert.equal(dtsRow.tools.duplication.status, "EXCLUDED_JUSTIFIED");

  const md = formatScopeIntegrityReport(report);
  assert.match(md, /Audit d'intégrité des périmètres/);
});

test("mutation tests: dropping an extension, root, or category is detected under --strict", async () => {
  const view = makeMemoryView({
    "scripts/cleanup/backup.cjs": "module.exports = () => 1;\n",
    "e2e/concurrency.mjs": "export function run() { return true; }\n",
    "apps/web/supabase/tests/rls.sql": "SELECT 1;\n",
  });

  // Mutation 1: drop .cjs from maintainability & import-graph & complexity extensions
  const mutExtension = await runScopeIntegrityDiagnostic({
    auditedSha: "b".repeat(40),
    strict: true,
    view,
    files: ["scripts/cleanup/backup.cjs"],
    hasExplicitFiles: true,
    policies: {
      knipWorkspaces: null,
      maintainabilityExtRe: /\.(?:mjs|ts|tsx)$/,
      importGraphExtRe: /\.(?:mjs|ts|tsx)$/,
    },
  });
  assert.equal(mutExtension.status, "FAIL");
  assert.ok(mutExtension.findings.some((f) => f.code === BLIND_SPOT_CODES.FORGOTTEN_EXTENSION));

  // Mutation 2: drop e2e root from duplication
  const mutRoot = await runScopeIntegrityDiagnostic({
    auditedSha: "b".repeat(40),
    strict: true,
    view,
    files: ["e2e/concurrency.mjs"],
    hasExplicitFiles: true,
    policies: {
      knipWorkspaces: null,
      isDuplicationAdmissible: (filePath, scopeName) => {
        if (filePath.startsWith("e2e/")) return false;
        return isPathAdmissibleForDuplicationScope(filePath, scopeName);
      },
    },
  });
  assert.equal(mutRoot.status, "FAIL");
  assert.ok(mutRoot.findings.some((f) => f.code === "OMITTED_FROM_DUPLICATION_SCOPES"));

  // Mutation 3: drop sql-tests category from duplication
  const mutCategory = await runScopeIntegrityDiagnostic({
    auditedSha: "b".repeat(40),
    strict: true,
    view,
    files: ["apps/web/supabase/tests/rls.sql"],
    hasExplicitFiles: true,
    policies: {
      knipWorkspaces: null,
      isDuplicationAdmissible: (filePath, scopeName) => {
        if (scopeName === "sql-tests") return false;
        return isPathAdmissibleForDuplicationScope(filePath, scopeName);
      },
    },
  });
  assert.equal(mutCategory.status, "FAIL");
  assert.ok(mutCategory.findings.some((f) => f.code === "MISSING_SQL_TEST_SCOPE"));

  // Mutation 4: obsolete entrypoint in knip config
  const mutObsolete = await runScopeIntegrityDiagnostic({
    auditedSha: "b".repeat(40),
    view,
    policies: {
      knipWorkspaces: [{
        wsRoot: ".",
        prefix: "",
        rawEntry: ["scripts/deleted-entry.mjs"],
        rawIgnoreIssues: [],
        projectCompiled: { positive: [/^scripts\/.*\.mjs$/], negative: [] },
        entryCompiled: { positive: [/^scripts\/deleted-entry\.mjs$/], negative: [] },
        ignoreCompiled: { positive: [], negative: [] },
      }],
    },
  });
  assert.ok(mutObsolete.findings.some((f) => f.code === BLIND_SPOT_CODES.OBSOLETE_REFERENCE_OR_ENTRYPOINT && f.file === "scripts/deleted-entry.mjs"));
});

test("supports --base-ref diff selection and --scope filtering", async () => {
  const view = makeMemoryView({
    "apps/web/src/a.ts": "export const a = () => 1;\n",
    "apps/mobile/b.ts": "export const b = () => 2;\n",
    "scripts/c.mjs": "export const c = () => 3;\n",
  });
  const report = await runScopeIntegrityDiagnostic({
    auditedSha: "c".repeat(40),
    baseRef: "d".repeat(40),
    scope: "node",
    view,
    gitRunner: () => "apps/web/src/a.ts\nscripts/c.mjs\n",
    policies: { knipWorkspaces: null },
  });
  assert.equal(report.selectionMode, "BASE_REF_DIFF");
  assert.deepEqual(report.files.map((f) => f.path), ["scripts/c.mjs"]);
});

test("reuse in quality-file-index, coverage-duplication-diagnostic, and runQualityAudit('scope-integrity')", async () => {
  const sha = "e".repeat(40);
  const scopeReport = await runScopeIntegrityDiagnostic({
    auditedSha: sha,
    view: makeMemoryView({ "scripts/tool.mjs": "export const x = () => 1;\n" }),
    policies: { knipWorkspaces: null },
  });
  const summary = summarizeScopeIntegrityForIndex(scopeReport);
  assert.equal(summary.totalFilesEvaluated, 1);

  const index = buildQualityFileIndex({
    run: {
      auditedSha: sha,
      runId: "run-1",
      status: "PASS",
      reports: {
        "top-heavy": { status: "NOT_MEASURED", error: { message: "not measured" } },
        complexity: { status: "NOT_MEASURED", error: { message: "not measured" } },
        maintainability: { status: "NOT_MEASURED", error: { message: "not measured" } },
        duplication: { status: "NOT_MEASURED", error: { message: "not measured" } },
        cycles: { status: "NOT_MEASURED", error: { message: "not measured" } },
        "dead-code": { status: "NOT_MEASURED", error: { message: "not measured" } },
        "scope-integrity": scopeReport,
      },
      manifests: {},
      aggregateManifest: { schemaVersion: 1, status: "PASS", attentionRequired: false },
      paths: {},
    },
  });
  assert.equal(index.scopeIntegrity.totalFilesEvaluated, 1);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-scope-integrity-"));
  try {
    // Stage fresh LCOV, quality-audits reports, and scripts/knip.json to exercise real file readers
    fs.mkdirSync(path.join(tmpRoot, "apps", "web", "coverage"), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, "apps", "web", "coverage", "lcov.info"), "SF:src/lib/a.ts\nSF:apps/web/src/lib/b.test.ts\nend_of_record\n", "utf8");
    const shaRoot = path.join(tmpRoot, "artifacts", "quality-audits", sha);
    fs.mkdirSync(shaRoot, { recursive: true });
    fs.writeFileSync(path.join(shaRoot, "duplication--r1--report.json"), JSON.stringify({ files: [{ path: "scripts/tool.mjs" }] }), "utf8");
    fs.writeFileSync(path.join(shaRoot, "complexity--r1--report.json"), JSON.stringify({ files: [{ file: "scripts/tool.mjs" }] }), "utf8");
    fs.writeFileSync(path.join(shaRoot, "maintainability--r1--report.json"), JSON.stringify({ files: [{ file: "scripts/tool.mjs" }] }), "utf8");
    fs.writeFileSync(path.join(shaRoot, "cycles--r1--report.json"), JSON.stringify({ status: "PASS" }), "utf8");
    fs.writeFileSync(path.join(shaRoot, "structure--r1--report.json"), JSON.stringify({ files: [{ file: "scripts/tool.mjs" }] }), "utf8");
    fs.writeFileSync(path.join(shaRoot, "dead-code--r1--report.json"), JSON.stringify({ status: "PASS" }), "utf8");
    fs.mkdirSync(path.join(tmpRoot, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, "scripts", "knip.json"), JSON.stringify({
      workspaces: {
        ".": { entry: ["scripts/tool.mjs"], project: ["scripts/**/*.{js,mjs}", "!scripts/ignored.mjs"], ignore: ["scripts/ignored/**"] },
      },
    }), "utf8");

    const diskReport = await runScopeIntegrityDiagnostic({
      root: tmpRoot,
      auditedSha: sha,
      view: makeMemoryView({
        "scripts/tool.mjs": "export const x = () => 1;\n",
        "scripts/ignored/skip.mjs": "export const y = 1;\n",
        "apps/web/src/lib/a.ts": "export const a = () => 1;\n",
        "apps/web/src/lib/missing.ts": "export const m = () => 1;\n",
        "apps/web/src/lib/b.test.ts": "export const b = () => 1;\n",
        "apps/web/scripts/tool.mjs": "export const s = () => 1;\n",
      }),
    });
    assert.equal(diskReport.files.find((f) => f.path === "apps/web/src/lib/a.ts").tools.coverage.status, "MEASURED");
    assert.equal(diskReport.files.find((f) => f.path === "apps/web/src/lib/missing.ts").tools.coverage.divergence, "MISSING_FROM_FRESH_COVERAGE_REPORT");
    assert.equal(diskReport.files.find((f) => f.path === "apps/web/src/lib/b.test.ts").tools.coverage.divergence, "UNEXPECTED_COVERAGE_INCLUSION");
    assert.equal(diskReport.files.find((f) => f.path === "apps/web/scripts/tool.mjs").tools.coverage.status, "EXCLUDED_JUSTIFIED");
    assert.equal(diskReport.files.find((f) => f.path === "scripts/tool.mjs").tools.knip.status, "MEASURED");
    assert.equal(diskReport.files.find((f) => f.path === "scripts/ignored/skip.mjs").tools.knip.status, "EXCLUDED_JUSTIFIED");
    assert.match(formatScopeIntegrityReport(diskReport), /Angles morts|Couverture des outils/);

    const auditResult = await runQualityAudit("scope-integrity", {
      root: tmpRoot,
      snapshot: () => ({ auditedHead: sha }),
      runId: "run-scope-test",
      scope: "node",
      scopeIntegrityOptions: {
        view: makeMemoryView({ "scripts/tool.mjs": "export const x = () => 1;\n" }),
        policies: { knipWorkspaces: null },
      },
    });
    assert.equal(auditResult.mode, "scope-integrity");
    assert.equal(auditResult.status, "PASS");
    assert.equal(fs.existsSync(path.join(shaRoot, "scope-integrity--run-scope-test--report.json")), true);
    assert.equal(fs.existsSync(path.join(shaRoot, "scope-integrity--run-scope-test--summary.md")), true);

    const covDup = await runCoverageDuplicationDiagnostic({
      root: tmpRoot,
      auditedSha: sha,
      scope: "node",
      files: ["scripts/tool.mjs"],
      hasExplicitFiles: true,
      coverageRunner: () => ({ measurementStatus: "NOT_MEASURED", scopes: [], files: [] }),
      duplicationRunner: () => ({ source: "NOT_RUN", results: [] }),
    });
    const covDupText = formatCoverageDuplicationReport({ ...covDup, scopeIntegrity: summary });
    assert.equal(typeof covDupText, "string");
    assert.match(covDupText, /SCOPE_INTEGRITY/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
