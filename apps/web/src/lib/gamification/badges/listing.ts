import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCurrentGamificationFacts } from "../progression/gamification-facts-loader";
import { projectEconomyVisualGrades } from "../progression/economy-badge-grades";
import { getBadgeVisualIdentity } from "../progression/badge-visual-identity";
import { findBadgeDefinitionByFamily } from "../progression/badge-catalog";
import type { EconomyFamily } from "../progression/economy-calibration";
import type { EconomyProgressionProjection } from "../progression/gamification-catalog-progression-facts";
import {
  type GamificationBadgeEntry,
  type GamificationExplorerSummary,
} from "./families";
import {
  loadQuizLearningProgression,
  type LearningProgressionSummary,
} from "../progression/quiz-learning-progression";
import { PERSONAL_BADGE_DEFINITIONS } from "../progression/badge-catalog";
import { buildTerrainSpecializationProgressions } from "../progression/terrain-specializations";
import { loadTerrainSpecializationEvidence } from "../progression/terrain-specialization-evidence";
import { loadGamificationLedgerEvents, type GamificationLedgerEvent } from "../progression/gamification-summary-loader";
import {
  loadTerritorialLegendAwardProofs,
} from "../territorial-legends/award-facts";
import {
  TERRITORIAL_LEGEND_LONGEVITY_THRESHOLDS,
  territorialLegendFamilyId,
} from "../territorial-legends/rewards";
import { campaignYearForCivilDate } from "../territorial-legends/campaign";
import { TERRITORIAL_LEGEND_LEVELS } from "../territorial-legends/types";

export type GamificationBadgesListPayload = {
  badges: GamificationBadgeEntry[];
  badgeCatalog: typeof PERSONAL_BADGE_DEFINITIONS;
  /** Canonical user-facing quiz progression: one learning axis. */
  learningProgression: LearningProgressionSummary;
  /** Compatibility field retained for clients that still read the old plural key. */
  quizProgressions: LearningProgressionSummary[];
  unlockedCount: number;
  totalBadges: number;
  explorer: GamificationExplorerSummary;
};

function appendBadges(
  target: GamificationBadgeEntry[],
  source: GamificationBadgeEntry[],
): void {
  target.push(...source);
}

function buildTerrainSpecializationBadges(
  evidence: Awaited<ReturnType<typeof loadTerrainSpecializationEvidence>>,
  events: GamificationLedgerEvent[],
): GamificationBadgeEntry[] {
  const progressions = buildTerrainSpecializationProgressions(evidence, events);
  return progressions.map((progression) => ({
    id: `${progression.badgeId}:current`,
    definitionId: progression.badgeId,
    family: `terrain-specialization:${progression.id}`,
    status: "CURRENT" as const,
    scale: progression.parentProgressionId === "organisation" ? "gem" : "participant",
    name: progression.label,
    description: progression.description,
    icon: "🛡️",
    unlocked: progression.started,
    progress: { current: progression.verifiedActionCount, target: progression.nextThreshold },
    visualVariant: "terrain-specialization",
    tooltip: `Palier ${progression.currentTier || 0} · ${progression.verifiedActionCount} action(s) vérifiée(s)`,
  }));
}

