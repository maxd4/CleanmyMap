import type { ActionRow } from "@/types/database";

export function buildActionUpdateCurrent(overrides: Partial<ActionRow> = {}): ActionRow {
  return {
    id: "action-42",
    created_at: "2026-09-15T09:00:00.000Z",
    updated_at: "2026-09-15T09:00:00.000Z",
    created_by_clerk_id: "creator-1",
    actor_name: "Test",
    organizer_type: null,
    action_date: "2026-09-20",
    location_label: "Paris",
    department_code: null,
    department_name: null,
    latitude: null,
    longitude: null,
    derived_geometry_kind: "point",
    derived_geometry_geojson: null,
    geometry_confidence: null,
    waste_kg: null,
    cigarette_butts: null,
    volunteers_count: 1,
    duration_minutes: 30,
    event_start_time: "09:00:00",
    event_end_time: "10:00:00",
    notes: "",
    status: "pending",
    published_at: null,
    action_phase: "pre_action",
    preparation_data: {},
    ...overrides,
  };
}

export function buildActionUpdateCurrentWithPreparation(
  preparationData: ActionRow["preparation_data"],
  overrides: Partial<ActionRow> = {},
): ActionRow {
  return buildActionUpdateCurrent({ preparation_data: preparationData, ...overrides });
}
