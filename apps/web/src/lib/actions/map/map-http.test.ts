import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn());
const fetchActionRowsMock = vi.hoisted(() => vi.fn());
const getSupabaseBrowserClientMock = vi.hoisted(() => vi.fn(() => ({ rpc: rpcMock })));

vi.mock("@/lib/supabase/client", () => ({ getSupabaseBrowserClient: getSupabaseBrowserClientMock }));
vi.mock("../persistence/queries", () => ({ fetchActionRows: fetchActionRowsMock }));
vi.mock("../pollution/pollution-score-references", () => ({
  fetchActionPollutionScoreReferences: vi.fn().mockResolvedValue(null),
}));

import { fetchMapActions } from "./map-http";

function feedRow(id: string) {
  return {
    source: "actions",
    entity_type: "action",
    id,
    created_at: "2026-03-01T10:00:00.000Z",
    updated_at: "2026-03-01T10:00:00.000Z",
    status: "approved",
    observed_at: "2026-03-01",
    location_label: "Paris 10e",
    latitude: 48.87,
    longitude: 2.36,
    waste_kg: 1,
    cigarette_butts: 10,
    volunteers_count: 2,
    duration_minutes: 30,
    notes: null,
    derived_geometry_kind: "point",
    derived_geometry_geojson: null,
    geometry_confidence: 1,
    geometry_source: "fallback_point",
  };
}

function publicMapItem(id: string, actionPhase: "pre_action" | "post_action_complete") {
  return {
    id,
    action_date: "2026-03-01",
    location_label: "Paris 10e",
    latitude: 48.87,
    longitude: 2.36,
    status: "approved",
    record_type: "action",
    contract: {
      id,
      type: "action",
      metadata: { actionPhase },
    },
  };
}

describe("fetchMapActions observed-only contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      json: async () => null,
    }));
    rpcMock.mockResolvedValue({
      data: [feedRow("completed"), feedRow("same-day-pre-action"), feedRow("past-pre-action")],
      error: null,
    });
    fetchActionRowsMock.mockResolvedValue([{ id: "completed", action_phase: "post_action_complete" }]);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("uses the canonical completed-action query to filter the direct RPC fallback", async () => {
    const response = await fetchMapActions({ observedOnly: true, limit: 220, days: 365, types: "action" });

    expect(fetchActionRowsMock).toHaveBeenCalledWith(
      { rpc: rpcMock },
      expect.objectContaining({
        actionIds: ["completed", "same-day-pre-action", "past-pre-action"],
        status: "approved",
        requirePublicCompletedActions: true,
        floorDate: expect.any(String),
      }),
    );
    expect(response.items.map((item) => item.id)).toEqual(["completed"]);
  });

  it("filters future pre-actions from the HTTP activity projection only when requested", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "ok",
        count: 2,
        daysWindow: 365,
        items: [
          publicMapItem("completed", "post_action_complete"),
          publicMapItem("future", "pre_action"),
        ],
      }),
    } as Response);

    const generalMap = await fetchMapActions({ limit: 220, days: 365, types: "action" });
    const activityMap = await fetchMapActions({ observedOnly: true, limit: 220, days: 365, types: "action" });

    expect(generalMap.items.map((item) => item.id)).toEqual(["completed", "future"]);
    expect(activityMap.items.map((item) => item.id)).toEqual(["completed"]);
    expect(fetchActionRowsMock).not.toHaveBeenCalled();
  });
});
