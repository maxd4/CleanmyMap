import { temporaryRepositoryGit } from "../ci/test-repository-environment.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import {
  consolidateQualityResults,
  createQualityProducers,
  describeQualityAnalysis,
  exactQualityEvidence,
  matchesQualityTargets,
  normalizeQualityFinding,
  parseQualitySelectors,
  readQualitySources,
  runSelectedQualityAnalysis,
  selectQualityFiles,
} from "./quality-audit-producers.mjs";
import { captureRepositorySnapshot, runQualityProfile, persistQualityCheckpoint, consolidateQualityCheckpoint } from "./run-quality-audit.mjs";
import { QUALITY_CATALOG, planQualityAudit } from "./quality-audit-catalog.mjs";
import { runTopHeavyPolicy } from "../checks/check-top-heavy-files.mjs";
import { buildArchitectureImportGraph } from "../reports/generate-architecture-import-graph.mjs";
import { analyzeQualityStructure } from "../reports/quality-structure.mjs";
import { buildFolderMeasures } from "../reports/architecture-audit.mjs";
import { exportAuditArchive, verifyAuditArchive } from "./audit-export-archive.mjs";
import { readQualityIndexZipEntries } from "../reports/quality-index-zip.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-producers-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = temporaryRepositoryGit(root);
  const write = (file, contents) => {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, contents);
  };
  git("init");
  write("scripts/sample.mjs", "export const sample = 1;\n");
  write("scripts/sample.test.mjs", "export const test = 1;\n");
  write("apps/mobile/example.ts", "export const example = 1;\n");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture");
  const sha = git("rev-parse", "HEAD");
  const files = ["scripts/sample.mjs", "scripts/sample.test.mjs", "apps/mobile/example.ts"];
  const view = { listFiles: () => files, exists: (file) => files.includes(file), readText: (file) => fs.readFileSync(path.join(root, file), "utf8") };
  return { root, git, write, sha, files, view };
}

test("partial duplication cannot establish coverage-duplication reception", async (t) => {
  const { root, sha } = fixture(t);
  const options = parseQualitySelectors(["--files=scripts/sample.mjs", "--measure"], "coverage-duplication");
  const execute = createQualityProducers({ root, auditedSha: sha, options,
    coverageDuplicationRunner: () => { throw new Error("Unexpected global projection"); },
    legacy: () => { throw new Error("Unexpected legacy call"); } });
  const result = await execute("coverage-duplication", { results: new Map([
    ["coverage", { measurementStatus: "MEASURED" }],
    ["duplication", { evidenceScope: "SELECTED_FILES", results: [{ occurrences: [] }] }],
  ]) });
  assert.equal(result.measurementStatus, "NOT_MEASURED");
  assert.equal(result.reason, "GLOBAL_DUPLICATION_METRICS_UNAVAILABLE");
});

test("path exception reviews use the repository corpus for global and selected reports", async (t) => {
  const { root, git, write, sha } = fixture(t);
  const exception = (file, rule) => ({ path: file, rule, reason: "Compatibility with a published interface",
    evidence: "documentation/compatibility.md", reviewedRef: sha });
  const namingRule = "ts-tsx-kebab-case";
  const selectedPath = "apps/mobile/BadName.ts";
  const outsidePath = "apps/mobile/OtherName.ts";
  const pathExceptions = ["scripts/Case.mjs", "scripts/case.mjs"].map((file) => exception(file, "case-collision"));
  const baseline = { exceptions: [exception(selectedPath, namingRule), exception(outsidePath, namingRule),
    exception("apps/mobile/GoneName.ts", namingRule)], pathIntegrityExceptions: [...pathExceptions,
    exception("scripts/gone.mjs", "windows-forbidden-character")] };
  write(selectedPath, "export {};\n");
  write(outsidePath, "export {};\n");
  write("scripts/checks/file-naming-baseline.json", JSON.stringify(baseline));
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "path fixtures");
  const candidate = git("rev-parse", "HEAD");
  const blob = git("hash-object", "-w", "--", "scripts/sample.mjs");
  // The index can represent both paths even on a case-insensitive filesystem.
  for (const entry of pathExceptions) git("-c", "core.ignorecase=false", "update-index", "--add", "--cacheinfo", "100644", blob, entry.path);
  const run = async (args) => {
    const execute = createQualityProducers({ root, auditedSha: candidate, options: parseQualitySelectors(args, "integrity"), legacy: () => null });
    return new Map(await Promise.all(["file-naming", "path-integrity"].map(async (id) => [id, await execute(id, { results: new Map() })])));
  };
  const global = await run([]);
  const targeted = await run([`--files=${selectedPath}`]);
  for (const id of global.keys()) {
    assert.deepEqual(targeted.get(id).exceptionReviews, global.get(id).exceptionReviews);
    assert.equal(targeted.get(id).exceptionReviewScope, "REPOSITORY");
  }
  assert.deepEqual(targeted.get("file-naming").exceptionReviews,
    [{ identity: `apps/mobile/GoneName.ts:${namingRule}`, status: "ORPHANED" }]);
  assert.deepEqual(targeted.get("file-naming").summary, {
    reviewed: 1,
    activeDebtViolations: 2,
    policyViolations: 0,
    baselineAccepted: 1,
  });
  assert.deepEqual(targeted.get("path-integrity").exceptionReviews,
    [{ identity: "scripts/gone.mjs:windows-forbidden-character", status: "ORPHANED" }]);
  assert.deepEqual(targeted.get("file-naming").findings.map((entry) => entry.path), [selectedPath]);
  const report = consolidateQualityResults(targeted, [...targeted.keys()], { targeted: true, files: [selectedPath] });
  assert.equal(report.producers.find((entry) => entry.id === "file-naming").summary.activeDebtViolations, 2);
  assert.equal(report.producers.find((entry) => entry.id === "file-naming").summary.policyViolations, 0);
  const reportPath = path.join(root, "artifacts/quality/profile-integrity--fixture--report.json");
  write("artifacts/quality/profile-integrity--fixture--report.json", JSON.stringify(report));
  const archive = exportAuditArchive({ root, identity: "quality-integrity", command: "audit", args: ["integrity"],
    candidate: { sha: candidate, tree: "b".repeat(40), worktree: "CLEAN" }, startedAt: "2026-01-01T00:00:00Z",
    durationMs: 1, exitCode: 0, files: [reportPath], qualityReport: reportPath });
  const bytes = fs.readFileSync(archive.path);
  verifyAuditArchive(bytes);
  const entries = readQualityIndexZipEntries(bytes);
  assert.deepEqual(JSON.parse(entries.get("audit-export/summary.json")).exceptionReviews, report.exceptionReviews);
  assert.ok(JSON.parse(entries.get("audit-export/producers.json")).every((producer) => producer.exceptionReviewScope === "REPOSITORY"));
  assert.equal(JSON.parse(entries.get("audit-export/findings.json"))[0].justificationRef, report.findings[0].justificationRef);
  assert.match(entries.get("audit-export/findings.csv").toString(), /apps\/mobile\/BadName\.ts/);
  assert.doesNotMatch(entries.get("audit-export/findings.csv").toString(), /OtherName/);
});

