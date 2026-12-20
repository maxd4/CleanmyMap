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
  assert.throws(() => parseQualitySelectors(["--files=,"], "code"), /Empty quality file selection/);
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
