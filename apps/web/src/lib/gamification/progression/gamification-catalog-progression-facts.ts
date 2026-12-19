import type { loadQuizLearningProgression } from "./quiz-learning-progression";
import { economyTiers, type EconomyFamily } from "./economy-calibration";
import { projectEconomyVisualGrades } from "./economy-badge-grades";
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

/** Visual projection of qualified counts. This creates no economic facts or awards. */
export function projectEconomyCounts(
  counts: CatalogEconomyCounts,
  activeMonthsCount: number,
): EconomyProgressionProjection {
  const families: Array<[EconomyFamily, number]> = [
    ["participation", counts.participation], ["organisation", counts.organisation],
    ["exploration", counts.exploration], ["clean_zones", counts.clean_zones],
    ["cartography", counts.cartography], ["regularity", activeMonthsCount],
    ["versatility", counts.versatility], ["product_feedback", counts.product_feedback],
  ];
  if (counts.moderation !== undefined) families.push(["moderation", counts.moderation]);
  return { progressions: families.map(([family, count]) => {
    const { reached, next } = economyTiers(family, count);
    return { family, count, reached, next };
  }) };
}
