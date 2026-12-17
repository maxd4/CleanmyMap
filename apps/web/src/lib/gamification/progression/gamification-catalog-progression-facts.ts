import type { loadQuizLearningProgression } from "./quiz-learning-progression";
import type { EconomyFamily } from "./economy-calibration";
import { projectEconomyVisualGrades } from "./economy-badge-grades";
import {
  buildEconomyFacts,
  ECONOMY_GLOBAL_FAMILIES,
  type EconomyProof,
} from "./economy-facts";
import { CURRENT_INFINITE_PROGRESSION_IDS } from "./gamification-contract-types";
import type { GamificationCatalogProgressionFact } from "./gamification-catalog";

export const BASE_CURRENT_PROGRESSION_IDS = CURRENT_INFINITE_PROGRESSION_IDS.filter(
  (id) => id !== "moderation",
);

export type CatalogEconomyCounts = {
  participation: number;
  organisation: number;
  exploration: number;
  clean_zones: number;
  cartography: number;
  versatility: number;
  product_feedback: number;
  moderation?: number;
};

export type EconomyProgressionProjection = {
  progressions: readonly {
    family: string;
    count: number;
    reached: readonly number[];
    next: number;
  }[];
};

/**
 * V3 adapter: converts the complete, qualified V3 economy projection into
 * catalog progression facts with authoritative XP thresholds and visual grades.
 */
export function buildEconomyProgressionFacts(
  projection: EconomyProgressionProjection,
  legacy: Partial<Record<string, GamificationCatalogProgressionFact>> = {},
): Partial<Record<(typeof CURRENT_INFINITE_PROGRESSION_IDS)[number], GamificationCatalogProgressionFact>> {
  return Object.fromEntries(
    projection.progressions.map((row) => {
      const family = row.family as EconomyFamily;
      const visualGrades = projectEconomyVisualGrades(family, family, row.count);
      const grades = [
        ...visualGrades.previous,
        ...(visualGrades.current ? [visualGrades.current] : []),
        visualGrades.next,
      ];
      const byThreshold = new Map(grades.map((grade) => [grade.threshold, grade.label]));
      const legacyIds = new Map((legacy[row.family]?.tiers ?? []).map((tier) => [tier.threshold, tier.id]));
      return [
        row.family,
        {
          currentValue: row.count,
          started: row.count > 0,
          tiers: [...row.reached, row.next].map((threshold) => ({
            id: legacyIds.get(threshold) ?? `economy:${row.family}:tier:${threshold}`,
            title: byThreshold.get(threshold) ?? `Palier ${threshold}`,
            threshold,
          })),
          visualGrades,
        },
      ];
    }),
  );
}

export function buildLearningCatalogFact(
  learning: Awaited<ReturnType<typeof loadQuizLearningProgression>>,
): GamificationCatalogProgressionFact {
  return {
    currentValue: learning.totalCorrectAnswers,
    started: learning.totalCorrectAnswers > 0,
    tiers: learning.tiers.map((tier) => ({
      id: tier.id,
      title: tier.label,
      threshold: tier.threshold,
    })),
    continuationTitle: (threshold: number) => `${threshold} réponses justes`,
  };
}

/**
 * Assembles a V3 economy projection from already-qualified per-family counts
 * when no full `economyV3` snapshot was precomputed by `loadCurrentGamificationFacts`.
 */
export function buildEconomyProjectionFromCounts(
  userId: string,
  counts: CatalogEconomyCounts,
  options: { includeModeration?: boolean; activeMonthsCount?: number } = {},
): ReturnType<typeof buildEconomyFacts> {
  const proofs: EconomyProof[] = [];
  const pushCount = (
    family: (typeof ECONOMY_GLOBAL_FAMILIES)[number],
    rawCount: number,
    withAction: boolean,
  ) => {
    const count = Math.max(0, Math.trunc(Number(rawCount) || 0));
    for (let index = 0; index < count; index += 1) {
      const month = String((index % 12) + 1).padStart(2, "0");
      const year = 2026 - Math.floor(index / 12);
      const occurredOn = `${year}-${month}-01`;
      proofs.push({
        ownerId: userId,
        family,
        sourceId: `${family}:${index + 1}`,
        occurredOn,
        ...(withAction ? { actionId: `${family}-action-${index + 1}` } : {}),
        ...(family === "organisation" ? { organizerCount: 1 } : {}),
      });
    }
  };

  pushCount("participation", counts.participation, true);
  pushCount("organisation", counts.organisation, true);
  pushCount("exploration", counts.exploration, false);
  pushCount("clean_zones", counts.clean_zones, false);
  pushCount("cartography", counts.cartography, true);
  pushCount("versatility", counts.versatility, false);
  pushCount("product_feedback", counts.product_feedback, false);
  if (options.includeModeration) {
    pushCount("moderation", counts.moderation ?? 0, false);
  }

  const disabledFamilies: ("learning" | "moderation")[] = options.includeModeration
    ? ["learning"]
    : ["learning", "moderation"];
  const result = buildEconomyFacts(userId, {
    ownerId: userId,
    completeFamilies: ECONOMY_GLOBAL_FAMILIES.filter(
      (family) => family !== "learning" && (options.includeModeration || family !== "moderation"),
    ),
    disabledFamilies,
    proofs,
  });

  if (options.activeMonthsCount !== undefined) {
    const activeMonths = Math.max(0, Math.trunc(Number(options.activeMonthsCount) || 0));
    const regProofs: EconomyProof[] = Array.from({ length: activeMonths }, (_, index) => {
      const month = String((index % 12) + 1).padStart(2, "0");
      const year = 2026 - Math.floor(index / 12);
      return {
        ownerId: userId,
        family: "participation",
        sourceId: `reg-month:${index + 1}`,
        actionId: `reg-month-action-${index + 1}`,
        occurredOn: `${year}-${month}-01`,
      };
    });
    const regProjection = buildEconomyFacts(userId, {
      ownerId: userId,
      completeFamilies: ECONOMY_GLOBAL_FAMILIES.filter((family) => family !== "learning" && family !== "moderation"),
      disabledFamilies: ["learning", "moderation"],
      proofs: regProofs,
    });
    const regRow = regProjection.progressions.find((row) => row.family === "regularity");
    if (regRow) {
      return {
        ...result,
        progressions: result.progressions.map((row) => (row.family === "regularity" ? regRow : row)),
      };
    }
  }

  return result;
}
