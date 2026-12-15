import assert from "node:assert/strict";
import test from "node:test";
import { backupDecision, convergenceDecision } from "./supabase-convergence-automation.mjs";

const projectRef = "trktzkgujgpgsgkoyndn";
const now = Date.parse("2026-12-15T12:00:00Z");
const backup = { status: "completed", conclusion: "success", createdAt: "2026-12-15T11:00:00Z" };
const steps = [
  "Verify backup manifest integrity before restore and encryption",
  "Restore-check schema and data on isolated ephemeral PostgreSQL",
  "Publish encrypted backup to private Cloudflare R2 and verify retrieval",
  "Publish encrypted artifact only",
].map((name) => ({ name, conclusion: "success" }));

test("sensitive application requires a recent verified and restored encrypted backup", () => {
  assert.equal(backupDecision(backup, steps, now), "VERIFIED");
  assert.equal(backupDecision(backup, steps.slice(1), now), "BLOCKED");
  assert.equal(backupDecision({ ...backup, conclusion: "failure" }, steps, now), "BLOCKED");
  assert.equal(backupDecision({ ...backup, status: "in_progress" }, [], now), "WAITING");
  assert.equal(backupDecision({ ...backup, createdAt: "2026-12-14T12:00:00Z" }, steps, now), "REQUIRED");
  assert.equal(backupDecision(null, [], now), "REQUIRED");
  assert.equal(backupDecision({ ...backup, createdAt: "invalid" }, steps, now), "REQUIRED");
});

test("only the verified target and a conforming preflight can advance", () => {
  const base = { projectRef, pendingCount: 2, causes: [] };
  assert.equal(convergenceDecision({ ...base, status: "READY_TO_APPLY" }), "READY");
  assert.equal(convergenceDecision({ ...base, projectRef: "other", status: "READY_TO_APPLY" }), "TARGET_BLOCKED");
  assert.equal(convergenceDecision({ ...base, status: "ALIGNED", pendingCount: 0 }), "ALIGNED");
  assert.equal(convergenceDecision({ ...base, status: "ALIGNED" }), "BLOCKED");
  assert.equal(convergenceDecision({ ...base, status: "DIVERGED" }), "BLOCKED");
  assert.equal(convergenceDecision({ ...base, status: "BLOCKED", causes: [{ code: "SENSITIVE_PROOF_INVALID" }] }), "PROOF_REQUIRED");
  assert.equal(convergenceDecision({ ...base, status: "BLOCKED", causes: [{ code: "SENSITIVE_PROOF_INVALID" }, { code: "MIGRATION_HISTORY_DIVERGED" }] }), "BLOCKED");
});
