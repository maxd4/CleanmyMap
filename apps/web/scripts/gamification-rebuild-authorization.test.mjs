import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { readBackupRun, readRebuildCandidateSha, verifyGlobalRebuildAuthorization } from "./gamification-rebuild-authorization.mjs";

const now = Date.parse("2026-12-19T12:00:00Z");
const sha = "a".repeat(40);
const steps = ["Verify backup manifest integrity before restore and encryption",
  "Restore-check schema and data on isolated ephemeral PostgreSQL",
  "Publish encrypted backup to private Cloudflare R2 and verify retrieval", "Publish encrypted artifact only"]
  .map((name) => ({ name, conclusion: "success" }));

function fixture(overrides = {}, proofOverrides = {}) {
  const report = { reconstruction: "V3", scope: "all", anonymized: true, candidateSha: sha,
    generatedAt: new Date(now - 1000).toISOString(), aggregate: { errorCount: 0, accountsAttempted: 2, accountsInspected: 2,
      v3Expected: { xp: 1.25, badges: 2, grades: 1, protectedRows: 3 } }, accounts: [], ...overrides };
  const bytes = Buffer.from(JSON.stringify(report));
  const args = { confirmGlobalRebuild: true, approval: "fixture-approval", backupRun: "123",
    reportSha256: createHash("sha256").update(bytes).digest("hex") };
  const dependencies = { readReport: async () => bytes, candidateSha: () => sha, now: () => now,
    backup: async () => ({ run: { databaseId: 123, status: "completed", conclusion: "success", createdAt: new Date(now - 1000).toISOString() },
      steps, restoreVerified: true, ...proofOverrides }) };
  return { args, dependencies };
}

test("accepts an approved, fresh, anonymized report and verified backup", async () => {
  const { args, dependencies } = fixture();
  await verifyGlobalRebuildAuthorization(args, "report.json", dependencies);
});

test("rejects missing authorization, tampering, stale reports and unverified restoration", async () => {
  const good = fixture();
  await assert.rejects(verifyGlobalRebuildAuthorization({ ...good.args, approval: "" }, "report.json", good.dependencies), /AUTHORIZATION_REQUIRED/);
  await assert.rejects(verifyGlobalRebuildAuthorization({ ...good.args, reportSha256: "b".repeat(64) }, "report.json", good.dependencies), /HASH_MISMATCH/);
  for (const overrides of [{ candidateSha: "b".repeat(40) }, { anonymized: false }, { accounts: ["private"] },
    { generatedAt: "2026-12-17T12:00:00Z" }, { aggregate: { errorCount: 1, accountsAttempted: 2 } },
    { aggregate: { errorCount: 0, accountsAttempted: 2, accountsInspected: 2 } }]) {
    const invalid = fixture(overrides);
    await assert.rejects(verifyGlobalRebuildAuthorization(invalid.args, "report.json", invalid.dependencies), /REPORT_INVALID/);
  }
  for (const overrides of [{ restoreVerified: false }, { steps: [] }]) {
    const invalid = fixture({}, overrides);
    await assert.rejects(verifyGlobalRebuildAuthorization(invalid.args, "report.json", invalid.dependencies), /BACKUP_UNVERIFIED/);
  }
});

test("checks the protected workflow, job and actual restore marker", () => {
  const command = (path, conclusion, log) => (args) => {
    if (args[0] === "api") return JSON.stringify({ path, head_branch: "main" });
    if (args.includes("--json")) return JSON.stringify({ jobs: [{
      name: "Export, encrypt, verify, and retain Supabase backup", databaseId: 456, conclusion, steps,
    }] });
    return log;
  };
  const path = ".github/workflows/supabase-backup.yml";
  assert.throws(() => readBackupRun("123", command("other", "success", "")), /WORKFLOW_INVALID/);
  assert.throws(() => readBackupRun("123", command(path, "failure", "")), /JOB_UNVERIFIED/);
  assert.equal(readBackupRun("123", command(path, "success", "restore skipped")).restoreVerified, false);
  assert.equal(readBackupRun("123", command(path, "success", "job\tstep\tRESTORE_VERIFIED: checks=executed diagnostics=private\n")).restoreVerified, true);
});

test("binds the approval to a real Git commit", () => {
  assert.match(readRebuildCandidateSha(), /^[a-f0-9]{40}$/);
});
