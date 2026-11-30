import { findBadgeDefinition } from "../progression/badge-catalog";
import type {
  GamificationBadgeScale,
  GamificationBadgeStatus,
} from "../progression/progression-types";
import {
  buildGemGradeCatalog,
  computeOrganisationProgress,
  ORGANISATION_GEM_CONFIG,
} from "../progression/gem-progression";
type ExplorerBadgeTier = "wood" | "bronze" | "silver" | "gold" | "diamond" | "cosmic";

type ExplorerBadgeRank = {
  grade: string;
  subGrade: string;
  tier: ExplorerBadgeTier;
  icon: string;
  title: string;
};

export type GamificationBadgeEntry = {
  id: string;
  definitionId: string;
  family: string;
  status: GamificationBadgeStatus;
  scale: GamificationBadgeScale;
  name: string;
  description: string;
  icon: string;
  unlocked: boolean;
  progress: { current: number; target: number | null };
  visualVariant?: string;
  tooltip?: string;
};

export type GamificationExplorerSummary = {
  currentPlaces: number;
  nextTier: { id: string; title: string; min: number } | null;
  zonesToNext: number;
};

export type ExplorerTier = {
  min: number;
  max: number;
  id: string;
  title: string;
  icon: string;
  texture: string;
};

type BadgeTierDefinition = {
  threshold: number;
  id: string;
  label: string;
  iconVariant: string;
  visualVariant: string;
  tooltip: string;
  xp: number;
};

type QuizProgressionTierDefinition = {
  id: string;
  label: string;
  description: string;
  icon: string;
};

/**
 * Legacy nested learning milestone display kept for API compatibility.
 * It is not one of the nine top-level CURRENT infinite progressions.
 */
export type LearningMilestoneFamily = {
  id: string;
  name: string;
  description: string;
  status: "compatibility";
  tiers: QuizProgressionTierDefinition[];
};

type LegacyBadgeDefinition = {
  id: string;
  name: string;
  description: string;
  icon: string;
  special?: "first_trace_utile" | "trace_fondatrice" | "actions_validated";
};

function badgeMetadata(idOrAlias: string): Pick<
  GamificationBadgeEntry,
  "definitionId" | "family" | "status" | "scale"
> {
  const definition = findBadgeDefinition(idOrAlias);
  if (!definition) {
    throw new Error(`Unknown canonical badge definition: ${idOrAlias}`);
  }
  return {
    definitionId: definition.id,
    family: definition.family,
    status: definition.status,
    scale: definition.scale,
  };
}

export const EXPLORER_TIERS: readonly ExplorerTier[] = [
  { min: 0, max: 0, id: "explorer-observateur", title: "Observateur", icon: "👀", texture: "/images/textures/parchment.svg" },
  { min: 1, max: 2, id: "explorer-wood", title: "Promeneur Local", icon: "👣", texture: "/images/textures/parchment.svg" },
  { min: 3, max: 4, id: "explorer-arpenteur", title: "Arpenteur", icon: "🥉", texture: "/images/textures/bronze-map.svg" },
  { min: 5, max: 7, id: "explorer-eclaireur", title: "Éclaireur", icon: "🔦", texture: "/images/textures/silver-map.svg" },
  { min: 8, max: 10, id: "explorer-patrouilleur", title: "Patrouilleur", icon: "🚶", texture: "/images/textures/silver-map.svg" },
  { min: 11, max: 14, id: "explorer-repereur", title: "Repéreur", icon: "📍", texture: "/images/textures/gold-topo.svg" },
  { min: 15, max: 19, id: "explorer-cartographe", title: "Cartographe", icon: "🗺️", texture: "/images/textures/gold-topo.svg" },
  { min: 20, max: 24, id: "explorer-coordinateur", title: "Coordinateur", icon: "🧭", texture: "/images/textures/diamond-holo.svg" },
  { min: 25, max: 29, id: "explorer-sentinelle", title: "Sentinelle", icon: "🛡️", texture: "/images/textures/diamond-holo.svg" },
  { min: 30, max: 34, id: "explorer-regulateur", title: "Régulateur", icon: "⚖️", texture: "/images/textures/diamond-holo.svg" },
  { min: 35, max: 44, id: "explorer-conservateur", title: "Conservateur", icon: "🌳", texture: "/images/textures/cosmic-holo.svg" },
  { min: 45, max: 49, id: "explorer-gardien", title: "Gardien", icon: "🦺", texture: "/images/textures/cosmic-holo.svg" },
  { min: 50, max: Number.MAX_SAFE_INTEGER, id: "explorer-cosmic", title: "Maître des Cartes", icon: "🔭", texture: "/images/textures/cosmic-holo.svg" },
] as const;

