import { describe, expect, it } from "vitest";
import { addResidualWasteToComposition } from "./collection-residual-composition";
import { projectKnownRecyclingComparison } from "./collection-recycling-visualization";
import type { MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";
const material: MaterialFlow = { id: "plastic-recycling", material: "PLASTIC", share: 1, destination: "RECYCLING", collectionAllowed: true, treatedFraction: 1, incorporationYield: 1, carbonPerKgMpr: { id: "test", version: "test", source: "fixture", value: 2, solidity: 1, unit: "kgCO2e/kg_MPR", scope: "collection_recycling" }, waterPerKgMpr: null };
describe("additional residual mass in the existing comparison chart", () => {
  it("recalculates both current and France total masses from the same material flows", () => {
    const base = projectKnownRecyclingComparison({ materials: [material] }, 100, 10)!;
    const result = projectKnownRecyclingComparison({ materials: addResidualWasteToComposition([material], 50, "INCINERATION_WITH_RECOVERY", true) }, 100, 10)!;
    expect(result.currentKg).toBeCloseTo(base.currentKg! * 1.5);
    expect(result.franceKg).toBeCloseTo(base.franceKg! * 1.5);
    expect(result.rows.find(row => row.material === "MIXED_RESIDUAL")).toMatchObject({ share: 1 / 3, knownCreditPerMixKg: 0 });
    expect(result.rows.find(row => row.material === "MIXED_RESIDUAL")?.currentKg).toBeCloseTo(25);
    expect(result.rows.reduce((sum, row) => sum + row.currentKg!, 0)).toBeCloseTo(result.currentKg!);
  });
  it("keeps an unknown residual route visible and the comparison explicitly partial", () => {
    const result = projectKnownRecyclingComparison({ materials: addResidualWasteToComposition([material], 100, "UNKNOWN", true) }, 100, null)!;
    expect(result.hasUnknown).toBe(true);
    expect(result.currentKg).toBeCloseTo(100);
    expect(result.franceKg).toBeNull();
    expect(result.rows.find(row => row.material === "MIXED_RESIDUAL")?.hasUnknownRoute).toBe(true);
  });
});