test("targeted identical-test analysis compares selected tests against their existing peers", async (t) => {
  const { root, sha, write } = fixture(t);
  const body = 'test("first", () => { const value = 2; expect(value).toBe(2); });\n';
  write("scripts/sample.test.mjs", body);
  write("scripts/new.test.mjs", body.replace("first", "second"));
  const options = parseQualitySelectors(["--files=scripts/new.test.mjs"], "identical-tests");
  const execute = createQualityProducers({ root, auditedSha: sha, options,
    legacy: () => { throw new Error("Unexpected legacy call"); } });
  const result = await execute("identical-tests", { results: new Map() });
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].fileA, "scripts/sample.test.mjs");
  assert.equal(result.findings[0].fileB, "scripts/new.test.mjs");
});

test("identical-test producer includes Python tests and preserves their native findings", async (t) => {
  const { root, sha, write } = fixture(t);
  write("maintenance/python/tests/test_first.py", "def test_first():\n    assert 2 == 2\n");
  write("maintenance/python/tests/test_second.py", "def test_second():\n    assert 2 == 2\n");
  const options = parseQualitySelectors(["--files=maintenance/python/tests/test_second.py"], "identical-tests");
  const execute = createQualityProducers({ root, auditedSha: sha, options,
    legacy: () => { throw new Error("Unexpected legacy call"); } });
  const result = await execute("identical-tests", { results: new Map() });
  assert.equal(result.summary.testFiles, 1);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].fileA, "maintenance/python/tests/test_first.py");
  assert.equal(result.findings[0].fileB, "maintenance/python/tests/test_second.py");
  assert.equal(result.findings[0].baselineStatus, "UNKNOWN");
});

test("identical-test historical debt reaches consolidation with a Git reference", async (t) => {
  const { root, git, write } = fixture(t);
  const body = 'test("first", () => { assert.equal(2, 2); });\n';
  write("scripts/first.test.mjs", body);
  write("scripts/second.test.mjs", body.replace("first", "second"));
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "baseline");
  const base = git("rev-parse", "HEAD");
  write("scripts/second.test.mjs", body.replace("first", "second") + "// changed\n");
  const options = parseQualitySelectors(["--files=scripts/second.test.mjs", `--base-ref=${base}`], "identical-tests");
  const execute = createQualityProducers({ root, auditedSha: base, options, legacy: () => { throw new Error("Unexpected legacy call"); } });
  const result = await execute("identical-tests", { results: new Map() });
  const report = consolidateQualityResults(new Map([["identical-tests", result]]), ["identical-tests"]);
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].baselineStatus, "HISTORICAL");
  assert.equal(report.debt.historicalActive, 1);
});

test("selectors normalize paths, scopes and references and reject invalid input", () => {
  const options = parseQualitySelectors(["code", "--scope=node", "--files=./scripts\\sample.mjs,scripts/sample.mjs,", "--file=scripts/sample.test.mjs", "--base-ref=main", "--measure", "--strict", "--json"], "code");
  assert.deepEqual(options, { scope: "node", files: ["scripts/sample.mjs", "scripts/sample.test.mjs"], baseRef: "main", changed: true, measure: true, strict: true, json: true, fast: false, explicitFiles: true });
  assert.equal(parseQualitySelectors([], "changed").changed, true);
  for (const arg of ["--scope=bad", "--file=../secret", "--file=/absolute", "--file=C:\\absolute", "--base-ref=", "--unknown"]) {
    assert.throws(() => parseQualitySelectors([arg], "all"));
  }
});

