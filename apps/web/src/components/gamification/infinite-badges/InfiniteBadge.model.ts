import {
  computeLevel, computeBadgeRank, BADGE_TIER_STYLES, nextThreshold,
  canonicalBadgeFamily, type BadgeFamily,
} from "./utils";
import { getGamificationBadgeState } from "@/components/gamification/badge-ui";
import { projectEconomyVisualGrades } from "@/lib/gamification/progression/economy-badge-grades";
import type { EconomyFamily } from "@/lib/gamification/progression/economy-calibration";

export type InfiniteBadgeModelInput = {
  icon: string;
  title: string;
  total: number;
  step: number;
  family?: BadgeFamily;
};

export function buildInfiniteBadgeModel({ icon, title, total, step, family }: InfiniteBadgeModelInput) {
  const canonical = canonicalBadgeFamily(family);
  const mission = canonical === "explorer" ? "exploration"
    : canonical === "participant" ? "participation"
    : canonical === "clean-zones" ? "clean_zones"
    : canonical === "product-feedback" ? "product_feedback" : canonical;
  if (mission) {
    const grades = projectEconomyVisualGrades(mission, mission as EconomyFamily, total);
    const level = grades.current?.rank ?? 0;
    const base = grades.current?.threshold ?? 0;
    const rank = computeBadgeRank(level);
    return {
      level, currentBadgeId: grades.current?.id ?? null, nextBadgeId: grades.next.id,
      rank, styles: BADGE_TIER_STYLES[rank.tier],
      state: getGamificationBadgeState(total, base),
      displayTitle: grades.current?.label ?? title, displayIcon: icon,
      displayRank: grades.current?.label ?? title,
      next: grades.next.threshold,
      progress: Math.max(0, Math.min(1, (total - base) / (grades.next.threshold - base))),
    };
  }
  const level = computeLevel(total, step);
  const next = nextThreshold(level, step);
  const rank = computeBadgeRank(level);
  const base = level * step;
  return {
    level, currentBadgeId: null, nextBadgeId: null, rank, styles: BADGE_TIER_STYLES[rank.tier],
    state: getGamificationBadgeState(total, base), displayTitle: title, displayIcon: icon,
    displayRank: `${rank.grade} ${rank.subGrade}`.trim(), next,
    progress: next > base ? Math.max(0, Math.min(1, (total - base) / (next - base))) : 0,
  };
}
