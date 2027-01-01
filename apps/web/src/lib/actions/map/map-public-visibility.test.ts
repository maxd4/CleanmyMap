import { describe, expect, it } from "vitest";
import { buildActionDataContract } from "../contracts/contract-model";
import { isPublicMapContract } from "./map-route";
import { mapFeedRowsToPublicContracts, type ActionsMapFeedRow } from "./map-http-contracts";

const now = new Date("2027-01-01T12:00:00.000Z");

function feedRow(overrides: Partial<ActionsMapFeedRow> = {}): ActionsMapFeedRow {
  return {
    source: "actions",
    entity_type: "action",
    id: "action-1",
    created_at: "2027-01-01T10:00:00.000Z",
    updated_at: "2027-01-01T10:00:00.000Z",
    status: "pending",
    observed_at: "2999-01-02",
    action_phase: "pre_action",
    published_at: "2026-12-01T00:00:00.000Z",
    action_timezone: "Europe/Paris",
    event_start_at: "2999-01-02T10:00:00.000Z",
    event_start_time: "11:00:00",
    event_end_time: "12:00:00",
    department_code: "75",
    department_name: "Paris",
    location_label: "Paris",
    latitude: 48.8566,
    longitude: 2.3522,
    waste_kg: null,
    cigarette_butts: null,
    volunteers_count: null,
    duration_minutes: null,
    notes: "public notes",
    derived_geometry_kind: "point",
    derived_geometry_geojson: null,
    geometry_confidence: 1,
    geometry_source: "fallback_point",
    action_context: "citizen",
    action_context_source: "explicit",
    school_context_confirmed: false,
    ...overrides,
  };
}

function apiContract(overrides: Record<string, unknown> = {}) {
  return buildActionDataContract({
    id: "action-1",
    type: "action",
    status: "pending",
    source: "actions",
    actionPhase: "pre_action",
    publishedAt: "2026-12-01T00:00:00.000Z",
    actionContext: "citizen",
    observedAt: "2999-01-02",
    eventStartAt: "2999-01-02T10:00:00.000Z",
    actionTimezone: "Europe/Paris",
    locationLabel: "Paris",
    latitude: 48.8566,
    longitude: 2.3522,
    ...overrides,
  });
}

describe("public map visibility parity", () => {
  it("includes a published future non-school pre-action and projects pending as approved on both paths", () => {
    const api = apiContract();
    const rpc = mapFeedRowsToPublicContracts([feedRow()], now);

    expect(isPublicMapContract(api, now)).toBe(true);
    expect(api.status).toBe("pending");
    expect(rpc).toHaveLength(1);
    expect(rpc[0]).toMatchObject({ status: "approved", publishedAt: "2026-12-01T00:00:00.000Z" });
    expect(rpc[0].dates.eventStartAt).toBe("2999-01-02T10:00:00.000Z");
    expect(rpc[0].location.departmentCode).toBe("75");
  });

  it.each([
    ["school", feedRow({ action_context: "school" })],
    ["unpublished", feedRow({ published_at: null })],
    ["rejected", feedRow({ status: "rejected" })],
    ["not future", feedRow({ observed_at: "2026-12-30", event_start_at: "2026-12-30T10:00:00.000Z" })],
  ])("excludes %s consistently", (_label, row) => {
    const contract = apiContract({
      actionContext: row.action_context ?? "citizen",
      publishedAt: row.published_at,
      status: row.status,
      observedAt: row.observed_at,
      eventStartAt: row.event_start_at,
    });
    expect(isPublicMapContract(contract, now)).toBe(false);
    expect(mapFeedRowsToPublicContracts([row], now)).toEqual([]);
  });

  it("keeps approved completed actions public and does not expose private source identifiers", () => {
    const completed = feedRow({ status: "approved", action_phase: "post_action_complete", published_at: null });
    const [contract] = mapFeedRowsToPublicContracts([completed], now);

    expect(isPublicMapContract(apiContract({ status: "approved", actionPhase: "post_action_complete" }), now)).toBe(true);
    expect(contract.status).toBe("approved");
    expect(contract.createdByClerkId).toBeNull();
    expect(contract.metadata.preparationData).toBeNull();
    expect(JSON.stringify(contract)).not.toMatch(/ownerOnly|privateFixture/);
  });
});
