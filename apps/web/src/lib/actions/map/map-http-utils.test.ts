import { describe, expect, it } from "vitest";
import { buildActionDataContract } from "@/lib/actions/contracts/contract-model";
import type { ActionMapItem } from "@/lib/actions/types";
import type { MapViewportState } from "@/lib/geo/map-viewport";
import { filterMapItemsByViewport } from "./map-http-utils";

function item(id: string, latitude: number | null, longitude: number | null): ActionMapItem {
  return {
    id,
    action_date: "2026-11-26",
    location_label: "Parc",
    latitude,
    longitude,
    waste_kg: null,
    cigarette_butts: null,
    waste_pollution_score: null,
    cigarette_butts_pollution_score: null,
    post_action_pollution_score: null,
    collectors_count: null,
    status: "approved",
    created_by_clerk_id: null,
  };
}

const viewport: MapViewportState = {
  center: [48.5, 2.5],
  zoom: 10,
  bounds: { south: 48, west: 2, north: 49, east: 3 },
};

describe("filterMapItemsByViewport", () => {
  it("keeps the full source list when no viewport filter is requested", () => {
    const items = [item("missing", null, null), item("partial", 48.5, null)];

    expect(filterMapItemsByViewport(items, null)).toBe(items);
  });

  it("includes only complete coordinates inside the requested viewport", () => {
    const items = [
      item("inside", 48.5, 2.5),
      item("missing", null, null),
      item("partial", 48.5, null),
      item("invalid", 91, 2.5),
      item("outside", 48.5, 3.1),
    ];

    expect(filterMapItemsByViewport(items, viewport).map(({ id }) => id)).toEqual(["inside"]);
  });

  it("matches markers and geometries in a wrapped viewport around the antimeridian", () => {
    const wrapped: MapViewportState = {
      center: [0, -180], zoom: 8,
      bounds: { south: -1, west: 179, north: 1, east: -179 },
    };
    const route = item("route", null, null);
    route.contract = buildActionDataContract({
      id: "route", type: "action", status: "approved", source: "actions",
      observedAt: "2026-11-26T12:00:00.000Z", locationLabel: "Route",
      latitude: null, longitude: null, derivedGeometryKind: "polyline",
      derivedGeometryGeoJson: JSON.stringify({
        type: "LineString", coordinates: [[179.5, 0], [-179.5, 0]],
      }), geometryConfidence: 1, geometrySource: "manual",
    });

    expect(filterMapItemsByViewport([
      item("east", 0, 179.5), item("west", 0, -179.5), item("outside", 0, 0), route,
    ], wrapped).map(({ id }) => id)).toEqual(["east", "west", "route"]);
  });

  it("keeps a declared zone without point coordinates when its extent overlaps the viewport", () => {
    const area = item("area", null, null);
    area.contract = buildActionDataContract({
      id: "area",
      type: "clean_place",
      status: "approved",
      source: "trash_spotter_spots",
      observedAt: "2026-11-26T12:00:00.000Z",
      locationLabel: "Parc",
      latitude: null,
      longitude: null,
      derivedGeometryKind: "polygon",
      derivedGeometryGeoJson: JSON.stringify({
        type: "Polygon",
        coordinates: [[[2.8, 47.9], [2.8, 48.2], [3.2, 48.2], [3.2, 47.9], [2.8, 47.9]]],
      }),
      geometryConfidence: 1,
      geometrySource: "manual",
    });

    expect(filterMapItemsByViewport([area], viewport).map(({ id }) => id)).toEqual(["area"]);
  });
});
