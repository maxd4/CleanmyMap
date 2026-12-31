import { describe, expect, it } from "vitest";
import { resolveMapViewportBounds } from "./map-viewport-bounds";

describe("resolveMapViewportBounds", () => {
  it("uses the canonical Paris bounds when GPS is missing or invalid", () => {
    expect(resolveMapViewportBounds()).toEqual([[48.1, 1.4], [49.25, 3.6]]);
    expect(resolveMapViewportBounds({ latitude: Number.NaN, longitude: 2 })).toEqual([[48.1, 1.4], [49.25, 3.6]]);
  });

  it("builds a bounded local envelope around valid GPS coordinates", () => {
    const bounds = resolveMapViewportBounds({ latitude: 48.8566, longitude: 2.3522 });
    expect(bounds[0][0]).toBeLessThan(48.8566);
    expect(bounds[1][0]).toBeGreaterThan(48.8566);
    expect(bounds[0][1]).toBeLessThan(2.3522);
    expect(bounds[1][1]).toBeGreaterThan(2.3522);
    expect(bounds[1][0] - bounds[0][0]).toBeCloseTo(0.9, 1);
  });

  it("uses projection-safe world bounds when world view is enabled", () => {
    expect(resolveMapViewportBounds(null, true)).toEqual([[-85, -180], [85, 180]]);
  });
});
