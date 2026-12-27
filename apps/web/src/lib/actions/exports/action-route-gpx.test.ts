import { describe, expect, it, vi } from "vitest";
import {
  ACTION_ROUTE_GPX_FILENAME,
  buildActionRouteGpxDocument,
  buildActionRouteGpxInput,
} from "./action-route-gpx";
import { parseGpxText } from "@/lib/actions/geometry/gpx";
import type { OperationalRoute } from "@/lib/route/route-operational";

const finalCoordinates: [number, number][] = [
  [48.85, 2.35],
  [48.86, 2.36],
  [48.85, 2.35],
];

const operationalRoute: OperationalRoute = {
  version: "operational-route-v1",
  initializedAt: "2026-09-16T10:00:00.000Z",
  updatedAt: "2026-09-16T10:05:00.000Z",
  source: "planner",
  state: "edited",
  plannerGroupCount: 1,
  routes: [
    {
      routeId: "planner-group-1",
      groupIndex: 1,
      geometry: {
        isLoop: true,
        origin: finalCoordinates[0]!,
        returnLeg: null,
        coordinates: finalCoordinates,
        distanceKm: 1.5,
        durationMinutes: 30,
        legs: [],
        provider: "fossgis-osrm",
        profile: "foot",
        mode: "network",
        estimated: false,
      },
      plannerTechnicalStops: [
        { id: "stop-1", label: "Stop CleanMyMap", latitude: 48.86, longitude: 2.36 },
      ],
    },
  ],
  zones: {
    departure: { label: "Départ", coordinate: finalCoordinates[0]! },
    midpoint: { label: "Mi-parcours", coordinate: [48.855, 2.355] },
    arrival: { label: "Arrivée", coordinate: finalCoordinates.at(-1)! },
  },
};

