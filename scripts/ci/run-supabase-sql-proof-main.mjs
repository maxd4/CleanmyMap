import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runSupabaseSqlProof, candidateSha, writeReport, baseRecord, migrationEvidence, assertEphemeralSupabaseTestEnvironment } from "./run-supabase-sql-proof-runner.mjs";
import { inventorySqlProofs } from "./run-supabase-sql-proof-analysis.mjs";
import { prioritizePaths, runCommand, commandName, supabaseNetworkArgs } from "./run-supabase-sql-proof-process.mjs";
import { repositoryRoot, evidencePath } from "./run-supabase-sql-proof-config.mjs";
import { createEvidenceReport, finalizeWorkflowEvidence, initializeWorkflowEvidence, runCanonicalReset, verifyCanonicalSchemaSeed } from "./supabase-sql-proof-lifecycle.mjs";
import { formatSqlProofFailureSummary } from "./run-supabase-sql-proof-summary.mjs";
export { formatSqlProofFailureSummary } from "./run-supabase-sql-proof-summary.mjs";

export async function main(
  run = runSupabaseSqlProof,
  { readReport = () => JSON.parse(readFileSync(evidencePath, "utf8")) } = {},
) {
  try {
    const createReport = (candidate) => createEvidenceReport(candidate, { inventorySqlProofs, prioritizePaths, baseRecord, migrationEvidence });
    if (process.argv.includes("--initialize-workflow-evidence")) return initializeWorkflowEvidence({ candidateSha, createEvidenceReport: createReport, writeReport });
    if (process.argv.includes("--reset-canonical-db")) return await runCanonicalReset({ assertEphemeralSupabaseTestEnvironment, candidateSha, evidencePath, runCommand, commandName, writeReport });
    if (process.argv.includes("--verify-canonical-schema-seed")) {
      return await verifyCanonicalSchemaSeed({
        assertEphemeralSupabaseTestEnvironment,
        candidateSha,
        evidencePath,
        runCommand,
        commandName,
        writeReport,
        networkArgs: supabaseNetworkArgs,
      });
    }
    if (process.argv.includes("--finalize-workflow-evidence")) return finalizeWorkflowEvidence({ candidateSha, evidencePath, readFileSync, writeReport, createEvidenceReport: createReport, repositoryRoot });
    const report = await run();
    console.log(`SUPABASE_SQL_EVIDENCE: ${report.outcome} candidate=${report.candidateSha} records=${report.records.length}`);
    return 0;
  } catch (error) {
    console.error(`SUPABASE_SQL_EVIDENCE: FAIL ${error instanceof Error ? error.name : "non-error rejection"}`);
    try {
      const summary = formatSqlProofFailureSummary(readReport());
      if (summary) console.error(summary);
    } catch {
      // Missing or unreadable report must not mask the primary failure exit code.
    }
    return 1;
  }
}

export function reportMainRejection(error) {
  console.error(`SUPABASE_SQL_EVIDENCE: FAIL main rejected (${error instanceof Error ? error.name : "non-error rejection"})`);
  return 1;
}
