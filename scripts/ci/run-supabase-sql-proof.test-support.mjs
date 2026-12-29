import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import {
  extractPlan,
  inventorySqlProofs,
  attestProofResult,
  buildSqlInvestigationFailures,
  formatSqlProofFailureSummary,
  main,
  parsePgTapOutput,
  reportMainRejection,
  mergeSqlProofDiagnosticFailure,
  runSupabaseSqlProof,
  runCommand,
  assertEphemeralSupabaseTestEnvironment,
  captureProcessText,
  classifyProofFailure,
  sanitizeProofFailureExcerpt,
  sanitizePublicEvidenceText,
  supabaseNetworkArgs,
  pgtapCliPath,
  pgtapDiagnosticArgs,
  pgtapDiagnosticArgsForSchema,
  pgtapRuntimeSchemaQueryArgs,
  pgtapInstallArgs,
  parsePgtapRuntimeSchema,
  prioritizePaths,
  validateSqlContractMarkerPlacement,
} from "./run-supabase-sql-proof.mjs";
import { classifyDbResetFailure } from "./supabase-sql-proof-lifecycle.mjs";
import { parseTerritorialRevisionNotice } from "../../e2e/territorial-legend-revision-concurrency.mjs";

const PG_TAP_ASSERTION = /^\s*select\s+(?:ok|is|isnt|results_eq|throws_ok|lives_ok|has_table|has_index|has_column|col_not_null|has_function_privilege|has_table_privilege)\s*\(/gim;

function assertPgTapPlanMatchesAssertions(sql, label) {
  const plans = [...sql.matchAll(/^\s*select\s+plan\s*\(([^)]*)\)\s*;\s*$/gim)];
  assert.equal(plans.length, 1, `${label}: expected exactly one valid plan(n) declaration`);

  const rawPlan = plans[0][1].trim();
  assert.match(rawPlan, /^[1-9]\d*$/, `${label}: plan(n) must be a positive integer`);
  const plan = Number(rawPlan);
  assert.ok(Number.isSafeInteger(plan), `${label}: plan(n) must be a safe integer`);

  const assertions = sql.match(PG_TAP_ASSERTION) ?? [];
  assert.equal(plan, assertions.length, `${label}: plan(n) must equal the declared SQL assertion count`);
}

export {
  assert,
  assertEphemeralSupabaseTestEnvironment,
  assertPgTapPlanMatchesAssertions,
  attestProofResult,
  buildSqlInvestigationFailures,
  captureProcessText,
  classifyDbResetFailure,
  classifyProofFailure,
  extractPlan,
  formatSqlProofFailureSummary,
  inventorySqlProofs,
  main,
  mergeSqlProofDiagnosticFailure,
  parsePgTapOutput,
  parsePgtapRuntimeSchema,
  parseTerritorialRevisionNotice,
  pgtapCliPath,
  pgtapDiagnosticArgs,
  pgtapDiagnosticArgsForSchema,
  pgtapInstallArgs,
  pgtapRuntimeSchemaQueryArgs,
  prioritizePaths,
  readFileSync,
  reportMainRejection,
  resolve,
  rmSync,
  runCommand,
  runSupabaseSqlProof,
  sanitizeProofFailureExcerpt,
  sanitizePublicEvidenceText,
  supabaseNetworkArgs,
  validateSqlContractMarkerPlacement,
};
