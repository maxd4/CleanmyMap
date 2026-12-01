import { describe, expect, it } from "vitest";
import { ECONOMY_GLOBAL_FAMILIES, buildEconomyFacts, type EconomyProof } from "./economy-facts";
import { economyTiers, economyTierXp, simulateEconomyFamily } from "./economy-calibration";
import { GAMIFICATION_RULES_V1 } from "./gamification-rules";
import { computeExpectedGamificationState } from "./gamification-reconstruction";

const disabledFamilies = ["learning", "moderation"] as const;
const completeFamilies = ECONOMY_GLOBAL_FAMILIES.filter((family) => !disabledFamilies.includes(family as "learning" | "moderation"));

function civilDate(index: number): string {
  return new Date(Date.UTC(2020, index, 15)).toISOString().slice(0, 10);
}

function proof(family: (typeof completeFamilies)[number], userId: string, index: number): EconomyProof {
  const actionId = `${family}-action-${index}`;
  return {
    ownerId: userId,
    family,
    sourceId: `${family}-proof-${index}`,
    occurredOn: civilDate(index),
    ...(family === "participation" || family === "organisation" || family === "cartography" ? { actionId } : {}),
    ...(family === "organisation" ? { organizerCount: 1 } : {}),
  };
}

function engineXp(userId: string, proofs: EconomyProof[], family: string): number {
  const result = buildEconomyFacts(userId, {
    ownerId: userId,
    completeFamilies,
    disabledFamilies,
    proofs,
  });
  const state = computeExpectedGamificationState(userId, {
    userId,
    sourceFacts: result.facts.map((fact) => ({
      mechanicId: fact.mechanicId,
      eventType: fact.eventType,
      sourceTable: fact.sourceTable,
      sourceId: fact.sourceId,
      occurredOn: fact.occurredOn,
      statusPhase: fact.statusPhase,
      threshold: fact.threshold,
      xpAwarded: fact.xpAwarded,
      metadata: fact.metadata,
    })),
  }, GAMIFICATION_RULES_V1);
  return state.events.filter((event) => event.mechanicId === family)
    .reduce((sum, event) => sum + event.xpAwarded, 0);
}

describe("V3 economy scenarios through the production reconstruction engine", () => {
  it("reproduces the calibrated XP simulations for every enabled source family through 40 proofs", () => {
    for (const family of completeFamilies) {
      for (let count = 0; count <= 40; count += 1) {
        const userId = `scenario-${family}-${count}`;
        const proofs = Array.from({ length: count }, (_, index) => proof(family, userId, index));
        expect(engineXp(userId, proofs, family)).toBe(simulateEconomyFamily(family, count).xp);
      }
    }
  });

  it("derives monthly regularity only from distinct, action-backed terrain dates", () => {
    const userId = "regularity-scenario";
    const proofs = Array.from({ length: 40 }, (_, index) => proof("participation", userId, index));
    const expected = economyTiers("regularity", 40).reached.reduce((sum, threshold) => sum + economyTierXp("regularity", threshold), 0);
    const result = buildEconomyFacts(userId, { ownerId: userId, completeFamilies, disabledFamilies, proofs });
    const state = computeExpectedGamificationState(userId, {
      userId,
      sourceFacts: result.facts.map((fact) => ({ ...fact })),
    }, GAMIFICATION_RULES_V1);
    expect(state.events.filter((event) => event.mechanicId === "regularity").reduce((sum, event) => sum + event.xpAwarded, 0)).toBe(expected);
  });
});
