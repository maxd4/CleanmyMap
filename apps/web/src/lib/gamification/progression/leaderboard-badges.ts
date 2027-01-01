import { findBadgeDefinition, findBadgeDefinitionByFamily } from "./badge-catalog";
import type { GamificationCatalogItem } from "./gamification-catalog";
import { CURRENT_INFINITE_PROGRESSIONS } from "./current-progressions";

export type CurrentLeaderboardBadgeCounts = {
  badgeTotal: number;
  gradeCount: number;
  oneShotCount: number;
};

type CurrentLeaderboardBadge = {
  id: string;
  title: string;
  kind: "grade" | "one-shot";
};

export function countCurrentLeaderboardBadgeFacts(input: {
  gradeIds: Iterable<string>;
  oneShotIds: Iterable<string>;
}): CurrentLeaderboardBadgeCounts {
  const gradeCount = new Set(input.gradeIds).size;
  const oneShotCount = new Set(input.oneShotIds).size;
  return {
    badgeTotal: gradeCount + oneShotCount,
    gradeCount,
    oneShotCount,
  };
}

function isPublicCurrentDefinition(item: GamificationCatalogItem): boolean {
  const definition = item.kind === "progression"
    ? findBadgeDefinitionByFamily(
        CURRENT_INFINITE_PROGRESSIONS.find((progression) => progression.id === item.id)?.badgeFamily ?? "",
      )
    : findBadgeDefinition(item.id);

  return Boolean(
    definition &&
      definition.status === "CURRENT" &&
      definition.visibility !== "authorized_moderation" &&
      definition.visibility !== "not_exposed",
  );
}

/** Counts only acquired, public CURRENT grades and one-shot milestones. */
export function countCurrentLeaderboardBadges(
  catalog: readonly GamificationCatalogItem[],
): CurrentLeaderboardBadgeCounts {
  const gradeIds = new Set<string>();
  const oneShotIds = new Set<string>();

  const addProgressionBadges = (
    item: GamificationCatalogItem,
  ) => {
    if (!item.progression) return;
    for (const tier of [
      ...item.progression.previousTiers,
      item.progression.currentTier,
    ]) {
      if (tier.threshold > 0 && tier.achieved) {
        gradeIds.add(`${item.id}:${tier.id}`);
      }
    }
  };

  for (const item of catalog) {
    if (!isPublicCurrentDefinition(item)) continue;

    if (item.kind === "progression" && item.progression) {
      addProgressionBadges(item);
      continue;
    }

    if (item.kind === "milestone" && item.milestone?.achieved) {
      oneShotIds.add(item.id);
    }
  }

  return countCurrentLeaderboardBadgeFacts({ gradeIds, oneShotIds });
}

/** Projects the same acquired, public CURRENT badge set used by leaderboard counts. */
export function listCurrentLeaderboardBadges(
  catalog: readonly GamificationCatalogItem[],
): CurrentLeaderboardBadge[] {
  const badges = new Map<string, CurrentLeaderboardBadge>();
  for (const item of catalog) {
    if (!isPublicCurrentDefinition(item)) continue;
    if (item.kind === "progression" && item.progression) {
      for (const tier of [...item.progression.previousTiers, item.progression.currentTier]) {
        if (tier.threshold > 0 && tier.achieved) {
          const badge = { id: `${item.id}:${tier.id}`, title: tier.title, kind: "grade" as const };
          badges.set(badge.id, badge);
        }
      }
      continue;
    }
    if (item.kind === "milestone" && item.milestone?.achieved) {
      badges.set(item.id, { id: item.id, title: item.title, kind: "one-shot" });
    }
  }
  return [...badges.values()];
}
