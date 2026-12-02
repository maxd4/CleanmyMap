import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { resolve } from "node:path";
import { validateSqlText } from "./validate-sql-syntax.mjs";

const root = resolve(import.meta.dirname, "../..");

test("accepts representative PostgreSQL and PL/pgSQL source", async () => {
  const sql = await readFile(resolve(root, "apps/web/supabase/migrations/20261003000004_action_geometry_contributions.sql"), "utf8");
  const result = await validateSqlText(sql, "representative.sql");
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test("detects the seven missing parentheses from the historical projection contract", async () => {
  const path = resolve(root, "apps/web/supabase/tests/public-action-map-reconstruction-projection.pgtap.sql");
  const original = await readFile(path, "utf8");
  const broken = original.replaceAll("::jsonb))", "::jsonb)");
  const result = await validateSqlText(broken, "public-action-map-reconstruction-projection.pgtap.sql");
  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 7);
  assert.match(result.errors[0].message, /syntax error/i);
});

test("rejects a data-modifying CTE nested in a pgTAP assertion", async () => {
  const sql = "select is((with changed as (update public.actions set title = 'x' returning *) select count(*) from changed), 1, 'changed');";
  const result = await validateSqlText(sql, "notifications-decision-boundary.pgtap.sql");
  assert.equal(result.ok, false);
  assert.match(result.errors[0].message, /data-modifying CTE/i);
});

test("accepts a top-level data-modifying CTE", async () => {
  const result = await validateSqlText("with changed as (update public.actions set title = 'x' returning *) select count(*) from changed;", "valid.sql");
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test("does not inspect an unrelated non-SQL path", async () => {
  const result = await validateSqlText("select 1;", "unrelated.ts");
  assert.equal(result.ok, true);
});

test("checks pgTAP plans from parsed top-level assertion calls, ignoring comments and SQL strings", async () => {
  const sql = [
    "-- select ok(false, 'comment is not an assertion');",
    "begin;",
    "select plan(2);",
    "select ok(true, 'first assertion');",
    "select results_eq('select 1', 'select 1', 'second assertion');",
    "select finish();",
    "rollback;",
  ].join("\n");
  const result = await validateSqlText(sql, "apps/web/supabase/tests/plan-contract.pgtap.sql");
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test("counts table_privs_are as a pgTAP assertion", async () => {
  const result = await validateSqlText([
    "select plan(2);",
    "select table_privs_are('public', 'items', 'anon', array[]::text[], 'no public access');",
    "select ok(true, 'second assertion');",
  ].join("\n"), "apps/web/supabase/tests/table-privileges-plan.pgtap.sql");
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test("rejects pgTAP plan mismatches before PostgreSQL execution", async () => {
  const result = await validateSqlText([
    "select plan(3);",
    "select ok(true, 'one');",
    "select is(1, 1, 'two');",
  ].join("\n"), "apps/web/supabase/tests/plan-mismatch.pgtap.sql");
  assert.equal(result.ok, false);
  assert.equal(result.errors[0].line, 1);
  assert.match(result.errors[0].message, /plan\(3\) declares 2 top-level assertions/);
});

test("rejects missing, duplicate, non-literal and non-positive pgTAP plans", async () => {
  const fixtures = [
    ["select ok(true, 'missing plan');", /exactly one plan\(n\); found 0/],
    ["select plan(1); select plan(1); select ok(true, 'duplicate');", /exactly one plan\(n\); found 2/],
    ["select plan(current_setting('app.plan')::integer); select ok(true, 'dynamic');", /positive integer literal/],
    ["select plan(0);", /positive integer literal/],
  ];
  for (const [sql, expected] of fixtures) {
    const result = await validateSqlText(sql, "apps/web/supabase/tests/invalid-plan.pgtap.sql");
    assert.equal(result.ok, false);
    assert.match(result.errors[0].message, expected);
  }
});

test("includes the read-only Supabase schema catalog in targeted SQL syntax validation", async () => {
  const sql = await readFile(resolve(root, "apps/web/supabase/schema-catalog.READ_ONLY.sql"), "utf8");
  const result = await validateSqlText(sql, "apps/web/supabase/schema-catalog.READ_ONLY.sql");
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});
