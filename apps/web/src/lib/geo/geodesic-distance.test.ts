import { describe, expect, it } from "vitest";
import { haversineDistanceKm, polylineDistanceKm } from "./geodesic-distance";

describe("geodesic distance invariants", () => {
  it("keeps antipodal and near-antipodal distances finite after floating-point rounding", () => {
    const antipodes: Array<[[number, number], [number, number]]> = [
      [[0, 0], [0, 180]],
      [[0.015, 0], [-0.015, 180]],
      [[0.015, 0], [-0.015, 179.999999999]],
    ];

    for (const [left, right] of antipodes) {
      const forward = haversineDistanceKm(left, right);
      const reverse = haversineDistanceKm(right, left);
      expect(Number.isFinite(forward)).toBe(true);
      expect(forward).toBeCloseTo(Math.PI * 6_371, 8);
      expect(forward).toBeCloseTo(reverse, 10);
    }
  });

  it("is zero for an identical coordinate and symmetric for bounded coordinates", () => {
    const points: [number, number][] = [
      [0, 0],
      [48.8566, 2.3522],
      [-45, 120],
      [90, -180],
    ];

    for (const point of points) {
      expect(haversineDistanceKm(point, point)).toBe(0);
    }

    for (const left of points) {
      for (const right of points) {
        expect(haversineDistanceKm(left, right)).toBeCloseTo(
          haversineDistanceKm(right, left),
          10,
        );
        expect(haversineDistanceKm(left, right)).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(haversineDistanceKm(left, right))).toBe(true);
      }
    }
  });

  it("keeps latitude/longitude order and handles the antimeridian without a long-way jump", () => {
    const paris = [48.8566, 2.3522] as [number, number];
    const swapped = [2.3522, 48.8566] as [number, number];
    const nearAntimeridian = haversineDistanceKm(
      [0, 179.999] as [number, number],
      [0, -179.999] as [number, number],
    );

    expect(haversineDistanceKm(paris, swapped)).toBeGreaterThan(1_000);
    expect(nearAntimeridian).toBeLessThan(1);
  });

  it("preserves zero-length duplicate segments and sums only consecutive segments", () => {
    const origin = [48.85, 2.35] as [number, number];
    const stop = [48.851, 2.351] as [number, number];
    const route = [origin, origin, stop, stop, origin];

    expect(polylineDistanceKm(route)).toBeCloseTo(
      2 * haversineDistanceKm(origin, stop),
      10,
    );
  });

  it("keeps polyline totals finite when a segment is antipodal", () => {
    const route: [number, number][] = [[0, 0], [0.015, 0], [-0.015, 180]];
    const total = polylineDistanceKm(route);

    expect(Number.isFinite(total)).toBe(true);
    expect(total).toBeCloseTo(
      haversineDistanceKm(route[0], route[1]) + Math.PI * 6_371,
      8,
    );
  });
});
