import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildCatalogQuery,
  buildInspectionContext,
  main,
  normalizeInspectionTargets,
  parseCatalogRows,
  executeCatalogQuery,
  inspectSupabaseContract,
} from "./inspect-supabase-contract.mjs";
import { validateSqlText } from "./validate-sql-syntax.mjs";

const repositoryRoot = path.resolve(import.meta.dirname, "../..");
const catalogTemplate = readFileSync(path.join(repositoryRoot, "apps/web/supabase/schema-catalog.READ_ONLY.sql"), "utf8");

test("normalizes explicit targets and rejects SQL injection or unowned schemas", () => {
  assert.deepEqual(normalizeInspectionTargets([
    { kind: "table", value: "public.actions" },
    { kind: "rpc", value: "public.submit_action" },
    { kind: "table", value: "public.actions" },
  ]), [
    { kind: "table", schema: "public", name: "actions", identity: "public.actions" },
    { kind: "rpc", schema: "public", name: "submit_action", identity: "public.submit_action" },
  ]);
  for (const invalid of [
    { kind: "table", value: "public.actions; drop table public.profiles" },
    { kind: "view", value: "auth.users" },
    { kind: "rpc", value: "storage.objects" },
    { kind: "table", value: "public.*" },
  ]) assert.throws(() => normalizeInspectionTargets([invalid]));
  assert.throws(() => normalizeInspectionTargets([]), /at least one/);
});

test("builds a read-only catalog query limited to requested relation and RPC names", async () => {
  const targets = normalizeInspectionTargets([
    { kind: "table", value: "public.actions" },
    { kind: "view", value: "public.public_actions" },
    { kind: "rpc", value: "private.accept_action" },
  ]);
  const query = buildCatalogQuery(catalogTemplate, targets);
  assert.match(query, /"relation_name":"actions","requested_kind":"table"/);
  assert.match(query, /"relation_name":"public_actions","requested_kind":"view"/);
  assert.match(query, /"function_name":"accept_action"/);
  assert.match(query, /has_table_privilege/);
  assert.match(query, /has_column_privilege/);
  assert.match(query, /has_function_privilege/);
  assert.match(query, /'applied_migration'/);
  assert.doesNotMatch(query, /\b(?:insert|update|delete|merge|alter|drop|create|grant|revoke)\s+(?:into\s+)?(?:public\.|private\.|storage\.)/i);
  const syntax = await validateSqlText(query, "apps/web/supabase/schema-catalog.READ_ONLY.sql");
  assert.equal(syntax.ok, true, JSON.stringify(syntax.errors));
});

test("query-only mode emits the trusted catalog SELECT without contacting Supabase", async () => {
  let output = "";
  const exitCode = await main(["--query-only", "--table", "public.actions"], (chunk) => { output += chunk; });
  assert.equal(exitCode, 0);
  assert.match(output, /jsonb_to_recordset\('\[\{/);
  assert.match(output, /FROM pg_class/);
  assert.doesNotMatch(output, /\b(?:insert|update|delete|merge|alter|drop|create|grant|revoke)\s+(?:into\s+)?(?:public\.|private\.|storage\.)/i);
});

test("sends the read-only query with --file and removes its owned temporary candidate", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "cleanmymap-supabase-inspection-"));
  const cliPath = path.join(root, "supabase.js");
  const sql = "-- Read-only SQL catalog query\nSELECT 1;\n";
  writeFileSync(cliPath, "// fixture CLI\n");
  try {
    let args;
    let fileSql;
    const output = executeCatalogQuery(sql, {
      root,
      cliPath,
      runCommand: (_command, commandArgs) => {
        args = commandArgs;
        const fileIndex = commandArgs.indexOf("--file");
        fileSql = readFileSync(commandArgs[fileIndex + 1], "utf8");
        return { status: 0, stdout: JSON.stringify({ data: { rows: [] } }), stderr: "" };
      },
    });
    assert.equal(fileSql, sql);
    assert.equal(args.includes("--file"), true);
    assert.equal(args.at(-1), args[args.indexOf("--file") + 1]);
    assert.equal(args.includes(sql), false);
    assert.match(output, /rows/);
    assert.equal(existsSync(path.join(root, "artifacts", "validation", "supabase-inspection")), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("parses bounded catalog JSON and rejects missing or malformed row shapes", () => {
  const rows = [{ kind: "relation", identity: "public.actions", metadata: { rls: true } }];
  assert.deepEqual(parseCatalogRows(`Supabase result\n${JSON.stringify({ data: { rows } })}`), rows);
  assert.throws(() => parseCatalogRows("{}"), /expected schema catalog rows/);
  assert.throws(() => parseCatalogRows("not JSON"), /no valid JSON/);
});

test("inspection reads local migration metadata after the remote catalog query", async () => {
  const context = await inspectSupabaseContract({
    targets: [{ kind: "table", value: "public.actions" }],
    readQuery: async () => JSON.stringify({ data: { rows: [{ kind: "relation", identity: "public.actions", metadata: { rls: true } }] } }),
  });
  assert.equal(context.schema.objects[0].identity, "public.actions");
  assert.ok(Array.isArray(context.migrations.localFiles));
  assert.equal(context.migrations.localFiles.every((entry) => /^[0-9a-f]{64}$/u.test(entry.sha256)), true);
});

test("separates observed remote metadata from local unapplied migration plans", () => {
  const targets = normalizeInspectionTargets([{ kind: "table", value: "public.actions" }]);
  const context = buildInspectionContext({
    targets,
    rows: [
      { kind: "relation", identity: "public.actions", metadata: { rls: true } },
      { kind: "applied_migration", identity: "20261101000001", metadata: { state: "OBSERVED_APPLIED" } },
    ],
    localMigrations: [
      { id: "20261101000001", file: "apps/web/supabase/migrations/20261101000001_applied.sql", name: "applied", sha256: "a".repeat(64) },
      { id: "20261102000001", file: "apps/web/supabase/migrations/20261102000001_pending.sql", name: "pending", sha256: "b".repeat(64) },
    ],
    headSha: "c".repeat(40),
    migrationFiles: "WORKTREE_LIVE_DIRTY",
  });
  assert.equal(context.schema.status, "OBSERVED_REMOTE");
  assert.equal(context.schema.objects.length, 1);
  assert.equal(context.migrations.status, "LOCAL_PLAN_COMPARED_WITH_REMOTE_HISTORY");
  assert.deepEqual(context.migrations.appliedRemoteIds, ["20261101000001"]);
  assert.deepEqual(context.migrations.pendingLocal.map(({ id, status }) => [id, status]), [["20261102000001", "PLANNED_NOT_OBSERVED"]]);
  assert.equal(context.persistence, "STDOUT_ONLY_EPHEMERAL_CONTEXT");
  assert.throws(() => buildInspectionContext({
    rows: [], targets, localMigrations: [], headSha: "c".repeat(40), migrationFiles: "WORKTREE_LIVE_CLEAN",
  }), /not found in observed schema/);
});
