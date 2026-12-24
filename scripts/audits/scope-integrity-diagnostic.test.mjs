import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

import {
  BLIND_SPOT_CODES,
  evaluateRootPatternTool,
  loadFreshToolEvidence,
  projectScopeToolReports,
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
import { classifyRepositoryFile } from "../checks/quality-scope.mjs";

function makeMemoryView(fileMap) {
  const files = Object.keys(fileMap).sort();
  return {
    listFiles: () => files,
    readText: (file) => fileMap[file] ?? "",
    readBinary: (file) => Buffer.from(fileMap[file] ?? "", "utf8"),
  };
}

test("configured roots and observed rows cannot establish an absent or contradictory measurement", () => {
  const classification = { nature: "executable", runtime: "node" };
  const evaluate = (files, verified = true) => evaluateRootPatternTool(
    "scripts/example.mjs", classification, ["scripts"], /\.mjs$/, files, { verified },
  );
  assert.equal(evaluate(null).status, "NOT_MEASURED");
  assert.equal(evaluate(new Set()).effectiveInclusion, false);
  assert.equal(evaluate(new Set()).status, "NOT_MEASURED");
  assert.equal(evaluate(new Set(["scripts/example.mjs"]), false).evidenceStatus, "UNATTESTED");
  assert.equal(evaluate(new Set(["scripts/example.mjs"])).status, "MEASURED");
  const contradiction = evaluateRootPatternTool("scripts/example.mjs", classification, ["apps"], /\.mjs$/, new Set(["scripts/example.mjs"]));
  assert.equal(contradiction.status, "INCONSISTENT");
  assert.equal(contradiction.effectiveInclusion, true);
});

test("projects real metric, cycle and folder shapes without inventing file measurements", () => {
  const sha = "a".repeat(40);
  const result = projectScopeToolReports({
    complexity: { metrics: [{ path: "scripts/a.mjs", value: 3 }], readProvenance: "WORKTREE_LIVE" },
    maintainability: { metrics: [{ path: "scripts/a.mjs", value: 2 }], readProvenance: "WORKTREE_LIVE" },
    cycles: { cycleObjects: [{ files: ["scripts/a.mjs", "scripts/b.mjs"] }], readProvenance: "COMMITTED_SNAPSHOT",
      report: { gitSha: sha, provenance: { verified: true } } },
    structure: { folders: [{ path: "scripts", files: { direct: 3 } }] },
  }, sha);
  assert.equal(result.complexity.files.has("scripts/a.mjs"), true);
  assert.equal(result.complexity.verified, false);
  assert.equal(result.cycles.verified, true);
  assert.equal(result.cycles.complete, false);
  assert.equal(result.structureFolders.has("scripts"), true);
  assert.equal(result.structureFolders.has("scripts/a.mjs"), false);
  assert.equal(projectScopeToolReports({ cycles: { cycleObjects: [], report: { gitSha: "b".repeat(40), provenance: { verified: true } }, readProvenance: "COMMITTED_SNAPSHOT" } }, sha).cycles.verified, false);
});

test("coverage requires candidate proof and parses attested Python Cobertura and LCOV", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-proof-"));
  const previousPublicationRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = path.join(root, "artifacts", "coverage-publication");
  const sha = "c".repeat(40);
  try {
    const py = "maintenance/python/src/example.py";
    const js = "scripts/example.mjs";
    for (const file of [py, js]) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), "example");
    }
    const contents = {
      python: ["maintenance/python/coverage.xml", '<coverage><classes><class filename="src/example.py"><lines><line number="1" hits="0"/></lines></class></classes></coverage>'],
      node: ["scripts/coverage/lcov.info", "SF:scripts/example.mjs\nDA:1,0\nend_of_record\n"],
    };
    for (const [scope, [file, content]] of Object.entries(contents)) {
      fs.mkdirSync(path.join(root, "artifacts/coverage-publication", sha, scope), { recursive: true });
      const proofRoot = path.join(root, "proof", scope);
      fs.mkdirSync(path.dirname(path.join(proofRoot, file)), { recursive: true });
      fs.writeFileSync(path.join(proofRoot, file), content);
      fs.writeFileSync(path.join(root, "artifacts/coverage-publication", sha, scope, "coverage-publication-proof.json"), "{}");
    }
    const validateCoverage = ({ scope }) => {
      const [source, content] = contents[scope];
      return { proof: { candidateSha: sha, reports: [{ source, path: source, sha256: createHash("sha256").update(content).digest("hex") }] }, root: path.join(root, "proof", scope) };
    };
    const evidence = loadFreshToolEvidence({ root, auditedSha: sha, validateCoverage });
    assert.equal(evidence.coverageMeasuredByScope.get("python")?.has(py), true);
    assert.equal(evidence.coverageMeasuredByScope.get("node")?.has(js), true);
    assert.equal(evidence.coverageProofByScope.get("python"), "ATTESTED");
    const stale = loadFreshToolEvidence({ root, auditedSha: sha, validateCoverage: () => { throw new Error("stale"); } });
    assert.equal(stale.coverageMeasuredByScope.size, 0);
    const changed = loadFreshToolEvidence({ root, auditedSha: sha, validateCoverage: (args) => {
      const result = validateCoverage(args);
      result.proof.reports[0].sha256 = "0".repeat(64);
      return result;
    } });
    assert.equal(changed.coverageMeasuredByScope.size, 0);
  } finally {
    if (previousPublicationRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousPublicationRoot;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("SQL selection uses the real inventory categories without claiming execution", async () => {
  const evidence = loadFreshToolEvidence({ root: process.cwd(), auditedSha: null });
  assert.ok(evidence.sqlProofFiles?.size > 0);
  const file = [...evidence.sqlProofFiles].find((entry) => entry.endsWith(".pgtap.sql"));
  assert.ok(file);
  const report = await runScopeIntegrityDiagnostic({ auditedSha: "a".repeat(40), view: makeMemoryView({ [file]: "select 1;" }), freshReports: evidence });
  assert.equal(report.files[0].tools["test-selection-sql"].effectiveInclusion, true);
  assert.equal(report.files[0].tools["test-selection-sql"].status, "NOT_MEASURED");
  assert.equal(report.evidence.sqlInventory, "INVENTORY_ONLY");
});

test("SQL scope separates SQL proofs from TypeScript contracts and migrations", async () => {
  const contract = "apps/web/supabase/migration-contracts/example.test.ts";
  const sqlTest = "apps/web/supabase/tests/example.pgtap.sql";
  const migration = "apps/web/supabase/migrations/20261201000000_example.sql";
  const script = "e2e/example.test.mjs";
  assert.equal(classifyRepositoryFile(contract).nature, "test");
  assert.equal(classifyRepositoryFile(migration).runtime, "postgresql");
  assert.equal(parseScopeIntegrityOptions(["--scope=sql"]).scope, "sql");
  const view = makeMemoryView({ [contract]: "", [sqlTest]: "select 1;", [migration]: "", [script]: "" });
  const freshReports = { sqlProofFiles: new Set([sqlTest]), coverageMeasuredByScope: new Map() };
  const sql = await runScopeIntegrityDiagnostic({ auditedSha: "a".repeat(40), scope: "sql", view, freshReports });
  assert.deepEqual(sql.files.map((entry) => entry.path).sort(), [migration, sqlTest].sort());
  assert.equal(sql.files.find((entry) => entry.path === sqlTest).tools["test-selection-sql"].status, "NOT_MEASURED");
  const all = await runScopeIntegrityDiagnostic({ auditedSha: "a".repeat(40), view, freshReports });
  for (const file of [contract, script]) {
    const tools = all.files.find((entry) => entry.path === file).tools;
    assert.equal(tools["test-selection-sql"].exclusionReason, null);
    assert.equal(tools["test-selection-sql"].status, "NOT_MEASURED");
  }
});

test("workspace applicability distinguishes typed sources, lint and other file families", async () => {
  const cases = [
    ["apps/web/src/lib/example.ts", true, true],
    ["apps/mobile/src/example.tsx", true, true],
    ["apps/web/src/lib/example.test.ts", true, true],
    ["apps/web/instrumentation.ts", true, true],
    ["apps/web/instrumentation-client.ts", true, true],
    ["apps/web/supabase/migration-contracts/example.test.ts", false, false],
    ["scripts/checks/example.mjs", false, false],
    ["maintenance/python/src/example.py", false, false],
    ["apps/web/supabase/tests/example.pgtap.sql", false, false],
    ["documentation/example.md", false, false],
    ["apps/web/tsconfig.json", false, false],
    ["apps/web/src/data/example.json", false, false],
  ];
  const view = makeMemoryView(Object.fromEntries(cases.map(([file]) => [file, ""])));
  const report = await runScopeIntegrityDiagnostic({ auditedSha: "a".repeat(40), view,
    freshReports: { coverageMeasuredByScope: new Map() } });
  for (const [file, typed, lint] of cases) {
    const tools = report.files.find((entry) => entry.path === file).tools;
    for (const [tool, expected] of [["type-safety", typed], ["workspace-lint", lint]]) {
      assert.equal(tools[tool].expectedInclusion, expected, `${file}: ${tool}`);
      assert.equal(tools[tool].status, expected ? "NOT_MEASURED" : "EXCLUDED_JUSTIFIED");
    }
  }
});

test("new source roots without a runtime are reported even when naming accepts them", async () => {
  const file = "packages/new-domain/service.ts";
  const report = await runScopeIntegrityDiagnostic({ auditedSha: "a".repeat(40),
    view: makeMemoryView({ [file]: "export function service() { return 1; }" }),
    freshReports: { coverageMeasuredByScope: new Map() } });
  assert.ok(report.findings.some((finding) => finding.file === file && finding.code === "UNCLASSIFIED_SOURCE_RUNTIME"));
});

test("coverage suspension can be imported before node_modules exists", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-bootstrap-"));
  try {
    fs.copyFileSync("scripts/checks/coverage-enforcement-state.mjs", path.join(root, "state.mjs"));
    const output = execFileSync(process.execPath, ["--input-type=module", "-e",
      "import { COVERAGE_ENFORCEMENT_SUSPENDED } from './state.mjs'; console.log(COVERAGE_ENFORCEMENT_SUSPENDED)"], { cwd: root, encoding: "utf8" });
    assert.equal(output.trim(), "true");
    const workflow = fs.readFileSync(".github/workflows/ci.yml", "utf8");
    assert.match(workflow, /from '.\/scripts\/checks\/coverage-enforcement-state\.mjs'/);
    assert.doesNotMatch(workflow, /COVERAGE_ENFORCEMENT_SUSPENDED } from '.\/scripts\/checks\/coverage-policy\.mjs'/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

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
    "apps/mobile/mobile-app.tsx": "export default function App() { return null; }\n",
    "apps/mobile/scripts/maestro-runtime-config.cjs": "function resolve(config) { return config; } module.exports = { resolve };\n",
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
        ["mobile", new Set(["apps/mobile/mobile-app.tsx"])],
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

  // Runtime modules remain in runtime; legitimate data overlap is not reported
  // as a contradictory selection.
  const srcDataRuntimeRow = report.files.find((f) => f.path === "apps/web/src/lib/data/runtime-logic.ts");
  assert.equal(srcDataRuntimeRow.classification.nature, "executable");
  assert.equal(srcDataRuntimeRow.tools.duplication.divergence, null);

  const webDataRuntimeRow = report.files.find((f) => f.path === "apps/web/data/runtime-logic.ts");
  assert.equal(webDataRuntimeRow.classification.nature, "executable");
  assert.equal(webDataRuntimeRow.tools.duplication.divergence, null);

  // Colocalized test helper is properly excluded from duplication runtime scope
  const helperRow = report.files.find((f) => f.path === "apps/web/src/app/api/actions/route.test.helpers.ts");
  assert.equal(helperRow.classification.nature, "test-support");
  assert.equal(helperRow.tools.duplication.status, "EXCLUDED_JUSTIFIED");

  const cjsRuntimeRow = report.files.find((f) => f.path === "apps/mobile/scripts/maestro-runtime-config.cjs");
  assert.equal(cjsRuntimeRow.classification.runtime, "node");
  assert.equal(cjsRuntimeRow.classification.nature, "executable");
  assert.deepEqual(cjsRuntimeRow.tools.duplication.matchedScopes, ["runtime"]);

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
    fs.mkdirSync(path.join(tmpRoot, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, "scripts", "tool.mjs"), "export const x = () => 1;\n", "utf8");
    execFileSync("git", ["init", "-b", "main"], { cwd: tmpRoot, stdio: "ignore" });
    execFileSync("git", ["add", "scripts/tool.mjs"], { cwd: tmpRoot, stdio: "ignore" });
    execFileSync("git", ["-c", "user.name=scope fixture", "-c", "user.email=scope-fixture@example.invalid", "commit", "-m", "scope fixture"], { cwd: tmpRoot, stdio: "ignore" });
    const scopeSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: tmpRoot, encoding: "utf8" }).trim();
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
    assert.equal(diskReport.files.find((f) => f.path === "apps/web/src/lib/a.ts").tools.coverage.status, "NOT_MEASURED");
    assert.equal(diskReport.files.find((f) => f.path === "apps/web/src/lib/missing.ts").tools.coverage.status, "NOT_MEASURED");
    assert.equal(diskReport.files.find((f) => f.path === "apps/web/src/lib/b.test.ts").tools.coverage.status, "EXCLUDED_JUSTIFIED");
    assert.equal(diskReport.files.find((f) => f.path === "apps/web/scripts/tool.mjs").tools.coverage.status, "EXCLUDED_JUSTIFIED");
    assert.equal(diskReport.files.find((f) => f.path === "scripts/tool.mjs").tools.knip.status, "NOT_MEASURED");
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
      auditedSha: scopeSha,
      scope: "node",
      files: ["scripts/tool.mjs"],
      hasExplicitFiles: true,
      coverageRunner: () => ({ measurementStatus: "NOT_MEASURED", scopes: [], files: [] }),
      duplicationRunner: () => ({ source: "NOT_RUN", results: [] }),
    });
    assert.equal(covDup.scopeIntegrity.scope, "node");
    assert.equal(covDup.scopeIntegrity.totalFilesEvaluated, 1);
    assert.equal(covDup.scopeIntegrity.status, "PASS");
    const covDupText = formatCoverageDuplicationReport(covDup);
    assert.equal(typeof covDupText, "string");
    assert.match(covDupText, /SCOPE_INTEGRITY/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("scope-integrity assigns executable data modules to runtime and static data to fixtures/data", async () => {
  const file = "apps/web/data/environmental-quiz-bank.ts";
  const executable = "scripts/data/summarize-jsonl.mjs";
  const fixture = "apps/web/src/fixtures/catalog.ts";
  const report = await runScopeIntegrityDiagnostic({
    auditedSha: "f".repeat(40),
    view: makeMemoryView({
      [file]: "export const questions = [{ id: 'q1' }];\n",
      [executable]: "export function summarize(rows) { return rows.length; }\n",
      [fixture]: "export const labels = ['a', 'b'];\n",
    }),
    freshReports: { duplicationMeasuredFiles: new Set([file, executable, fixture]), coverageMeasuredByScope: new Map() },
    policies: { knipWorkspaces: null },
  });
  const row = report.files.find((entry) => entry.path === file);
  assert.equal(row.classification.nature, "static-data");
  assert.deepEqual(row.tools.duplication.matchedScopes, ["runtime"]);
  assert.equal(row.tools.duplication.status, "MEASURED");
  const executableRow = report.files.find((entry) => entry.path === executable);
  assert.equal(executableRow.classification.nature, "executable");
  assert.deepEqual(executableRow.tools.duplication.matchedScopes, ["runtime"]);
  assert.equal(executableRow.tools.duplication.status, "MEASURED");
  assert.equal(report.findings.some((finding) => finding.file === file
    && finding.code === BLIND_SPOT_CODES.INCOMPATIBLE_MULTI_CATEGORY_SELECTION), false);
  const staticData = report.files.find((entry) => entry.path === fixture);
  assert.deepEqual(staticData.tools.duplication.matchedScopes, ["fixtures/data"]);
  assert.equal(staticData.tools.duplication.status, "MEASURED");
});