test("target matching distinguishes file kinds and UI paths", () => {
  const cases = [
    ["scripts/a.mjs", "code", true], ["scripts/a.test.mjs", "test", true],
    ["scripts/a.mjs", "test", false], ["apps/web/src/a.tsx", "ui", true],
    ["scripts/a.tsx", "ui", false], ["a.cts", "typescript", true],
    ["a.md", "documentation", true], ["a.yaml", "configuration", true],
    ["a.py", "unknown", false], ["anything", "any", true],
  ];
  for (const [file, target, expected] of cases) assert.equal(matchesQualityTargets(file, [target]), expected, file);
});

test("selection intersects changed, existing and runtime files and reports missing paths", (t) => {
  const { root, write, sha, view } = fixture(t);
  write("scripts/sample.mjs", "export const sample = 2;\n");
  write("scripts/new.mjs", "export const newFile = 1;\n");
  const options = parseQualitySelectors(["--scope=node", "--files=scripts/sample.mjs,apps/mobile/example.ts,scripts/missing.mjs", `--base-ref=${sha}`], "changed");
  const selected = selectQualityFiles({ root, view, options });
  assert.deepEqual(selected.files, ["scripts/sample.mjs"]);
  assert.deepEqual(selected.excluded, [
    { file: "apps/mobile/example.ts", reason: "UNCHANGED" },
    { file: "scripts/missing.mjs", reason: "NOT_IN_AUDITED_TREE" },
  ]);
  const explicit = selectQualityFiles({ root, view, options: parseQualitySelectors(["--files=scripts/missing.mjs,scripts/sample.mjs"], "code") });
  assert.deepEqual(explicit.excluded, [{ file: "scripts/missing.mjs", reason: "NOT_IN_AUDITED_TREE" }]);
  assert.deepEqual(readQualitySources(root, selected.files).map(({ path: file, source }) => [file, source]), [["scripts/sample.mjs", "export const sample = 2;\n"]]);
  assert.throws(() => readQualitySources(root, ["../outside"]));
});

test("evidence distinguishes missing, stale, malformed and exact measurements", (t) => {
  const { root, write, sha } = fixture(t);
  const check = (report, options) => {
    write("report.json", JSON.stringify(report));
    return exactQualityEvidence(root, "report.json", sha, options);
  };
  assert.equal(exactQualityEvidence(root, "missing.json", sha).measurementStatus, "NOT_MEASURED");
  assert.equal(check({ sourceSha: "b".repeat(40) }).measurementStatus, "STALE");
  assert.equal(check({}).sourceSha, null);
  assert.equal(check({ sourceSha: sha }).reason, "MODULE_METRICS_MALFORMED");
  assert.equal(check({ candidateSha: sha, schemaVersion: 1, domains: {} }).measurementStatus, "NOT_MEASURED");
  const domain = { runtimeFiles: 1, testFiles: 1, runtimeFilesWithDirectTest: 1, runtimeFilesWithoutDirectTest: 0 };
  assert.equal(check({ candidateSha: sha, schemaVersion: 1, domains: { example: domain } }).measurementStatus, "NOT_MEASURED");
  assert.equal(check({ sourceSha: sha, schemaVersion: 1, domains: { example: domain } }).measurementStatus, "MEASURED");
  assert.equal(check({ sourceSha: sha }, { mutation: true }).reason, "MUTATION_PROVENANCE_UNVERIFIED");
  const mutation = { candidateSha: sha, provenance: "EXACT_CANDIDATE", candidateScope: "WORKTREE" };
  assert.equal(check(mutation, { mutation: true }).reason, "MUTATION_REPORT_MALFORMED");
  const measured = check({ ...mutation, files: { "a.ts": { mutants: [{ status: "Killed" }] } } }, { mutation: true });
  assert.equal(measured.measurementStatus, "MEASURED");
  assert.equal(measured.summary.total, 1);
  assert.equal(check({ ...mutation, files: { "a.ts": { mutants: [{ status: "Pending" }] } } }, { mutation: true }).measurementStatus, "PARTIAL");
  write("report.json", "{");
  assert.throws(() => exactQualityEvidence(root, "report.json", sha), SyntaxError);
});

