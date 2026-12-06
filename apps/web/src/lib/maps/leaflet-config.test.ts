import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CMM_LEAFLET_MAP_OPTIONS } from "./leaflet-config";

const leafletMapConsumers = [
  "../../components/actions/action-drawing-map.tsx",
  "../../components/actions/actions-map-canvas-view.tsx",
  "../../components/actions/action-declaration/operational-route-map.tsx",
  "../../components/actions/action-declaration/before/terrain-map-canvas.tsx",
  "../../components/maps/territory-map-comparison-cards.tsx",
  "../../components/missions/mission-map.tsx",
  "../../components/sections/rubriques/compost/compost-map-canvas.tsx",
  "../../components/sections/rubriques/route/components/route-map.tsx",
  "../../components/sections/rubriques/annuaire/annuaire-map-canvas.tsx",
  "../../components/spogomi/spogomi-location-map.tsx",
  "../../components/spogomi/spogomi-official-route-map.tsx",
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
        'import { CMM_LEAFLET_MAP_OPTIONS } from "@/lib/maps/leaflet-config";',
      );
    }
  });
});