describe("action-route-gpx export adapter", () => {
  it("does not expose an export without a usable final geometry", () => {
    expect(buildActionRouteGpxInput({})).toBeNull();
    expect(
      buildActionRouteGpxInput({
        drawing: { coordinates: [[48.85, 2.35]] },
        routeTopology: "point_to_point",
      }),
    ).toBeNull();
  });

  it("uses the active manual drawing before an operational route", () => {
    const xml = buildActionRouteGpxDocument({
      operationalRoute,
      drawing: { coordinates: [[1, 1], [2, 2]] },
      departureLabel: "Départ réel",
      arrivalLabel: "Arrivée réelle",
    });

    expect(xml).toContain('lat="1" lon="1"');
    expect(xml).toContain('lat="2" lon="2"');
    expect(xml).not.toContain("Stop CleanMyMap");
    expect(xml).toContain("<name>Itinéraire CleanMyMap</name>");
    expect(xml).not.toContain("routeTargetDistance");
  });

  it("uses GPX as the active geometry before manual and operational candidates", () => {
    const xml = buildActionRouteGpxDocument({
      operationalRoute,
      drawing: { coordinates: [[48.8, 2.3], [48.81, 2.31]] },
      gpxImport: {
        source: "gpx_import",
        observedDistanceKm: 1,
        pointCount: 2,
        inferredTopology: "point_to_point",
      },
    });

    expect(xml).toContain("Tracé GPX importé");
    expect(xml).toContain('cmm:provenance version="1" intent="observed"');
    expect(xml?.match(/<type>meetingPoint<\/type>/g)).toBeNull();
    expect(xml).toContain('lat="48.8" lon="2.3"');
    expect(xml).not.toContain('lat="48.85" lon="2.35"');
    expect(xml).not.toContain('lat="48.86" lon="2.36"');
    expect(xml).not.toContain("Stop CleanMyMap");
  });

  it("exports a planned GPX import as planned and never promotes it", () => {
    const xml = buildActionRouteGpxDocument({
      drawing: { coordinates: [[48.8, 2.3], [48.81, 2.31]] },
      gpxImport: {
        source: "gpx_import",
        observedDistanceKm: 0,
        pointCount: 2,
        inferredTopology: "point_to_point",
        intent: "planned",
        provenance: "planned",
      },
    });

    expect(xml).toContain('cmm:provenance version="1" intent="planned"');
    expect(parseGpxText(xml!).provenance).toBe("planned");
  });

  it("exports a promoted GPS tracking observation without routing it", () => {
    const xml = buildActionRouteGpxDocument({
      operationalRoute,
      drawing: { coordinates: [[48.8, 2.3], [48.81, 2.31]] },
      drawingSource: "gps_tracking",
    });

    expect(xml).toContain("Trace GPS observée");
    expect(xml).toContain('lat="48.8" lon="2.3"');
    expect(xml).not.toContain('lat="48.85" lon="2.35"');
    expect(xml).not.toContain("Stop CleanMyMap");
  });

  it("exports an exploitable persisted route geometry when no operational route exists", () => {
    const xml = buildActionRouteGpxDocument({
      drawing: { coordinates: [[48.82, 2.32], [48.83, 2.33]] },
      drawingSource: "estimated_route",
      routeTopology: "point_to_point",
    });

    expect(xml).toContain("Tracé estimé CleanMyMap");
    expect(xml).toContain('cmm:provenance version="1" intent="planned"');
    expect(xml).toContain('lat="48.82" lon="2.32"');
    expect(xml).toContain('lat="48.83" lon="2.33"');
  });

  it("derives one meetingPoint for a planned manual trace without changing its geometry", () => {
    const coordinates: [number, number][] = [
      [48.82, 2.32],
      [48.83, 2.33],
      [48.84, 2.34],
    ];
    const xml = buildActionRouteGpxDocument({
      drawing: { coordinates },
      drawingSource: "manual",
      midpointLabel: "Rendez-vous choisi",
    });

    expect(xml?.match(/<type>meetingPoint<\/type>/g)).toHaveLength(1);
    expect(xml).toContain("<name>Rendez-vous choisi</name>");
    expect(parseGpxText(xml!).drawing.coordinates).toEqual(coordinates);
    expect(parseGpxText(xml!).provenance).toBe("planned");
  });

  it("keeps an explicit meeting point instead of adding a second derived waypoint", () => {
    const coordinates: [number, number][] = [[48.82, 2.32], [48.83, 2.33]];
    const xml = buildActionRouteGpxDocument({
      drawing: { coordinates },
      drawingSource: "manual",
      midpointCoordinates: { latitude: 48.821, longitude: 2.321 },
    });
    expect(xml?.match(/<type>meetingPoint<\/type>/g)).toHaveLength(1);
    expect(xml).toContain('lat="48.821" lon="2.321"');
    expect(parseGpxText(xml!).drawing.coordinates).toEqual(coordinates);
  });

  it("emits one meetingPoint waypoint from the final operational geometry", () => {
    const xml = buildActionRouteGpxDocument({ operationalRoute });

    expect(xml?.match(/<type>meetingPoint<\/type>/g)).toHaveLength(1);
    expect(xml).not.toContain("<type>midpoint</type>");
  });

  it("keeps multiple final operational routes as separate GPX tracks", () => {
    const second = structuredClone(operationalRoute.routes[0]!);
    second.routeId = "planner-group-2";
    second.groupIndex = 2;
    second.geometry.coordinates = [[48.9, 2.4], [48.91, 2.41]];
    second.geometry.isLoop = false;
    second.geometry.origin = [48.9, 2.4];

    const xml = buildActionRouteGpxDocument({
      operationalRoute: {
        ...operationalRoute,
        plannerGroupCount: 2,
        routes: [operationalRoute.routes[0]!, second],
      },
    });

    expect(xml?.match(/<trk>/g)).toHaveLength(2);
    expect(xml?.match(/<type>meetingPoint<\/type>/g)).toHaveLength(2);
    expect(xml).toContain('lat="48.9" lon="2.4"');
    expect(xml).toContain('lat="48.91" lon="2.41"');
    expect(xml).not.toContain('lon="2.35"></trkpt>\n        <trkpt lat="48.9"');
    expect(parseGpxText(xml!).provenance).toBe("planned");
  });

  it("keeps fallback and GPX import sources identifiable without routing", () => {
    const fallbackXml = buildActionRouteGpxDocument({
      operationalRoute: {
        ...operationalRoute,
        routes: operationalRoute.routes.map((route) => ({
          ...route,
          geometry: { ...route.geometry, mode: "fallback", estimated: true, provider: "none" },
        })),
      },
    });
    const importedXml = buildActionRouteGpxDocument({
      drawing: { coordinates: [[48.85, 2.35], [48.87, 2.37]] },
      gpxImport: {
        source: "gpx_import",
        observedDistanceKm: 2,
        pointCount: 2,
        inferredTopology: "point_to_point",
      },
      routeTopology: "point_to_point",
    });

    expect(fallbackXml).toContain("Tracé estimé CleanMyMap");
    expect(importedXml).toContain("Tracé GPX importé");
    expect(importedXml).toContain('lat="48.85" lon="2.35"');
    expect(importedXml).toContain('lat="48.87" lon="2.37"');
  });

  it("exports an open operational route without inventing a return point", () => {
    const openRoute: OperationalRoute = {
      ...operationalRoute,
      routes: [
        {
          ...operationalRoute.routes[0]!,
          geometry: {
            ...operationalRoute.routes[0]!.geometry,
            isLoop: false,
            returnLeg: null,
            coordinates: [[48.85, 2.35], [48.86, 2.36]],
          },
        },
      ],
    };

    const xml = buildActionRouteGpxDocument({
      operationalRoute: openRoute,
      arrivalLabel: "Arrivée distincte",
    });

    expect(xml).toContain('lat="48.85" lon="2.35"');
    expect(xml).toContain('lat="48.86" lon="2.36"');
    expect(xml).toContain("Arrivée distincte");
    expect(parseGpxText(xml!).drawing.coordinates).toEqual([[48.85, 2.35], [48.86, 2.36]]);
    expect(xml).not.toContain('lat="48.85" lon="2.35"\n        <trkpt lat="48.85"');
  });

  it("closes a final operational loop in GPX without reordering latitude/longitude points", () => {
    const loopWithoutClosingPoint: OperationalRoute = {
      ...operationalRoute,
      routes: [
        {
          ...operationalRoute.routes[0]!,
          geometry: {
            ...operationalRoute.routes[0]!.geometry,
            coordinates: [finalCoordinates[0]!, [48.86, 2.36], [48.87, 2.37]],
          },
        },
      ],
    };
    const xml = buildActionRouteGpxDocument({ operationalRoute: loopWithoutClosingPoint });

    expect(parseGpxText(xml!).drawing.coordinates).toEqual([
      finalCoordinates[0],
      [48.86, 2.36],
      [48.87, 2.37],
      finalCoordinates[0],
    ]);
    expect(xml).toContain('lat="48.85" lon="2.35"');
  });

  it("closes an explicitly looped drawing and keeps an open drawing unchanged", () => {
    const coordinates: [number, number][] = [[48.85, 2.35], [48.86, 2.36], [48.87, 2.37]];
    const loopXml = buildActionRouteGpxDocument({
      drawing: { coordinates },
      drawingSource: "estimated_route",
      routeTopology: "loop",
    });
    const openXml = buildActionRouteGpxDocument({
      drawing: { coordinates },
      drawingSource: "estimated_route",
      routeTopology: "point_to_point",
    });

    expect(parseGpxText(loopXml!).drawing.coordinates).toEqual([...coordinates, coordinates[0]!]);
    expect(parseGpxText(openXml!).drawing.coordinates).toEqual(coordinates);
  });

  it("is deterministic and does not call the network", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const input = { operationalRoute };
    expect(buildActionRouteGpxDocument(input)).toBe(buildActionRouteGpxDocument(input));
    expect(ACTION_ROUTE_GPX_FILENAME).toBe("cleanmymap-itineraire.gpx");
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
