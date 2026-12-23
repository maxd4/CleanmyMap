import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { propertyTestOptions } from "@/__tests__/support/property-test-options";
import { ACTION_MEASUREMENT_MAX_KG } from "./measurement";
import { projectCollectionMasses } from "./collection-declaration";

describe("collection mass projection properties", () => {
  it("conserves every active simple-mode mass and ignores no explicit zero", async () => {
    const tenths = fc.integer({ min: 0, max: 100_000 });
    await fc.assert(fc.property(tenths, tenths, tenths, (recyclables, glass, residual) => {
      const values = [recyclables, glass, residual].map((value) => value / 10);
      const total = values.reduce((sum, value) => sum + value, 0);
      const actual = projectCollectionMasses({
        mode: "simple",
        detailedKg: {},
        remainderKg: null,
        specialKg: null,
      }, { recyclablesKg: values[0], glassKg: values[1], householdWasteKg: values[2] });

      expect(actual).toBeCloseTo(total, 10);
      expect(actual).toBeGreaterThanOrEqual(0);
    }), propertyTestOptions);
  });

  it("rejects an active projection beyond its declared mass bound", () => {
    const overLimitTenths = Math.round((ACTION_MEASUREMENT_MAX_KG + 0.1) * 10);
    const actual = projectCollectionMasses({
      mode: "simple", detailedKg: {}, remainderKg: null, specialKg: null,
    }, { recyclablesKg: overLimitTenths / 10, glassKg: 0, householdWasteKg: 0 });

    expect(actual).toBeNull();
  });

  it("preserves an explicit zero total", () => {
    expect(projectCollectionMasses({
      mode: "simple", detailedKg: {}, remainderKg: null, specialKg: null,
    }, { recyclablesKg: 0, glassKg: 0, householdWasteKg: 0 })).toBe(0);
  });
});
