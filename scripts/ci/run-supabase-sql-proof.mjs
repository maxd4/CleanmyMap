#!/usr/bin/env node

import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatTimingMarkdown, loadTimingBaseline, summarizeTimings } from "./ci-timing-report.mjs";
import { gitExecutable, trustedCommandEnvironment } from "./git-executable.mjs";
import {
  createInvestigationSignatureId,
  recordInvestigationAttempts,
  resolveInvestigationCandidateIdentity,
} from "./validation-investigation-state.mjs";
import {
  WORKFLOW_STAGES,
  createEvidenceReport,
  finalizeWorkflowEvidence,
  initializeWorkflowEvidence,
  readExistingWorkflowStages,
  runCanonicalReset,
  stageRecord,
  verifyCanonicalSchemaSeed,
} from "./supabase-sql-proof-lifecycle.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const evidencePath = resolve(repositoryRoot, "artifacts/ci/supabase-sql-evidence.json");
const logDirectory = resolve(repositoryRoot, "artifacts/ci/supabase-sql");
const pgtapDirectory = "apps/web/supabase/tests";
const applicationContractDirectory = "apps/web/supabase/tests";
const e2eContractDirectory = "e2e";
const MAX_CAPTURED_PROCESS_BYTES = 1024 * 1024;
const DEFAULT_PROCESS_TIMEOUT_MS = 8 * 60 * 1000;
const EVIDENCE_ARTIFACT = "artifacts/ci/supabase-sql-evidence.json";

const CONTRACT_MARKERS = new Map([
  ["apps/web/supabase/tests/action-participant-individual-impact-optimistic-concurrency.sql", "EXECUTED_DB_CONTRACT: optimistic individual-impact revision, partial PATCH, authorization withdrawal and idempotent retry contract passed"],
  ["apps/web/supabase/tests/action-role-attestation-correction.sql", "EXECUTED_DB_CONTRACT: Action role attestation correction contract passed"],
  ["apps/web/supabase/tests/reports-persistent-contract.sql", "EXECUTED_DB_CONTRACT: Reports persistence, RLS, snapshots, quota, PDF artifacts, shares, publications and action_media contract passed"],
  ["apps/web/supabase/tests/spogomi-mixed-division-smoke.sql", "EXECUTED_DB_CONTRACT: SPOGOMI mixed-division closure and replay contract passed"],
  ["apps/web/supabase/tests/spogomi-referee-qualification.sql", "EXECUTED_DB_CONTRACT: SPOGOMI referee quiz evaluation and versioned requalification contract passed"],
  ["apps/web/supabase/tests/spogomi-registration-quiz.sql", "EXECUTED_DB_CONTRACT: SPOGOMI registration quiz proof and admission gate passed"],
  ["apps/web/supabase/tests/spogomi-team-referees.sql", "EXECUTED_DB_CONTRACT: SPOGOMI team referee assignment, 1:1 uniqueness, and readiness contract passed"],
  ["apps/web/supabase/tests/spogomi-team-selection-capacity.pgtap.sql", "EXECUTED_DB_CONTRACT: SPOGOMI collective selection capacity 34/35/36 and withdrawal contract passed"],
  ["apps/web/supabase/tests/spogomi-transactional-contract.sql", "EXECUTED_DB_CONTRACT: SPOGOMI RLS, lock triggers and atomic A-B-A consolidation contract passed"],
  ["e2e/profile-security.sql", "EXECUTED_DB_CONTRACT: SECURITY-01 profile and notification boundary contract passed"],
  ["e2e/security-02-projection-revocation.sql", "EXECUTED_DB_CONTRACT: SECURITY-02 projection revocation contract passed"],
  ["e2e/security-03-bug-report.sql", "EXECUTED_DB_CONTRACT: SECURITY-03 bug-report boundary contract passed"],
  ["e2e/supabase-admission-requests.sql", "EXECUTED_DB_CONTRACT: SPOGOMI admission request contract passed"],
  ["e2e/supabase-advisory-hardening.sql", "EXECUTED_DB_CONTRACT: Supabase advisory hardening contract passed"],
]);

const MULTISESSION_PROOFS = new Map([
  ["e2e/ai-beneficiary-resolution-concurrency.mjs", /AI beneficiary resolution PostgreSQL serialization and revocation passed\./],
  ["e2e/environmental-goal-allocation-concurrency.mjs", /Environmental goal allocation concurrent balance conservation passed\./],
  ["e2e/collection-part-distribution-concurrency.mjs", /Collection distribution two-session revision conflict and conservation passed\./],
  ["e2e/collective-environmental-action-concurrency.mjs", /EXECUTED_DB_CONTRACT: Collective environmental action two-session idempotency and consent revocation passed\./],
  ["e2e/action-equipment-needs-concurrency.mjs", /Equipment authorization two-session publication and manager-revocation races passed\./],
  ["e2e/action-attendance-registry-concurrency.mjs", /Attendance registry idempotent retry, role-assignment two-session conflict, explicit reactivation uniqueness and atomic batch-team concurrency passed\./],
  ["e2e/action-attendance-teams-concurrency.mjs", /Action attendance team idempotency and two-session revision conflict passed\./],
  ["e2e/action-organizer-mutation-concurrency.mjs", /Action organizer two-session grants preserve both relations and audit rows\./],
  ["e2e/action-role-attestation-concurrency.mjs", /Role attestation concurrent correction contract passed\./],
  ["e2e/action-collection-concurrency.mjs", /Action collection count write serialization and concurrency contract passed\./],
  ["e2e/action-reconciliation-concurrency.mjs", /Brigade Verte reconciliation two-session lock, idempotence and preservation contract passed\./],
  ["e2e/action-buddy-concurrency.mjs", /Action buddy two-session matching invariant passed\./],
  ["e2e/community-helper-skills-concurrency.mjs", /Community helper skills two-session exact replacement contract passed\./],
  ["e2e/external-action-sync-concurrency.mjs", /EXECUTED_DB_CONTRACT: External action sync two-session revocation serialization, out-of-order apply, idempotent retry, reservation, lock-order, expiration and suppression idempotency contract passed\./],
  ["e2e/external-action-sync-e2e.mjs", /EXECUTED_DB_CONTRACT: External action sync E2E PostgreSQL lifecycle passed\./],
  ["e2e/gamification-reconciliation-concurrency.mjs", /Gamification reconciliation two-session lock, CAS, atomicity and idempotence passed\./],
  ["e2e/territorial-legend-revision-concurrency.mjs", /Territorial legend monotone fact revision and stale same-day reconciliation concurrency passed\./],
  ["e2e/quiz-progression-concurrency.mjs", /Quiz progression two-session user lock and balanced milestone passed\./],
  ["e2e/personal-ai-write-concurrency.mjs", /Personal AI owner-scoped scenario writes, concurrent budget create\/update CAS, stale delete, idempotent deletion, delete\/recreate stale CAS, append-only revision idempotency and concurrent overlap rejection passed\./],
  ["e2e/reports-postgres-concurrency.mjs", /EXECUTED_DB_CONTRACT: Reports quota and PDF artifact two-session concurrency contract passed\./],
  ["e2e/action-media-route-reference-concurrency.mjs", /EXECUTED_DB_CONTRACT: Route-reference quota serialization and tombstone compare-and-set prevent late finalization from reactivating a removed intent\./],
  ["e2e/enterprise-organization-concurrency.mjs", /EXECUTED_DB_CONTRACT: Enterprise organization transfer and departure serialize across two PostgreSQL sessions without orphaning ownership\./],
  ["e2e/enterprise-internal-action-concurrency.mjs", /EXECUTED_DB_CONTRACT: Internal Action join and organization membership revocation serialize across two PostgreSQL sessions\./],
  ["e2e/security-02-two-sessions.mjs", /SECURITY-02 two-session PostgreSQL contract passed\./],
  ["e2e/spogomi-concurrency.mjs", /EXECUTED_DB_CONTRACT: SPOGOMI composition, lock, GPX, certificate, consolidation and closure republication safety passed\./],
  ["e2e/spogomi-event-chat-concurrency.mjs", /EXECUTED_DB_CONTRACT: SPOGOMI event chat two-session withdrawal and state-change serialization passed\./],
]);

