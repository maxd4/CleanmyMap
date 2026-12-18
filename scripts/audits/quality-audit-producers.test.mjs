import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import {
  consolidateQualityResults,
  createQualityProducers,
  exactQualityEvidence,
  matchesQualityTargets,
  parseQualitySelectors,
  readQualitySources,
  runSelectedQualityAnalysis,
  selectQualityFiles,
} from "./quality-audit-producers.mjs";
import { captureRepositorySnapshot, runQualityProfile } from "./run-quality-audit.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-producers-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[name];
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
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

test("selectors normalize paths, scopes and references and reject invalid input", () => {
  const options = parseQualitySelectors(["code", "--scope=node", "--files=./scripts\\sample.mjs,scripts/sample.mjs,", "--file=scripts/sample.test.mjs", "--base-ref=main", "--measure", "--strict", "--json"], "code");
  assert.deepEqual(options, { scope: "node", files: ["scripts/sample.mjs", "scripts/sample.test.mjs"], baseRef: "main", changed: true, measure: true, strict: true, json: true, explicitFiles: true });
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
  assert.deepEqual(selected.excluded, []);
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
  assert.equal(check({ candidateSha: sha, schemaVersion: 1, domains: {} }).measurementStatus, "MEASURED");
  assert.equal(check({ sourceSha: sha }, { mutation: true }).reason, "MUTATION_PROVENANCE_UNVERIFIED");
  const mutation = { candidateSha: sha, provenance: "EXACT_CANDIDATE", candidateScope: "WORKTREE" };
  assert.equal(check(mutation, { mutation: true }).measurementStatus, "MEASURED");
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
    ["hotspots", { findings: [{ file: "a" }] }], ["testability", {}],
    ["maintainability", { findings: [{ file: "b" }] }],
  ]);
  assert.deepEqual(debt.findings, [{ file: "a", source: "hotspots" }, { file: "b", source: "maintainability" }]);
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

test("consolidation retains provenance, filters scope and distinguishes execution and policy", () => {
  const results = new Map([
    ["one", { status: "PASS_WITH_GRACE", measurementStatus: "MEASURED", findings: [{ file: "a", rule: "R", line: 2 }, "message"] }],
    ["two", { status: "FAIL", executionStatus: "FAIL", error: { message: "failed" }, findings: [{ path: "a", rule: "R", line: 2 }, { file: "b", rule: "S" }] }],
    ["complexity", { result: { failures: [{ file: "a", code: "C" }] } }],
  ]);
  const result = consolidateQualityResults(results, ["one", "two", "missing"], { targeted: true, files: ["a"] });
  assert.equal(result.completeness, "PARTIAL");
  assert.equal(result.executionStatus, "FAIL");
  assert.equal(result.policyStatus, "FAIL");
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
