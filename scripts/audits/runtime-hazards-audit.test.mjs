import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { analyzeRuntimeHazards, buildRuntimeHazardsReport } from "./runtime-hazards-audit.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const scriptPath = path.join(repositoryRoot, "scripts", "audits", "runtime-hazards-audit.mjs");
const temporaryRoots = [];

function temporaryRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-runtime-hazards-"));
  temporaryRoots.push(root);
  return root;
}

test.afterEach(() => {
  while (temporaryRoots.length) fs.rmSync(temporaryRoots.pop(), { recursive: true, force: true });
});

test("EMPTY_CATCH detects silent catches and ignores a rethrow or logger", () => {
  const source = [
    "try { run(); } catch { }",
    "try { run(); } catch (error) { return fallback; }",
    "try { run(); } catch (error) { throw error; }",
    "try { run(); } catch (error) { console.error(error); }",
  ].join("\n");
  const report = analyzeRuntimeHazards(new Map([["apps/web/src/example.ts", source]]));
  const findings = report.findings.filter(({ rule }) => rule === "EMPTY_CATCH");

  assert.equal(findings.length, 2);
  assert.deepEqual(findings.map(({ severity }) => severity), ["high", "medium"]);
});

test("SUPABASE_COUNT_COALESCE_ZERO catches count zero fallback only", () => {
  const source = [
    "const unsafe = query.count ?? 0;",
    "const unknown = query.count ?? null;",
    "const other = result.total ?? 0;",
  ].join("\n");
  const report = analyzeRuntimeHazards(new Map([["apps/web/src/count.ts", source]]));

  assert.deepEqual(report.findings.map(({ rule }) => rule), ["SUPABASE_COUNT_COALESCE_ZERO"]);
});

test("FETCH_WITHOUT_SIGNAL catches missing AbortSignal options only", () => {
  const report = analyzeRuntimeHazards(new Map(Object.entries({ "apps/web/src/fetch.ts": `
    fetch(url);
    globalThis.fetch(url, { method: "GET" });
    fetch(url, { signal: AbortSignal.timeout(1000) });
    window.fetch(url, { signal });
  ` })));

  assert.equal(report.findings.filter(({ rule }) => rule === "FETCH_WITHOUT_SIGNAL").length, 2);
});

test("SUPABASE_SELECT_UNBOUNDED ignores bounded and head-only selects", () => {
  const sources = new Map();
  sources.set("apps/web/src/supabase.ts", `
    supabase.from("items").select("id");
    supabase.from("items").select("id").limit(20);
    supabase.from("items").select("id").range(0, 20);
    supabase.from("items").select("id").single();
    supabase.from("items").select("id").maybeSingle();
    supabase.from("items").select("id", { head: true, count: "exact" });
  `);
  const report = analyzeRuntimeHazards(sources);
  const findings = report.findings.filter(({ rule }) => rule === "SUPABASE_SELECT_UNBOUNDED");

  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, "medium");
});

test("DYNAMIC_PROMISE_ALL detects dynamic map and ignores explicit batching", () => {
  const source = [
    "await Promise.all(items.map((item) => save(item)));",
    "await Promise.all(chunks.map((chunk) => save(chunk)));",
    "await Promise.all(batches.map((batch) => save(batch)));",
    "await Promise.all([save(first), save(second)]);",
  ].join("\n");
  const report = analyzeRuntimeHazards(new Map([["apps/mobile/src/tasks.ts", source]]));

  assert.deepEqual(report.findings.map(({ rule }) => rule), ["DYNAMIC_PROMISE_ALL"]);
});

test("rule filters retain only the requested group and output is deterministic", () => {
  const sources = new Map([
    ["apps/web/src/b.ts", "fetch(url); const count = query.count ?? 0;"],
    ["apps/web/src/a.ts", "try { run(); } catch { }"],
  ]);
  const first = analyzeRuntimeHazards(sources);
  const second = analyzeRuntimeHazards(new Map([...sources.entries()].reverse()));
  const silent = analyzeRuntimeHazards(sources, { rule: "silent-failures" });

  assert.deepEqual(first, second);
  assert.ok(silent.findings.every(({ rule }) => ["EMPTY_CATCH", "SUPABASE_COUNT_COALESCE_ZERO"].includes(rule)));
  assert.equal(silent.findings.length, 2);
});

test("CLI writes JSON into a missing parent directory and prints only a summary on stderr", () => {
  const root = temporaryRoot();
  const jsonPath = path.join(root, "nested", "report.json");
  const secondJsonPath = path.join(root, "other", "report.json");
  const args = [scriptPath, "--scope=apps/web/src/app/api/admin/triage-digest", "--rule=unbounded-io"];
  const result = spawnSync(process.execPath, [...args, `--json=${jsonPath}`], {
    cwd: repositoryRoot, encoding: "utf8", timeout: 30000, windowsHide: true,
  });
  const repeated = spawnSync(process.execPath, [...args, `--json=${secondJsonPath}`], {
    cwd: repositoryRoot, encoding: "utf8", timeout: 30000, windowsHide: true,
  });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.equal(result.stdout, "");
  assert.equal(repeated.stdout, "");
  assert.equal(result.stderr, repeated.stderr);
  assert.match(result.stderr, /^Runtime hazards: \d+ finding\(s\); high=\d+; medium=\d+;/);
  const report = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  assert.deepEqual(report, JSON.parse(fs.readFileSync(secondJsonPath, "utf8")));
  assert.ok(report.findings.every(({ rule }) => ["FETCH_WITHOUT_SIGNAL", "SUPABASE_SELECT_UNBOUNDED", "DYNAMIC_PROMISE_ALL"].includes(rule)));
  assert.ok(report.findings.every(({ file }) => file.startsWith("apps/web/src/app/api/admin/triage-digest/")));
});

test("scope collection excludes tests and generated sources", () => {
  const root = temporaryRoot();
  const sourceRoot = path.join(root, "apps", "web", "src");
  fs.mkdirSync(path.join(sourceRoot, "generated"), { recursive: true });
  fs.mkdirSync(path.join(sourceRoot, "__tests__"), { recursive: true });
  fs.writeFileSync(path.join(sourceRoot, "runtime.ts"), "fetch(url);", "utf8");
  fs.writeFileSync(path.join(sourceRoot, "runtime.test.ts"), "fetch(url);", "utf8");
  fs.writeFileSync(path.join(sourceRoot, "generated", "output.ts"), "fetch(url);", "utf8");
  fs.writeFileSync(path.join(sourceRoot, "__tests__", "helper.ts"), "fetch(url);", "utf8");
  const report = buildRuntimeHazardsReport({ root, scope: "apps/web/src" });

  assert.deepEqual(report.findings.map(({ file }) => file), ["apps/web/src/runtime.ts"]);
});