function buildTerritorialLegendBadges(
  proofs: Awaited<ReturnType<typeof loadTerritorialLegendAwardProofs>>,
): GamificationBadgeEntry[] {
  const currentCampaignYear = campaignYearForCivilDate(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date()));
  return TERRITORIAL_LEGEND_LEVELS.map((level) => {
    const familyProofs = proofs.filter((proof) => proof.level === level && proof.campaignYear === currentCampaignYear);
    const longevityProofs = familyProofs.filter((proof) => proof.awardKind === "longevity");
    const current = longevityProofs.reduce((max, proof) => Math.max(max, proof.thresholdDays), 0);
    const next = TERRITORIAL_LEGEND_LONGEVITY_THRESHOLDS.find((threshold) => threshold > current) ?? null;
    const seasonEnded = familyProofs.some((proof) => proof.awardKind === "season_end");
    const definitionId = territorialLegendFamilyId(level);
    return {
      id: `${definitionId}:current`,
      definitionId,
      family: definitionId,
      status: "CURRENT",
      scale: "territorial",
      name: `Légende territoriale — ${level}`,
      description: "Conquête annuelle puis détention continue à 7, 30, 90 et 180 jours, avec fin de saison.",
      icon: "🗺️",
      unlocked: familyProofs.length > 0,
      progress: { current, target: next },
      visualVariant: "territorial",
      tooltip: seasonEnded
        ? `Fin de saison vérifiée · palier ${current} jour(s)`
        : next
          ? `Palier actuel ${current} jour(s) · prochain palier ${next} jour(s)`
          : `Palier maximal acquis: ${current} jour(s)`,
    } satisfies GamificationBadgeEntry;
  });
}

/** Render the same qualified grades used by the catalog and leaderboard. */
export function projectBadgeListGrades(
  projection: EconomyProgressionProjection,
): { badges: GamificationBadgeEntry[]; explorer: GamificationExplorerSummary } {
  const badges: GamificationBadgeEntry[] = [];
  let explorer: GamificationExplorerSummary = { currentPlaces: 0, nextTier: null, zonesToNext: 0 };
  for (const row of projection.progressions) {
    if (row.family === "moderation") continue;
    const family = row.family as EconomyFamily;
    const definitionFamily = family === "exploration" ? "explorer"
      : family === "participation" ? "participant"
      : family === "clean_zones" ? "clean-zones"
      : family === "product_feedback" ? "product-feedback" : family;
    const definition = findBadgeDefinitionByFamily(definitionFamily);
    const identity = getBadgeVisualIdentity(family);
    if (!definition || !identity) continue;
    const grades = projectEconomyVisualGrades(family, family, row.count);
    for (const grade of [...grades.previous, ...(grades.current ? [grades.current] : []), grades.next]) {
      badges.push({
        id: grade.id, definitionId: definition.id, family: definition.family,
        status: "CURRENT", scale: definition.scale, name: grade.label,
        description: definition.rule.description, icon: identity.icon,
        unlocked: row.count >= grade.threshold,
        progress: { current: row.count, target: grade.threshold },
      });
    }
    if (family === "exploration") {
      explorer = {
        currentPlaces: row.count,
        nextTier: { id: grades.next.id, title: grades.next.label, min: grades.next.threshold },
        zonesToNext: Math.max(0, grades.next.threshold - row.count),
      };
    }
  }
  return { badges, explorer };
}

export async function loadGamificationBadgesList(
  supabase: SupabaseClient,
  userId: string,
): Promise<GamificationBadgesListPayload> {
  const [facts, learningProgression, terrainEvidence, ledgerEvents, territorialProofs] = await Promise.all([
    loadCurrentGamificationFacts(supabase, userId),
    loadQuizLearningProgression(supabase, userId),
    loadTerrainSpecializationEvidence(supabase, userId),
    loadGamificationLedgerEvents(supabase, userId),
    loadTerritorialLegendAwardProofs(supabase, userId),
  ]);
  if (!facts.economyV3) throw new Error("Missing canonical economy projection");
  const { badges, explorer } = projectBadgeListGrades(facts.economyV3);
  appendBadges(badges, buildTerrainSpecializationBadges(terrainEvidence, ledgerEvents));
  appendBadges(badges, buildTerritorialLegendBadges(territorialProofs));
  return {
    badges, badgeCatalog: PERSONAL_BADGE_DEFINITIONS, learningProgression,
    quizProgressions: [learningProgression],
    unlockedCount: badges.filter((badge) => badge.unlocked).length,
    totalBadges: badges.length, explorer,
  };
}
