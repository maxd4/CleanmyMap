import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { AUDIT_COMMANDS, auditExportIdentity } from "./audit-command-registry.mjs";
import { exportAuditArchive, verifyAuditArchive } from "./audit-export-archive.mjs";
import { auditExportEnabled, runAuditCommand } from "./run-audit-command.mjs";
import { createQualityIndexZip, readQualityIndexZipEntries } from "../reports/quality-index-zip.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-audit-export-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}
function write(directory, relative, contents) {
  const file = path.join(directory, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  return file;
}
function publish(directory, overrides = {}) {
  return exportAuditArchive({ root: directory, identity: "quality-code-web", command: "npm run audit:quality --",
    args: ["code"], candidate: { sha: "a".repeat(40), tree: "b".repeat(40), worktree: "CLEAN" },
    startedAt: "2026-01-01T00:00:00.000Z", durationMs: 42, exitCode: 0, ...overrides });
}

test("canonical commands use the common runner and scope identities stay separate", () => {
  const scripts = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts;
  for (const [name, engine] of Object.entries(AUDIT_COMMANDS)) {
    assert.ok(engine.length);
    assert.equal(scripts[name], "node scripts/audits/run-audit-command.mjs " + name);
  }
  for (const name of Object.keys(scripts).filter((key) => key.startsWith("audit:") && !key.endsWith(":self-test"))) {
    const standaloneDiagnostics = {
      "audit:over-fragmentation": "node scripts/audits/over-fragmentation-diagnostic.mjs",
      "audit:runtime-hazards": "node scripts/audits/runtime-hazards-audit.mjs",
      "audit:rls-coverage": "node scripts/audits/rls-coverage-audit.mjs",
    };
    if (Object.hasOwn(standaloneDiagnostics, name)) {
      assert.equal(scripts[name], standaloneDiagnostics[name]);
      assert.equal(AUDIT_COMMANDS[name], undefined, "native diagnostic reports are outside the archive runner contract");
      continue;
    }
    assert.ok(AUDIT_COMMANDS[name], name);
  }
  assert.equal(auditExportIdentity("audit:quality", ["code", "--scope=web", "--json"]), "quality-code-web");
  assert.equal(auditExportIdentity("audit:quality", ["code", "--scope=mobile"]), "quality-code-mobile");
  assert.equal(auditExportIdentity("audit:quality", ["code", "--scope=web", "--strict"]), "quality-code-web");
  assert.equal(auditExportIdentity("audit:quality", ["all", "--scope=web", "--scope=mobile"]), "quality-all-mobile");
  assert.equal(auditExportIdentity("audit:quality", ["all", "--scope=mobile", "--scope=web"]), "quality-all-web");
  for (const flags of [["--measure"], ["--strict"], ["--json"], ["--measure", "--strict", "--json"]]) {
    assert.equal(auditExportIdentity("audit:quality", ["all", "--scope=web", ...flags]), "quality-all-web");
  }
  assert.notEqual(auditExportIdentity("audit:quality", ["code", "--files=a.ts"]), auditExportIdentity("audit:quality", ["code", "--files=b.ts"]));
  assert.equal(auditExportIdentity("audit:vercel", ["quota"]), "vercel-quota");
  assert.equal(auditExportEnabled({ CI: "true", CODEX_THREAD_ID: "test" }, []), false);
  assert.equal(auditExportEnabled({ CODEX_THREAD_ID: "test" }, []), true);
  assert.equal(auditExportEnabled({ CODEX_THREAD_ID: "test" }, [], "audit:mobile-api-discovery"), false);
  assert.equal(auditExportEnabled({ CODEX_THREAD_ID: "test" }, [], "audit:operations-discovery"), false);
  assert.equal(auditExportEnabled({ CMM_AUDIT_EXPORT: "1" }, [], "audit:mobile-api-discovery"), false);
  assert.equal(auditExportEnabled({ CMM_AUDIT_EXPORT: "1" }, [], "audit:operations-discovery"), false);
  assert.equal(auditExportEnabled({ CODEX_THREAD_ID: "test" }, ["tree-self-test"], "audit:repository"), false);
  assert.equal(auditExportEnabled({ CMM_AUDIT_EXPORT: "1" }, ["tree-self-test"], "audit:repository"), false);
  assert.equal(auditExportEnabled({ CODEX_THREAD_ID: "test" }, ["architecture"], "audit:repository"), true);
  assert.equal(auditExportEnabled({ CMM_AUDIT_EXPORT: "1" }, ["--help"]), false);
  assert.equal(auditExportEnabled({ CMM_AUDIT_EXPORT: "1", CMM_AUDIT_EXPORT_CHILD: "1" }, []), false);
});

test("scope-only repeated selectors keep Web and Mobile archive identities isolated", (t) => {
  const directory = fixture(t);
  const report = write(directory, "artifacts/quality/all--run--report.json", JSON.stringify({
    findings: [{ id: "web", file: "apps/web/src/a.ts", sources: ["complexity"] }], producers: [],
    executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE",
  }));
  const webArgs = ["all", "--scope=mobile", "--scope=web"];
  const mobileArgs = ["all", "--scope=web", "--scope=mobile"];
  const webId = auditExportIdentity("audit:quality", webArgs);
  const mobileId = auditExportIdentity("audit:quality", mobileArgs);
  const web = exportAuditArchive({ root: directory, identity: webId, command: "audit", args: webArgs,
    candidate: null, startedAt: "now", durationMs: 1, exitCode: 0, files: [report] });
  const mobile = exportAuditArchive({ root: directory, identity: mobileId, command: "audit", args: mobileArgs,
    candidate: null, startedAt: "now", durationMs: 1, exitCode: 0, files: [report] });
  assert.notEqual(web.path, mobile.path);
  assert.ok(fs.existsSync(web.path));
  assert.ok(fs.existsSync(mobile.path));
});

test("explicit repository-root selection is protected from incomplete replacement", (t) => {
  const directory = fixture(t);
  const report = write(directory, "artifacts/quality/profile-code--run--report.json", JSON.stringify({
    findings: [{ id: "complete", file: "a.ts", sources: ["complexity"] }], producers: [],
    executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE",
  }));
  const args = ["code", "--dir=."];
  const identity = auditExportIdentity("audit:quality", args);
  const first = exportAuditArchive({ root: directory, identity, command: "audit", args, candidate: null,
    startedAt: "now", durationMs: 1, exitCode: 0, files: [report] });
  const previous = fs.readFileSync(first.path);
  assert.throws(() => exportAuditArchive({ root: directory, identity, command: "audit", args, candidate: null,
    startedAt: "now", durationMs: 1, exitCode: 0, files: [] }), /REPLACEMENT_UNVERIFIED/);
  assert.deepEqual(fs.readFileSync(first.path), previous);
});

test("explicit repository-root selection preserves a valid archive when the next report is partial", (t) => {
  const directory = fixture(t);
  const reportPath = "artifacts/quality/profile-code--run--report.json";
  const report = write(directory, reportPath, JSON.stringify({ findings: [{ id: "complete", file: "a.ts", sources: ["complexity"] }],
    producers: [], executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE" }));
  const args = ["code", "--dir=."];
  const identity = auditExportIdentity("audit:quality", args);
  const first = exportAuditArchive({ root: directory, identity, command: "audit", args, candidate: null,
    startedAt: "now", durationMs: 1, exitCode: 0, files: [report] });
  const previous = fs.readFileSync(first.path);

  fs.writeFileSync(report, JSON.stringify({ findings: [{ id: "partial", file: "a.ts", sources: ["complexity"] }] }));
  assert.throws(() => exportAuditArchive({ root: directory, identity, command: "audit", args, candidate: null,
    startedAt: "now", durationMs: 1, exitCode: 0, files: [report] }), /REPLACEMENT_UNVERIFIED/);
  assert.deepEqual(fs.readFileSync(first.path), previous);
});

test("repeated scope selectors in both orders preserve pre-existing Web and Mobile archives", (t) => {
  const directory = fixture(t);
  const report = write(directory, "artifacts/quality/all--run--report.json", JSON.stringify({
    findings: [{ id: "finding", file: "src/example.ts", sources: ["complexity"] }], producers: [],
    executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE",
  }));
  const webArgs = ["all", "--scope=mobile", "--scope=web"];
  const mobileArgs = ["all", "--scope=web", "--scope=mobile"];
  const webIdentity = auditExportIdentity("audit:quality", webArgs);
  const mobileIdentity = auditExportIdentity("audit:quality", mobileArgs);
  assert.equal(webIdentity, "quality-all-web");
  assert.equal(mobileIdentity, "quality-all-mobile");

  const exportFor = (identity, args) => exportAuditArchive({ root: directory, identity, command: "audit", args,
    candidate: null, startedAt: "now", durationMs: 1, exitCode: 0, files: [report] });
  const web = exportFor(webIdentity, webArgs);
  const mobile = exportFor(mobileIdentity, mobileArgs);
  const webBefore = fs.readFileSync(web.path);
  const mobileBefore = fs.readFileSync(mobile.path);
  const refreshedMobile = exportFor(mobileIdentity, mobileArgs);

  assert.deepEqual(fs.readFileSync(web.path), webBefore);
  assert.deepEqual(fs.readFileSync(mobile.path), mobileBefore);
  assert.deepEqual(refreshedMobile.replacedArchives.map(({ path: replaced }) => replaced), [mobile.path]);
});

test("quality export rotation uses normalized requested selections and preserves unrelated or invalid archives", (t) => {
  const directory = fixture(t);
  const a = ["all", "--dir=scripts/audits", "--dir=apps/mobile/src", "--files=scripts/extra.mjs"];
  const b = ["all", "--files=scripts/extra.mjs", "--dir=apps\\mobile\\src", "--dir=scripts/audits/nested", "--dir=scripts/audits", "--measure", "--strict"];
  const identity = auditExportIdentity("audit:quality", a);
  assert.equal(identity, auditExportIdentity("audit:quality", b));
  assert.notEqual(identity, auditExportIdentity("audit:quality", ["all", "--dir=scripts/other"]));
  assert.notEqual(identity, auditExportIdentity("audit:quality", ["code", ...a.slice(1)]));
  const report = write(directory, "artifacts/quality/profile-all--run--report.json", JSON.stringify({
    findings: [], producers: [], executionStatus: "PASS", policyStatus: "FAIL", completeness: "PARTIAL",
  }));
  const options = { identity, args: a, files: [report] };
  const global = publish(directory, { identity: "quality-all-legacyglobal", args: ["all", "--measure"], files: [report] });
  const other = publish(directory, { identity: "quality-all-legacyother", args: ["all", "--dir=scripts/other"], files: [report] });
  const first = publish(directory, options);
  const entries = readQualityIndexZipEntries(fs.readFileSync(first.path));
  const legacyIdentity = "quality-all-legacyone";
  const legacyManifest = JSON.parse(entries.get("manifest.json"));
  legacyManifest.identity = legacyIdentity;
  entries.set("manifest.json", Buffer.from(JSON.stringify(legacyManifest)));
  const legacyPath = path.join(path.dirname(first.path), `${legacyIdentity}.zip`);
  fs.writeFileSync(legacyPath, createQualityIndexZip([...entries].map(([name, data]) => ({ name, data }))));
  const corrupt = write(directory, "artifacts/audit-exports/latest/quality-all-corrupt.zip", "broken");
  const before = fs.readFileSync(first.path);
  fs.writeFileSync(report, JSON.stringify({ findings: [], producers: [], executionStatus: "FAIL", policyStatus: "NOT_MEASURED", completeness: "PARTIAL" }));
  assert.throws(() => publish(directory, { ...options, args: b }), /REPLACEMENT_UNVERIFIED/);
  assert.deepEqual(fs.readFileSync(first.path), before);
  assert.ok(fs.existsSync(legacyPath));
  fs.writeFileSync(report, JSON.stringify({ findings: [], producers: [], executionStatus: "PASS", policyStatus: "FAIL", completeness: "PARTIAL" }));
  const next = publish(directory, { ...options, args: b });
  assert.deepEqual(next.replacedArchives.map((entry) => path.basename(entry.path)).sort(), [path.basename(first.path), path.basename(legacyPath)].sort());
  assert.equal(fs.existsSync(legacyPath), false);
  assert.ok(fs.existsSync(global.path) && fs.existsSync(other.path) && fs.existsSync(corrupt));
  assert.equal(verifyAuditArchive(fs.readFileSync(next.path)).qualitySelectionSha256.length, 64);
});

test("verified replacement retains the latest failed result and leaves other identities and proofs intact", (t) => {
  const directory = fixture(t);
  const proof = write(directory, "artifacts/validation/protected.json", '{"proof":true}');
  const report = write(directory, "artifacts/quality/report.json", '{"finding":"known"}');
  const first = publish(directory, { files: [report], stdout: '{"findings":["known"]}' });
  assert.equal(hash(fs.readFileSync(first.path)), first.sha256);
  assert.equal(verifyAuditArchive(fs.readFileSync(first.path)).files.find((file) => file.path === "artifacts/quality/report.json").sha256, hash(fs.readFileSync(report)));
  const other = publish(directory, { identity: "quality-code-mobile" });
  const failed = publish(directory, { exitCode: 1, stderr: "engine failed", metadata: { completeness: "PARTIAL", executionStatus: "FAIL" } });
  assert.equal(failed.path, first.path);
  assert.notEqual(failed.sha256, first.sha256);
  const manifest = verifyAuditArchive(fs.readFileSync(failed.path));
  assert.equal(manifest.executionStatus, "FAIL");
  assert.equal(manifest.metadata.completeness, "PARTIAL");
  assert.ok(fs.existsSync(other.path));
  assert.equal(fs.readFileSync(proof, "utf8"), '{"proof":true}');
  assert.deepEqual(fs.readdirSync(path.dirname(first.path)).sort(), ["quality-code-mobile.zip", "quality-code-web.zip"]);
});

test("quality exports project producer metadata without duplicating producer details in the summary", (t) => {
  const directory = fixture(t);
  const detail = "producer detail ".repeat(8_000);
  const report = write(directory, "artifacts/quality/profile-code--fixture--report.json", JSON.stringify({
    findings: [{ id: "one", file: "apps/web/src/lib/reports/generation.ts", rule: "RULE", sources: ["complexity"] }],
    producers: [{ id: "complexity", measurementStatus: "MEASURED", policyStatus: "PASS", durationMs: 42, detail }],
    executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE",
  }));
  const archive = publish(directory, { identity: "quality-code", files: [report], exitCode: 0 });
  const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
  const summary = JSON.parse(entries.get("audit-export/summary.json"));
  const producers = JSON.parse(entries.get("audit-export/producers.json"));

  assert.deepEqual(summary.producers, [{ id: "complexity", measurementStatus: "MEASURED", policyStatus: "PASS", durationMs: 42 }]);
  assert.equal(producers[0].detail, detail);
  assert.equal(summary.counts.domain["apps/web/src/lib"], 1);
  assert.equal(summary.counts.domain["apps/web/src"], undefined);
});

test("producer diagnostics are compact by default with exact omission counts and a full-raw opt-in", (t) => {
  const directory = fixture(t);
  const diagnostics = Array.from({ length: 5 }, (_, index) => ({ index, message: "diagnostic ".repeat(18_000) }));
  const report = write(directory, "artifacts/quality/profile-code--diagnostics--report.json", JSON.stringify({
    findings: [], producers: [{ id: "coverage", measurementStatus: "NOT_MEASURED", diagnostics }],
    executionStatus: "PASS", policyStatus: "NOT_MEASURED", completeness: "PARTIAL",
  }));
  const compact = publish(directory, { files: [report], exitCode: 0 });
  const compactEntries = readQualityIndexZipEntries(fs.readFileSync(compact.path));
  const compactProducer = JSON.parse(compactEntries.get("audit-export/producers.json"))[0];
  const sourceBytes = Buffer.from(JSON.stringify(diagnostics));
  assert.equal(verifyAuditArchive(fs.readFileSync(compact.path)).exportMode, "COMPACT");
  assert.ok(Buffer.byteLength(JSON.stringify(compactProducer.diagnostics)) <= 256 * 1024);
  assert.equal(compactProducer.diagnosticsExport.originalCount, diagnostics.length);
  assert.equal(compactProducer.diagnosticsExport.includedCount + compactProducer.diagnosticsExport.omittedCount, diagnostics.length);
  assert.equal(compactProducer.diagnosticsExport.omittedCount, diagnostics.length - compactProducer.diagnostics.length);
  assert.equal(compactProducer.diagnosticsExport.originalBytes, sourceBytes.length);
  assert.equal(compactProducer.diagnosticsExport.sha256, hash(sourceBytes));

  const full = publish(directory, { files: [report], fullRaw: true, exitCode: 0 });
  const fullEntries = readQualityIndexZipEntries(fs.readFileSync(full.path));
  assert.equal(verifyAuditArchive(fs.readFileSync(full.path)).exportMode, "FULL_RAW");
  assert.deepEqual(JSON.parse(fullEntries.get("audit-export/producers.json"))[0].diagnostics, diagnostics);
});

test("archive pruning evicts the largest raw artifact before the selected quality report", (t) => {
  const directory = fixture(t);
  const legacyArgs = ["all", "--scope=mobile"];
  const legacyIdentity = "quality-all-mobile-legacyhash";
  const legacy = publish(directory, { identity: legacyIdentity, args: legacyArgs });
  const legacyBytes = fs.readFileSync(legacy.path);
  const largeRaw = write(directory, "artifacts/reports/z-large-raw.log", "r".repeat(32 * 1024 * 1024));
  const smallRaw = write(directory, "artifacts/reports/a-small-raw.log", "s".repeat(3 * 1024 * 1024));
  const criticalSummary = write(directory, "artifacts/reports/profile-code--fixture--summary.md", "summary must remain");
  const criticalManifest = write(directory, "artifacts/reports/profile-code--fixture--manifest.json", '{"manifest":true}');
  const report = write(directory, "artifacts/quality/profile-code--fixture--report.json", JSON.stringify({
    findings: [], producers: [{ id: "complexity", measurementStatus: "MEASURED", detail: "p".repeat(31 * 1024 * 1024) }],
    executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE",
  }));
  const archive = publish(directory, { identity: "quality-all-web", args: ["all", "--scope=web"],
    files: [largeRaw, smallRaw, criticalSummary, criticalManifest, report], qualityReport: report,
    stdout: "stdout evidence", stderr: "stderr evidence", exitCode: 0 });
  const manifest = verifyAuditArchive(fs.readFileSync(archive.path));
  const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));

  const rawOmission = manifest.omissions.find(({ path: omitted }) => omitted === "artifacts/reports/z-large-raw.log");
  assert.equal(rawOmission.reason, "TOTAL_LIMIT");
  const largeRawBytes = fs.readFileSync(largeRaw);
  assert.equal(rawOmission.bytes, largeRawBytes.length);
  assert.equal(rawOmission.sha256, hash(largeRawBytes));
  assert.ok(!manifest.omissions.some(({ path: omitted }) => ["artifacts/reports/profile-code--fixture--summary.md",
    "artifacts/reports/profile-code--fixture--manifest.json"].includes(omitted)));
  assert.equal(entries.get("artifacts/reports/profile-code--fixture--summary.md").toString(), "summary must remain");
  assert.equal(entries.get("artifacts/reports/profile-code--fixture--manifest.json").toString(), '{"manifest":true}');
  assert.equal(entries.get("audit-export/stdout.log").toString(), "stdout evidence");
  assert.equal(entries.get("audit-export/stderr.log").toString(), "stderr evidence");
  assert.ok(!manifest.omissions.some(({ path: omitted }) => omitted === "artifacts/quality/profile-code--fixture--report.json"));
  assert.ok(entries.has("artifacts/quality/profile-code--fixture--report.json"));
  assert.ok(entries.has("audit-export/producers.json"));
  assert.ok(entries.has("manifest.json"));
  assert.deepEqual(fs.readFileSync(legacy.path), legacyBytes, "an obsolete non-equivalent hash archive is retained intact");
  assert.doesNotMatch(JSON.stringify(manifest.omissions), /quality-all-mobile-legacyhash/);
});

test("quality exports project large and partial reports with consistent counts", (t) => {
  const directory = fixture(t);
  const findings = Array.from({ length: 4000 }, (_, i) => ({
    id: String(i), file: `apps/web/src/file-${i}.ts`, rule: "RULE", severity: "WARNING",
    sources: ["complexity"], classification: "WARNING", finding: { message: "x".repeat(256) },
  }));
  const report = write(directory, "artifacts/quality/profile-code--fixture--report.json", JSON.stringify({
    findings, producers: [{ id: "complexity", measurementStatus: "PARTIAL" }],
    executionStatus: "PASS", policyStatus: "FAIL", completeness: "PARTIAL",
  }));
  const archive = publish(directory, { identity: "quality-code", files: [report], exitCode: 1 });
  const bytes = fs.readFileSync(archive.path);
  const manifest = verifyAuditArchive(bytes);
  const entries = readQualityIndexZipEntries(bytes);
  const summary = JSON.parse(entries.get("audit-export/summary.json"));
  assert.equal(manifest.projection.findingCount, 4000);
  assert.equal(summary.counts.producer.complexity, 4000);
  assert.equal(JSON.parse(entries.get("audit-export/findings.json")).length, 4000);
  assert.match(entries.get("audit-export/summary.md").toString(), /Findings disponibles : 4000/);
  assert.match(entries.get("audit-export/findings.csv").toString(), /RULE/);
  assert.ok(entries.has("README.md"));
  const empty = publish(directory, { identity: "quality-debt", exitCode: 1, stderr: "engine failed" });
  assert.equal(verifyAuditArchive(fs.readFileSync(empty.path)).projection.findingsAvailable, false);
});

test("unsafe inputs are excluded and exported content is sanitized with matching hashes", (t) => {
  const directory = fixture(t);
  const report = write(directory, "artifacts/reports/result.json", '{"email":"person@example.org","api_key":"secret-value","finding":"visible"}');
  const env = write(directory, "artifacts/reports/.env", "TOKEN=do-not-export");
  const dependency = write(directory, "artifacts/node_modules/package.json", '{"secret":"never"}');
  const outside = path.join(directory, "..", "outside.json");
  const inputs = [report, env, dependency, outside];
  const link = path.join(directory, "artifacts", "reports", "link.json");
  try { fs.symlinkSync(report, link, "file"); inputs.push(link); } catch (error) {
    if (!["EPERM", "EACCES"].includes(error.code)) throw error;
  }
  const result = publish(directory, { files: inputs, args: ["code", "--token", "secret-value"],
    stdout: JSON.stringify({ native: { stdout: JSON.stringify({ api_key: "nested-secret-value" }) } }),
    stderr: "Bearer abcdef person@example.org" });
  const entries = readQualityIndexZipEntries(fs.readFileSync(result.path));
  const manifest = verifyAuditArchive(fs.readFileSync(result.path));
  assert.equal(manifest.omissions.length, inputs.length - 1);
  assert.ok(!entries.has("artifacts/reports/.env"));
  assert.ok(!entries.has("artifacts/reports/link.json"));
  const contents = [...entries.values()].map((value) => value.toString()).join("\n");
  for (const secret of ["person@example.org", "secret-value", "Bearer abcdef", "do-not-export"]) assert.ok(!contents.includes(secret), secret);
  assert.equal(JSON.parse(entries.get("artifacts/reports/result.json")).finding, "visible");
  for (const file of manifest.files) assert.equal(hash(entries.get(file.path)), file.sha256);
});

test("corruption is rejected and a failed atomic replacement preserves the previous archive", (t) => {
  const directory = fixture(t);
  const first = publish(directory);
  const previous = fs.readFileSync(first.path);
  const corrupt = Buffer.from(previous);
  corrupt[35] ^= 0x7f;
  assert.throws(() => verifyAuditArchive(corrupt));
  const rename = fs.renameSync;
  fs.renameSync = (source, target) => {
    if (target === first.path) throw new Error("simulated interruption before replacement");
    return rename(source, target);
  };
  try { assert.throws(() => publish(directory, { exitCode: 1 }), /simulated interruption/); }
  finally { fs.renameSync = rename; }
  assert.deepEqual(fs.readFileSync(first.path), previous);
  assert.deepEqual(fs.readdirSync(path.dirname(first.path)), ["quality-code-web.zip"]);
  const entries = readQualityIndexZipEntries(previous);
  entries.set("audit-export/stdout.log", Buffer.from("changed after manifest creation"));
  const tampered = createQualityIndexZip([...entries].map(([name, data]) => ({ name, data })));
  assert.throws(() => verifyAuditArchive(tampered), /HASH_INVALID/);
});

test("temporary cleanup preserves the primary error and reports failures after a successful export", (t) => {
  const directory = fixture(t);
  const first = publish(directory);
  const original = fs.readFileSync(first.path);
  const rename = fs.renameSync;
  const unlink = fs.unlinkSync;
  const primary = new Error("primary replacement failure");
  const cleanup = Object.assign(new Error("temporary cleanup denied"), { code: "EACCES" });
  try {
    fs.renameSync = (source, target) => {
      if (target === first.path) throw primary;
      return rename(source, target);
    };
    fs.unlinkSync = (file) => {
      if (file.endsWith(".tmp")) { unlink(file); throw cleanup; }
      return unlink(file);
    };
    assert.throws(() => publish(directory), (error) => error === primary);
    assert.deepEqual(fs.readFileSync(first.path), original);

    fs.renameSync = rename;
    fs.unlinkSync = (file) => {
      if (file.endsWith(".tmp")) throw cleanup;
      return unlink(file);
    };
    assert.throws(() => publish(directory, { exitCode: 1 }), (error) => error === cleanup);
    assert.equal(verifyAuditArchive(fs.readFileSync(first.path)).exitCode, 1);

    let missing = false;
    fs.unlinkSync = (file) => {
      try { return unlink(file); }
      catch (error) { if (file.endsWith(".tmp")) missing = error.code === "ENOENT"; throw error; }
    };
    const result = publish(directory);
    assert.equal(missing, true);
    assert.equal(verifyAuditArchive(fs.readFileSync(result.path)).executionStatus, "UNVERIFIED");
  } finally {
    fs.renameSync = rename;
    fs.unlinkSync = unlink;
  }
});

test("an interrupted writer cannot replace a valid archive and its abandoned temporary file is reclaimed", (t) => {
  const directory = fixture(t);
  const first = publish(directory);
  const original = fs.readFileSync(first.path);
  const moduleUrl = new URL("./audit-export-archive.mjs", import.meta.url).href;
  const code = "import fs from 'node:fs'; import {exportAuditArchive} from " + JSON.stringify(moduleUrl)
    + "; const rename=fs.renameSync; fs.renameSync=(a,b)=>{if(b.endsWith('quality-code-web.zip'))process.exit(77);return rename(a,b)}; exportAuditArchive({root:process.argv[1],identity:'quality-code-web',command:'audit',args:[],candidate:null,startedAt:'now',durationMs:1,exitCode:1});";
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", code, directory], { encoding: "utf8", timeout: 30_000 });
  assert.equal(child.status, 77, child.stderr);
  assert.deepEqual(fs.readFileSync(first.path), original);
  const temporary = fs.readdirSync(path.dirname(first.path)).find((name) => name.endsWith(".tmp"));
  assert.ok(temporary);
  const old = new Date(Date.now() - 120_000);
  fs.utimesSync(path.join(path.dirname(first.path), temporary), old, old);
  publish(directory);
  assert.deepEqual(fs.readdirSync(path.dirname(first.path)), ["quality-code-web.zip"]);
});

test("concurrent processes leave one readable archive", async (t) => {
  const directory = fixture(t);
  const moduleUrl = new URL("./audit-export-archive.mjs", import.meta.url).href;
  const code = "import { exportAuditArchive } from " + JSON.stringify(moduleUrl)
    + "; exportAuditArchive({root:process.argv[1],identity:'quality-code',command:'audit',args:[],candidate:null,startedAt:'now',durationMs:1,exitCode:Number(process.argv[2])});";
  const run = (status) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", code, directory, String(status)], { stdio: ["ignore", "ignore", "pipe"] });
    let error = "";
    child.stderr.on("data", (chunk) => { error += chunk; });
    child.on("error", reject);
    child.on("close", (statusCode) => statusCode === 0 ? resolve() : reject(new Error(error)));
  });
  await Promise.all([run(0), run(1)]);
  const latest = path.join(directory, "artifacts/audit-exports/latest");
  assert.deepEqual(fs.readdirSync(latest), ["quality-code.zip"]);
  assert.equal(verifyAuditArchive(fs.readFileSync(path.join(latest, "quality-code.zip"))).executionStatus, "UNVERIFIED");
});