export const CLEAN_ZONES_TIERS: readonly BadgeTierDefinition[] = [
  { threshold: 1, id: "clean-zones-breeze", label: "Brise", iconVariant: "breeze", visualVariant: "atmosphere", tooltip: "1 zone propre validée ou nettoyée", xp: 1 },
  { threshold: 3, id: "clean-zones-horizon", label: "Horizon", iconVariant: "horizon", visualVariant: "atmosphere", tooltip: "3 zones propres validées ou nettoyées", xp: 1 },
  { threshold: 5, id: "clean-zones-azure", label: "Azur", iconVariant: "azure", visualVariant: "atmosphere", tooltip: "5 zones propres validées ou nettoyées", xp: 1 },
  { threshold: 8, id: "clean-zones-dawn", label: "Aurore", iconVariant: "dawn", visualVariant: "atmosphere", tooltip: "8 zones propres validées ou nettoyées", xp: 1 },
  { threshold: 10, id: "clean-zones-zenith", label: "Zénith", iconVariant: "zenith", visualVariant: "atmosphere", tooltip: "10 zones propres validées ou nettoyées", xp: 1 },
  { threshold: 15, id: "clean-zones-stratosphere", label: "Stratosphère", iconVariant: "stratosphere", visualVariant: "precious", tooltip: "15 zones propres validées ou nettoyées", xp: 1 },
  { threshold: 20, id: "clean-zones-ether", label: "Éther", iconVariant: "ether", visualVariant: "precious", tooltip: "20 zones propres validées ou nettoyées", xp: 1 },
  { threshold: 25, id: "clean-zones-helios", label: "Hélios", iconVariant: "helios", visualVariant: "precious", tooltip: "25 zones propres validées ou nettoyées", xp: 1 },
  { threshold: 30, id: "clean-zones-harmony", label: "Harmonie", iconVariant: "harmony", visualVariant: "precious", tooltip: "30 zones propres validées ou nettoyées", xp: 1 },
  { threshold: 40, id: "clean-zones-eden", label: "Eden", iconVariant: "eden", visualVariant: "precious", tooltip: "40 zones propres validées ou nettoyées", xp: 1 },
] as const;

export const PARTICIPANT_TIERS: readonly BadgeTierDefinition[] = [
  { threshold: 0, id: "participant-0", label: "Observateur", iconVariant: "marker", visualVariant: "parchment", tooltip: "Point de départ de la participation aux actions de dépollution", xp: 0 },
  { threshold: 1, id: "participant-1", label: "Promeneur Local", iconVariant: "footprints", visualVariant: "parchment", tooltip: "Première participation utile", xp: 1 },
  { threshold: 3, id: "participant-3", label: "Éclaireur", iconVariant: "compass", visualVariant: "bronze", tooltip: "Participation assidue sur plusieurs lieux", xp: 1 },
  { threshold: 5, id: "participant-5", label: "Patrouilleur", iconVariant: "boots", visualVariant: "silver", tooltip: "Participation récurrente à des opérations locales", xp: 1 },
  { threshold: 10, id: "participant-10", label: "Cartographe", iconVariant: "map", visualVariant: "gold", tooltip: "Contribue à la couverture cartographique par l’action", xp: 1 },
  { threshold: 15, id: "participant-15", label: "Coordinateur", iconVariant: "compass-rose", visualVariant: "platinum", tooltip: "Joue un rôle central dans les actions", xp: 1 },
  { threshold: 20, id: "participant-20", label: "Sentinelle", iconVariant: "shield", visualVariant: "diamond", tooltip: "Garantie la pérennité des nettoyages", xp: 1 },
  { threshold: 25, id: "participant-25", label: "Conservateur", iconVariant: "tree", visualVariant: "cosmic", tooltip: "Impact territorial notable", xp: 1 },
  { threshold: 30, id: "participant-30", label: "Gardien", iconVariant: "guardian", visualVariant: "cosmic", tooltip: "Ambassadeur de terrain", xp: 1 },
] as const;

