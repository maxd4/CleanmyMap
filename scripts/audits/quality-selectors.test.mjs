import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildArchitectureCycleReport } from "../checks/check-cycles.mjs";
import { buildArchitectureImportGraph } from "../reports/generate-architecture-import-graph.mjs";
import { QUALITY_CATALOG } from "./quality-audit-catalog.mjs";
import { consolidateQualityResults, describeQualitySelectors, parseQualitySelectors, selectQualityFiles } from "./quality-audit-producers.mjs";
import { parseQualityNameStatus } from "./quality-git-changes.mjs";
import { registerQualityAuditExport } from "./audit-export-inputs.mjs";
import { exportAuditArchive, verifyAuditArchive } from "./audit-export-archive.mjs";
import { readQualityIndexZipEntries } from "../reports/quality-index-zip.mjs";
import { runQualityProfile } from "./run-quality-audit.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-selectors-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[key];
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file, contents) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  };
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@localhost");
  const commit = () => { git("add", "."); git("commit", "-qm", "fixture"); return git("rev-parse", "HEAD"); };
  const view = () => {
    const files = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean);
    return { listFiles: () => files, exists: (file) => files.includes(file) && fs.existsSync(path.join(root, file)) };
  };
  const select = (args, profile = "changed") => selectQualityFiles({ root, view: view(), options: parseQualitySelectors(args, profile) });
  return { root, git, write, commit, select };
}

test("Git selection preserves renames, deletions, staged edits and untracked files", (t) => {
  const { root, git, write, commit, select } = fixture(t);
  const old = "apps/web/src/old name.ts";
  const renamed = "apps/web/src/new name.ts";
  const deleted = "apps/web/src/deleted.ts";
  const modified = "apps/web/src/modified.ts";
  const added = "apps/web/src/added.ts";
  const mobile = "apps/mobile/new.ts";
  write(old, "export const renamed = 1;\n");
  write(deleted, "export const deleted = 2;\n");
  write(modified, "export const modified = 3;\n");
  const base = commit();
  git("mv", old, renamed);
  git("rm", deleted);
  write(modified, "export const modified = 4;\n");
  write(added, "export const added = 1;\n");
  git("add", added);
  write(added, "export const added = 2;\n");
  write(mobile, "export const mobile = 1;\n");
  const web = select([`--base-ref=${base}`, "--scope=web"]);
  assert.deepEqual(web.files, [added, modified, renamed].sort());
  assert.ok(web.changes.some((change) => change.kind === "RENAMED" && change.from === old && change.file === renamed));
  assert.ok(web.excluded.some((entry) => entry.file === old && entry.reason === "RENAMED_TO" && entry.to === renamed));
  assert.ok(web.excluded.some((entry) => entry.file === deleted && entry.reason === "DELETED_FROM_WORKTREE"));
  assert.ok(web.excluded.some((entry) => entry.file === mobile && entry.reason === "OUTSIDE_RUNTIME_SCOPE"));
  assert.deepEqual(select([`--base-ref=${base}`, "--scope=mobile"]).files, [mobile]);
  assert.deepEqual(select([`--base-ref=${base}`, `--files=${old},${renamed},${modified},missing.ts`]).files, [modified, renamed].sort());
  assert.deepEqual(select(["--files=missing.ts"], "code").issues, [{ file: "missing.ts", reason: "NOT_IN_AUDITED_TREE" }]);
  assert.equal(fs.existsSync(path.join(root, deleted)), false);
  assert.deepEqual(select(["--files=,"], "code").files, []);
  assert.throws(() => parseQualityNameStatus("R100\0old\0"), /INVALID_GIT_CHANGE_RECORD/);
});

test("runtime and file projections match global graph findings while retaining the reference graph", (t) => {
  const { root, write, commit, select } = fixture(t);
  const web = ["apps/web/src/a.ts", "apps/web/src/b.ts"];
  const mobile = ["apps/mobile/a.ts", "apps/mobile/b.ts"];
  for (const [a, b] of [web, mobile]) {
    write(a, 'import { b } from "./b"; export const a = b;\n');
    write(b, 'import { a } from "./a"; export const b = a;\n');
  }
  const sha = commit();
  const graph = buildArchitectureImportGraph({ root, ref: sha, source: "git-ref" });
  const all = buildArchitectureCycleReport(graph, "all");
  const results = new Map([["cycles", { status: "PASS", measurementStatus: "MEASURED", cycleObjects: all.cycles }]]);
  const global = consolidateQualityResults(results, ["cycles"], select([], "code"));
  for (const [scope, files] of [["web", web], ["mobile", mobile]]) {
    const selection = select([`--scope=${scope}`], "code");
    const projected = consolidateQualityResults(results, ["cycles"], selection);
    const native = buildArchitectureCycleReport(graph, scope);
    assert.equal(projected.findings.length, native.cycles.length);
    assert.ok(projected.findings.every((finding) => finding.locations.some((file) => files.includes(file))));
    const targeted = select([`--files=${files[0]}`], "code");
    const subset = consolidateQualityResults(results, ["cycles"], targeted);
    assert.deepEqual(subset.findings.map((finding) => finding.id), projected.findings.map((finding) => finding.id));
    const contract = describeQualitySelectors({ options: parseQualitySelectors([`--files=${files[0]}`], "cycles"),
      selection: targeted, producer: QUALITY_CATALOG.cycles, analysis: { mode: "GLOBAL", scope: "WEB_AND_MOBILE_DEPENDENCY_GRAPH" } });
    assert.equal(contract.referenceCorpus, "WEB_AND_MOBILE_DEPENDENCY_GRAPH");
    assert.equal(contract.findings.mode, "SELECTED_FILES");
    assert.deepEqual(contract.applicable.files, [files[0]]);
  }
  assert.equal(global.findings.length, 2);
});

