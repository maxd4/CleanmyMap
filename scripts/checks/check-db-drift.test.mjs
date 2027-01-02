import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { createTemporaryTestDirectory } from "../test-fixtures.mjs";
import { buildDbDriftReport, runDbDriftCheck } from "./check-db-drift.mjs";

function makeFixture(t, { rootSupabase = false } = {}) {
  const root = createTemporaryTestDirectory(t, "db-drift-");
  fs.mkdirSync(path.join(root, "apps/web/supabase/migrations"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps/web/supabase/tests"), { recursive: true });
  fs.mkdirSync(path.join(root, "e2e"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps/web/supabase/migrations/20270101000001_db_drift_fixture.sql"), "CREATE TABLE public.db_drift_fixture (id integer);\n", "utf8");
  fs.writeFileSync(path.join(root, "apps/web/supabase/tests/db-drift-fixture.pgtap.sql"), "SELECT * FROM public.db_drift_fixture;\n", "utf8");
  if (rootSupabase) {
    fs.mkdirSync(path.join(root, "supabase/.temp"), { recursive: true });
    fs.writeFileSync(path.join(root, "supabase/.temp/project-ref"), "local fixture data\n", "utf8");
  }
  return root;
}

test("builds a local-only drift report and flags an unrelated root supabase directory", (t) => {
  const root = makeFixture(t, { rootSupabase: true });
  const report = buildDbDriftReport({ root });

  assert.equal(report.status, "pass");
  assert.equal(report.remote.status, "UNKNOWN");
  assert.equal(report.remote.pending, null);
  assert.equal(report.local.migrationCount, 1);
  assert.equal(report.local.migrations[0].riskClass, "ORDINARY");
  assert.equal(report.local.migrations[0].pgtapStatus, "NOT_MAPPED");
  assert.deepEqual(report.local.migrations[0].pgtapProofs, []);
  assert.equal(report.foreignRootSupabase, true);
});

test("reuses the canonical pgTAP object mapping when migration objects are known", (t) => {
  const root = makeFixture(t);
  const migration = path.join(root, "apps/web/supabase/migrations/20270101000001_db_drift_fixture.sql");
  fs.writeFileSync(migration, "CREATE TABLE public.actions (id integer);\n", "utf8");
  const proof = "apps/web/supabase/tests/action-collection-structures.pgtap.sql";
  fs.mkdirSync(path.dirname(path.join(root, proof)), { recursive: true });
  fs.writeFileSync(path.join(root, proof), "SELECT * FROM public.actions;\n", "utf8");

  const report = buildDbDriftReport({ root });
  assert.equal(report.local.migrations[0].pgtapStatus, "MAPPED");
  assert.deepEqual(report.local.migrations[0].pgtapProofs, [proof]);
});

test("uses a supplied preflight result for pending migrations and risk classes", (t) => {
  const root = makeFixture(t);
  const report = buildDbDriftReport({
    root,
    preflightSummary: {
      status: "READY_TO_APPLY",
      pending: ["20270101000001"],
      pendingCount: 1,
    },
  });

  assert.deepEqual(report.remote, {
    status: "READY_TO_APPLY",
    pending: ["20270101000001"],
    pendingCount: 1,
  });
});

test("does not invoke preflight or network without explicit --dry-run", (t) => {
  const root = makeFixture(t);
  let preflightCalled = false;
  const originalLog = console.log;
  console.log = () => undefined;
  t.after(() => { console.log = originalLog; });

  const exitCode = runDbDriftCheck([], {
    root,
    runPreflight: () => { preflightCalled = true; throw new Error("must not run"); },
  });

  assert.equal(exitCode, 0);
  assert.equal(preflightCalled, false);
});
