import { describe, expect, it } from "vitest";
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

  it("keeps a declared zone without point coordinates when its extent overlaps the viewport", () => {
    const area = item("area", null, null);
    area.contract = {
      type: "clean_place",
      location: { latitude: null, longitude: null },
      geometry: {
        kind: "polygon",
        coordinates: [[47.9, 2.8], [48.2, 2.8], [48.2, 3.2], [47.9, 3.2]],
        geojson: "{}",
        confidence: 1,
        geometrySource: "manual",
        origin: "persisted",
      },
    } as NonNullable<ActionMapItem["contract"]>;

    expect(filterMapItemsByViewport([area], viewport).map(({ id }) => id)).toEqual(["area"]);
  });
});