/** Historical tiers are stable; subsequent participation thresholds continue every ten confirmed attendances. */
export function participantTiersThrough(current: number): readonly BadgeTierDefinition[] {
  const tiers = [...PARTICIPANT_TIERS];
  for (let threshold = 40; threshold <= Math.max(40, Math.trunc(current)); threshold += 10) {
    tiers.push({ threshold, id: `participant-${threshold}`, label: `Participant ${threshold}`, iconVariant: "guardian", visualVariant: "cosmic", tooltip: `${threshold} participations confirmées`, xp: 1 });
  }
  return tiers;
}

/** Exploration uses the same established badge family and continues every ten distinct visited places. */
export function explorerTiersThrough(current: number): readonly ExplorerTier[] {
  const tiers = [...EXPLORER_TIERS];
  for (let min = 60; min <= Math.max(60, Math.trunc(current)); min += 10) {
    tiers.push({ min, max: min + 9, id: `explorer-cosmic-${min}`, title: `Maître des Cartes ${min}`, icon: "🔭", texture: "/images/textures/cosmic-holo.svg" });
  }
  return tiers;
}

/** Clean-zone continuation is badge-only; the existing per-zone XP remains the sole award. */
export function cleanZoneTiersThrough(current: number): readonly BadgeTierDefinition[] {
  const tiers = [...CLEAN_ZONES_TIERS];
  for (let threshold = 50; threshold <= Math.max(50, Math.trunc(current)); threshold += 10) {
    tiers.push({ threshold, id: `clean-zones-eden-${threshold}`, label: `Eden ${threshold}`, iconVariant: "eden", visualVariant: "precious", tooltip: `${threshold} zones propres validées ou nettoyées`, xp: 0 });
  }
  return tiers;
}

const QUIZ_TYPE_PROGRESS_TIERS: readonly QuizProgressionTierDefinition[] = [
  {
    id: "quiz-type-50",
    label: "50 réponses justes",
    description: "Palier intermédiaire à 50 bonnes réponses sur un même type de question.",
    icon: "✨",
  },
  {
    id: "quiz-type-100",
    label: "100 réponses justes",
    description: "Grand palier à 100 bonnes réponses sur un même type de question.",
    icon: "🏅",
  },
] as const;

const QUIZ_BALANCE_PROGRESS_TIERS: readonly QuizProgressionTierDefinition[] = [
  {
    id: "quiz-balance-10",
    label: "10 réponses justes",
    description: "Premier palier équilibré quand tous les types atteignent 10 bonnes réponses.",
    icon: "🧠",
  },
  {
    id: "quiz-balance-50",
    label: "50 réponses justes",
    description: "Palier intermédiaire équilibré quand tous les types atteignent 50 bonnes réponses.",
    icon: "✨",
  },
  {
    id: "quiz-balance-100",
    label: "100 réponses justes",
    description: "Grand palier équilibré quand tous les types atteignent 100 bonnes réponses.",
    icon: "🏅",
  },
] as const;

