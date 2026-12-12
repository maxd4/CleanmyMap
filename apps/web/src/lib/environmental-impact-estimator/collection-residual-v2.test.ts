import { describe, expect, it } from "vitest";
import { solveAiCleanwalkGoalsV2, type Input, type MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";
import { addResidualWasteToComposition, RESIDUAL_FLOW_ID } from "./collection-residual-composition";
import { scenarioVariationsForInput } from "./collection-illustrative-model";
import { COLLECTION_ASSUMPTIONS_VERSION } from "./collection-scenario-parameters";
const material: MaterialFlow = { id: "plastic-recycling", material: "PLASTIC", share: 1, destination: "RECYCLING", collectionAllowed: true, treatedFraction: 1, incorporationYield: 1, carbonPerKgMpr: { id: "test", version: "test", source: "fixture", value: 2, solidity: 1, unit: "kgCO2e/kg_MPR", scope: "collection_recycling" }, waterPerKgMpr: null };
const input: Input = {
  materials: [material], targets: { carbon: { mode: "ACTIVE", value: 100 }, water: { mode: "DISABLED" }, butts: { mode: "DISABLED" } },
  buttFlows: [{ id: "butts", share: 1, destination: "NO_RECYCLING_CREDIT", treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }],
  preferredPercent: 0, wasteRate: 5, buttRate: 180, maxPersonHours: null, rateVersion: COLLECTION_ASSUMPTIONS_VERSION,
  riskLitersPerButt: { id: "test-risk", version: "test", value: 500, solidity: 1, source: "fixture", unit: "L_risk/butt", scope: "pedagogical_equivalence" }, residualDestination: "NO_RECYCLING_CREDIT",
};
describe("additional residual mass through the V2 solver", () => {
  it("raises collection mass and time by 50 percent at constant recycling benefit", () => {
    const base = solveAiCleanwalkGoalsV2(input).selected;
    const result = solveAiCleanwalkGoalsV2({ ...input, materials: addResidualWasteToComposition(input.materials, 50, "INCINERATION_WITH_RECOVERY", true) }).selected;
    expect(base.wasteKg).toBeCloseTo(50);
    expect(result.wasteKg).toBeCloseTo(75);
    expect(result.requiredPersonHours).toBeCloseTo(15);
    expect(result.carbon?.total).toBeCloseTo(100);
    expect(result.materials.find(row => row.id === RESIDUAL_FLOW_ID)).toMatchObject({ recyclingCarbon: 0, treatmentEmissionsKgCo2e: null, netTreatmentClimateKgCo2e: null });
    expect(result.materials.find(row => row.id === RESIDUAL_FLOW_ID)?.collectedKg).toBeCloseTo(25);
  });
  it("keeps unknown residual treatment unknown rather than inventing a full benefit", () => {
    const result = solveAiCleanwalkGoalsV2({ ...input, materials: addResidualWasteToComposition(input.materials, 50, "UNKNOWN", true) }).selected;
    expect(result.status).toBe("UNKNOWN");
    expect(result.carbon?.total ?? null).toBeNull();
  });
  it("retains the additional stream and normalized shares in recycling sensitivity", () => {
    const materials = addResidualWasteToComposition(input.materials, 50, "NO_RECYCLING_CREDIT", true);
    const variation = scenarioVariationsForInput({ ...input, materials }).find(item => item.id === "recycling-fraction")!;
    for (const candidate of [variation.low, variation.high]) {
      expect(candidate.materials.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1);
      expect(candidate.materials.find(row => row.id === RESIDUAL_FLOW_ID)?.share).toBeCloseTo(1 / 3);
    }
  });
});