test("profiles expose selector contracts and incomplete explicit selections", async (t) => {
  const { root, write, commit } = fixture(t);
  write("apps/web/src/a.test.ts", 'test("a", () => { expect(1).toBe(1); });\n');
  write("apps/mobile/b.test.ts", 'test("b", () => { expect(2).toBe(2); });\n');
  commit();
  for (const scope of ["all", "web", "mobile"]) {
    const result = await runQualityProfile("identical-tests", { root, persist: false, options: parseQualitySelectors([`--scope=${scope}`], "identical-tests") });
    const producer = result.producers.find((entry) => entry.id === "identical-tests");
    assert.equal(producer.selectionContract.requested.scope, scope);
    assert.equal(producer.selectionContract.referenceCorpus, "HISTORICAL_TEST_PEERS");
  }
  const missing = await runQualityProfile("identical-tests", { root, persist: false,
    options: parseQualitySelectors(["--files=missing.test.ts"], "identical-tests") });
  assert.equal(missing.completeness, "PARTIAL");
  assert.equal(missing.policyStatus, "NOT_MEASURED");
});

test("runtime selection preserves repository-only findings and their declared scope", () => {
  const options = parseQualitySelectors(["--scope=mobile"], "documentation");
  const selection = { targeted: false, scope: "mobile" };
  const result = { status: "FAIL", measurementStatus: "MEASURED", findings: [{ file: "documentation/guide.md", rule: "BROKEN_LINK" }] };
  const report = consolidateQualityResults(new Map([["reference-drift", result]]), ["reference-drift"], selection);
  assert.equal(report.findings.length, 1);
  const contract = describeQualitySelectors({ options, selection, producer: QUALITY_CATALOG["reference-drift"], analysis: { mode: "GLOBAL" } });
  assert.deepEqual(contract.findings, { mode: "GLOBAL", scope: "repository", unlocated: "GLOBAL" });
});

test("recursive directories union with files before runtime and Git filters", (t) => {
  const { root, git, write, commit, select } = fixture(t);
  const deep = `apps/web/src/actions/${Array.from({ length: 20 }, (_, i) => `d${i}`).join("/")}/deep.ts`;
  const old = "apps/web/src/actions/old.ts";
  const renamed = "apps/web/src/actions/new.ts";
  const deleted = "apps/web/src/actions/deleted.ts";
  const mobile = "apps/mobile/src/mobile.ts";
  const extra = "apps/web/src/other.ts";
  for (const file of [deep, old, deleted, mobile, extra]) write(file, `export const value = ${JSON.stringify(file)};\n`);
  const base = commit();
  git("mv", old, renamed);
  git("rm", deleted);
  write(deep, "export const value = 2;\n");
  write(mobile, "export const value = 3;\n");
  write(extra, "export const value = 4;\n");
  write("apps/web/src/actions/local.ts", "export const local = 1;\n");
  fs.mkdirSync(path.join(root, "empty"));
  const args = ["--dir=apps\\web\\src\\actions", "--dir=apps/web/src/actions/./d0", "--dir=apps/mobile/src", `--files=${extra}`, "--scope=web", `--base-ref=${base}`];
  const selection = select(args);
  assert.deepEqual(selection.files, [deep, renamed, extra, "apps/web/src/actions/local.ts"].sort());
  assert.equal(new Set(selection.files).size, selection.files.length);
  assert.ok(selection.excluded.some((entry) => entry.file === deleted && entry.reason === "DELETED_FROM_WORKTREE"));
  assert.ok(selection.excluded.some((entry) => entry.file === old && entry.reason === "RENAMED_TO"));
  assert.equal(selection.directorySelections.find((entry) => entry.directory === "apps/mobile/src").status, "OUTSIDE_RUNTIME_SCOPE");
  assert.deepEqual(select(["--dir=empty"]).issues, [{ directory: "empty", reason: "EMPTY_DIRECTORY" }]);
  assert.throws(() => select(["--dir=missing"]), /does not exist/);
  assert.throws(() => select([`--dir=${extra}`]), /not a directory/);
  for (const dir of ["", "../outside", "/tmp", "C:\\outside", "\\\\server\\share", "a\0b"]) {
    assert.throws(() => parseQualitySelectors([`--dir=${dir}`], "code"), /Invalid repository directory/);
  }
});

