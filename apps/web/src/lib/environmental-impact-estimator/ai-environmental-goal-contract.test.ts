import { describe, expect, it } from "vitest";
import { indicativeAiBudgets, projectAiGoalTargets, projectCombinedAiGoal, type GoalContribution } from "./ai-environmental-goal-contract";

const target = { contract: "ai-environmental-goal-v2" as const, scope: "operational" as const, carbonKg: 50, waterLiters: 20 };
const contribution: GoalContribution = { sourceId: "action-1", allocationId: "allocation-1", revision: "v1",
  origin: "collection", scope: "operational", unit: "kgCO2e", quantity: 30, proof: "documented_equivalence", eligible: true };

describe("AI environmental goal contract", () => {
  it("uses the selected historical physical boundary and leaves unknown water unavailable", () => {
    const snapshot = { physicalTotals: { operationalKgCo2e: 50, partialLcaKgCo2e: 70, totalWaterLiters: 20 } };
    const operational = projectAiGoalTargets(snapshot, "operational");
    expect(operational?.targets).toEqual(target);
    expect(operational?.scenario).toMatchObject({ qualification: "HYPOTHETICAL_LOCAL_AVAILABILITY_UNVERIFIED" });
    expect(operational?.scenario).not.toHaveProperty("targets");
    expect(projectAiGoalTargets(snapshot, "partial_lca")?.targets).toEqual({ ...target, scope: "partial_lca", carbonKg: 70, waterLiters: null });
    expect(snapshot.physicalTotals).toEqual({ operationalKgCo2e: 50, partialLcaKgCo2e: 70, totalWaterLiters: 20 });
    expect(projectAiGoalTargets({ physicalTotals: { operationalKgCo2e: null } }, "operational")).toBeNull();
    expect(projectAiGoalTargets({ physicalTotals: { operationalKgCo2e: 0 } }, "operational")?.targets).toMatchObject({ carbonKg: 0, waterLiters: null });
  });

  it("combines compatible evidence, separates payment currencies and does not change the footprint", () => {
    const result = projectCombinedAiGoal(target, [contribution, contribution,
      { ...contribution, sourceId: "project-1", allocationId: "fund-1", origin: "funding", quantity: 30 },
      { ...contribution, sourceId: "payment-1", origin: "funding", unit: "EUR", proof: "declared_payment", quantity: 12 },
      { ...contribution, sourceId: "water-1", unit: "L", quantity: 5 },
      { ...contribution, sourceId: "scenario-1", proof: "conditional_scenario", quantity: 100 },
    ]);
    expect(result.carbon).toEqual({ target: 50, collection: 30, funding: 30, admissible: 60, remaining: 0, surplus: 10 });
    expect(result.water).toEqual({ target: 20, admissible: 5, remaining: 15, surplus: 0 });
    expect(result.payments).toEqual({ EUR: 12, USD: 0 });
    expect(result.conditional.carbonKg).toBe(100);
    expect(target.carbonKg).toBe(50);
  });

  it("rejects conflicting revisions, cross-channel duplicates, exclusions and incompatible evidence", () => {
    const result = projectCombinedAiGoal(target, [contribution, { ...contribution, origin: "funding" },
      { ...contribution, sourceId: "excluded" }, { ...contribution, sourceId: "excluded", eligible: false },
      { ...contribution, sourceId: "other-scope", scope: "partial_lca" },
      { ...contribution, sourceId: "unknown", quantity: null },
    ]);
    expect(result.carbon.remaining).toBe(50);
    expect(result.unknown).toBe(4);
    expect(result.budgets.find(b => b.id === "goodplanet")?.amount).toBeCloseTo(1.4);
  });

  it("calculates each alternative from remaining kilograms and preserves missing prices", () => {
    const budgets = indicativeAiBudgets(1500);
    expect(budgets.find(b => b.id === "goodplanet")).toMatchObject({ amount: 42, currency: "EUR" });
    expect(budgets.find(b => b.id === "climeworks-nature")).toMatchObject({ amount: 150, currency: "USD" });
    expect(budgets.find(b => b.id === "label-bas-carbone")?.amount).toBeNull();
    expect(indicativeAiBudgets(-1)).toEqual([]);
    expect(indicativeAiBudgets(0).find(b => b.id === "goodplanet")?.amount).toBe(0);
  });
});
