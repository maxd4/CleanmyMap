import { describe, expect, it } from "vitest";
import type { RouteGeometry } from "@/lib/route/route-contract";
import { haversineDistanceKm } from "@/lib/geo/geodesic-distance";
import { routeOverlapRatio } from "./route-overlap";

function route(coordinates: [number, number][]): RouteGeometry {
  const origin = coordinates[0] ?? [0, 0];
  return {
    isLoop: false,
    origin,
    returnLeg: null,
    coordinates,
    distanceKm: 1,
    durationMinutes: 10,
    legs: [],
    provider: "fossgis-osrm",
    profile: "foot",
    mode: "network",
    estimated: false,
  };
}

function legacyQuadraticOverlap(routeValue: RouteGeometry, selected: RouteGeometry[]): number {
  const segments = selected.flatMap((item) => item.coordinates.slice(1).flatMap((end, index) => {
    const start = item.coordinates[index];
    return start ? [[start, end] as const] : [];
  }));
  let total = 0;
  let overlap = 0;
  const routeEdges = routeValue.coordinates.slice(1).flatMap((end, index) => {
    const start = routeValue.coordinates[index];
    return start ? [[start, end] as const] : [];
  });
  for (const [start, end] of routeEdges) {
    const length = haversineDistanceKm(start, end);
    if (length <= 0) continue;
    total += length;
    const count = Math.max(1, Math.ceil(length / 0.01));
    for (let index = 0; index < count; index += 1) {
      const ratio = (index + 0.5) / count;
      const sample: [number, number] = [start[0] + (end[0] - start[0]) * ratio, start[1] + (end[1] - start[1]) * ratio];
      const referenceLatitude = (sample[0] * Math.PI) / 180;
      const projectPoint = (value: [number, number]) => [value[1] * Math.cos(referenceLatitude) * 111.32, value[0] * 111.32] as [number, number];
      const point = projectPoint(sample);
      if (segments.some(([otherStart, otherEnd]) => {
        const from = projectPoint(otherStart);
        const to = projectPoint(otherEnd);
        const dx = to[0] - from[0];
        const dy = to[1] - from[1];
        const denominator = dx * dx + dy * dy;
        const position = denominator === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - from[0]) * dx + (point[1] - from[1]) * dy) / denominator));
        return Math.hypot(point[0] - (from[0] + position * dx), point[1] - (from[1] + position * dy)) <= 0.035;
      })) overlap += length / count;
    }
  }
  return total === 0 ? 0 : overlap / total;
}

describe("route overlap spatial index", () => {
  it("preserves overlap decisions across grid boundaries and route offsets", () => {
    const base = route([
      [48.8500, 2.3500],
      [48.8500, 2.3600],
      [48.8550, 2.3600],
    ]);
    const withinThreshold = route([
      [48.8502, 2.3501],
      [48.8502, 2.3601],
      [48.8552, 2.3601],
    ]);
    const outsideThreshold = route([
      [48.8510, 2.3520],
      [48.8510, 2.3620],
      [48.8560, 2.3620],
    ]);

    expect(routeOverlapRatio(base, [withinThreshold])).toBeGreaterThan(0.9);
    expect(routeOverlapRatio(base, [outsideThreshold])).toBeLessThan(0.1);
    expect(routeOverlapRatio(base, [base])).toBeCloseTo(1, 10);
  });

  it("keeps synthetic repeated alternatives bounded by nearby indexed segments", () => {
    const routePoints: [number, number][] = [];
    const selectedPoints: [number, number][] = [];
    for (let index = 0; index <= 2_000; index += 1) {
      const longitude = 2.35 + index * 0.00005;
      routePoints.push([48.85, longitude]);
      selectedPoints.push([48.8501, longitude]);
    }
    const candidate = route(routePoints);
    const selected = [route(selectedPoints)];
    const diagnostics = { distanceChecks: 0, samples: 0 };
    const optimizedStartedAt = performance.now();
    const overlap = routeOverlapRatio(candidate, selected, diagnostics);
    const optimizedMs = performance.now() - optimizedStartedAt;
    const baselineStartedAt = performance.now();
    const baselineOverlap = legacyQuadraticOverlap(candidate, selected);
    const baselineMs = performance.now() - baselineStartedAt;

    expect(overlap).toBeGreaterThan(0.9);
    expect(overlap).toBeCloseTo(baselineOverlap, 10);
    expect(diagnostics.samples).toBeGreaterThan(1_000);
    expect(diagnostics.distanceChecks).toBeLessThan(routePoints.length * 25);
    expect(Number.isFinite(optimizedMs)).toBe(true);
    expect(Number.isFinite(baselineMs)).toBe(true);
    if (process.env.CMM_ROUTE_OVERLAP_BENCHMARK === "1") {
      console.info(JSON.stringify({ fixture: "2000-coordinate parallel routes", overlap, diagnostics, optimizedMs, baselineMs }));
    }
  });
});
