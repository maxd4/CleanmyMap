import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { backupDecision } from "../../../scripts/ci/supabase-convergence-automation.mjs";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function readRebuildCandidateSha() {
  return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", timeout: 10_000 }).trim();
}

export function readBackupRun(id, gh = (args) => execFileSync("gh", args, {
  encoding: "utf8", timeout: 60_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
})) {
  const metadata = JSON.parse(gh(["api", `repos/{owner}/{repo}/actions/runs/${id}`]));
  if (metadata.path !== ".github/workflows/supabase-backup.yml" || metadata.head_branch !== "main") {
    throw new Error("BACKUP_WORKFLOW_INVALID");
  }
  const run = JSON.parse(gh(["run", "view", id, "--json", "databaseId,createdAt,status,conclusion,jobs"]));
  const job = run.jobs.find((entry) => entry.name === "Export, encrypt, verify, and retain Supabase backup");
  if (!job || job.conclusion !== "success") throw new Error("BACKUP_JOB_UNVERIFIED");
  const log = gh(["run", "view", id, "--job", String(job.databaseId), "--log"]);
  return { run, steps: job.steps, restoreVerified: log.split(/\r?\n/).some((line) => /RESTORE_VERIFIED: checks=executed diagnostics=private$/.test(line)) };
}

/** Verify the operator-approved report and the existing protected backup proof. */
export async function verifyGlobalRebuildAuthorization(args, reportPath, {
  readReport = readFile, candidateSha = readRebuildCandidateSha, backup = readBackupRun, now = Date.now,
} = {}) {
  if (!args.confirmGlobalRebuild || !args.approval?.trim() || !/^\d+$/.test(args.backupRun ?? "") ||
      !/^[a-f0-9]{64}$/i.test(args.reportSha256 ?? "")) throw new Error("REBUILD_AUTHORIZATION_REQUIRED");
  const bytes = await readReport(reportPath);
  if (createHash("sha256").update(bytes).digest("hex") !== args.reportSha256.toLowerCase()) throw new Error("REBUILD_REPORT_HASH_MISMATCH");
  const report = JSON.parse(bytes.toString());
  const age = now() - Date.parse(report.generatedAt);
  const expected = report.aggregate?.v3Expected;
  const validTotal = (value) => Number.isSafeInteger(value) && value >= 0;
  if (report.reconstruction !== "V3" || report.scope !== "all" || report.anonymized !== true ||
      report.candidateSha !== candidateSha() || !Number.isFinite(age) || age < 0 || age >= MAX_AGE_MS ||
      !report.aggregate || report.aggregate.errorCount !== 0 || !validTotal(report.aggregate.accountsAttempted) ||
      report.aggregate.accountsAttempted < 1 || report.aggregate.accountsInspected !== report.aggregate.accountsAttempted ||
      !expected || !Number.isFinite(expected.xp) || expected.xp < 0 || !validTotal(expected.badges) ||
      !validTotal(expected.grades) || !validTotal(expected.protectedRows) ||
      !Array.isArray(report.accounts) || report.accounts.length !== 0) throw new Error("REBUILD_REPORT_INVALID");
  const proof = await backup(args.backupRun);
  if (String(proof.run.databaseId) !== args.backupRun || backupDecision(proof.run, proof.steps, now()) !== "VERIFIED" || !proof.restoreVerified) {
    throw new Error("REBUILD_BACKUP_UNVERIFIED");
  }
}
