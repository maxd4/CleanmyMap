import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { createTemporaryTestDirectory } from "../test-fixtures.mjs";
import { analyzeRlsCoverage } from "./rls-coverage-audit.mjs";

function makeFixture(t) {
  const root = createTemporaryTestDirectory(t, "rls-coverage-");
  fs.mkdirSync(path.join(root, "e2e"), { recursive: true });
  const write = (relativePath, content) => {
    const absolutePath = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
    fs.writeFileSync(absolutePath, content, "utf8");
  };
  write("apps/web/supabase/migrations/20270101000001_fixture.sql", `
    -- CREATE TABLE public.comment_only (id integer);
    CREATE TABLE public.rls_ready (id integer);
    ALTER TABLE public.rls_ready ENABLE ROW LEVEL SECURITY;
    CREATE POLICY rls_ready_read ON public.rls_ready FOR SELECT USING (true);
    GRANT SELECT ON TABLE public.rls_ready TO anon, authenticated;
    COMMENT ON TABLE public.rls_ready IS 'CREATE TABLE public.string_only (id integer);';
    CREATE TABLE public.rls_missing (id integer);
    CREATE TABLE public.to_be_removed (id integer);
    DROP TABLE public.to_be_removed;
  `);
  write("apps/web/supabase/tests/rls-ready.pgtap.sql", "SELECT * FROM public.rls_ready;\n");
  return { root, write };
}

test("reports RLS, policy, browser grants and a pgTAP reference", (t) => {
  const fixture = makeFixture(t);
  const report = analyzeRlsCoverage(fixture.root);
  const table = report.tables.find((entry) => entry.table === "public.rls_ready");

  assert.ok(table);
  assert.equal(table.rlsEnabled, true);
  assert.deepEqual(table.policies, ["rls_ready_read"]);
  assert.deepEqual(table.browserGrants, [
    { role: "anon", privileges: ["SELECT"] },
    { role: "authenticated", privileges: ["SELECT"] },
  ]);
  assert.deepEqual(table.pgtapFiles, ["apps/web/supabase/tests/rls-ready.pgtap.sql"]);
});

test("reports a table without RLS and ignores names in comments and string literals", (t) => {
  const fixture = makeFixture(t);
  const report = analyzeRlsCoverage(fixture.root);
  const tableNames = report.tables.map((entry) => entry.table);
  const missing = report.tables.find((entry) => entry.table === "public.rls_missing");

  assert.ok(missing);
  assert.equal(missing.rlsEnabled, false);
  assert.deepEqual(missing.policies, []);
  assert.equal(report.summary.withoutRls, 1);
  assert.ok(!tableNames.includes("public.comment_only"));
  assert.ok(!tableNames.includes("public.string_only"));
  assert.ok(!tableNames.includes("public.to_be_removed"));
});

test("excludes a dropped table and summarizes tables without pgTAP", (t) => {
  const fixture = makeFixture(t);
  fixture.write("apps/web/supabase/migrations/20270101000002_drop.sql", "DROP TABLE IF EXISTS public.rls_missing;\n");
  const report = analyzeRlsCoverage(fixture.root);

  assert.ok(!report.tables.some((entry) => entry.table === "public.rls_missing"));
  assert.equal(report.summary.withoutPgtap, 0);
  assert.equal(report.summary.tables, 1);
});
