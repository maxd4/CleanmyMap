import { describe, expect, it } from "vitest";
import { addResidualWasteToComposition, residualShareFromAdditionalPercent, RESIDUAL_FLOW_ID } from "./collection-residual-composition";
import type { MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";
const base: MaterialFlow[] = [
  { id: "plastic-recycling", material: "PLASTIC", share: .6, destination: "RECYCLING", collectionAllowed: true, treatedFraction: 1, incorporationYield: .75, carbonPerKgMpr: { id: "test", version: "test", value: 2, solidity: 1, source: "test fixture", unit: "kgCO2e/kg_MPR", scope: "collection_recycling" }, waterPerKgMpr: null },
  { id: "plastic-residual", material: "PLASTIC", share: .4, destination: "UNKNOWN", collectionAllowed: true, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null },
];
describe("additional residual mass", () => {
  it("interprets 50 percent as an addition, not half of total mass", () => {
    expect(residualShareFromAdditionalPercent(50)).toBeCloseTo(1 / 3);
    expect(residualShareFromAdditionalPercent(100)).toBe(.5);
    expect(residualShareFromAdditionalPercent(0)).toBe(0);
  });
  it("preserves every existing route, factor and total share, without renormalizing the residual twice", () => {
    const result = addResidualWasteToComposition(base, 50, "NO_RECYCLING_CREDIT", true);
    expect(result[0]!.share).toBeCloseTo(.4);
    expect(result[1]!.share).toBeCloseTo(.4 / 1.5);
    expect(result[1]!.destination).toBe("UNKNOWN");
    expect(result[0]!.carbonPerKgMpr).toBe(base[0]!.carbonPerKgMpr);
    expect(result.reduce((sum, item) => sum + item.share, 0)).toBeCloseTo(1);
    expect(base[0]!.share).toBe(.6);
    expect(result.find(row => row.id === RESIDUAL_FLOW_ID)).toMatchObject({ share: 1 / 3, destination: "NO_RECYCLING_CREDIT", carbonPerKgMpr: null, waterPerKgMpr: null, incorporationYield: null });
  });
  it("does not assign recycling credit to incineration, landfill or unknown treatment", () => {
    for (const destination of ["INCINERATION_WITH_RECOVERY", "INCINERATION_NO_RECOVERY", "LANDFILL", "UNKNOWN"] as const) {
      const residual = addResidualWasteToComposition(base, 50, destination, true).at(-1)!;
      expect(residual.destination).toBe(destination);
      expect(residual.carbonPerKgMpr).toBeNull();
      expect(residual.fossilEnergyPerKgMpr).toBeNull();
    }
  });
  it("keeps zero optional and rejects invalid ratios, duplicate residual flows and unsafe collection", () => {
    expect(addResidualWasteToComposition(base, 0, "UNKNOWN", false)).toEqual(base);
    for (const invalid of [-1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) expect(residualShareFromAdditionalPercent(invalid)).toBeNull();
    expect(residualShareFromAdditionalPercent(null)).toBeNull();
    expect(() => addResidualWasteToComposition(base, 50, "NO_RECYCLING_CREDIT", false)).toThrow();
    const once = addResidualWasteToComposition(base, 50, "NO_RECYCLING_CREDIT", true);
    expect(() => addResidualWasteToComposition(once, 50, "NO_RECYCLING_CREDIT", true)).toThrow();
    expect(() => addResidualWasteToComposition([base[0]!], 50, "NO_RECYCLING_CREDIT", true)).toThrow();
  });
  it("scales the known recycling benefit and therefore the required total mass exactly once", () => {
    const benefit = (flows: readonly MaterialFlow[]) => flows.reduce((sum, flow) => sum + (flow.destination === "RECYCLING" ? flow.share * flow.incorporationYield! * flow.carbonPerKgMpr!.value : 0), 0);
    const result = addResidualWasteToComposition(base, 50, "NO_RECYCLING_CREDIT", true);
    expect(120 / benefit(result)).toBeCloseTo(1.5 * 120 / benefit(base));
  });
});