test("producers share selection, delegate legacy and preserve unavailable dependencies", async (t) => {
  const { root, sha, view } = fixture(t);
  let views = 0;
  const calls = [];
  const execute = createQualityProducers({
    root, auditedSha: sha, runId: "fixture", options: parseQualitySelectors([], "code"),
    repositoryViewFactory: () => { views++; return view; },
    legacy: (id, context) => { calls.push(id); return { selection: context.selection().files }; },
    documentationRunner: ({ auditedSha, repositoryViewFactory }) => ({ auditedSha, files: repositoryViewFactory().listFiles() }),
  });
  const inventory = await execute("inventory", { results: new Map() });
  assert.deepEqual(inventory.selection.files, [...view.listFiles()].sort());
  const docs = await execute("documentation-maintainability", { results: new Map() });
  assert.equal(docs.auditedSha, sha);
  const legacy = await execute("complexity", { results: new Map() });
  assert.deepEqual(legacy.selection, inventory.selection.files);
  assert.deepEqual(calls, ["complexity"]);
  assert.equal(views, 1);
  assert.equal((await execute("reference-drift", { results: new Map([["documentation-maintainability", {}]]) })).measurementStatus, "NOT_MEASURED");
  const drift = await execute("reference-drift", { results: new Map([["documentation-maintainability", { documents: [{ path: "a.md", internalLinks: { invalid: ["gone"] } }, { path: "b.md" }] }]]) });
  assert.deepEqual(drift.findings, [{ file: "a.md", link: "gone" }]);
  const integrity = await execute("quality-integrity", { results: new Map([["scope-integrity", { status: "FAIL" }], ["documentation-governance", {}]]) });
  assert.equal(integrity.status, "FAIL");
  assert.equal(integrity.measurementStatus, "PARTIAL");
});

test("les projections conservent les limites de mesure et les sources de dette", async (t) => {
  const { root, sha, view } = fixture(t);
  let graph;
  const execute = createQualityProducers({
    root, auditedSha: sha, runId: "fixture", options: parseQualitySelectors([], "debt"),
    repositoryViewFactory: () => view,
    legacy: (_id, context) => { graph = context.graph(); return {}; },
  });
  const run = (id, entries) => execute(id, { results: new Map(entries) });
  assert.equal((await run("modularity", [["top-heavy", {}]])).reason, "TOP_HEAVY_REPORT_UNAVAILABLE");
  const partial = await run("modularity", [
    ["top-heavy", { rows: [] }], ["cycles", {}], ["dead-code", {}], ["duplication", {}],
    ["complexity", {}], ["structure", { foldersRequiringReview: ["folder"] }],
  ]);
  assert.equal(partial.measurementStatus, "PARTIAL");
  assert.deepEqual(partial.foldersRequiringReview, ["folder"]);
  const debt = await run("debt-prioritization", [
    ["hotspots", { findings: [{ file: "a" }, { file: "apps/mobile/vendor/pkg/index.ts" }, { file: "apps/mobile/features/map/map.ts" }, { file: "apps/mobile/features/map/map.ts", fileB: "apps/mobile/vendor/pkg/index.ts" }] }], ["testability", {}],
    ["maintainability", { findings: [{ file: "b" }, { path: "apps/mobile/vendor/pkg/index.ts" }] }],
  ]);
  assert.deepEqual(debt.findings, [
    { file: "a", source: "hotspots" },
    { file: "apps/mobile/features/map/map.ts", source: "hotspots" },
    { file: "b", source: "maintainability" },
  ]);
  const missing = await run("module-test-metrics", []);
  const mutation = await run("mutation", []);
  assert.equal(missing.measurementStatus, "NOT_MEASURED");
  assert.equal(mutation.reason, "EVIDENCE_MISSING");
  const testability = await run("testability", [["module-test-metrics", missing], ["mutation", mutation]]);
  assert.equal(testability.measurementStatus, "NOT_MEASURED");
  await run("legacy", [["import-graph", { graph: "shared" }]]);
  assert.equal(graph, "shared");
  await assert.rejects(() => run("route-drift", []), /requires the repository checkout/);
});

test("targeted producers exclude inapplicable sources and project test findings", async (t) => {
  const { root, sha, view } = fixture(t);
  const options = parseQualitySelectors(["--files=scripts/sample.mjs,scripts/sample.test.mjs"], "code");
  const execute = createQualityProducers({ root, auditedSha: sha, runId: "fixture", options, repositoryViewFactory: () => view, legacy: () => null });
  const inventory = await execute("inventory", { results: new Map() });
  assert.equal(inventory.selection.targeted, true);
  const identical = await execute("identical-tests", { results: new Map() });
  assert.equal(identical.summary.testFiles, 1);
  assert.equal(identical.readProvenance, "WORKTREE_LIVE");
  for (const id of ["maintainability", "type-safety"]) {
    assert.equal((await runSelectedQualityAnalysis(id, { root, files: ["README.md"] })).measurementStatus, "EXCLUDED_JUSTIFIED");
  }
  assert.equal(await runSelectedQualityAnalysis("unknown", { root, files: [] }), null);
});