test("directory selection refuses symlink escapes, including nested members", (t) => {
  const { root, write, commit, select } = fixture(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "quality-outside-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  write("src/inside.ts", "export const inside = 1;\n");
  commit();
  fs.symlinkSync(outside, path.join(root, "src", "escape"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => select(["--dir=src/escape"]), /symlink|symbolic|Unsafe|redirect/i);
  assert.throws(() => select(["--dir=src"]), /symlink|symbolic|Unsafe|redirect/i);
});

test("directory and explicit files produce the same findings and retain selection in manifests and ZIP", async (t) => {
  const { root, write, commit, select } = fixture(t);
  const a = "apps/web/src/feature/a.test.ts";
  const b = "apps/web/src/feature/nested/b.test.ts";
  write(a, 'test("same", () => { expect(1).toBe(1); });\n');
  write(b, 'test("same", () => { expect(1).toBe(1); });\n');
  commit();
  const options = parseQualitySelectors(["--dir=apps/web/src/feature"], "identical-tests");
  const directory = await runQualityProfile("identical-tests", { root, options });
  const files = await runQualityProfile("identical-tests", { root, persist: false,
    options: parseQualitySelectors([`--files=${select(["--dir=apps/web/src/feature"], "identical-tests").files.join(",")}`], "identical-tests") });
  assert.deepEqual(directory.orchestration.findings.map((row) => row.id), files.findings.map((row) => row.id));
  const manifest = JSON.parse(fs.readFileSync(directory.paths.manifest, "utf8"));
  assert.deepEqual(manifest.requestedScope.directories, ["apps/web/src/feature"]);
  assert.equal(manifest.selection.files.length, 2);
  const index = path.join(root, "export-index.jsonl");
  const previous = process.env.CMM_AUDIT_EXPORT_INDEX;
  try {
    process.env.CMM_AUDIT_EXPORT_INDEX = index;
    registerQualityAuditExport(directory);
  } finally {
    if (previous === undefined) delete process.env.CMM_AUDIT_EXPORT_INDEX;
    else process.env.CMM_AUDIT_EXPORT_INDEX = previous;
  }
  const record = JSON.parse(fs.readFileSync(index, "utf8"));
  const archive = exportAuditArchive({ root, identity: "quality-identical-tests", command: "audit", args: ["--dir=apps/web/src/feature"],
    candidate: { sha: directory.auditedHead }, startedAt: "now", durationMs: 1, exitCode: 0,
    files: record.files, qualityReport: record.qualityReport, metadata: record.metadata });
  const bytes = fs.readFileSync(archive.path);
  assert.deepEqual(verifyAuditArchive(bytes).requestedScope.directories, ["apps/web/src/feature"]);
  const entries = readQualityIndexZipEntries(bytes);
  const summary = JSON.parse(entries.get("audit-export/summary.json").toString());
  assert.deepEqual(summary.selection.files, directory.orchestration.selection.files);
});

test("invalid and empty directories never execute global producers", async (t) => {
  const { root, write, commit } = fixture(t);
  write("src/a.ts", "export const a = 1;\n");
  commit();
  fs.mkdirSync(path.join(root, "empty"));
  let executions = 0;
  const engine = async () => { executions += 1; throw new Error("unexpected global scan"); };
  await assert.rejects(runQualityProfile("all", { root, persist: false, engine,
    options: parseQualitySelectors(["--dir=missing"], "all") }), /does not exist/);
  const empty = await runQualityProfile("all", { root, persist: false, engine,
    options: parseQualitySelectors(["--dir=empty"], "all") });
  assert.equal(executions, 0);
  assert.equal(empty.completeness, "PARTIAL");
  assert.equal(empty.selection.files.length, 0);
});

test("structural folders and cross-boundary findings survive directory projections", () => {
  const selection = { targeted: true, files: ["apps/web/src/actions/a.ts"] };
  const results = new Map([
    ["structure", { status: "PASS", measurementStatus: "MEASURED", foldersRequiringReview: [
      { path: "apps/web/src/actions", signals: [{ id: "SIZE" }] }, { path: "apps/mobile", signals: [{ id: "SIZE" }] },
    ] }],
    ["architecture-boundary", { status: "FAIL", measurementStatus: "MEASURED", findings: [
      { from: "apps/mobile/b.ts", to: "apps/web/src/actions/a.ts", rule: "BOUNDARY" },
    ] }],
  ]);
  const report = consolidateQualityResults(results, [...results.keys()], selection);
  assert.equal(report.findings.length, 2);
  assert.ok(report.findings.some((finding) => finding.sources.includes("structure")));
  assert.ok(report.findings.some((finding) => finding.locations.includes("apps/mobile/b.ts")));
});