// Object-level ownership for proofs whose scope is narrower than their SQL
// references. A test may read shared tables without owning every contract on
// those tables; only declared objects participate in migration selection.
export const SQL_PROOF_OBJECTS = new Map([
  ["apps/web/supabase/tests/enterprise-association-action-detach.pgtap.sql", ["public.unlink_organization_action"]],
  ["apps/web/supabase/tests/organization-environmental-reports.pgtap.sql", [
    "public.initialize_cleanmymap_environmental_report",
  ]],
  ["apps/web/supabase/tests/organization-directory-convergence.pgtap.sql", [
    "public.organization_directory_claims",
    "public.request_organization_directory_claim",
    "public.list_organization_directory_claims",
    "public.review_organization_directory_claim",
    "public.read_organization_directory_profile",
    "public.update_organization_directory_profile",
    "public.public_organization_directory_action_ids",
    "public.organization_directory_access",
    "public.public_organization_directory_managed",
    "public.create_organization_impact_report",
    "public.organization_environmental_report_versions",
    "public.initialize_cleanmymap_environmental_report",
  ]],
  ["apps/web/supabase/tests/action-attendance-multiple-team-leaders.pgtap.sql", [
    "public.action_field_role_assignments",
    "public.reconcile_action_field_roles_for_entry",
    "public.set_action_attendance_entry_field_roles",
  ]],
  ["apps/web/supabase/tests/action-field-roles-server-boundary.pgtap.sql", [
    "public.assign_action_field_roles",
  ]],
  ["e2e/action-attendance-registry-concurrency.mjs", [
    "public.action_field_role_assignments",
    "public.set_action_attendance_entry_field_roles",
  ]],
  ["apps/web/supabase/tests/action-equipment-needs.pgtap.sql", [
    "private.can_manage_action_equipment",
    "public.set_action_equipment_commitment",
    "public.set_action_equipment_received",
  ]],
  ["apps/web/supabase/tests/action-attendance-team-composition.pgtap.sql", [
    "public.create_action_attendance_team_for_structure",
    "public.mutate_action_attendance_team_composition",
    "public.assign_action_attendance_structure_with_count_sync",
    "public.mutate_action_attendance_entry",
    "public.default_action_attendance_demographic_category",
    "public.sync_action_attendance_default_categories_from_action",
    "public.private_profile_demographic_preferences",
    "public.action_attendance_demographic_share_consents",
  ]],
  ["apps/web/supabase/tests/action-organizer-atomic-mutations.pgtap.sql", [
    "public.action_organizer_mutation_audit",
    "public.mutate_action_organizer",
    "public.set_action_attendance_entry_forecast_coorganizer",
    "public.action_form_editors",
  ]],
  ["e2e/action-organizer-mutation-concurrency.mjs", [
    "public.action_organizer_mutation_audit",
    "public.mutate_action_organizer",
  ]],
  ["e2e/action-equipment-needs-concurrency.mjs", [
    "private.can_manage_action_equipment",
    "public.set_action_equipment_commitment",
    "public.set_action_equipment_received",
  ]],
  ["apps/web/supabase/tests/brigade-verte-historical-reconciliation.pgtap.sql", [
    "private.apply_brigade_verte_action_reconciliation",
  ]],
  ["e2e/action-reconciliation-concurrency.mjs", [
    "private.apply_brigade_verte_action_reconciliation",
  ]],
  ["apps/web/supabase/tests/enterprise-internal-action-access.pgtap.sql", [
    "public.prevent_linked_action_organizer_substitution",
    "public.can_read_internal_organization_action",
  ]],
  ["apps/web/supabase/tests/action-statistical-public-views.pgtap.sql", [
    "public.actions_map_feed",
    "public.public_action_map_notes",
    "public.public_action_map_preparation",
    "public.public_action_map_observed_coverage",
  ]],
  ["apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql", [
    "public.actions_map_feed",
    "public.is_public_open_action_need",
    "public.is_public_future_pre_action_v2",
  ]],
  ["apps/web/supabase/tests/public-action-map-reconstruction-projection.pgtap.sql", [
    "public.public_action_map_preparation",
  ]],
  ["apps/web/supabase/tests/action-discussion-projection.pgtap.sql", [
    "private.can_view_action_conversation",
    "public.list_authorized_action_discussions",
    "public.list_admin_action_discussions",
  ]],
  ["e2e/security-02-projection-revocation.sql", [
    "private.can_view_action_conversation",
  ]],
  ["e2e/security-02-two-sessions.mjs", [
    "private.can_view_action_conversation",
  ]],
]);

MULTISESSION_PROOFS.set("e2e/action-attendance-composition-concurrency.mjs", /Action attendance composition idempotency, consumed ordinal preservation and two-session redistribution passed\./);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/action-attendance-ordinal-composition-regression.pgtap.sql", [
  "public.assign_action_attendance_structure_with_count_sync",
  "public.mutate_action_attendance_team_composition",
  "public.sync_action_attendance_planned_slot_group",
  "public.action_field_role_assignments",
  "public.private_profile_demographic_preferences",
  "public.action_attendance_demographic_share_consents",
]);
SQL_PROOF_OBJECTS.set("e2e/ai-beneficiary-resolution-concurrency.mjs", [
  "public.resolve_legacy_personal_ai_owner", "public.personal_ai_owner_resolution_audit",
  "private.personal_ai_declaration_exclusively_owned_by", "private.environmental_goal_source",
  "public.reassign_personal_ai_beneficiary",
]);
SQL_PROOF_OBJECTS.set("e2e/collection-part-distribution-concurrency.mjs", ["public.action_collection_part_decisions", "public.set_collection_part_decision"]);
SQL_PROOF_OBJECTS.set("e2e/environmental-goal-allocation-concurrency.mjs", [
  "public.environmental_goal_allocations", "public.sync_environmental_goal_balance",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/environmental-goal-allocations.pgtap.sql", [
  "public.environmental_goals", "public.environmental_goal_versions", "public.environmental_goal_sources",
  "public.environmental_goal_allocations", "public.environmental_goal_events", "public.adopt_environmental_goal",
  "public.sync_environmental_goal_balance", "public.set_environmental_goal_publication",
  "public.read_public_environmental_goals", "public.save_personal_ai_scoped",
  "public.admin_environmental_goal_audit", "public.admin_revoke_environmental_allocation",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/environmental-contributions.pgtap.sql", [
  "public.environmental_contributions", "public.environmental_contribution_versions",
  "public.write_environmental_contribution", "public.read_environmental_contributions",
  "public.read_environmental_contribution_history",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/collection-part-distribution.pgtap.sql", [
  "public.action_collection_part_decisions", "public.read_collection_distribution",
  "public.set_collection_part_decision", "public.read_collection_part_audit",
  "public.set_external_collection_parts", "public.list_collection_distribution_actions",
  "public.list_my_collection_distribution_actions", "private.collection_distribution_source",
  "private.collection_distribution_structures", "private.collection_part_destination_allowed", "private.collection_part_action_destination_allowed",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/collective-recognition.pgtap.sql", [
  "public.list_collective_spirit_evidence", "public.read_public_interstructure_cooperation",
  "public.action_collection_part_decisions", "private.collection_distribution_structures",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/atomic-cleanmymap-bootstrap.pgtap.sql", [
  "public.bootstrap_organization_atomic",
  "public.list_organization_bootstrap_queue",
  "public.initialize_cleanmymap_environmental_report",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/gamification-daily-celebration.pgtap.sql", [
  "public.enqueue_gamification_daily_celebration",
  "public.app_notifications",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/action-collection-private-price.pgtap.sql", [
  "private.action_collection_prices",
  "public.action_collection_private_price",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/action-collection-structures.pgtap.sql", [
  "public.actions",
  "private.action_collection_keys_valid",
  "private.action_collection_identity",
  "private.guard_action_collection_keys",
  "private.action_participation_structure_options",
  "public.action_collection_planning_audit",
  "public.action_participation_structure_choices",
  "public.set_action_collection_contributors",
  "public.set_action_attendance_team_structure",
  "public.action_participation_structure_choice",
  "public.mutate_action_attendance_entry",
  "public.mutate_action_attendance_entry_legacy",
  "public.mutate_action_attendance_team_composition",
  "public.mutate_action_attendance_team_composition_legacy",
  "public.create_action_attendance_team_for_structure",
  "public.create_action_attendance_team_for_structure_legacy",
  "public.link_action_attendance_entry_and_reconcile_coorganizer",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/unique-contributive-structure-identity.pgtap.sql", [
  "private.action_collection_canonical_identity",
  "private.action_collection_keys_valid",
  "private.collection_distribution_structures",
  "public.set_action_collection_contributors",
  "public.read_collection_distribution",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/ai-beneficiary-exclusivity.pgtap.sql", [
  "private.personal_ai_declaration_exclusively_owned_by",
  "private.environmental_goal_source",
  "public.read_environmental_goal_source",
  "public.adopt_environmental_goal",
  "public.resolve_legacy_personal_ai_owner",
  "public.reassign_personal_ai_beneficiary", "public.read_organization_ai_footprint",
    "public.read_environmental_goal_revision", "private.environmental_goal_source_revision",
  "private.organization_ai_footprint", "private.organization_ai_cohort",
  "public.write_organization_environmental_report", "public.sync_environmental_goal_balance",
]);
SQL_PROOF_OBJECTS.set("e2e/action-attendance-composition-concurrency.mjs", [
  "public.assign_action_attendance_structure_with_count_sync",
  "public.mutate_action_attendance_team_composition",
  "public.sync_action_attendance_planned_slot_group",
]);
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/action-organizer-atomic-mutations.pgtap.sql", [
  "public.action_organizer_mutation_audit",
  "public.mutate_action_organizer",
  "public.set_action_attendance_entry_forecast_coorganizer",
  "public.action_form_editors",
  "public.action_attendance_entry_audit",
  "public.action_attendance_entries",
  "public.action_field_role_assignments",
  "public.action_organizers",
  "public.mutate_action_attendance_entry_coorganizer",
  "public.link_action_attendance_entry_and_reconcile_coorganizer",
]);
SQL_PROOF_OBJECTS.set("e2e/action-organizer-mutation-concurrency.mjs", [
  "public.action_organizer_mutation_audit",
  "public.mutate_action_organizer",
  "public.action_attendance_entry_audit",
  "public.action_attendance_entries",
  "public.mutate_action_attendance_entry_coorganizer",
]);