test("consolidation preserves structure counters and projects only string paths", () => {
  const folder = "apps/web/src/crossed";
  const files = [
    ...Array.from({ length: 4 }, (_, i) => `${folder}/action-${i}.ts`),
    ...Array.from({ length: 4 }, (_, i) => `${folder}/report-${i}.ts`),
    ...Array.from({ length: 2 }, (_, i) => `${folder}/children/helper-${i}.ts`),
  ];
  const edges = files.slice(0, 8).map((from, i) => ({
    from, to: `apps/web/src/services/${i < 4 ? "action" : "report"}/service.ts`,
    fromDomain: "web/crossed", toDomain: `web/services/${i < 4 ? "action" : "report"}`,
  }));
  const structure = analyzeQualityStructure({
    folderMeasures: buildFolderMeasures(files.map((file) => ({ file, kind: "runtime", lines: 10, bytes: 100 })), { scanRoots: ["apps/web/src"] }),
    imports: { edges, unresolvedLocalImports: 0, excludedLocalImports: 0 },
  });
  assert.ok(structure.foldersRequiringReview.some((entry) => entry.path === folder));
  const results = new Map([
    ["structure", structure],
    ["other", { status: "PASS", measurementStatus: "MEASURED", findings: [
      { file: "a.ts", files: { direct: 1, recursive: 3, inventoryDirect: 1, inventoryRecursive: 3 } },
      { file: "b.ts", files: ["selected.ts", 42, null] },
      { file: "c.ts", paths: ["selected.ts"] },
      { file: "d.ts", files: null, paths: "selected.ts" },
      { file: "e.ts", files: "selected.ts", paths: {} },
      { fileB: "selected.ts" },
      { occurrenceA: { path: "g.ts" }, occurrenceB: { path: "selected.ts" } },
    ] }],
  ]);
  const all = consolidateQualityResults(results, ["structure", "other"]);
  assert.ok(all.findings.some((entry) => entry.folder === folder && entry.file === null
    && entry.informationStatus.file === "NOT_APPLICABLE" && typeof entry.finding.files.direct === "number"));
  const selected = consolidateQualityResults(results, ["structure", "other"], { targeted: true, files: [folder, "selected.ts"] });
  assert.ok(selected.findings.some((entry) => entry.folder === folder && entry.file === null));
  assert.deepEqual(selected.findings.filter((entry) => entry.sources.includes("other")).map((entry) => entry.file),
    ["b.ts", "c.ts", "selected.ts", "g.ts"]);
});

test("UI profile measures UI sources without including non-UI complexity", async (t) => {
  const { root, git, write } = fixture(t);
  const ui = "apps/web/src/components/Example.tsx";
  const logic = "apps/web/src/lib/logic.ts";
  write(ui, "export function Example() { return <div>Example</div>; }");
  write(logic, "export function calculate(n: number) { return n ? 1 : 0; }");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "ui");
  const result = await runQualityProfile("ui", { root, persist: false });
  const complexity = result.producers.find((entry) => entry.id === "complexity");
  assert.ok(complexity.analysisScope.selectedFiles.includes(ui));
  assert.ok(!complexity.analysisScope.selectedFiles.includes(logic));
  assert.equal(result.executionStatus, "PASS");
});

test("malformed findings remain visible and checkpoints reject incompatible scopes", (t) => {
  const { root, sha } = fixture(t);
  const options = parseQualitySelectors([], "architecture");
  const checkpointEvidence = Array.from({ length: 6000 }, (_, index) => ({ index, evidence: "E".repeat(256) }));
  const results = new Map([["architecture-boundary", { status: "PASS", measurementStatus: "MEASURED",
    checkpointEvidence,
    findings: [{ from: "a.ts", to: "b.ts", rule: "BOUNDARY", severity: "high" },
      { file: "bad.ts", files: "not-an-array" }, null] }]]);
  const paths = persistQualityCheckpoint({ root, sha, runId: "test-run", mode: "architecture", options, results, reason: "CONSOLIDATION_FAILED" });
  const checkpoint = JSON.parse(fs.readFileSync(paths.report, "utf8"));
  assert.equal(checkpoint.results[0][1].checkpointEvidence.length, checkpointEvidence.length);
  assert.deepEqual(checkpoint.results[0][1].checkpointEvidence.at(-1), checkpointEvidence.at(-1));
  const archive = exportAuditArchive({ root, identity: "quality-architecture", command: "audit:quality",
    args: ["architecture"], candidate: { sha }, startedAt: new Date().toISOString(), durationMs: 1,
    exitCode: 1, files: [paths.report, paths.manifest, paths.summary],
    metadata: { completeness: "PARTIAL" } });
  assert.equal(verifyAuditArchive(fs.readFileSync(archive.path)).completeness, "PARTIAL");
  const report = consolidateQualityCheckpoint(checkpoint, { sha, options, mode: "architecture", requested: ["architecture-boundary"] });
  assert.equal(report.executionStatus, "FAIL");
  assert.equal(report.completeness, "PARTIAL");
  assert.equal(report.diagnostics.length, 2);
  assert.ok(report.findings.some(({ finding }) => finding.from === "a.ts" && finding.to === "b.ts" && finding.severity === "high"));
  assert.throws(() => consolidateQualityCheckpoint(checkpoint, { sha: "b".repeat(40), options, mode: "architecture", requested: [] }), /INCOMPATIBLE/);
  assert.throws(() => consolidateQualityCheckpoint(checkpoint, { sha, options: { ...options, scope: "web" }, mode: "architecture", requested: [] }), /INCOMPATIBLE/);
});