test("the runner exports actual child failure and its diagnostics", async (t) => {
  const directory = fixture(t);
  const result = await runAuditCommand({ repositoryRoot: directory, name: "audit:quality",
    engine: ["-e", "console.error('fatal fixture diagnostic');process.exit(3)"], args: ["code"],
    env: { ...process.env, CMM_AUDIT_EXPORT: "1" } });
  assert.equal(result.exitCode, 3);
  const bytes = fs.readFileSync(result.archive.path);
  assert.equal(verifyAuditArchive(bytes).exitCode, 3);
  assert.match(readQualityIndexZipEntries(bytes).get("audit-export/stderr.log").toString(), /fatal fixture diagnostic/);
});

test("JSON exports remain valid when finding text contains quoted credentials", (t) => {
  const directory = fixture(t);
  const findings = [{ id: "quoted", file: "a.ts", rule: "RULE", sources: ["complexity"],
    finding: { functionIdentity: 'token: "fixture-credential"' } }];
  const report = write(directory, "artifacts/quality/profile-code--quoted--report.json", JSON.stringify({
    findings, producers: [], executionStatus: "PASS", policyStatus: "FAIL", completeness: "COMPLETE",
  }));
  const archive = publish(directory, { identity: "quality-code", files: [report] });
  const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
  verifyAuditArchive(fs.readFileSync(archive.path));
  for (const [name, data] of entries) {
    if (!name.endsWith(".json")) continue;
    const text = data.toString("utf8");
    JSON.parse(text);
    assert.ok(!text.includes("fixture-credential"));
  }
  assert.equal(JSON.parse(entries.get("audit-export/findings.json")).length, 1);
});