function normalizePath(filePath) {
  return filePath.replaceAll("\\", "/");
}

export function inventorySqlProofs(root = repositoryRoot) {
  const pgtapFiles = readdirSync(resolve(root, pgtapDirectory), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".pgtap.sql"))
    .map((entry) => normalizePath(`${pgtapDirectory}/${entry.name}`))
    .sort((left, right) => left.localeCompare(right));
  const applicationContracts = listFilesFromRoot(root, applicationContractDirectory, ".sql")
    .filter((filePath) => !filePath.endsWith(".pgtap.sql"));
  const e2eContracts = listFilesFromRoot(root, e2eContractDirectory, ".sql");
  const multisession = listFilesFromRoot(root, e2eContractDirectory, ".mjs")
    .filter((filePath) => filePath.endsWith("-concurrency.mjs") || filePath.endsWith("security-02-two-sessions.mjs"));

  const unregistered = [
    ...applicationContracts,
    ...e2eContracts,
  ].filter((filePath) => !CONTRACT_MARKERS.has(filePath));
  const unregisteredMultisession = multisession.filter((filePath) => !MULTISESSION_PROOFS.has(filePath));

  return {
    pgtap: pgtapFiles,
    contracts: [...applicationContracts, ...e2eContracts].sort((left, right) => left.localeCompare(right)),
    multisession,
    unregistered: [...unregistered, ...unregisteredMultisession].sort((left, right) => left.localeCompare(right)),
  };
}

function listFilesFromRoot(root, relativeDirectory, extension) {
  return readdirSync(resolve(root, relativeDirectory), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => normalizePath(`${relativeDirectory}/${entry.name}`))
    .sort((left, right) => left.localeCompare(right));
}

export function extractPlan(sql) {
  const match = sql.match(/\bselect\s+plan\(\s*(\d+)\s*\)/i);
  return match ? Number(match[1]) : null;
}

function parseSummaryCounter(output, label) {
  const matches = [...output.matchAll(new RegExp(`(?:\\b${label}\\s*=\\s*(\\d+)\\b|\\b(\\d+)\\s+${label}\\b)`, "gi"))]
    .map((match) => Number(match[1] ?? match[2]));
  if (matches.length > 1) {
    throw new Error(`pg_prove summary is ambiguous: duplicate ${label} counter`);
  }
  if (matches.length === 0 && new RegExp(`\\b${label}\\b`, "i").test(output)) {
    throw new Error(`pg_prove summary is incomplete: ${label} counter has no numeric value`);
  }
  return matches[0] ?? null;
}

const publicEvidenceForbiddenTerm = /\b(?:authorization|cookie|set-cookie|bearer|storageState|access_token|refresh_token|session(?:_?id|_?token)?|clerk(?:_?session)?|supabase(?:_?service)?_?role)\b/gi;

export function sanitizePublicEvidenceText(value) {
  return String(value ?? "").replace(publicEvidenceForbiddenTerm, "<redacted-term>");
}

