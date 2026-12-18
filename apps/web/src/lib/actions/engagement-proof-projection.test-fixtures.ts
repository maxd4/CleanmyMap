import type { RawActionRow, RawParticipantRow, RawRoleAttestationRow } from "./engagement-proof-projection.helpers";

export function makeAction(overrides: Partial<RawActionRow> = {}): RawActionRow {
  return {
    id: "action-1",
    created_at: "2026-05-10T14:00:00Z",
    action_date: "2026-05-10",
    location_label: "Canal Saint-Martin, Paris 10e",
    department_code: "75",
    department_name: "Paris",
    actor_name: "Collectif Canal Propre",
    organizer_name: "Association Canal Vivant",
    organizer_type: "association",
    action_context: "citizen",
    status: "approved",
    action_phase: "post_action_complete",
    published_at: "2026-05-10T16:00:00Z",
    cancelled_at: null,
    moderation_visibility: "visible",
    access_mode: "public",
    data_provenance: "real",
    duration_minutes: 150,
    volunteers_count: 18,
    waste_kg: 42.5,
    cigarette_butts: 3200,
    notes: null,
    preparation_data: {
      actionTitle: "Nettoyage de printemps Canal Saint-Martin",
      durationMinutesDeclared: true,
    },
    ...overrides,
  };
}

export function makeParticipant(overrides: Partial<RawParticipantRow> = {}): RawParticipantRow {
  return {
    id: "part-1",
    action_id: "action-1",
    user_id: "user-1",
    joined_at: "2026-05-10T17:00:00Z",
    created_at: "2026-05-10T17:00:00Z",
    updated_at: "2026-05-10T17:00:00Z",
    participation_status: "confirmed",
    participation_source: "post_action_claim",
    individual_waste_kg: null,
    individual_cigarette_butts_count: null,
    ...overrides,
  };
}

export function makeRoleAttestation(
  overrides: Partial<RawRoleAttestationRow> = {},
): RawRoleAttestationRow {
  return {
    id: "att-1",
    action_id: "action-1",
    user_id: "user-1",
    role_code: "group_lead",
    verification_status: "confirmed",
    decided_at: "2026-05-11T09:00:00Z",
    responsibility_provenance: "planned_assignment",
    provenance_snapshot: {},
    revision: 1,
    ...overrides,
  };
}