function writeSecondaryQualityReport(directory) {
  return write(directory, "artifacts/quality/complexity--run--report.json", JSON.stringify({
    findings: [{ id: "secondary" }], producers: [], executionStatus: "PASS", completeness: "COMPLETE",
  }));
}

test("global exports resolve the final nested consolidation ahead of secondary reports", (t) => {
  const directory = fixture(t);
  const secondary = writeSecondaryQualityReport(directory);
  const global = write(directory, "artifacts/quality/all--run--report.json", JSON.stringify({
    qualityOrchestration: { findings: [{ id: "final", file: "a.ts", cause: "RULE", sources: ["complexity"] }],
      producers: [{ id: "complexity", measurementStatus: "MEASURED" }],
      executionStatus: "PASS", policyStatus: "FAIL", completeness: "COMPLETE" },
  }));
  for (const files of [[global, secondary], [secondary, global]]) {
    const archive = publish(directory, { identity: "quality-all", args: ["all"], files,
      metadata: { executionStatus: "PASS", policyStatus: "FAIL", completeness: "COMPLETE" } });
    const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
    assert.deepEqual(JSON.parse(entries.get("audit-export/findings.json")).map((f) => f.id), ["final"]);
    assert.equal(JSON.parse(entries.get("audit-export/producers.json"))[0].id, "complexity");
    assert.equal(verifyAuditArchive(fs.readFileSync(archive.path)).projection.findingCount, 1);
  }
});