function proofPhase(value) {
  const phase = String(value ?? "").match(/\b(?:PROOF_PHASE|PERSONAL_AI_PHASE)=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
  return phase ? { phase } : {};
}

function proofLocation(value) {
  const text = String(value ?? "");
  const internalPosition = text.match(/\bINTERNAL\s+POSITION\s*:\s*(\d+)\b/i)?.[1];
  const position = internalPosition ? undefined : text.match(/\bPOSITION\s*:\s*(\d+)\b/i)?.[1];
  const sourceLine = text.match(/(?:^|\n)psql:[^\r\n:]+:(\d+):\s*(?:ERROR|FATAL|PANIC):/i)?.[1];
  const line = text.match(/^\s*LINE\s+(\d+)\s*:/im)?.[1];
  const functionContext = text.match(/\bPL\/pgSQL function\s+((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*)\s*\([^\r\n)]*\)\s+line\s+(\d+)\b/i);
  return {
    ...(position ? { position: Number(position) } : {}),
    ...(internalPosition ? { internalPosition: Number(internalPosition) } : {}),
    ...(line ? { line: Number(line) } : {}),
    ...(sourceLine ? { sourceLine: Number(sourceLine) } : {}),
    ...(functionContext ? { contextRoutine: functionContext[1].toLowerCase(), functionLine: Number(functionContext[2]) } : {}),
  };
}

function proofMissingFunction(value) {
  const name = String(value ?? "").match(/\bfunction\s+((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*\s*\([^\r\n)]{0,120}\))\s+does not exist/i)?.[1];
  return name ? { missingFunction: name.replace(/\s+/g, " ").trim().toLowerCase() } : {};
}

export function mergeSqlProofDiagnosticFailure(primaryFailure, diagnosticResult) {
  if (proofMissingFunction(diagnosticResult?.output).missingFunction === "plan(integer)") return primaryFailure;
  const diagnosticFailure = {
    ...classifyProofFailure(diagnosticResult),
    ...proofPhase(diagnosticResult?.output),
    ...proofMissingFunction(diagnosticResult?.output),
    ...proofLocation(diagnosticResult?.output),
  };
  const merged = { ...diagnosticFailure, ...primaryFailure };
  for (const [key, value] of Object.entries(diagnosticFailure)) {
    if (merged[key] === null || merged[key] === undefined || merged[key] === "UNPROVEN" || merged[key] === "UNKNOWN") {
      merged[key] = value;
    }
  }
  return merged;
}

function pgTapFailureAssertions(value) {
  const numbers = [...String(value ?? "").matchAll(/^\s*not ok\s+(\d+)\b/gim)]
    .map((match) => Number(match[1]))
    .filter((number) => Number.isSafeInteger(number) && number > 0);
  return numbers.length > 0 ? { failedAssertions: numbers.slice(0, 20) } : {};
}

function proofConstraint(value) {
  const constraint = String(value ?? "").match(/\bPROOF_CONSTRAINT=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
  return constraint ? { constraint } : {};
}

function proofErrorCode(value) {
  const errorCode = String(value ?? "").match(/\bPROOF_ERROR_CODE=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
  return errorCode ? { errorCode } : {};
}

function proofRoutine(value) {
  const routine = String(value ?? "").match(/\bPROOF_ROUTINE=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
  return routine ? { routine } : {};
}

function proofExpectedErrorAssertion(value) {
  return /\bPROOF_EXPECTED_ERROR_ASSERTION=1\b/i.test(String(value ?? ""))
    ? { expectedErrorAssertion: true }
    : {};
}

function safeComparisonValue(value) {
  const text = String(value ?? "").trim();
  if (/^(?:null|true|false)$/i.test(text)) return text.toLowerCase();
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && text.length <= 48) return text;
  if (text.startsWith("'") || text.startsWith('"')) return "<redacted:string>";
  if (text.startsWith("{") || text.startsWith("[")) return "<redacted:structured>";
  return text === "" ? "<empty>" : "<redacted:value>";
}

export function proofComparisonValues(value) {
  const text = String(value ?? "");
  const lines = text.split(/\r?\n/u);
  const comparisons = [];
  for (let index = 0; index < lines.length; index += 1) {
    const actual = lines[index].match(/^\s*#\s*have:\s*(.*?)\s*$/i)?.[1];
    if (actual === undefined) continue;
    const expected = lines.slice(index + 1).find((line) => /^\s*#\s*want:/i.test(line))?.match(/^\s*#\s*want:\s*(.*?)\s*$/i)?.[1];
    if (expected !== undefined) comparisons.push({ actual: safeComparisonValue(actual), expected: safeComparisonValue(expected) });
  }
  if (comparisons.length === 0) return {};
  return {
    actual: comparisons[0].actual,
    expected: comparisons[0].expected,
    comparisons: comparisons.slice(0, 20),
  };
}

export function sanitizeProofFailureExcerpt(output) {
  const lines = String(output ?? "")
    .split(/\r?\n/u)
    .map((line) => line.replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const safeLines = lines.map((line) => {
    const phase = line.match(/\b(?:PROOF_PHASE|PERSONAL_AI_PHASE)=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
    const sqlstate = line.match(/\b(?:SQLSTATE|SQL\s+state)\s*[:=]?\s*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase()
      ?? line.match(/\b(?:ERROR|FATAL|PANIC):\s*([0-9A-Z]{5}):/i)?.[1]?.toUpperCase();
    const constraint = line.match(/\bPROOF_CONSTRAINT=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
    const errorCode = line.match(/\bPROOF_ERROR_CODE=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
    const routine = line.match(/\bPROOF_ROUTINE=([a-z0-9_.-]{1,64})\b/i)?.[1]?.toLowerCase();
    const missingFunction = line.match(/\bfunction\s+((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*\s*\([^\r\n)]{0,120}\))\s+does not exist/i)?.[1]?.replace(/\s+/g, " ").trim().toLowerCase();
    const internalPosition = line.match(/\bINTERNAL\s+POSITION\s*:\s*(\d+)\b/i)?.[1];
    const position = internalPosition ? undefined : line.match(/\bPOSITION\s*:\s*(\d+)\b/i)?.[1];
    const sourceLine = line.match(/^\s*LINE\s+(\d+)\s*:/i)?.[1];
    const fileLine = line.match(/\bpsql:[^\s:]+:(\d+):\s*(?:ERROR|FATAL|PANIC):/i)?.[1];
    const functionContext = line.match(/\bPL\/pgSQL function\s+((?:[a-z_][a-z0-9_$]*\.)?[a-z_][a-z0-9_$]*)\s*\([^\r\n)]*\)\s+line\s+(\d+)\b/i);
    const location = internalPosition
      ? ` INTERNAL_POSITION=${internalPosition}`
      : position
        ? ` POSITION=${position}`
        : functionContext
          ? ` ROUTINE=${functionContext[1].toLowerCase()} FUNCTION_LINE=${functionContext[2]}`
          : sourceLine
            ? ` LINE=${sourceLine}`
            : "";
    const expectedErrorAssertion = /\bPROOF_EXPECTED_ERROR_ASSERTION=1\b/i.test(line);
    if (phase && sqlstate && expectedErrorAssertion) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate} PROOF_EXPECTED_ERROR_ASSERTION=1${location}`;
    if (sqlstate && missingFunction) return `SQLSTATE=${sqlstate} MISSING_FUNCTION=${missingFunction}${fileLine ? ` SOURCE_LINE=${fileLine}` : location}`;
    if (phase && sqlstate && constraint && errorCode && routine) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate} PROOF_CONSTRAINT=${constraint} PROOF_ERROR_CODE=${errorCode} PROOF_ROUTINE=${routine}${location}`;
    if (phase && sqlstate && constraint) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate} PROOF_CONSTRAINT=${constraint}${location}`;
    if (phase && sqlstate && errorCode) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate} PROOF_ERROR_CODE=${errorCode}${location}`;
    if (phase && sqlstate) return `PROOF_PHASE=${phase} SQLSTATE=${sqlstate}${location}`;
    if (phase) return `PROOF_PHASE=${phase}${location}`;
    if (sqlstate && internalPosition) return `SQLSTATE=${sqlstate} INTERNAL_POSITION=${internalPosition}`;
    if (sqlstate && position) return `SQLSTATE=${sqlstate} POSITION=${position}`;
    if (sqlstate) return `SQLSTATE=${sqlstate}`;
    if (internalPosition) return `INTERNAL_POSITION=${internalPosition}`;
    if (position) return `POSITION=${position}`;
    if (functionContext) return `ROUTINE=${functionContext[1].toLowerCase()} FUNCTION_LINE=${functionContext[2]}`;
    if (sourceLine) return `LINE=${sourceLine}`;
    const assertion = line.match(/^\s*not ok\s+(\d+)\b/i);
    if (assertion) return `not ok ${assertion[1]}`;
    const counts = line.match(/\bFiles\s*=\s*(\d+)\s*,\s*Tests\s*=\s*(\d+)/i);
    if (counts) return `Files=${counts[1]}, Tests=${counts[2]}`;
    const result = line.match(/\bResult\s*:\s*(PASS|FAIL)\b/i);
    if (result) return `Result: ${result[1].toUpperCase()}`;
    if (/test count mismatch/i.test(line)) return "TEST_COUNT_MISMATCH";
    if (/\bbail out!/i.test(line)) return "Bail out!";
    if (/\bpermission denied\b/i.test(line)) return "permission denied";
    const territorialPhase = line.match(/\bTERRITORIAL_PHASE=([A-Z0-9_-]{1,40})\b/i);
    if (territorialPhase) return `TERRITORIAL_PHASE=${territorialPhase[1]}`;
    if (/\b(?:ERROR|FATAL|PANIC):/i.test(line)) return "ERROR (details withheld)";
    if (/\b(?:timeout|timed out|connection refused|could not connect)\b/i.test(line)) return "PROCESS OR CONNECTION FAILURE";
    if (/\b(?:invalid|violates|duplicate key|does not exist)\b/i.test(line)) return "DATABASE REJECTION (details withheld)";
    return null;
  }).filter(Boolean);
  return [...new Set(safeLines)].slice(0, 12).join(" | ").slice(0, 1200) || "unavailable";
}

function parsePgProveSummary(output, expectedPlan) {
  const filesMatches = [...output.matchAll(/\bFiles\s*=\s*(\d+)\b/gi)];
  const testsMatches = [...output.matchAll(/\bTests\s*=\s*(\d+)\b/gi)];
  const resultMatches = [...output.matchAll(/\bResult\s*:\s*(PASS|FAIL)\b/gi)];

  if (filesMatches.length === 0 || testsMatches.length === 0 || resultMatches.length === 0) {
    throw new Error("pg_prove summary is incomplete: expected exactly one Files, Tests and Result field");
  }
  if (filesMatches.length !== 1 || testsMatches.length !== 1 || resultMatches.length !== 1) {
    throw new Error("pg_prove summary is ambiguous: duplicate Files, Tests or Result fields");
  }

  const files = Number(filesMatches[0][1]);
  const tests = Number(testsMatches[0][1]);
  const result = resultMatches[0][1].toUpperCase();
  const counterLines = String(output).split(/\r?\n/u).filter((line) =>
    /\b(?:Files|Tests)\s*=|\bResult\s*:|\b(?:Failed|Ignored|Todo|Skipped)\s*=|\b\d+\s+(?:Failed|Ignored|Todo|Skipped)\b/i.test(line),
  );
  const summaryCounters = counterLines.join("\n");
  const failed = parseSummaryCounter(summaryCounters, "Failed");
  const ignored = parseSummaryCounter(summaryCounters, "Ignored");
  const todo = parseSummaryCounter(summaryCounters, "Todo");
  const skipped = parseSummaryCounter(summaryCounters, "Skipped");

  if (result !== "PASS") throw new Error(`pg_prove reported Result: ${result}`);
  if ((failed ?? 0) !== 0) {
    throw new Error("pg_prove summary reports failed tests");
  }
  if ((ignored ?? 0) !== 0 || (todo ?? 0) !== 0 || (skipped ?? 0) !== 0) {
    throw new Error("pg_prove summary does not prove that every planned assertion was executed and passed");
  }
  if (/\bnot ok\b/i.test(output)) throw new Error("pg_prove summary contains a failing TAP assertion");
  if (files !== 1) throw new Error(`pg_prove summary expected one file, received ${files}`);
  if (tests !== expectedPlan) throw new Error(`pg_prove summary test count mismatch: expected ${expectedPlan}, received ${tests}`);

  return {
    expectedPlan,
    actualPlan: null,
    planned: expectedPlan,
    executed: tests,
    passed: tests,
    failures: 0,
    files,
    tests,
    failed,
    ignored,
    todo,
    skipped,
    verificationMode: "pg-prove-summary",
  };
}

function isHorizontalWhitespace(character) {
  return character === " " || character === "\t";
}

function trimHorizontalStart(value) {
  let start = 0;
  while (start < value.length && isHorizontalWhitespace(value[start])) start += 1;
  return value.slice(start);
}

function trimHorizontal(value) {
  const trimmed = trimHorizontalStart(value);
  let end = trimmed.length;
  while (end > 0 && isHorizontalWhitespace(trimmed[end - 1])) end -= 1;
  return trimmed.slice(0, end);
}

function parsePlanLine(line) {
  const trimmed = trimHorizontal(line);
  if (!trimmed.startsWith("1..")) return null;
  const digits = trimmed.slice(3);
  if (!digits || [...digits].some((character) => character < "0" || character > "9")) return null;
  return Number(digits);
}

function parseAssertionLine(line) {
  const trimmed = trimHorizontalStart(line);
  const lower = trimmed.toLowerCase();
  let status;
  let cursor;
  if (lower.startsWith("not ok")) {
    status = "not ok";
    cursor = 6;
  } else if (lower.startsWith("ok")) {
    status = "ok";
    cursor = 2;
  } else {
    return null;
  }
  if (!isHorizontalWhitespace(trimmed[cursor])) return null;
  while (cursor < trimmed.length && isHorizontalWhitespace(trimmed[cursor])) cursor += 1;
  const numberStart = cursor;
  while (cursor < trimmed.length && trimmed[cursor] >= "0" && trimmed[cursor] <= "9") cursor += 1;
  if (cursor === numberStart) return null;
  const next = trimmed[cursor];
  if (next && /[A-Za-z0-9_]/u.test(next)) return null;
  const description = trimmed.slice(cursor);
  const directive = description.match(/(?:^|\s)#\s*(skip|todo)(?:\s|$)/i);
  return { status, number: Number(trimmed.slice(numberStart, cursor)), directive: directive?.[1].toUpperCase() ?? null };
}

function hasBailOut(lines) {
  return lines.some((line) => {
    const trimmed = trimHorizontalStart(line);
    if (trimmed.slice(0, 9).toLowerCase() !== "bail out!") return false;
    const next = trimmed[9];
    return next === undefined || isHorizontalWhitespace(next);
  });
}

export function parsePgTapOutput(output, expectedPlan) {
  if (expectedPlan === null) throw new Error("pgTAP source has no explicit plan() assertion");

  const lines = String(output ?? "").split(/\r?\n/u);
  if (hasBailOut(lines)) {
    throw new Error("pgTAP output contains a Bail out! interruption");
  }

  const planMatches = lines.map(parsePlanLine).filter((plan) => plan !== null);
  if (planMatches.length > 1) throw new Error("pgTAP output contains multiple plans");
  const assertions = lines.map(parseAssertionLine).filter((assertion) => assertion !== null);
  const hasSummaryFields = /\b(?:Files|Tests)\s*=|\bResult\s*:/i.test(output);

  if (assertions.length === 0 && hasSummaryFields) {
    if (planMatches.length > 0) throw new Error("pgTAP output contains an incomplete TAP stream alongside a pg_prove summary");
    return parsePgProveSummary(output, expectedPlan);
  }
  if (assertions.length === 0) throw new Error("pgTAP output contains neither a complete TAP stream nor a pg_prove summary");

  const failures = assertions.filter((assertion) => assertion.status === "not ok").length;
  const passed = assertions.filter((assertion) => assertion.status === "ok").length;
  const actualPlan = planMatches.length === 1 ? planMatches[0] : null;
  if (actualPlan !== expectedPlan) throw new Error(`pgTAP output plan mismatch: expected ${expectedPlan}, received ${actualPlan ?? "missing"}`);
  const duplicateOrOutOfRange = assertions.find((assertion, index) => assertion.number !== index + 1 || assertion.number < 1 || assertion.number > expectedPlan);
  if (duplicateOrOutOfRange) {
    throw new Error(`pgTAP output assertion numbering is incomplete or inconsistent at assertion ${duplicateOrOutOfRange.number}`);
  }
  const directive = assertions.find((assertion) => assertion.directive !== null);
  if (directive) {
    throw new Error(`pgTAP output contains a ${directive.directive} assertion that was not executed`);
  }
  if (failures > 0) throw new Error(`pgTAP output contains ${failures} failing assertion(s)`);
  if (passed !== expectedPlan) throw new Error(`pgTAP output is incomplete: expected ${expectedPlan} passing assertions, received ${passed}`);

  if (hasSummaryFields) {
    const summary = parsePgProveSummary(output, expectedPlan);
    if (summary.executed !== assertions.length || summary.passed !== passed) {
      throw new Error(`pgTAP and pg_prove assertion counts disagree: TAP=${passed}, summary=${summary.passed}`);
    }
  }

  return { expectedPlan, actualPlan, planned: expectedPlan, executed: assertions.length, passed, failures, verificationMode: "tap-detailed" };
}

export function validateSqlContractMarkerPlacement(sql, marker) {
  const markerPosition = sql.indexOf(marker);
  const lastAssertionPosition = Math.max(
    sql.toLowerCase().lastIndexOf("raise exception"),
    sql.toLowerCase().lastIndexOf("assert"),
  );
  if (markerPosition < 0) throw new Error("SQL contract completion marker is absent from the source");
  if (markerPosition < lastAssertionPosition) throw new Error("SQL contract completion marker precedes a later assertion");
  return true;
}

function commandName() {
  return process.platform === "win32" ? resolve(repositoryRoot, "node_modules/.bin/supabase.cmd") : resolve(repositoryRoot, "node_modules/.bin/supabase");
}

function psqlCommand() {
  return process.platform === "win32" ? "psql" : "/usr/bin/psql";
}

function assertLocalDbUrl(dbUrl) {
  const parsed = new URL(dbUrl);
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
    throw new Error("Refusing non-local DB_URL for SQL contract proof.");
  }
  return dbUrl;
}

function resolveLocalDbUrl() {
  const raw = execFileSync(commandName(), ["status", "--workdir", "apps/web", "--output", "json"], {
    cwd: repositoryRoot,
    env: trustedCommandEnvironment(process.env, [commandName()]),
    encoding: "utf8",
  });
  const start = raw.indexOf("{");
  if (start < 0) throw new Error("Supabase status did not return JSON for apps/web.");
  const status = JSON.parse(raw.slice(start));
  const dbUrl = String(status.DB_URL ?? "").trim();
  if (!dbUrl) throw new Error("Supabase status did not include DB_URL for apps/web.");
  return assertLocalDbUrl(dbUrl);
}

export function supabaseNetworkArgs(env = process.env) {
  const networkId = String(env.CMM_SUPABASE_NETWORK_ID ?? "").trim();
  return networkId ? ["--network-id", networkId] : [];
}

export function pgtapCliPath(recordPath) {
  return String(recordPath).replaceAll("\\", "/");
}

export function pgtapDiagnosticArgs(recordPath, dbUrl, schema) {
  return pgtapDiagnosticArgsForSchema(recordPath, dbUrl, schema);
}

export function pgtapDiagnosticArgsForSchema(recordPath, dbUrl, schema) {
  if (!/^[a-z_][a-z0-9_]*$/iu.test(String(schema))) {
    throw new Error("PGTAP_RUNTIME_SCHEMA_INVALID");
  }
  return [
    "-X",
    "-v", "ON_ERROR_STOP=1",
    "-v", "VERBOSITY=verbose",
    "-c", `SET search_path = ${schema}, extensions, public`,
    "-A", "-t",
    "-f", resolve(repositoryRoot, recordPath),
    dbUrl,
  ];
}

export function pgtapRuntimeSchemaQueryArgs(dbUrl) {
  return [
    "-X", "-v", "ON_ERROR_STOP=1", "-A", "-t",
    "-c", "select n.nspname from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace where e.extname = 'pgtap' and pg_catalog.to_regprocedure(pg_catalog.format('%I.plan(integer)', n.nspname)) is not null",
    dbUrl,
  ];
}

export function pgtapInstallArgs(dbUrl) {
  assertLocalDbUrl(dbUrl);
  return [
    "-X", "-v", "ON_ERROR_STOP=1",
    "-c", "create extension if not exists pgtap with schema extensions",
    dbUrl,
  ];
}

export function parsePgtapRuntimeSchema(output, exitCode = 0) {
  if (exitCode !== 0) throw new Error("PGTAP_RUNTIME_INSPECTION_FAILED");
  const schemas = String(output ?? "").split(/\r?\n/u).map((value) => value.trim()).filter(Boolean);
  if (schemas.length !== 1 || !/^[a-z_][a-z0-9_]*$/iu.test(schemas[0])) {
    throw new Error(schemas.length === 0 ? "PGTAP_EXTENSION_OR_PLAN_MISSING" : "PGTAP_RUNTIME_SCHEMA_AMBIGUOUS");
  }
  return schemas[0];
}

export function prioritizePaths(paths, priorityPaths = []) {
  const priority = new Set(priorityPaths.map((path) => normalizePath(path)).filter(Boolean));
  return [...paths].sort((left, right) => {
    const leftPriority = priority.has(normalizePath(left)) ? 0 : 1;
    const rightPriority = priority.has(normalizePath(right)) ? 0 : 1;
    return leftPriority - rightPriority || left.localeCompare(right);
  });
}

export function captureProcessText(current, chunk, maxBytes = MAX_CAPTURED_PROCESS_BYTES) {
  const remaining = Math.max(0, maxBytes - Buffer.byteLength(current, "utf8"));
  if (remaining === 0) return current;
  let captured = current + Buffer.from(chunk).subarray(0, remaining).toString("utf8");
  while (Buffer.byteLength(captured, "utf8") > maxBytes) captured = captured.slice(0, -1);
  return captured;
}

export function classifyProofFailure({ output = "", code = null, signal = null, timedOut = false, diagnostic = "" } = {}) {
  const text = `${output}\n${diagnostic}`;
  const sqlstate = text.match(/\b(?:SQLSTATE|SQL\s+state)\s*[:=]?\s*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase()
    ?? text.match(/\b(?:ERROR|FATAL|PANIC):\s*([0-9A-Z]{5}):/i)?.[1]?.toUpperCase()
    ?? null;
  let category = "UNKNOWN";
  let origin = "UNPROVEN";
  if (timedOut || signal) {
    category = "PROCESS_INTERRUPTED";
    origin = "PROCESS";
  } else if (/\bfixture (?:is )?(?:invalid|malformed)\b/i.test(text) || /\bPROOF_PHASE=fixture(?:[._-]|\b)/i.test(text)) {
    category = "FIXTURE_INVALID";
    origin = "FIXTURE_DIAGNOSTIC";
  } else if (/\bPROOF_EXPECTED_ERROR_ASSERTION=1\b/i.test(text)) {
    category = sqlstate === "42501" ? "EXPECTED_AUTHZ_REFUSAL_MISMATCH" : "EXPECTED_ERROR_ASSERTION_MISMATCH";
    origin = "PGTAP_EXPECTED_ERROR";
  } else if (sqlstate === "42501" || /\bpermission denied\b/i.test(text)) {
    category = "PRIVILEGE_ERROR";
    origin = "POSTGRESQL";
  } else if (sqlstate || /\bERROR:\s|\bFATAL:\s/i.test(text)) {
    category = "UNCAUGHT_SQL_ERROR";
    origin = sqlstate ? "POSTGRESQL" : "UNPROVEN";
  } else if (/\bnot ok\s+\d+\b|\bfailed (?:assertion|tests?)\b|\bResult\s*:\s*FAIL\b/i.test(text)) {
    category = "ASSERTION_FAILED";
    origin = "PGTAP_ASSERTION";
  } else if (/\bbail out!\b/i.test(text) || /(?:incomplete|plan mismatch|numbering is incomplete|test count mismatch)/i.test(diagnostic)) {
    category = "PLAN_INCOMPLETE_OR_INTERRUPTED";
    origin = "PGTAP_STREAM";
  } else if (code !== null) {
    category = "PROCESS_EXIT";
    origin = "PROCESS";
  }
  return { category, origin, sqlstate };
}

function pgTapCounts(output, planned = null) {
  const lines = String(output ?? "").split(/\r?\n/u);
  const assertions = lines.filter((line) => /^\s*(?:ok|not ok)\s+\d+\b/i.test(line));
  const failed = assertions.filter((line) => /^\s*not ok\b/i.test(line)).length;
  const plan = lines.map(parsePlanLine).find((value) => value !== null) ?? planned;
  const summaryTests = String(output ?? "").match(/\bTests\s*=\s*(\d+)\b/i)?.[1];
  const summaryFailed = String(output ?? "").match(/\bFailed\s*=\s*(\d+)\b/i)?.[1];
  const executed = assertions.length || (summaryTests ? Number(summaryTests) : null);
  const failedCount = assertions.length > 0 ? failed : summaryFailed ? Number(summaryFailed) : null;
  return {
    planned: plan ?? null,
    executed,
    passed: executed === null || failedCount === null ? null : Math.max(0, executed - failedCount),
    failed: failedCount,
  };
}

export function runCommand(command, args, { logName, env = trustedCommandEnvironment(process.env, [command]), timeoutMs = DEFAULT_PROCESS_TIMEOUT_MS } = {}) {
  return new Promise((resolveResult, rejectResult) => {
    const child = spawn(command, args, { cwd: repositoryRoot, env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let externallyCancelled = null;
    let settled = false;
    let forceKillTimer = null;
    let closeDeadline = null;
    let orphanDrainTimer = null;
    const signalChild = (signal) => {
      if (!child.pid) return;
      try {
        if (process.platform !== "win32") process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch { /* The process group may already have exited. */ }
    };
    const terminate = (signal) => {
      signalChild(signal);
      forceKillTimer = setTimeout(() => signalChild("SIGKILL"), 5000);
      forceKillTimer.unref();
      closeDeadline = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, 6500);
      closeDeadline.unref();
    };
    const onTerm = () => { externallyCancelled = "SIGTERM"; terminate("SIGTERM"); };
    const onInt = () => { externallyCancelled = "SIGINT"; terminate("SIGTERM"); };
    process.once("SIGTERM", onTerm);
    process.once("SIGINT", onInt);
    const timeout = setTimeout(() => {
      timedOut = true;
      terminate("SIGTERM");
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdoutBytes += chunk.length; stdout = captureProcessText(stdout, chunk); });
    child.stderr.on("data", (chunk) => { stderrBytes += chunk.length; stderr = captureProcessText(stderr, chunk); });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      process.removeListener("SIGTERM", onTerm);
      process.removeListener("SIGINT", onInt);
      clearTimeout(timeout);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      if (closeDeadline) clearTimeout(closeDeadline);
      if (orphanDrainTimer) clearTimeout(orphanDrainTimer);
      rejectResult(error);
    });
    child.once("exit", () => {
      clearTimeout(timeout);
      if (timedOut || externallyCancelled) return;
      orphanDrainTimer = setTimeout(() => {
        if (!settled) terminate("SIGTERM");
      }, 1000);
      orphanDrainTimer.unref();
    });
    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      process.removeListener("SIGTERM", onTerm);
      process.removeListener("SIGINT", onInt);
      clearTimeout(timeout);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      if (closeDeadline) clearTimeout(closeDeadline);
      if (orphanDrainTimer) clearTimeout(orphanDrainTimer);
      const output = `${stdout}${stderr}`;
      mkdirSync(logDirectory, { recursive: true });
      writeFileSync(resolve(logDirectory, `${logName}.log`), output, "utf8");
      resolveResult({ code: code ?? 1, signal: externallyCancelled ?? signal, stdout, stderr, output, timedOut, externallyCancelled: Boolean(externallyCancelled), outputTruncated: stdoutBytes > MAX_CAPTURED_PROCESS_BYTES || stderrBytes > MAX_CAPTURED_PROCESS_BYTES });
    });
  });
}

function candidateSha(explicitSha) {
  const sha = String(explicitSha ?? process.env.CMM_SUPABASE_CANDIDATE_SHA ?? "").trim() || execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error(`Invalid candidate SHA: ${sha}`);
  const head = execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  if (head.toLowerCase() !== sha.toLowerCase()) throw new Error(`Candidate SHA ${sha} does not match checked-out HEAD ${head}`);
  return sha;
}

function baseRecord(path, category) {
  const content = readFileSync(resolve(repositoryRoot, path));
  return {
    path,
    category,
    contentSha256: createHash("sha256").update(content).digest("hex"),
    evidenceArtifact: EVIDENCE_ARTIFACT,
    status: "NOT_RUN",
    outcome: "NOT_RUN",
  };
}

function migrationEvidence() {
  const directory = resolve(repositoryRoot, "apps/web/supabase/migrations");
  return readdirSync(directory)
    .filter((file) => /^\d{14}_.+\.sql$/.test(file))
    .sort()
    .map((file) => ({
      id: file.slice(0, 14),
      path: `apps/web/supabase/migrations/${file}`,
      contentSha256: createHash("sha256").update(readFileSync(resolve(directory, file))).digest("hex"),
    }));
}

export function assertEphemeralSupabaseTestEnvironment(env = process.env) {
  if (env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral" ||
      env.CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION !== "I_UNDERSTAND_EPHEMERAL_ONLY") {
    throw new Error(
      "Destructive Supabase proofs require explicit ephemeral authorization; linked and production environments are never accepted.",
    );
  }
  const configuredUrl = String(env.SUPABASE_URL ?? env.SUPABASE_DB_URL ?? "").trim();
  if (configuredUrl) {
    let hostname;
    try {
      hostname = new URL(configuredUrl).hostname;
    } catch {
      throw new Error("Destructive Supabase proofs require a valid local ephemeral URL when a URL is configured.");
    }
    if (hostname !== "127.0.0.1" && hostname !== "localhost") {
      throw new Error("Destructive Supabase proofs refuse non-local Supabase URLs.");
    }
  }
  return true;
}

export function attestProofResult(record, result, validate) {
  if (result.code !== 0) {
    record.status = "INTEGRATION_PROOF";
    record.outcome = "FAIL";
    const failure = classifyProofFailure({ ...result, diagnostic: sanitizeProofFailureExcerpt(result.output) });
    record.failure = { ...failure, ...proofPhase(result.output), ...proofLocation(result.output), ...proofConstraint(result.output), ...proofErrorCode(result.output), ...proofRoutine(result.output), ...proofMissingFunction(result.output), ...proofExpectedErrorAssertion(result.output), ...(record.category === "PGTAP" ? { ...pgTapFailureAssertions(result.output), ...proofComparisonValues(result.output) } : {}) };
    if (record.category === "PGTAP") record.counts = pgTapCounts(result.output, record.expectedAssertions ?? null);
    const phase = proofPhase(result.output).phase;
    const location = proofLocation(result.output);
    const missingFunction = proofMissingFunction(result.output).missingFunction;
    record.reason = `step=${record.category ?? "SQL_PROOF"}; command exited with ${result.code}${result.signal ? ` (${result.signal})` : ""}${result.timedOut ? "; timeout=true" : ""}${result.outputTruncated ? "; output_truncated=true" : ""}; category=${failure.category}; origin=${failure.origin}${failure.sqlstate ? `; sqlstate=${failure.sqlstate}` : ""}${phase ? `; phase=${phase}` : ""}${location.position ? `; position=${location.position}` : ""}${location.internalPosition ? `; internal_position=${location.internalPosition}` : ""}${location.line ? `; line=${location.line}` : ""}${location.functionLine ? `; function_line=${location.functionLine}` : ""}${missingFunction ? `; missing_function=${missingFunction}` : ""}; diagnostic=${sanitizeProofFailureExcerpt(result.output)}`;
    throw new Error(record.reason);
  }
  try {
    record.status = "INTEGRATION_PROOF";
    record.outcome = "PASS";
    record.details = validate(result.output);
    if (record.category === "PGTAP" && record.details) {
      record.counts = {
        planned: record.details.planned ?? record.expectedAssertions ?? null,
        executed: record.details.executed ?? null,
        passed: record.details.passed ?? null,
        failed: record.details.failures ?? 0,
      };
    }
  } catch (error) {
    record.status = "INTEGRATION_PROOF";
    record.outcome = "FAIL";
    const diagnostic = error instanceof Error ? error.message : String(error);
    record.failure = { ...classifyProofFailure({ ...result, diagnostic }), ...proofPhase(`${result.output}\n${diagnostic}`), ...proofLocation(`${result.output}\n${diagnostic}`), ...proofConstraint(`${result.output}\n${diagnostic}`), ...proofErrorCode(`${result.output}\n${diagnostic}`), ...proofRoutine(`${result.output}\n${diagnostic}`), ...proofExpectedErrorAssertion(`${result.output}\n${diagnostic}`), ...(record.category === "PGTAP" ? { ...pgTapFailureAssertions(result.output), ...proofComparisonValues(result.output) } : {}) };
    if (record.category === "PGTAP") record.counts = pgTapCounts(result.output, record.expectedAssertions ?? null);
    const location = proofLocation(`${result.output}\n${diagnostic}`);
    record.reason = `step=${record.category ?? "SQL_PROOF"}; category=${record.failure.category}; origin=${record.failure.origin}${record.failure.sqlstate ? `; sqlstate=${record.failure.sqlstate}` : ""}${record.failure.phase ? `; phase=${record.failure.phase}` : ""}${location.position ? `; position=${location.position}` : ""}${location.internalPosition ? `; internal_position=${location.internalPosition}` : ""}${location.line ? `; line=${location.line}` : ""}${location.functionLine ? `; function_line=${location.functionLine}` : ""}; diagnostic=${sanitizeProofFailureExcerpt(`${result.output}\n${diagnostic}`)}`;
    throw new Error(record.reason);
  }
}

export function buildSqlInvestigationFailures(records = []) {
  return records.filter((record) => record.outcome === "FAIL").map((record) => {
    const signature = {
      phase: record.failure?.phase ?? record.category ?? "sql-proof",
      file: record.path,
      category: record.failure?.category ?? "UNKNOWN",
      sqlstate: record.failure?.sqlstate ?? null,
      errorCode: record.failure?.errorCode ?? null,
      constraint: record.failure?.constraint ?? null,
      failedAssertions: record.failure?.failedAssertions ?? null,
    };
    return { signature, signatureId: createInvestigationSignatureId(signature) };
  });
}

async function runProof(record, command, args, validate, commandRunner = runCommand) {
  const startedAt = Date.now();
  let result;
  try {
    result = await commandRunner(command, args, { logName: record.path.replaceAll("/", "__").replaceAll(".", "_") });
  } catch (error) {
    record.durationMs = Date.now() - startedAt;
    record.status = "DB_SEMANTICS_NOT_EXECUTED";
    record.outcome = "FAIL";
    record.failure = { category: "COMMAND_START_FAILED", origin: "PROCESS", sqlstate: null };
    record.reason = `step=${record.category ?? "SQL_PROOF"}; category=COMMAND_START_FAILED; origin=PROCESS; code=${error?.code ?? error?.name ?? "unknown"}`;
    throw new Error(`${record.path}: ${record.reason}`);
  }
  record.durationMs = Date.now() - startedAt;
  try {
    attestProofResult(record, result, validate);
  } catch (error) {
    if (record.category === "PGTAP" && result.code !== 0 && commandRunner === runCommand) {
      try {
        const diagnosticEnvironment = trustedCommandEnvironment(process.env, [psqlCommand()]);
        const dbUrl = resolveLocalDbUrl();
        const install = await commandRunner(psqlCommand(), pgtapInstallArgs(dbUrl), {
          env: diagnosticEnvironment,
          logName: `${record.path.replaceAll("/", "__").replaceAll(".", "_")}__pgtap_diagnostic_install`,
        });
        if (install.code !== 0) throw new Error("PGTAP_DIAGNOSTIC_EXTENSION_INSTALL_FAILED");
        const runtimeSchema = await commandRunner(psqlCommand(), pgtapRuntimeSchemaQueryArgs(dbUrl), {
          env: diagnosticEnvironment,
          logName: `${record.path.replaceAll("/", "__").replaceAll(".", "_")}__pgtap_runtime`,
        });
        const pgtapSchema = parsePgtapRuntimeSchema(runtimeSchema.output, runtimeSchema.code);
        const diagnostic = await commandRunner(psqlCommand(), pgtapDiagnosticArgsForSchema(record.path, dbUrl, pgtapSchema), {
          env: diagnosticEnvironment,
          logName: `${record.path.replaceAll("/", "__").replaceAll(".", "_")}__diagnostic`,
        });
        record.failure = { ...record.failure, pgtapRuntimeSchema: pgtapSchema };
        if (diagnostic.code !== 0) {
          const safeDiagnostic = sanitizeProofFailureExcerpt(diagnostic.output);
          record.failure = mergeSqlProofDiagnosticFailure(record.failure, { ...diagnostic, diagnostic: safeDiagnostic });
          record.reason = `${record.reason}; diagnostic_replay=${safeDiagnostic}`;
        }
      } catch (diagnosticError) {
        // Keep the original pg_prove failure when a verbose psql replay cannot run.
        const code = String(diagnosticError?.message ?? "");
        if (["PGTAP_RUNTIME_INSPECTION_FAILED", "PGTAP_EXTENSION_OR_PLAN_MISSING", "PGTAP_RUNTIME_SCHEMA_AMBIGUOUS"].includes(code)) {
          record.failure = { ...record.failure, diagnosticRuntime: code };
          record.reason = `${record.reason}; diagnostic_runtime=${code}`;
        }
      }
    }
    throw new Error(`${record.path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function writeReport(report) {
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(evidencePath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

export async function runSupabaseSqlProof({ sha, run = true, commandRunner = runCommand, writeReportImpl = writeReport, targets = null } = {}) {
  const candidate = candidateSha(sha);
  const priorStages = readExistingWorkflowStages(candidate, evidencePath);
  const report = createEvidenceReport(candidate, { inventorySqlProofs, prioritizePaths, baseRecord, migrationEvidence });
  if (priorStages.length > 0) report.workflowStages = WORKFLOW_STAGES.map((stage) => priorStages.find((entry) => entry.stage === stage) ?? stageRecord(stage));
  const configuredTargets = Array.isArray(targets)
    ? targets
    : String(process.env.CMM_SUPABASE_SQL_TARGETS ?? "").trim() === ""
      ? []
      : String(process.env.CMM_SUPABASE_SQL_TARGETS).split(",");
  const rawRequestedTargets = configuredTargets.map((value) => String(value ?? "").trim());
  if (rawRequestedTargets.length > 0 && rawRequestedTargets.some((value) => value === "")) {
    throw new Error("SQL proof target list contains an empty entry.");
  }
  const requestedTargets = rawRequestedTargets.map(normalizePath).filter(Boolean);
  if (requestedTargets.length > 0) {
    const uniqueTargets = [...new Set(requestedTargets)];
    const requestedSet = new Set(uniqueTargets);
    const inventory = inventorySqlProofs();
    const knownPaths = new Set([...inventory.pgtap, ...inventory.contracts, ...inventory.multisession]);
    const unknown = requestedTargets.filter((target) => !knownPaths.has(target));
    if (unknown.length > 0) {
      throw new Error(`Unknown SQL proof target(s): ${unknown.join(", ")}`);
    }
    report.selectionMode = "targeted";
    report.selectedTargets = uniqueTargets;
    report.records = report.records.filter((record) => requestedSet.has(record.path));
  } else {
    report.selectionMode = "full";
  }
  const records = report.records;
  if (!run) {
    writeReportImpl(report);
    return report;
  }
  if (commandRunner === runCommand) assertEphemeralSupabaseTestEnvironment();
  const unregistered = records.filter((record) => record.category === "UNREGISTERED_SQL_PROOF").map((record) => record.path);
  if (unregistered.length > 0) {
    report.outcome = "FAIL";
    report.firstFailure = { stage: "inventory", file: unregistered[0], category: "UNREGISTERED_SQL_PROOF", origin: "STATIC_INVENTORY" };
    writeReportImpl(report);
    throw new Error(`Unregistered SQL proof files: ${unregistered.join(", ")}`);
  }

  const failures = [];
  const networkArgs = supabaseNetworkArgs();
  let localDbUrl = null;
  let pgtapRuntimeSchema = null;
  if (commandRunner === runCommand && records.some((record) => record.category === "PGTAP")) {
    localDbUrl = resolveLocalDbUrl();
    const environment = trustedCommandEnvironment(process.env, [psqlCommand()]);
    const install = await commandRunner(psqlCommand(), pgtapInstallArgs(localDbUrl), {
      env: environment,
      logName: "pgtap_runtime_install",
    });
    if (install.code !== 0) throw new Error("PGTAP_RUNTIME_INSTALL_FAILED");
    const runtimeSchema = await commandRunner(psqlCommand(), pgtapRuntimeSchemaQueryArgs(localDbUrl), {
      env: environment,
      logName: "pgtap_runtime_schema",
    });
    pgtapRuntimeSchema = parsePgtapRuntimeSchema(runtimeSchema.output, runtimeSchema.code);
  }
  for (const record of records) {
    try {
      if (record.category === "PGTAP") {
        if (pgtapRuntimeSchema) record.pgtapRuntimeSchema = pgtapRuntimeSchema;
        const sql = readFileSync(resolve(repositoryRoot, record.path), "utf8");
        const expectedPlan = extractPlan(sql);
        record.expectedAssertions = expectedPlan;
        await runProof(record, commandName(), ["test", "db", "--workdir", "apps/web", "--local", ...networkArgs, "--debug", pgtapCliPath(record.path)], (output) => parsePgTapOutput(output, expectedPlan), commandRunner);
      } else if (record.category === "SQL_CONTRACT") {
        const sql = readFileSync(resolve(repositoryRoot, record.path), "utf8");
        const marker = CONTRACT_MARKERS.get(record.path);
        record.expectedMarker = sanitizePublicEvidenceText(marker);
        try {
          validateSqlContractMarkerPlacement(sql, marker);
        } catch (error) {
          record.status = "DB_SEMANTICS_NOT_EXECUTED";
          record.outcome = "FAIL";
          record.reason = sanitizePublicEvidenceText(error instanceof Error ? error.message : String(error));
          throw new Error(`${record.path}: ${record.reason}`);
        }
        if (commandRunner === runCommand) {
          localDbUrl ??= resolveLocalDbUrl();
        }
        const sqlCommand = commandRunner === runCommand ? psqlCommand() : commandName();
        const sqlArgs = commandRunner === runCommand
          ? ["-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-f", resolve(repositoryRoot, record.path), localDbUrl]
          : ["db", "query", "--workdir", "apps/web", "--local", ...networkArgs, sql];
        await runProof(record, sqlCommand, sqlArgs, (output) => {
          if (!output.includes(marker)) throw new Error("completion marker is absent from the PostgreSQL output");
          return { marker: sanitizePublicEvidenceText(marker) };
        }, commandRunner);
      } else if (record.category === "MULTISESSION") {
        const expectedOutput = MULTISESSION_PROOFS.get(record.path);
        await runProof(record, process.execPath, [record.path], (output) => {
          if (!expectedOutput.test(output)) throw new Error("completion marker is absent from the multi-session output");
          return { marker: sanitizePublicEvidenceText(expectedOutput.source) };
        }, commandRunner);
      }
    } catch (error) {
      failures.push(error);
      if (!report.firstFailure) {
        report.firstFailure = {
          stage: record.category ?? "SQL_PROOF",
          file: record.path,
          category: record.failure?.category ?? "PROOF_VALIDATION_FAILED",
          origin: record.failure?.origin ?? "UNPROVEN",
          ...(record.failure?.sqlstate ? { sqlstate: record.failure.sqlstate } : {}),
          ...(record.failure?.phase ? { phase: record.failure.phase } : {}),
          ...(record.failure?.constraint ? { constraint: record.failure.constraint } : {}),
          ...(record.failure?.errorCode ? { errorCode: record.failure.errorCode } : {}),
          ...(record.failure?.routine ? { routine: record.failure.routine } : {}),
          ...(record.failure?.failedAssertions ? { failedAssertions: record.failure.failedAssertions } : {}),
          ...(record.counts ? { counts: record.counts } : {}),
          evidenceArtifact: record.evidenceArtifact ?? EVIDENCE_ARTIFACT,
        };
      }
    }
  }

  const slowThresholdMs = Number(process.env.CMM_SQL_REGRESSION_THRESHOLD_MS ?? 30_000);
  const baselineDurationsMs = loadTimingBaseline();
  report.timingSummary = summarizeTimings(
    records.map((record) => ({
      name: record.path,
      category: record.category,
      outcome: record.outcome,
      durationMs: record.durationMs ?? 0,
    })),
    { slowThresholdMs, baselineDurationsMs },
  );
  if (commandRunner === runCommand && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `${formatTimingMarkdown("Supabase SQL & Concurrency Proof Timings", report.timingSummary)}\n`,
      "utf8",
    );
  }

  if (failures.length > 0) {
    report.outcome = "FAIL";
    writeReportImpl(report);
    if (commandRunner === runCommand && process.env.GITHUB_ACTIONS !== "true" && process.env.CI !== "true") {
      try {
        const failedRecords = records.filter((record) => record.outcome === "FAIL");
        recordInvestigationAttempts({
          repositoryRoot,
          candidateIdentity: resolveInvestigationCandidateIdentity({ repositoryRoot, candidateSha: candidate, candidateScope: "WORKTREE_LIVE" }),
          failures: buildSqlInvestigationFailures(failedRecords),
          relevantFiles: failedRecords.map((record) => record.path),
          result: "FAIL",
          nextAction: "Resolve database or environment setup failures first; then reproduce only the selected SQL proof.",
        });
      } catch (error) {
        console.error(`[supabase-sql] local investigation state unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
    throw failures[0];
  }
  report.outcome = "PASS";
  writeReportImpl(report);
  return report;
}

export function formatSqlProofFailureSummary(report, { maxFailures = 10 } = {}) {
  if (!report || typeof report !== "object") return null;
  const failedRecords = Array.isArray(report.records)
    ? report.records.filter((record) => record?.outcome === "FAIL")
    : [];
  const entries = failedRecords.length > 0
    ? failedRecords
    : (report.firstFailure ? [{ path: report.firstFailure.file, ...report.firstFailure }] : []);
  if (entries.length === 0) return null;
  const bounded = entries.slice(0, Math.max(1, maxFailures));
  const lines = bounded.map((record, index) => {
    const failure = record.failure ?? record;
    const redactField = (value, maxLength) => sanitizePublicEvidenceText(String(value ?? ""))
      .replace(/\b(?:token|secret|password|authorization|bearer|apikey)\s*[:=]\s*[^\s,;]+/gi, "<redacted>")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, maxLength);
    const fields = [
      `file=${redactField(record.path ?? record.file ?? "unknown", 140)}`,
      failure.category ? `category=${failure.category}` : null,
      failure.phase ? `phase=${failure.phase}` : null,
      failure.sqlstate ? `sqlstate=${failure.sqlstate}` : null,
      failure.sourceLine ?? failure.line ? `line=${failure.sourceLine ?? failure.line}` : null,
      failure.constraint ? `constraint=${redactField(failure.constraint, 80)}` : null,
      failure.routine ?? failure.missingFunction
        ? `routine=${redactField(failure.routine ?? failure.missingFunction, 80)}`
        : null,
      record.counts
        ? `counts=${record.counts.passed ?? 0}/${record.counts.executed ?? 0}(planned=${record.counts.planned ?? "?"},failed=${record.counts.failed ?? 0})`
        : null,
      Array.isArray(failure.failedAssertions) && failure.failedAssertions.length > 0
        ? `assertions=${failure.failedAssertions.slice(0, 10).join(",")}`
        : null,
      `artifact=${record.evidenceArtifact ?? EVIDENCE_ARTIFACT}`,
    ].filter(Boolean);
    return `SUPABASE_SQL_FAILURE[${index + 1}/${entries.length}]: ${fields.join(" ")}`;
  });
  if (entries.length > bounded.length) {
    lines.push(`SUPABASE_SQL_FAILURE_TRUNCATED: omitted=${entries.length - bounded.length} artifact=${EVIDENCE_ARTIFACT}`);
  }
  return lines.join("\n");
}

export async function main(
  run = runSupabaseSqlProof,
  { readReport = () => JSON.parse(readFileSync(evidencePath, "utf8")) } = {},
) {
  try {
    const createReport = (candidate) => createEvidenceReport(candidate, { inventorySqlProofs, prioritizePaths, baseRecord, migrationEvidence });
    if (process.argv.includes("--initialize-workflow-evidence")) return initializeWorkflowEvidence({ candidateSha, createEvidenceReport: createReport, writeReport });
    if (process.argv.includes("--reset-canonical-db")) return await runCanonicalReset({ assertEphemeralSupabaseTestEnvironment, candidateSha, evidencePath, runCommand, commandName, writeReport });
    if (process.argv.includes("--verify-canonical-schema-seed")) return await verifyCanonicalSchemaSeed({ assertEphemeralSupabaseTestEnvironment, candidateSha, evidencePath, runCommand, commandName, writeReport, networkArgs: supabaseNetworkArgs });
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

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().then((exitCode) => {
    process.exitCode = exitCode;
  }).catch((error) => {
    process.exitCode = reportMainRejection(error);
  });
}
