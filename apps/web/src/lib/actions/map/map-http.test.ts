import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => vi.fn());
const fetchPublicCompletedActionIdsMock = vi.hoisted(() => vi.fn());
const getSupabaseBrowserClientMock = vi.hoisted(() => vi.fn(() => ({ rpc: rpcMock })));

vi.mock("@/lib/supabase/client", () => ({ getSupabaseBrowserClient: getSupabaseBrowserClientMock }));
vi.mock("../persistence/queries", () => ({ fetchPublicCompletedActionIds: fetchPublicCompletedActionIdsMock }));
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
    fetchPublicCompletedActionIdsMock.mockResolvedValue(["completed"]);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("keeps the public API as the fast path without invoking the RPC", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ status: "ok", count: 1, items: [publicMapItem("api", "post_action_complete")] }),
    } as Response);

    const response = await fetchMapActions({ types: "action" });

    expect(response.items.map((item) => item.id)).toEqual(["api"]);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("surfaces an RPC failure after the API fast path fails", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("API unavailable"));
    rpcMock.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "RPC unavailable" } });

    await expect(fetchMapActions({ types: "action" })).rejects.toMatchObject({ code: "PGRST202" });
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it("uses the canonical completed-action query to filter the direct RPC fallback", async () => {
    const response = await fetchMapActions({ observedOnly: true, limit: 220, days: 365, types: "action" });

    expect(fetchPublicCompletedActionIdsMock).toHaveBeenCalledWith(
      { rpc: rpcMock },
      expect.objectContaining({
        actionIds: ["completed", "same-day-pre-action", "past-pre-action"],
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
    expect(fetchPublicCompletedActionIdsMock).not.toHaveBeenCalled();
  });

  it("keeps the activity fallback empty when Supabase returns no eligible identifiers", async () => {
    fetchPublicCompletedActionIdsMock.mockResolvedValue([]);

    const response = await fetchMapActions({ observedOnly: true, limit: 220, days: 365, types: "action" });

    expect(response.items).toEqual([]);
    expect(fetchPublicCompletedActionIdsMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces eligibility query failures instead of reporting a false empty activity state", async () => {
    fetchPublicCompletedActionIdsMock.mockRejectedValue(new Error("eligibility lookup failed"));

    await expect(fetchMapActions({ observedOnly: true, limit: 220, days: 365, types: "action" }))
      .rejects.toThrow("eligibility lookup failed");
  });

  it("splits a wrapped viewport into two bounded reads and merges the seam results", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input), "https://cleanmymap.test");
      calls.push(url.href);
      const easternSide = Number(url.searchParams.get("west")) > 0;
      const id = easternSide ? "east" : "west";
      return {
        ok: true,
        json: async () => ({ status: "ok", count: 1, items: [{
          ...publicMapItem(id, "post_action_complete"),
          action_date: "2026-03-01",
          latitude: 0,
          longitude: easternSide ? 179.5 : -179.5,
          contract: {
            ...publicMapItem(id, "post_action_complete").contract,
            location: { label: id, latitude: 0, longitude: easternSide ? 179.5 : -179.5 },
          },
        }], isTruncated: false, partialSource: false,
          sourceHealth: { partial: false, failedSources: [], availableSources: [], warnings: [] } }),
      } as Response;
    }));

    const response = await fetchMapActions({
      limit: 20,
      viewport: {
        center: [0, -180], zoom: 8,
        bounds: { south: -1, west: 179, north: 1, east: -179 },
      },
    });
    const segments = calls.map((call) => new URL(call).searchParams);

    expect(segments.map((query) => [query.get("west"), query.get("east")])).toEqual([
      ["179", "180"], ["-180", "-179"],
    ]);
    expect(response.items.map((item) => item.id)).toEqual(["east", "west"]);
  });
});
