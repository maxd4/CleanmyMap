import { describe, expect, it } from "vitest";
import { analyzeCollectionSensitivity } from "./collection-sensitivity-analysis";
import { maximizeCarbonInBudgetV2, solveAiCleanwalkGoalsV2 } from "./ai-cleanwalk-goal-solver-v2";
import { illustrativeInput, scenarioVariationsForInput } from "./collection-illustrative-model";
import { COLLECTION_ASSUMPTIONS } from "./collection-scenario-parameters";
import { resolveButtProviderFactor, resolveCollectionMaterialFactors } from "./collection-science-adapter";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";

const options = {
  targets: { carbon: { mode: "DISABLED" as const }, water: { mode: "DISABLED" as const }, butts: { mode: "ACTIVE" as const, value: 100 } },
  preferredPercent: 50,
  maxPersonHours: null,
  useRecyclingScenario: true,
  useQualifiedButtScenario: true,
  residualDestination: "UNKNOWN" as const,
  unqualifiedButtDestination: "UNKNOWN" as const,
  factors: {
    plastic: resolveCollectionMaterialFactors("PLASTIC", "plastic", true).carbon!,
    aluminium: resolveCollectionMaterialFactors("ALUMINIUM", "metal", true).carbon!,
    glass: resolveCollectionMaterialFactors("GLASS", "glass", true).carbon!,
    providerButt: resolveButtProviderFactor(true),
    risk: { value: IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt, id: "impact-proxy-water-risk-per-butt", version: IMPACT_PROXY_CONFIG.effectiveVersion, unit: "L_risk/butt", source: IMPACT_PROXY_CONFIG.sources.water, scope: "pedagogical_equivalence", solidity: 3 },
  },
};

describe("integrated collection scenario sensitivities", () => {
  it("varies canonical assumptions around the characterized input without changing its other conditions", () => {
    const input = illustrativeInput(options, "central");
    const variations = scenarioVariationsForInput(input);
    const waste = variations.find(({ id }) => id === "waste-rate")!;
    const butts = variations.find(({ id }) => id === "butt-rate")!;
    const recycling = variations.find(({ id }) => id === "recycling-fraction")!;

    expect(waste.low.wasteRate).toBe(COLLECTION_ASSUMPTIONS.wasteRate.low);
    expect(waste.high.wasteRate).toBe(COLLECTION_ASSUMPTIONS.wasteRate.high);
    expect(butts.low.buttRate).toBe(COLLECTION_ASSUMPTIONS.buttRate.low);
    expect(butts.high.buttRate).toBe(COLLECTION_ASSUMPTIONS.buttRate.high);
    expect(waste.low.targets).toBe(input.targets);
    for (const candidate of [recycling.low, recycling.high]) {
      expect(candidate.materials.reduce((sum, flow) => sum + flow.share, 0)).toBeCloseTo(1);
      expect(candidate.targets).toBe(input.targets);
    }
  });

  it("flags a recycling sensitivity as scientifically incompatible when the simulation has no recycling route", () => {
    const input = illustrativeInput({ ...options, useRecyclingScenario: false }, "central");
    expect(scenarioVariationsForInput(input).find(({ id }) => id === "recycling-fraction")?.compatibilityIssue)
      .toBe("SCIENTIFIC_BOUNDARY_INCOMPATIBLE");
    const withoutQualifiedButtRoute = illustrativeInput({ ...options, useQualifiedButtScenario: false }, "central");
    expect(scenarioVariationsForInput(withoutQualifiedButtRoute).find(({ id }) => id === "butt-treatment-fraction")?.compatibilityIssue)
      .toBe("SCIENTIFIC_BOUNDARY_INCOMPATIBLE");
  });

  it("retains the selected residual destination when a 100% recycling share is varied", () => {
    const fullRecyclingInput = illustrativeInput({ ...options, residualDestination: "LANDFILL" }, "central", { recyclingFraction: 1 });
    const input = { ...fullRecyclingInput, materials: fullRecyclingInput.materials.filter(({ id }) => !id.endsWith("-residual")) };
    expect(input.materials.some(({ id }) => id.endsWith("-residual"))).toBe(false);
    const recycling = scenarioVariationsForInput(input).find(({ id }) => id === "recycling-fraction")!;
    for (const candidate of [recycling.low, recycling.high]) {
      expect(candidate.materials.find(({ id }) => id.endsWith("-residual"))?.destination).toBe("LANDFILL");
    }
  });

  it("analyzes goal and carbon-budget modes with their respective V2 solvers", () => {
    const input = { ...illustrativeInput(options, "central"), maxPersonHours: 2 };
    const variations = scenarioVariationsForInput(input);
    const goal = solveAiCleanwalkGoalsV2(input);
    const goalAnalysis = analyzeCollectionSensitivity(input, variations, "PREFERRED", "TARGET_SOLVE");
    expect(goalAnalysis.mass.central.value).toBe(goal.selected.wasteKg);

    const budgetInput = { ...input, targets: { carbon: { mode: "DISABLED" as const }, water: { mode: "DISABLED" as const }, butts: { mode: "DISABLED" as const } } };
    const budget = maximizeCarbonInBudgetV2(budgetInput);
    const budgetAnalysis = analyzeCollectionSensitivity(input, variations, "PREFERRED", "CARBON_BUDGET_SCAN");
    expect(budgetAnalysis.mass.central.value).toBe(budget.selected.wasteKg);
    expect(budgetAnalysis.carbon.central.value).toBe(budget.selected.carbon?.total ?? null);
    expect(budget.selected.wasteKg).not.toBe(goal.selected.wasteKg);
  });

  it("runs all exposed output sensitivities through the integrated V2 solver", () => {
    const input = illustrativeInput(options, "central");
    const result = analyzeCollectionSensitivity(input, scenarioVariationsForInput(input));
    expect(Object.keys(result)).toEqual(["hours", "mass", "butts", "carbon", "water", "fossilEnergy"]);
    expect(result.hours.assumptions.find(({ id }) => id === "waste-rate")?.reason).toBeNull();
    expect(result.hours.assumptions.find(({ id }) => id === "waste-rate")?.influence).not.toBeNull();
    expect(result.hours.assumptions.find(({ id }) => id === "butt-rate")?.influence).not.toBeNull();
  });
});