test("normalized findings have stable identities, preserve relations and retain native evidence", () => {
  const first = { from: "a.ts", to: "b.ts", rule: "BOUNDARY", line: 4, severity: "WARNING", value: 3, limit: 2 };
  const reordered = { limit: 2, value: 3, severity: "WARNING", line: 4, rule: "BOUNDARY", to: "b.ts", from: "a.ts" };
  const results = new Map([
    ["architecture-boundary", { status: "PASS", measurementStatus: "MEASURED", findings: [first] }],
    ["other", { status: "PASS", measurementStatus: "MEASURED", findings: [reordered, { ...first, line: 5 }] }],
  ]);
  const report = consolidateQualityResults(results, [...results.keys()]);
  assert.equal(report.findings.length, 2);
  const finding = report.findings[0];
  assert.equal(finding.file, "a.ts");
  assert.equal(finding.cause, "BOUNDARY");
  assert.deepEqual(finding.locations, ["a.ts", "b.ts"]);
  assert.deepEqual(finding.sources, ["architecture-boundary", "other"]);
  assert.equal(finding.provenance.length, 2);
  assert.equal(finding.measuredValue, 3);
  assert.equal(finding.threshold, 2);
  assert.deepEqual(finding.finding, first);
  const reversed = consolidateQualityResults(new Map([...results].reverse()), [...results.keys()]);
  assert.ok(reversed.findings.some((entry) => entry.id === finding.id));
  const updated = consolidateQualityResults(new Map([
    ["architecture-boundary", { status: "PASS", measurementStatus: "MEASURED", findings: [{ ...first, value: 4 }] }],
  ]), ["architecture-boundary"]);
  assert.equal(updated.findings[0].id, finding.id);
  assert.equal(updated.findings[0].measuredValue, 4);
});

test("type safety reports worker execution metrics without changing findings", () => {
  const execution = { mode: "bounded", workers: [{ pid: 123, batches: [{ programInitializations: 1, peakRssBytes: 1234 }] }], retries: [] };
  const result = consolidateQualityResults(new Map([["type-safety", {
    status: "PASS", measurementStatus: "MEASURED", findings: [], execution,
  }]]), ["type-safety"]);
  assert.deepEqual(result.producers[0].typeSafetyExecution, execution);
  assert.deepEqual(result.findings, []);
});

test("consolidation retains provenance, filters scope and distinguishes execution and policy", () => {
  const results = new Map([
    ["one", { status: "PASS_WITH_GRACE", measurementStatus: "MEASURED", findings: [{ file: "a", rule: "R", line: 2 }, "message"] }],
    ["two", { status: "FAIL", executionStatus: "FAIL", error: { message: "failed" }, findings: [{ path: "a", rule: "R", line: 2 }, { file: "b", rule: "S" }] }],
    ["complexity", { result: { failures: [{ file: "a", code: "C" }] } }],
  ]);
  const result = consolidateQualityResults(results, ["one", "two", "missing"], { targeted: true, files: ["a"] });
  assert.equal(result.completeness, "PARTIAL");
  assert.equal(result.executionStatus, "FAIL");
  assert.equal(result.policyStatus, "NOT_MEASURED");
  assert.deepEqual(result.findings[0].sources, ["one", "two"]);
  assert.equal(result.findings.some((finding) => finding.file === "b"), false);
  assert.equal(consolidateQualityResults(new Map([["one", { status: "PASS_WITH_GRACE", measurementStatus: "MEASURED" }]]), ["one"]).policyStatus, "PASS_WITH_GRACE");
  assert.equal(consolidateQualityResults(new Map([["one", { measurementStatus: "STALE" }]]), ["one"]).policyStatus, "NOT_MEASURED");
});

test("les profils ciblés attestent les exclusions et les preuves manquantes", async (t) => {
  const { root } = fixture(t);
  const snapshot = () => captureRepositorySnapshot({ root });
  const empty = await runQualityProfile("changed", { root, snapshot, persist: false,
    options: parseQualitySelectors(["--files=missing.ts"], "changed") });
  assert.equal(empty.selection.files.length, 0);
  assert.ok(empty.producers.some((entry) => entry.reason === "EMPTY_SELECTION"));
  const options = parseQualitySelectors(["--files=apps/mobile/example.ts"], "mutation");
  const mutation = await runQualityProfile("mutation", { root, snapshot, persist: false, options });
  assert.equal(mutation.policyStatus, "NOT_MEASURED");
  assert.ok(mutation.producers.some((entry) => entry.reason === "EVIDENCE_MISSING"));
  const persisted = await runQualityProfile("mutation", { root, snapshot, runId: "fixture", persist: true, options });
  assert.equal(persisted.status, "NOT_MEASURED");
  assert.ok(fs.existsSync(persisted.paths.report));
});

test("the runtime matrix follows engine roots and extensions", () => {
  assert.equal(QUALITY_CATALOG.cycles.scopeSpecific, true);
  assert.equal(QUALITY_CATALOG.duplication.scopeSpecific, false);
  assert.equal(matchesQualityTargets("apps/mobile/vendor/maps/index.ts", ["maintainability"]), false);
  assert.equal(matchesQualityTargets("apps/mobile/features/maps/index.ts", ["maintainability"]), true);
  const cases = [
    ["apps/web/src/a.ts", [true, true, true, true]],
    ["apps/web/instrumentation.ts", [false, false, true, false]],
    ["apps/web/instrumentation-client.ts", [false, false, true, false]],
    ["apps/mobile/src/a.tsx", [true, true, true, true]],
    ["apps/mobile/scripts/task.ts", [true, true, true, true]],
    ["scripts/task.mjs", [true, false, false, true]],
    ["apps/web/scripts/task.ts", [false, false, false, false]],
    ["maintenance/python/a.py", [false, false, false, false]],
    ["apps/web/supabase/a.sql", [false, false, false, false]],
    ["apps/web/src/a.mts", [false, false, true, false]],
  ];
  for (const [file, expected] of cases) {
    const actual = ["top-heavy", "complexity", "type-safety", "maintainability"]
      .map((id) => matchesQualityTargets(file, QUALITY_CATALOG[id].targets));
    assert.deepEqual(actual, expected, file);
  }
  for (const scope of ["web", "mobile", "node"]) {
    const plan = planQualityAudit("code", { scope });
    for (const id of ["top-heavy", "complexity"]) {
      assert.equal(plan.ordered.find((entry) => entry.id === id).applicable, true);
    }
    assert.equal(plan.ordered.find((entry) => entry.id === "type-safety").applicable, scope !== "node");
  }
  for (const scope of ["python", "sql"]) {
    assert.equal(planQualityAudit("code", { scope }).ordered.find((entry) => entry.id === "complexity").applicable, false);
  }
});

