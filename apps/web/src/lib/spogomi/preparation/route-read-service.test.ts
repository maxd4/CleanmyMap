import { describe, expect, it, vi } from "vitest";
import { loadSpogomiRouteByDivision } from "./route-read-service";

function route(id: string, divisionId: string | null) {
  return {
    id, event_id: "event-1", action_id: "action-1", division_id: divisionId, source: "gpx_reference" as const,
    file_name: `${id}.gpx`, point_count: 2, reference_distance_km: 1, inferred_topology: "point_to_point" as const,
    geometry_geojson: { type: "LineString" as const, coordinates: [[48, 2], [48.1, 2.1]] as [number, number][] },
    route_version: 1, last_change_reason: null, reference_media_id: null, updated_at: "now", created_at: "now",
  };
}

function client(result: { data: unknown; error: unknown }) {
  const query: Record<string, unknown> = {};
  query.select = vi.fn(() => query);
  query.eq = vi.fn(() => query);
  query.order = vi.fn(async () => result);
  return { from: vi.fn(() => query), query };
}

describe("loadSpogomiRouteByDivision", () => {
  it("loads scoped routes and chooses an exact division before a shared fallback", async () => {
    const database = client({ data: [route("shared", null), route("world", "division-world")], error: null });
    await expect(loadSpogomiRouteByDivision({ supabase: database as never, eventId: "event-1", divisionId: "division-world" })).resolves.toMatchObject({ id: "world" });
    expect(database.from).toHaveBeenCalledWith("spogomi_event_routes");
    expect(database.query.select).toHaveBeenCalledWith(expect.stringContaining("geometry_geojson"));
    expect(database.query.eq).toHaveBeenCalledWith("event_id", "event-1");
    await expect(loadSpogomiRouteByDivision({ supabase: database as never, eventId: "event-1", divisionId: "division-casual" })).resolves.toMatchObject({ id: "shared" });
  });

  it("returns null when no exact or shared route exists and propagates provider errors", async () => {
    await expect(loadSpogomiRouteByDivision({ supabase: client({ data: [], error: null }) as never, eventId: "event-1", divisionId: null })).resolves.toBeNull();
    const providerError = new Error("provider detail");
    await expect(loadSpogomiRouteByDivision({ supabase: client({ data: null, error: providerError }) as never, eventId: "event-1", divisionId: "division-world" })).rejects.toBe(providerError);
  });
});