export function buildQuizTypeProgression(): LearningMilestoneFamily {
  return {
    id: "quiz-type-progress",
    name: "Progression quiz par type",
    description: "Échelle active pour suivre les réponses justes par type de question.",
    status: "compatibility",
    tiers: [...QUIZ_TYPE_PROGRESS_TIERS],
  };
}

export function buildQuizBalanceProgression(): LearningMilestoneFamily {
  return {
    id: "quiz-balance-progress",
    name: "Quiz équilibré",
    description: "Échelle active pour encourager l'entraînement sur tous les types de questions.",
    status: "compatibility",
    tiers: [...QUIZ_BALANCE_PROGRESS_TIERS],
  };
}

const ACTION_BADGES: readonly LegacyBadgeDefinition[] = [
  {
    id: findBadgeDefinition("premiere_trace_utile")!.id,
    name: findBadgeDefinition("premiere_trace_utile")!.label,
    description: findBadgeDefinition("premiere_trace_utile")!.rule.description,
    special: "first_trace_utile",
    icon: "badge-check",
  },
  {
    id: findBadgeDefinition("trace_fondatrice")!.id,
    name: findBadgeDefinition("trace_fondatrice")!.label,
    description: findBadgeDefinition("trace_fondatrice")!.rule.description,
    special: "trace_fondatrice",
    icon: "sparkles",
  },
  { id: "cleaner", name: "Nettoyeur", description: "Valider 5 actions", special: "actions_validated", icon: "🧹" },
] as const;

function buildTierBadge(
  tier: BadgeTierDefinition,
  current: number,
  family: string,
): GamificationBadgeEntry {
  return {
    id: tier.id,
    ...badgeMetadata(family),
    name: tier.label,
    description: tier.tooltip,
    icon: tier.iconVariant,
    visualVariant: tier.visualVariant,
    tooltip: tier.tooltip,
    unlocked: current >= tier.threshold,
    progress: { current, target: tier.threshold },
  };
}

export function buildExplorerFamily(currentPlaces: number): {
  badges: GamificationBadgeEntry[];
  summary: GamificationExplorerSummary;
} {
  const current = Math.max(0, Math.trunc(currentPlaces));
  const tiers = explorerTiersThrough(current + 10);
  const highestTierReached = getHighestExplorerTier(current);

  const nextTier: ExplorerTier | null = tiers.find((tier) => tier.min > highestTierReached.min) ?? null;
  const zonesToNext = nextTier ? Math.max(0, nextTier.min - current) : 0;

  const badges = tiers.map((tier) => {
    const unlocked = current >= tier.min;
    const tierCurrent = Math.max(
      0,
      Math.min(current, tier.max) - tier.min + (current >= tier.min ? 1 : 0),
    );
    const tierTarget = tier.max === Number.MAX_SAFE_INTEGER ? Math.max(50, tier.min) : tier.max - tier.min + 1;

    return {
      id: tier.id,
      ...badgeMetadata("explorer"),
      name: tier.title,
      description: `Visiter des lieux pour révéler la carte — niveau ${tier.title}`,
      icon: tier.icon,
      unlocked,
      progress: { current: tierCurrent, target: tierTarget },
    } satisfies GamificationBadgeEntry;
  });

  return {
    badges,
    summary: {
      currentPlaces: current,
      nextTier: nextTier ? { id: nextTier.id, title: nextTier.title, min: nextTier.min } : null,
      zonesToNext,
    },
  };
}

export function buildCleanZonesBadges(cleanZonesCount: number): GamificationBadgeEntry[] {
  const current = Math.max(0, Math.trunc(cleanZonesCount));
  return cleanZoneTiersThrough(current + 10).map((tier) => buildTierBadge(tier, current, "clean-zones"));
}

export function buildParticipantBadges(participationCount: number): GamificationBadgeEntry[] {
  const current = Math.max(0, Math.trunc(participationCount));
  return participantTiersThrough(current + 10).map((tier) => buildTierBadge(tier, current, "participant"));
}

