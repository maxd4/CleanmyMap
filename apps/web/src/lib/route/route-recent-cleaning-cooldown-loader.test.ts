import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPublicCompletedActionRouteGeometries } from "@/lib/actions/store";
import { loadRouteRecentCleaningCooldownHistory } from "./route-recent-cleaning-cooldown-loader";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/actions/store", () => ({ fetchPublicCompletedActionRouteGeometries: vi.fn() }));

const fetchRoutes = vi.mocked(fetchPublicCompletedActionRouteGeometries);

describe("loadRouteRecentCleaningCooldownHistory", () => {
  beforeEach(() => vi.clearAllMocks());

  it("loads a bounded date window and maps only valid observed line geometry", async () => {
    fetchRoutes.mockResolvedValue({
      isTruncated: false,
      rows: [
        {
          id: "route-1",
          action_date: "2026-12-17",
          derived_geometry_kind: "polyline",
          derived_geometry_geojson: JSON.stringify({
            type: "LineString",
            coordinates: [[2.3522, 48.8566], [2.3622, 48.8566]],
          }),
          geometry_source: "gps_tracking",
        },
        {
          id: "route-2",
          action_date: "2026-12-18",
          derived_geometry_kind: "polyline",
          derived_geometry_geojson: null,
          geometry_source: "gpx_import",
        },
      ] as never,
    });

    const history = await loadRouteRecentCleaningCooldownHistory({} as never, "2026-12-27T12:00:00.000Z");

    expect(fetchRoutes).toHaveBeenCalledWith({}, {
      floorDate: "2026-11-27",
      ceilingDate: "2026-12-28",
      limit: 250,
    });
    expect(history).toEqual({
      routes: [{ actionDate: "2026-12-17", segments: [[
        [48.8566, 2.3522],
        [48.8566, 2.3622],
      ]] }],
      sourceStatus: "partial",
      sourceRouteCount: 1,
    });
  });

  it("marks a truncated public completed-action source partial", async () => {
    fetchRoutes.mockResolvedValue({ rows: [], isTruncated: true });

    await expect(loadRouteRecentCleaningCooldownHistory({} as never, "2026-12-27T12:00:00.000Z"))
      .resolves.toMatchObject({ routes: [], sourceStatus: "partial" });
  });

  it("fails closed when the action route source is unavailable", async () => {
    fetchRoutes.mockRejectedValue(new Error("source unavailable"));

    await expect(loadRouteRecentCleaningCooldownHistory({} as never, "2026-12-27T12:00:00.000Z"))
      .resolves.toEqual({ routes: [], sourceStatus: "unavailable", sourceRouteCount: 0 });
  });
});
