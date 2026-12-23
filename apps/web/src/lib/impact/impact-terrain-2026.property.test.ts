import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { propertyTestOptions } from "@/__tests__/support/property-test-options";
import { compareFrenchAnnualEnvironmentalAmounts } from "./impact-terrain-2026";

describe("annual environmental comparison properties", () => {
  it("scales linearly with the amount while preserving each reference unit", async () => {
    await fc.assert(fc.property(
      fc.double({ min: 0, max: 1_000_000, noNaN: true, noDefaultInfinity: true }),
      fc.double({ min: 0.01, max: 100, noNaN: true, noDefaultInfinity: true }),
      (amount, multiplier) => {
        const once = compareFrenchAnnualEnvironmentalAmounts({ waterLiters: amount });
        const scaled = compareFrenchAnnualEnvironmentalAmounts({ waterLiters: amount * multiplier });
        expect(once.water.fraction).not.toBeNull();
        expect(scaled.water.fraction).toBeCloseTo(once.water.fraction! * multiplier, 9);
        expect(scaled.water.months).toBeCloseTo(scaled.water.fraction! * 12, 9);
        expect(scaled.consumptionCarbon.fraction).toBeNull();
        expect(scaled.residentialElectricity.fraction).toBeNull();
      },
    ), propertyTestOptions);
  });

  it("keeps unknown and explicit zero distinct", () => {
    const unknown = compareFrenchAnnualEnvironmentalAmounts({ waterLiters: null });
    const zero = compareFrenchAnnualEnvironmentalAmounts({ waterLiters: 0 });
    expect(unknown.water.fraction).toBeNull();
    expect(zero.water.fraction).toBe(0);
  });
});
