import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { propertyTestOptions } from "@/__tests__/support/property-test-options";
import { haversineDistanceKm, polylineDistanceKm, type GeodesicCoordinate } from "./geodesic-distance";

const latitude = fc.double({ min: -90, max: 90, noNaN: true, noDefaultInfinity: true });
const longitude = fc.double({ min: -180, max: 180, noNaN: true, noDefaultInfinity: true });
const coordinate = fc.tuple(latitude, longitude) as fc.Arbitrary<GeodesicCoordinate>;

describe("geodesic distance properties", () => {
  it("is finite, non-negative, and symmetric for valid GPS coordinates", async () => {
    await fc.assert(fc.property(coordinate, coordinate, (left, right) => {
      const forward = haversineDistanceKm(left, right);
      const backward = haversineDistanceKm(right, left);
      expect(Number.isFinite(forward)).toBe(true);
      expect(forward).toBeGreaterThanOrEqual(0);
      expect(forward).toBeLessThanOrEqual(Math.PI * 6_371 + 1e-8);
      expect(forward).toBeCloseTo(backward, 10);
    }), propertyTestOptions);
  });

  it("matches the equatorial distance implied by the canonical earth radius", async () => {
    await fc.assert(fc.property(
      fc.integer({ min: 0, max: 180_000 }).map((millidegrees) => millidegrees / 1_000),
      (longitudeDelta) => {
        const expected = (6_371 * Math.PI * longitudeDelta) / 180;
        expect(haversineDistanceKm([0, 0], [0, longitudeDelta])).toBeCloseTo(expected, 7);
      },
    ), propertyTestOptions);
  });

  it("matches meridional distance independently of the starting latitude", async () => {
    await fc.assert(fc.property(
      fc.integer({ min: -90_000, max: 90_000 }),
      fc.integer({ min: -90_000, max: 90_000 }),
      (leftMillidegrees, rightMillidegrees) => {
        const leftLatitude = leftMillidegrees / 1_000;
        const rightLatitude = rightMillidegrees / 1_000;
        const expected = (6_371 * Math.PI * Math.abs(rightMillidegrees - leftMillidegrees)) / 180_000;
        expect(haversineDistanceKm([leftLatitude, 0], [rightLatitude, 0])).toBeCloseTo(expected, 7);
      },
    ), propertyTestOptions);
  });

  it("keeps polyline distance unchanged when traversal is reversed", async () => {
    await fc.assert(fc.property(fc.array(coordinate, { minLength: 0, maxLength: 20 }), (points) => {
      expect(polylineDistanceKm(points)).toBeCloseTo(polylineDistanceKm([...points].reverse()), 9);
    }), propertyTestOptions);
  });

  it("conserves the direct equatorial span across ordered intermediate points", async () => {
    await fc.assert(fc.property(
      fc.uniqueArray(fc.integer({ min: 0, max: 180_000 }), { minLength: 2, maxLength: 20 })
        .map((values) => values.sort((left, right) => left - right)),
      (millidegrees) => {
        const coordinates = millidegrees.map((value) => [0, value / 1_000] as GeodesicCoordinate);
        const expected = (6_371 * Math.PI * (millidegrees.at(-1)! - millidegrees[0]!)) / 180_000;
        expect(polylineDistanceKm(coordinates)).toBeCloseTo(expected, 7);
      },
    ), propertyTestOptions);
  });
});
