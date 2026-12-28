#!/usr/bin/env node

import process from "node:process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { main, reportMainRejection } from "./run-supabase-sql-proof-main.mjs";
export { SQL_PROOF_OBJECTS } from "./run-supabase-sql-proof-config.mjs";
export {
  inventorySqlProofs,
  extractPlan,
  sanitizePublicEvidenceText,
  mergeSqlProofDiagnosticFailure,
  proofComparisonValues,
  sanitizeProofFailureExcerpt,
  parsePgTapOutput,
  validateSqlContractMarkerPlacement,
} from "./run-supabase-sql-proof-analysis.mjs";
export {
  runCommand,
  psqlCommand,
  resolveLocalDbUrl,
  parseLocalDbUrl,
  captureProcessText,
  classifyProofFailure,
  supabaseNetworkArgs,
  pgtapCliPath,
  pgtapDiagnosticArgs,
  pgtapDiagnosticArgsForSchema,
  pgtapRuntimeSchemaQueryArgs,
  pgtapInstallArgs,
  parsePgtapRuntimeSchema,
  prioritizePaths,
} from "./run-supabase-sql-proof-process.mjs";
export { assertEphemeralSupabaseTestEnvironment, attestProofResult, buildSqlInvestigationFailures, runSupabaseSqlProof } from "./run-supabase-sql-proof-runner.mjs";
export { reportMainRejection, main } from "./run-supabase-sql-proof-main.mjs";
export { formatSqlProofFailureSummary } from "./run-supabase-sql-proof-summary.mjs";

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().then((exitCode) => { process.exitCode = exitCode; }).catch((error) => { process.exitCode = reportMainRejection(error); });
}
