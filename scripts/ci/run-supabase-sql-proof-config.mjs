import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const evidencePath = resolve(repositoryRoot, "artifacts/ci/supabase-sql-evidence.json");
export const logDirectory = resolve(repositoryRoot, "artifacts/ci/supabase-sql");
export const pgtapDirectory = "apps/web/supabase/tests";
export const applicationContractDirectory = "apps/web/supabase/tests";
export const e2eContractDirectory = "e2e";
export const MAX_CAPTURED_PROCESS_BYTES = 1024 * 1024;
export const DEFAULT_PROCESS_TIMEOUT_MS = 8 * 60 * 1000;
export const EVIDENCE_ARTIFACT = "artifacts/ci/supabase-sql-evidence.json";

export const CONTRACT_MARKERS = new Map([
  [
    "apps/web/supabase/tests/action-participant-individual-impact-optimistic-concurrency.sql",
    "EXECUTED_DB_CONTRACT: optimistic individual-impact revision, partial PATCH, authorization withdrawal "
      + "and idempotent retry contract passed",
  ],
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

export const MULTISESSION_PROOFS = new Map([
  ["apps/web/supabase/tests/profiles-handle-concurrency.test.mjs", /EXECUTED_DB_CONTRACT: profiles\.handle authenticated two-session uniqueness race preserved both profile identities\./],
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
  [
    "e2e/external-action-sync-concurrency.mjs",
    new RegExp("EXECUTED_DB_CONTRACT: External action sync two-session revocation serialization, "
      + "out-of-order apply, idempotent retry, reservation, lock-order, expiration and "
      + "suppression idempotency contract passed\\."),
  ],
  ["e2e/external-action-sync-e2e.mjs", /EXECUTED_DB_CONTRACT: External action sync E2E PostgreSQL lifecycle passed\./],
  ["e2e/gamification-reconciliation-concurrency.mjs", /Gamification reconciliation two-session lock, CAS, atomicity and idempotence passed\./],
  ["e2e/territorial-legend-revision-concurrency.mjs", /Territorial legend monotone fact revision and stale same-day reconciliation concurrency passed\./],
  ["e2e/quiz-progression-concurrency.mjs", /Quiz progression two-session user lock and balanced milestone passed\./],
  [
    "e2e/personal-ai-write-concurrency.mjs",
    new RegExp("Personal AI owner-scoped scenario writes, concurrent budget create/update CAS, "
      + "stale delete, idempotent deletion, delete/recreate stale CAS, append-only revision "
      + "idempotency and concurrent overlap rejection passed\\."),
  ],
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
SQL_PROOF_OBJECTS.set("apps/web/supabase/tests/community-page-evaluations.pgtap.sql", [
  "public.community_bug_reports",
  "public.community_page_evaluations",
]);
