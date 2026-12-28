import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CMM_LEAFLET_MAP_OPTIONS } from "./leaflet-config";

const leafletMapConsumers = [
  "../actions/action-day-route-map.tsx",
  "../actions/action-drawing-map.tsx",
  "../actions/actions-map-canvas-view.tsx",
  "../actions/action-declaration/operational-route-map.tsx",
  "../actions/action-declaration/before/terrain-map-canvas.tsx",
  "./territory-map-comparison-cards.tsx",
  "../missions/mission-map.tsx",
  "../sections/rubriques/compost/compost-map-canvas.tsx",
  "../sections/rubriques/route/components/route-map-canvas.tsx",
  "../sections/rubriques/annuaire/annuaire-map-canvas.tsx",
  "../spogomi/spogomi-location-map.tsx",
  "../spogomi/spogomi-official-route-map.tsx",
];

describe("shared Leaflet interaction configuration", () => {
  it("sets the progressive zoom targets centrally", () => {
    expect(CMM_LEAFLET_MAP_OPTIONS).toEqual({
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 120,
      wheelDebounceTime: 40,
      zoomAnimation: true,
    });
  });

  it("is applied to every Web Leaflet map container", () => {
    for (const consumer of leafletMapConsumers) {
      const source = readFileSync(new URL(consumer, import.meta.url), "utf8");
      const mapOpenings = source.match(/<MapContainer\b[\s\S]*?>/g) ?? [];

      expect(mapOpenings, consumer).toHaveLength(1);
      expect(mapOpenings[0], consumer).toContain("{...CMM_LEAFLET_MAP_OPTIONS}");
      expect(source, consumer).toContain(
        'import { CMM_LEAFLET_MAP_OPTIONS } from "@/components/maps/leaflet-config";',
      );
    }
  });
});
