import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLocalDbUrl, psqlCommand, resolveLocalDbUrl } from "./run-supabase-sql-proof.mjs";

test("SQL proof process resolves only a local database URL from Supabase status", () => {
  assert.equal(parseLocalDbUrl('Supabase status\n{"DB_URL":"postgresql://127.0.0.1:54322/postgres"}'), "postgresql://127.0.0.1:54322/postgres");
  assert.throws(() => parseLocalDbUrl("no status payload"), /did not return JSON/);
  assert.throws(() => parseLocalDbUrl('{"DB_URL":""}'), /did not include DB_URL/);
  assert.throws(() => parseLocalDbUrl('{"DB_URL":"postgresql://remote.example/postgres"}'), /Refusing non-local DB_URL/);
  assert.equal(psqlCommand(), process.platform === "win32" ? "psql" : "/usr/bin/psql");
  assert.equal(typeof resolveLocalDbUrl, "function");
});