test("top-heavy measures live selected files and never evaluates unrelated baseline entries", (t) => {
  const { root, write } = fixture(t);
  const selected = "apps/web/src/selected.ts";
  const other = "apps/mobile/other.ts";
  write(selected, "export function calculate(value: number) { return value; }\n" + "// line\n".repeat(610));
  write(other, "export function calculate(value: number) { return value; }\n" + "// line\n".repeat(610));
  write("scripts/checks/heavy-files-baseline.json", JSON.stringify({ version: 3, allowed: [], review: [] }));
  const report = runTopHeavyPolicy({ root, args: ["--enforce"], selectedFiles: [selected] });
  assert.equal(report.ref, "WORKTREE");
  assert.deepEqual(report.rows.map((row) => row.file), [selected]);
  assert.deepEqual(report.evaluation.newReviewOffenders.map((row) => row.file), [selected]);
  assert.equal(report.status, "FAIL");
  write(selected, "export const value = 1;\n");
  const clean = runTopHeavyPolicy({ root, args: ["--enforce"], selectedFiles: [selected] });
  assert.equal(clean.status, "PASS");
  assert.deepEqual(clean.rows.map((row) => row.file), [selected]);
});

test("the profile reports selected live measurements and excludes other runtimes", async (t) => {
  const { root, git, write } = fixture(t);
  const selected = "apps/web/src/selected.ts";
  const other = "apps/mobile/other.ts";
  const large = "export function calculate(n: number) { return n; }\n" + "// line\n".repeat(610);
  write(selected, large);
  write(other, large);
  write("scripts/sample.mjs", "export const sample = true;\n");
  write("scripts/checks/heavy-files-baseline.json", JSON.stringify({ version: 3, allowed: [], review: [] }));
  git("add", selected, other, "scripts/sample.mjs", "scripts/checks/heavy-files-baseline.json");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "sources");
  write(selected, large + "// live change\n");
  const result = await runQualityProfile("top-heavy", { root, persist: false,
    snapshot: () => captureRepositorySnapshot({ root }),
    options: parseQualitySelectors([`--files=${selected},${other},scripts/sample.mjs`], "top-heavy") });
  const producer = result.producers.find((entry) => entry.id === "top-heavy");
  assert.equal(producer.readProvenance, "WORKTREE_LIVE");
  assert.equal(producer.policyStatus, "FAIL");
  assert.deepEqual(new Set(producer.analysisScope.measuredFiles), new Set([selected, other, "scripts/sample.mjs"]));
  assert.deepEqual(producer.analysisScope.excludedFiles, []);
  assert.ok(result.findings.some((entry) => entry.file === selected));
  assert.ok(producer.analysisScope.measuredFiles.includes("scripts/sample.mjs"));
});

test("complexity measures selected TypeScript and detects a real new violation", (t) => {
  const { root, git, sha, write } = fixture(t);
  const selected = "apps/web/src/selected.ts";
  const other = "apps/mobile/other.ts";
  const source = `export function calculate(n: number) {\n${Array.from({ length: 35 }, (_, i) => `if (n === ${i}) return ${i};`).join("\n")}\nreturn 0;\n}\n`;
  write(selected, source);
  write(other, source);
  const invalid = "apps/web/src/invalid.ts";
  write(invalid, "export function broken( {\n");
  const baseline = JSON.parse(fs.readFileSync(new URL("../checks/complexity-baseline.json", import.meta.url), "utf8"));
  write("scripts/checks/complexity-baseline.json", JSON.stringify({ ...baseline, sourceCommit: sha, entries: [] }));
  const moduleUrl = new URL("../checks/check-complexity-policy.mjs", import.meta.url).href;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const script = `import { runComplexityPolicy } from ${JSON.stringify(moduleUrl)};
    const report = await runComplexityPolicy({ selectedFiles: ${JSON.stringify([selected, invalid])}, fromRef: ${JSON.stringify(sha)} });
    process.stdout.write(JSON.stringify({ files: report.sourceFiles, measured: report.measuredFiles, diagnostics: report.diagnostics,
      measurementStatus: report.measurementStatus, failures: report.result.failures, status: report.status }));`;
  const report = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: root, env, encoding: "utf8" }));
  assert.deepEqual(new Set(report.files), new Set([selected, invalid]));
  assert.deepEqual(report.measured, [selected]);
  assert.equal(report.measurementStatus, "PARTIAL");
  assert.ok(report.diagnostics.some((entry) => entry.path === invalid));
  assert.equal(report.status, "FAIL");
  assert.ok(report.failures.some((failure) => failure.path === selected && failure.metric === "complexity"));
  assert.ok(report.failures.every((failure) => failure.path === selected));
  assert.equal(git("rev-parse", "HEAD"), sha);
});

