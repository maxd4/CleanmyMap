import assert from "node:assert/strict";
import test from "node:test";
import {
  addConcurrencyBarrier,
  assertExpectedOverlapOutcomes,
  concurrencyCoordinatorSql,
  extractSqlState,
  redactSqlDiagnostic,
} from "./personal-ai-write-concurrency.mjs";

const serviceSql = "begin; set local role service_role; select 1; commit;";

test("generated multi-session SQL preserves PostgreSQL dollar delimiters", () => {
  const worker = addConcurrencyBarrier(serviceSql, 918273646701);
  const coordinator = concurrencyCoordinatorSql(918273646701);
  assert.match(worker, /do \$\$ begin perform pg_advisory_lock_shared\(918273646701\); END; \$\$;/);
  assert.match(worker, /do \$\$ begin perform pg_advisory_unlock_shared\(918273646701\); END; \$\$;/);
  assert.match(coordinator, /^do \$\$/);
  assert.match(coordinator, /END; \$\$;$/);
  assert.match(coordinator, /for v_attempt in 1\.\.1500 loop/);
  assert.match(coordinator, /if v_attempt = 1500 then raise exception 'Personal AI concurrency barrier timed out'; END IF;/);
  assert.doesNotMatch(`${worker}\n${coordinator}`, /do \$(?!\$)/);
});

test("overlap proof accepts either acquisition order and requires one 23P01 rejection", () => {
  const winner = { status: "fulfilled", value: { stdout: "committed" } };
  const conflict = { status: "rejected", reason: new Error("SQLSTATE 23P01") };
  assertExpectedOverlapOutcomes([winner, conflict]);
  assertExpectedOverlapOutcomes([conflict, winner]);
  assert.throws(() => assertExpectedOverlapOutcomes([winner, { ...conflict, reason: new Error("SQLSTATE 40001") }]), /23P01/);
  assert.throws(() => assertExpectedOverlapOutcomes([winner, winner]), /exactly one overlapping declaration must be rejected/);
});

test("SQL diagnostics retain phase signal while redacting SQL values and context", () => {
  const error = {
    message: "ERROR:  23P01: conflicting key value includes 'private-model'\nCONTEXT: SQL statement with owner 123456789012",
    stderr: "ERROR:  23P01: conflicting key value includes 'private-model'\nPOSITION: 41\nCONTEXT: SQL statement with owner 123456789012",
  };
  assert.equal(extractSqlState(error), "23P01");
  assert.equal(extractSqlState(new Error("BEGIN; set local role service_role;")), null);
  const diagnostic = redactSqlDiagnostic(error);
  assert.match(diagnostic, /^SQLSTATE 23P01:/);
  assert.match(diagnostic, /position 41/);
  assert.doesNotMatch(diagnostic, /private-model|123456789012|CONTEXT/);
});