test("dynamic candidate exports retain the verified archive in the canonical repository", (t) => {
  const sourceRoot = fixture(t);
  const outputRoot = fixture(t);
  const report = write(sourceRoot, "artifacts/quality/coverage-duplication--run--report.json", JSON.stringify({
    findings: [{ id: "candidate-finding" }], producers: [],
    executionStatus: "PASS", policyStatus: "PASS", completeness: "PARTIAL",
  }));
  const archive = exportAuditArchive({ root: sourceRoot, outputRoot, identity: "quality-coverage-duplication-web",
    command: "audit", args: ["coverage-duplication", "--scope=web"], candidate: null,
    startedAt: "now", durationMs: 1, exitCode: 0, files: [report] });

  assert.equal(archive.path, path.join(outputRoot, "artifacts/audit-exports/latest/quality-coverage-duplication-web.zip"));
  assert.equal(fs.existsSync(archive.path), true);
  assert.equal(fs.existsSync(path.join(sourceRoot, "artifacts/audit-exports/latest/quality-coverage-duplication-web.zip")), false);
  const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
  assert.deepEqual(JSON.parse(entries.get("audit-export/findings.json")).map((finding) => finding.id), ["candidate-finding"]);
});

test("profile, empty, absent and oversized quality reports retain honest export completeness", (t) => {
  const directory = fixture(t);
  const profile = write(directory, "artifacts/quality/profile-code--run--report.json", JSON.stringify({
    findings: [{ id: "one", file: "a.ts", cause: "RULE", sources: ["complexity"] }],
    producers: [{ id: "complexity" }], executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE",
  }));
  const metadata = { executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE" };
  const full = publish(directory, { identity: "quality-code", args: ["code"], files: [profile], metadata });
  assert.equal(verifyAuditArchive(fs.readFileSync(full.path)).projection.findingCount, 1);
  fs.writeFileSync(profile, JSON.stringify({ findings: [], producers: [], ...metadata }));
  const empty = publish(directory, { identity: "quality-code", args: ["code"], files: [profile], metadata });
  assert.equal(verifyAuditArchive(fs.readFileSync(empty.path)).projection.findingsAvailable, true);
  const absent = publish(directory, { identity: "quality-code", args: ["code"], files: [], metadata });
  const missing = verifyAuditArchive(fs.readFileSync(absent.path));
  assert.equal(missing.completeness, "PARTIAL");
  assert.equal(missing.projection.findingsAvailable, false);
  assert.equal(missing.projection.findingCount, null);
  assert.ok(missing.limits.includes("QUALITY_REPORT_MISSING"));
  fs.writeFileSync(profile, JSON.stringify({ findings: [], producers: [], ...metadata }) + " ".repeat(33 * 1024 * 1024));
  const oversized = publish(directory, { identity: "quality-code", args: ["code"], files: [profile], metadata });
  const partial = verifyAuditArchive(fs.readFileSync(oversized.path));
  assert.equal(partial.completeness, "PARTIAL");
  assert.equal(partial.projection.findingsAvailable, false);
  assert.ok(partial.limits.includes("QUALITY_REPORT_SIZE_LIMIT"));
  const omitted = partial.omissions.find((o) => o.path === "artifacts/quality/profile-code--run--report.json");
  assert.equal(omitted.reason, "SIZE_LIMIT");
  const profileBytes = fs.readFileSync(profile);
  assert.equal(omitted.bytes, profileBytes.length);
  assert.equal(omitted.sha256, hash(profileBytes));
});

test("targeted quality:scope exports include a verified projection while global exports without one remain rejected", (t) => {
  const directory = fixture(t);
  const args = ["complexity-top-heavy", "--files=apps/web/src/components/actions/action-day-guidance-cards.tsx"];
  const identity = auditExportIdentity("audit:quality", args);
  const report = write(directory, "artifacts/quality/complexity-top-heavy--targeted--report.json", JSON.stringify({
    findings: [{ id: "targeted-finding", file: "apps/web/src/components/actions/action-day-guidance-cards.tsx", sources: ["complexity"] }],
    producers: [{ id: "complexity", measurementStatus: "MEASURED", policyStatus: "PASS" },
      { id: "top-heavy", measurementStatus: "MEASURED", policyStatus: "PASS" }],
    executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE",
  }));
  const targeted = exportAuditArchive({ root: directory, identity, command: "audit:quality", args, files: [report],
    candidate: null, startedAt: "now", durationMs: 1, exitCode: 0 });
  const targetedBytes = fs.readFileSync(targeted.path);
  const targetedManifest = verifyAuditArchive(targetedBytes);
  const targetedEntries = readQualityIndexZipEntries(targetedBytes);
  assert.equal(targetedManifest.identity, identity);
  assert.deepEqual(targetedManifest.projection, { findingCount: 1, findingsAvailable: true });
  for (const name of ["summary.json", "summary.md", "findings.json", "findings.csv", "producers.json",
    "triage-summary.md", "actionable-findings.json", "specialized-controls.json"]) {
    assert.ok(targetedEntries.has(`audit-export/${name}`), name);
  }

  const global = publish(directory, { identity: "quality-all", args: ["all"], files: [report] });
  const globalEntries = readQualityIndexZipEntries(fs.readFileSync(global.path));
  const globalManifest = JSON.parse(globalEntries.get("manifest.json").toString("utf8"));
  delete globalManifest.projection;
  const missingProjection = createQualityIndexZip([...globalEntries].map(([name, data]) => ({
    name,
    data: name === "manifest.json" ? Buffer.from(JSON.stringify(globalManifest)) : data,
  })));
  assert.throws(() => verifyAuditArchive(missingProjection), /AUDIT_EXPORT_PROJECTION_MISSING/);
});

test("ui-density native quality findings remain available in the canonical export", (t) => {
  const directory = fixture(t);
  const profile = write(directory, "artifacts/quality/profile-ui-density--run--report.json", JSON.stringify({
    kind: "quality-ui-density", status: "PASS", measurementStatus: "MEASURED", measurementFailures: 0,
    qualityFindings: [{ id: "density-one", file: "apps/web/src/app/page.tsx", rule: "SECONDARY_TEXT_DENSITY", sources: ["ui-density"] }],
  }));
  const archive = publish(directory, { identity: "quality-ui-density", args: ["ui-density"], files: [profile],
    metadata: { executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE" } });
  const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
  const manifest = verifyAuditArchive(fs.readFileSync(archive.path));
  assert.equal(manifest.completeness, "COMPLETE");
  assert.equal(manifest.projection.findingCount, 1);
  assert.equal(JSON.parse(entries.get("audit-export/findings.json"))[0].id, "density-one");
  assert.equal(JSON.parse(entries.get("audit-export/producers.json"))[0].id, "ui-density");
});

test("export preserves failure and strict exit codes when the child incorrectly succeeds", (t) => {
  const directory = fixture(t);
  const report = write(directory, "artifacts/quality/profile-code--run--report.json", "{}");
  for (const [executionStatus, policyStatus, completeness, strict, expected] of [
    ["FAIL", "NOT_MEASURED", "PARTIAL", false, 1],
    ["PASS", "FAIL", "COMPLETE", false, 1],
    ["PASS", "NOT_MEASURED", "PARTIAL", true, 1],
    ["PASS", "NOT_MEASURED", "PARTIAL", false, 0],
    ["PASS", "PASS", "COMPLETE", true, 0],
  ]) {
    fs.writeFileSync(report, JSON.stringify({ findings: [], producers: [], executionStatus, policyStatus, completeness }));
    const archive = publish(directory, { identity: "quality-code", args: ["code", ...(strict ? ["--strict"] : [])], files: [report] });
    const manifest = verifyAuditArchive(fs.readFileSync(archive.path));
    assert.equal(manifest.exitCode, expected);
    assert.equal(manifest.policyStatus, policyStatus);
    assert.equal(manifest.executionStatus, executionStatus);
    assert.equal(manifest.limits.includes("CHILD_EXIT_CODE_INCONSISTENT"), expected === 1);
  }
});

test("the explicitly registered report wins and an invalid final report cannot fall back to a producer", (t) => {
  const directory = fixture(t);
  const secondary = writeSecondaryQualityReport(directory);
  const final = write(directory, "artifacts/quality/profile-code--run--report.json", "{invalid");
  const archive = publish(directory, { identity: "quality-code", args: ["code"], files: [secondary, final],
    qualityReport: final, metadata: { executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE" } });
  const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
  const manifest = verifyAuditArchive(fs.readFileSync(archive.path));
  assert.equal(manifest.sourceCompleteness, "COMPLETE");
  assert.equal(manifest.completeness, "PARTIAL");
  assert.equal(manifest.exportStatus, "PARTIAL");
  assert.ok(manifest.limits.includes("QUALITY_REPORT_INVALID"));
  assert.equal(JSON.parse(entries.get("audit-export/summary.json")).completeness, "PARTIAL");
  assert.deepEqual(JSON.parse(entries.get("audit-export/findings.json")), []);
});

test("verification rejects inconsistent projections even when file hashes match", (t) => {
  const directory = fixture(t);
  const report = write(directory, "artifacts/quality/profile-code--run--report.json", JSON.stringify({
    findings: [{ id: "one", cause: "RULE", file: "a.ts", sources: ["complexity"] }],
    producers: [{ id: "complexity", measurementStatus: "MEASURED" }],
    executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE",
  }));
  const archive = publish(directory, { identity: "quality-code", args: ["code"], files: [report] });
  for (const [name, replacement] of [
    ["audit-export/findings.csv", 'id,file\nother,a.ts\n'],
    ["audit-export/producers.json", "[]"],
    ["audit-export/summary.json", JSON.stringify({ findingCount: 0, findingsAvailable: true, producers: [] })],
  ]) {
    const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
    const manifest = JSON.parse(entries.get("manifest.json"));
    const data = Buffer.from(replacement);
    entries.set(name, data);
    Object.assign(manifest.files.find((file) => file.path === name), { bytes: data.length, sha256: hash(data) });
    entries.set("manifest.json", Buffer.from(JSON.stringify(manifest)));
    const altered = createQualityIndexZip([...entries].map(([entryName, bytes]) => ({ name: entryName, data: bytes })));
    assert.throws(() => verifyAuditArchive(altered), /COUNT_MISMATCH/);
  }
});

test("the command runner preserves the registered final report through a real child", async (t) => {
  const directory = fixture(t);
  const canonicalRoot = fixture(t);
  const inputsModule = new URL("./audit-export-inputs.mjs", import.meta.url).href;
  const engine = write(directory, "engine.mjs", `
import fs from "node:fs";
import path from "node:path";
if (process.argv.includes("--full-raw")) process.exit(9);
import { registerQualityAuditExport } from ${JSON.stringify(inputsModule)};
const root = path.join(process.cwd(), "artifacts", "quality");
fs.mkdirSync(root, { recursive: true });
const save = (name, value) => {
  const file = path.join(root, name);
  fs.writeFileSync(file, JSON.stringify(value));
  return file;
};
const all = save("all--run--report.json", { qualityOrchestration: {
  findings: [{ id: "final", cause: "RULE" }], producers: [], executionStatus: "PASS", policyStatus: "FAIL", completeness: "COMPLETE"
} });
const secondary = save("complexity--run--report.json", { findings: [{ id: "secondary" }], producers: [] });
registerQualityAuditExport({ allPaths: { report: all }, results: [{ paths: { report: secondary } }],
  orchestration: { contract: { executionStatus: "PASS", policyStatus: "FAIL", completeness: "COMPLETE" } } });
`);
  const result = await runAuditCommand({ repositoryRoot: directory, name: "audit:quality",
    engine: [engine], args: ["all", "--full-raw"], env: { ...process.env, CMM_AUDIT_EXPORT: "1", CMM_CANONICAL_REPO_ROOT: canonicalRoot } });
  assert.equal(result.exitCode, 1);
  assert.equal(result.archive.path, path.join(canonicalRoot, "artifacts/audit-exports/latest/quality-all.zip"));
  const entries = readQualityIndexZipEntries(fs.readFileSync(result.archive.path));
  assert.deepEqual(JSON.parse(entries.get("audit-export/findings.json")).map((finding) => finding.id), ["final"]);
  assert.equal(verifyAuditArchive(fs.readFileSync(result.archive.path)).policyStatus, "FAIL");
  assert.equal(verifyAuditArchive(fs.readFileSync(result.archive.path)).exportMode, "FULL_RAW");
});