export function buildOrganisationBadges(organisedActionsCount: number): GamificationBadgeEntry[] {
  const current = Math.max(0, Math.trunc(organisedActionsCount));
  const progression = computeOrganisationProgress(current);
  const grades = buildGemGradeCatalog(ORGANISATION_GEM_CONFIG);
  const visibleGrades = [progression.currentGrade, progression.nextGrade]
    .filter((grade): grade is NonNullable<typeof grade> => Boolean(grade))
    .reduce(
      (all, grade) => all.some((candidate) => candidate.id === grade.id) ? all : [...all, grade],
      grades,
    );

  return visibleGrades.map((grade) => ({
    id: grade.id,
    ...badgeMetadata("organisation"),
    name: grade.label,
    description: grade.tooltip ?? `Palier Organisation à ${grade.threshold} actions validées`,
    icon: grade.iconVariant ?? "users",
    visualVariant: grade.visualVariant ?? "stone",
    tooltip: grade.tooltip ?? `Palier Organisation à ${grade.threshold} actions validées`,
    unlocked: current >= grade.threshold,
    progress: { current, target: grade.threshold },
  }));
}

export function buildActionBadges(
  actionsCount: number,
  completeActionsCount: number,
): GamificationBadgeEntry[] {
  const actions = Math.max(0, Math.trunc(actionsCount));
  const completeActions = Math.max(0, Math.trunc(completeActionsCount));

  return ACTION_BADGES.map((badge) => {
    let isUnlocked = false;
    let progress: GamificationBadgeEntry["progress"] = { current: 0, target: null };

    if (badge.special === "actions_validated") {
      isUnlocked = actions >= 5;
      progress = { current: actions, target: 5 };
    } else if (badge.special === "first_trace_utile" || badge.special === "trace_fondatrice") {
      isUnlocked = completeActions >= 1;
      progress = { current: completeActions, target: 1 };
    }

    return {
      id: badge.id,
      ...badgeMetadata(badge.id),
      name: badge.name,
      description: badge.description,
      icon: badge.icon,
      unlocked: isUnlocked,
      progress,
    } satisfies GamificationBadgeEntry;
  });
}

function getHighestExplorerTier(currentPlaces: number) {
  const current = Math.max(0, Math.trunc(currentPlaces));
  let highestTierReached: ExplorerTier = EXPLORER_TIERS[0]!;

  for (const tier of explorerTiersThrough(current)) {
    if (current >= tier.min) {
      highestTierReached = tier;
    }
  }

  return highestTierReached;
}

function explorerBadgeTier(minimum: number): ExplorerBadgeTier {
  if (minimum >= 35) return "cosmic";
  if (minimum >= 20) return "diamond";
  if (minimum >= 8) return "gold";
  if (minimum >= 3) return "bronze";
  return "wood";
}

/** The profile card uses the same explorer tiers as the badge-list surface. */
export function computeExplorerBadgeRank(currentPlaces: number): ExplorerBadgeRank {
  const tier = getHighestExplorerTier(currentPlaces);
  return {
    grade: tier.title,
    subGrade: "",
    tier: explorerBadgeTier(tier.min),
    icon: tier.icon,
    title: tier.title,
  };
}

export function computeExplorerProgression(currentPlaces: number) {
  const current = Math.max(0, Math.trunc(currentPlaces));
  const currentTier = getHighestExplorerTier(current);
  const nextTier = EXPLORER_TIERS.find((tier) => tier.min > currentTier.min) ?? null;
  const progressStart = currentTier.min;
  const progressEnd = nextTier?.min ?? progressStart + 5;
  const progressSpan = Math.max(1, progressEnd - progressStart);

  return {
    current,
    currentTier,
    nextTier,
    progressPercent: Math.round(
      (Math.max(0, Math.min(current - progressStart, progressSpan)) / progressSpan) * 100,
    ),
  };
}