test("UI density and maintainability analyze actual selected sources", async (t) => {
  const { root, write } = fixture(t);
  const ui = "apps/mobile/src/Screen.tsx";
  const ignored = "apps/mobile/src/Screen.test.tsx";
  write(ui, "export function Screen() { return <div><button>Continue</button></div>; }\n");
  write(ignored, "export function Test() { return <div>ignored</div>; }\n");
  const density = await runSelectedQualityAnalysis("ui-density", { root, files: [ui, ignored] });
  assert.equal(density.readProvenance, "WORKTREE_LIVE");
  assert.deepEqual(density.files.map((file) => file.file), [ui]);
  assert.equal(density.files[0].status, "MEASURED");
  const script = "scripts/selected.mjs";
  write(script, "export function choose(a, b) { if (a) { if (b) { return 1; } } return 0; }\n");
  const maintenance = await runSelectedQualityAnalysis("maintainability", { root, files: [script, "maintenance/python/a.py"] });
  assert.equal(maintenance.summary.filesMeasured, 1);
  assert.ok(maintenance.controlFlowProfiles.length > 0);
  assert.ok(maintenance.controlFlowProfiles.every((entry) => entry.path === script || entry.file === script));
});

test("type safety reports real suppressions only for selected typed application files", async (t) => {
  const { root, write } = fixture(t);
  const selected = "apps/mobile/src/unsafe.ts";
  write(selected, "// @ts-ignore\nexport const value = 1;\n");
  write("apps/mobile/src/other.ts", "// @ts-ignore\nexport const other = 1;\n");
  const report = await runSelectedQualityAnalysis("type-safety", { root, files: [selected, "scripts/sample.mjs"] });
  assert.deepEqual(report.coverage.flatMap((entry) => entry.scopedFilePaths), [selected]);
  assert.ok(report.findings.some((finding) => finding.file === selected && finding.category === "suppression"));
  assert.ok(report.findings.every((finding) => finding.file === selected));
});

test("dependency graph keeps unselected neighbors and declares committed global provenance", (t) => {
  const { root, git, write } = fixture(t);
  const a = "apps/web/src/a.ts";
  const b = "apps/web/src/b.ts";
  write(a, 'import { b } from "./b"; export const a = b;\n');
  write(b, 'import { a } from "./a"; export const b = a;\n');
  git("add", a, b);
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "graph");
  const sha = git("rev-parse", "HEAD");
  const graph = buildArchitectureImportGraph({ root, ref: sha, source: "git-ref" });
  assert.equal(graph.provenance.verified, true);
  assert.ok(graph.edges.some((edge) => edge.from === a && edge.to === b));
  assert.ok(graph.edges.some((edge) => edge.from === b && edge.to === a));
  assert.deepEqual(describeQualityAnalysis(QUALITY_CATALOG.cycles, {}, { targeted: true, files: [a] }, "web"), {
    mode: "GLOBAL", scope: "WEB_AND_MOBILE_DEPENDENCY_GRAPH", findingProjection: "SELECTED_FILES", policyScope: "GLOBAL",
  });
  const c = "apps/web/src/c.ts";
  write(a, "export const a = 1;\n");
  write(c, "export const c = 1;\n");
  const files = [a, b, c];
  const selection = selectQualityFiles({ root, view: { listFiles: () => files },
    options: parseQualitySelectors([`--files=${files.join(",")}`], "code") });
  assert.deepEqual(selection.liveDifferences, [a, c]);
  const analysis = describeQualityAnalysis(QUALITY_CATALOG.cycles, {}, selection, "web", graph);
  assert.deepEqual(analysis.unmeasuredFiles, [
    { file: a, reason: "WORKTREE_DIFFERS_FROM_GRAPH" },
    { file: c, reason: "OUTSIDE_COMMITTED_GRAPH" },
  ]);
});

test("normalization retains native rule identifiers and structural signals", () => {
  const dead = normalizeQualityFinding({ file: "a.ts", type: "binaries", name: "tool" }, "dead-code", ["a.ts"]);
  assert.equal(dead.rule, "binaries");
  assert.equal(dead.cause, "binaries");
  const link = normalizeQualityFinding({ file: "guide.md", link: { reason: "TARGET_NOT_FOUND" } }, "reference-drift", ["guide.md"]);
  assert.equal(link.rule, "TARGET_NOT_FOUND");
  assert.equal(link.cause, "TARGET_NOT_FOUND");
  const structure = normalizeQualityFinding({ path: "src", signals: [{ id: "B" }, { id: "A" }] }, "structure", ["src"]);
  assert.equal(structure.cause, "A, B");
  assert.equal(structure.rule, null);
  const explicit = normalizeQualityFinding({ file: "a.ts", ruleId: "RULE_ID" }, "complexity", ["a.ts"]);
  assert.equal(explicit.rule, "RULE_ID");
});
