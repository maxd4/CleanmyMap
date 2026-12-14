import { describe, expect, it } from "vitest";
import { recommendEnvironmentalActions, type ProfessionalProfile } from "./environmental-recommendation-engine";
import type { Input } from "./ai-cleanwalk-goal-solver-v2";

const collection: Input = {
  targets: { carbon: { mode: "ACTIVE", value: 1 }, water: { mode: "UNKNOWN" }, butts: { mode: "DISABLED" } },
  materials: [{ id: "unknown", material: "UNKNOWN", share: 1, destination: "UNKNOWN", collectionAllowed: true, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null }],
  buttFlows: [{ id: "unknown", share: 1, destination: "UNKNOWN", treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }], wasteRate: 1, buttRate: 1, rateVersion: "test", preferredPercent: 0,
  maxPersonHours: 2, riskLitersPerButt: { id: "risk", version: "test", value: 0.1, solidity: 1, source: "fixture", unit: "L_risk/butt", scope: "test" },
};
const constraints = (actor: "individual" | "company" | "association" | "school", professionalProfile: ProfessionalProfile | null, budgetEUR: number | null = 0) => ({ actor, professionalProfile, periodDays: 7, actionHorizonDays: 30, budgetEUR, individualHours: 2, collectiveHours: 2, mobilizationCapacity: 2, administrativeEligible: {}, safetyEligible: {} });

describe("environmental recommendation engine", () => {
  it.each(["individual", "company", "association", "school"] as const)("returns three deterministic, explainable strategies for actor %s", (actor) => {
    const input = { impacts: { "operational-carbon": null, energy: null, water: null }, collection, constraints: constraints(actor, null) };
    const first = recommendEnvironmentalActions(input);
    expect(first).toHaveLength(3);
    expect(recommendEnvironmentalActions(input)).toEqual(first);
    expect(first.every((strategy) => strategy.collection === first[0]!.collection)).toBe(true);
    expect(first[0]!.residualIndicators).toContain("IA operational carbon");
    expect(first[0]!.assumptions.join(" ")).toContain("exclusivement");
  });

  it.each(["Code", "Economy", "Art", "Bibliography"] as const)("does not let professional profile %s alter physical outputs", (professionalProfile) => {
    const common = { impacts: { "operational-carbon": 2, energy: 3, water: 4 }, collection };
    expect(recommendEnvironmentalActions({ ...common, constraints: constraints("individual", professionalProfile) }).map((strategy) => strategy.collection)).toEqual(recommendEnvironmentalActions({ ...common, constraints: constraints("individual", null) }).map((strategy) => strategy.collection));
  });

  it("keeps missing eligibility and costs as information requests and rejects incompatible or unsafe actions", () => {
    const [strategy] = recommendEnvironmentalActions({ impacts: {}, collection, constraints: { ...constraints("individual", null, 100), safetyEligible: { "ecology.restore-habitat": false }, administrativeEligible: { "climate.finance-labelled-project": null } } });
    expect(strategy!.actions.some((action) => action.id === "ecology.restore-habitat")).toBe(false);
    expect(strategy!.actions.find((action) => action.id === "climate.finance-labelled-project")?.feasibility).toBe("NEEDS_INFORMATION");
  });
});
