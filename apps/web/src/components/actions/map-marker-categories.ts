import type { ActionMapItem } from"@/lib/actions/types";
import {
 mapItemCigaretteButts,
 mapItemObservedPollutionScore,
 mapItemType,
 mapItemWasteKg,
} from"../../lib/actions/data-contract";
import type { PollutionScoreReferences, PollutionScoreScope } from"@/lib/actions/pollution/pollution-score";
import type {
 CurrentPlaceState,
 CurrentPlaceStateMode,
} from "@/lib/actions/pollution/current-place-state";
import {
  DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD,
  resolveActionPollutionScore,
  type PollutionScoreDisplayMethod,
} from "./map/scores/pollution-score-scope";

export type MarkerCategory =
 |"orange"
 |"red"
 |"violet"
 |"black"
 |"green"
 |"blue"
 |"unavailable"
 |"ashtray"
 |"bin"
 |"combo";

export type InfrastructureNeed ="ashtray" |"bin" |"combo";
export const INFRASTRUCTURE_ALERT_THRESHOLD = 75;

type AvailableInfrastructureCategory = {
  id: InfrastructureNeed;
  value: InfrastructureNeed;
  label: string;
  source: "public_action_collections";
  available: true;
  description: string;
};

type UnavailableInfrastructureCategory = {
  id: "explicit_reports" | "registered_bins" | "registered_ashtrays";
  label: string;
  source: "authorized_public_infrastructure_reports" | "verified_public_facility_catalog" | "paris_data_pvp";
  available: false;
  reason: string;
};

type InfrastructureCategory = AvailableInfrastructureCategory | UnavailableInfrastructureCategory;

export const INFRASTRUCTURE_CATEGORY_REGISTRY: readonly InfrastructureCategory[] = [
  {
    id: "bin",
    value: "bin",
    label: "Besoins estimés · bacs",
    source: "public_action_collections",
    available: true,
    description: "Besoin déduit de la composante Déchets des collectes publiques d’action.",
  },
  {
    id: "ashtray",
    value: "ashtray",
    label: "Besoins estimés · cendriers",
    source: "public_action_collections",
    available: true,
    description: "Besoin déduit de la composante Mégots des collectes publiques d’action.",
  },
  {
    id: "combo",
    value: "combo",
    label: "Besoins estimés · bacs + cendriers",
    source: "public_action_collections",
    available: true,
    description: "Les deux composantes de collecte atteignent leur seuil existant.",
  },
  {
    id: "explicit_reports",
    label: "Signalements explicites persistés",
    source: "authorized_public_infrastructure_reports",
    available: false,
    reason: "Aucun flux public autorisé de signalements d’infrastructure n’est branché à la carte.",
  },
  {
    id: "registered_bins",
    label: "Corbeilles recensées",
    source: "paris_data_pvp",
    available: false,
    reason: "Le jeu Paris Data PVP ne distingue pas les corbeilles : lib_classe est nul sur toutes ses lignes.",
  },
  {
    id: "registered_ashtrays",
    label: "Cendriers recensés",
    source: "verified_public_facility_catalog",
    available: false,
    reason: "Aucun inventaire public vérifié de cendriers n’est branché à la carte.",
  },
] as const;

export const AVAILABLE_INFRASTRUCTURE_CATEGORIES =
  INFRASTRUCTURE_CATEGORY_REGISTRY.filter(
    (category): category is AvailableInfrastructureCategory => category.available,
  );
export const UNAVAILABLE_INFRASTRUCTURE_CATEGORIES =
  INFRASTRUCTURE_CATEGORY_REGISTRY.filter(
    (category): category is UnavailableInfrastructureCategory => !category.available,
  );

export const SCORE_THRESHOLDS = {
 CRITICAL: 80,
 STRONG: 60,
 MEDIUM: 30,
};

export const ACTION_POLLUTION_COLOR_THRESHOLDS = {
 BLUE: 0,
 ORANGE: SCORE_THRESHOLDS.MEDIUM,
 RED: SCORE_THRESHOLDS.STRONG,
 VIOLET: SCORE_THRESHOLDS.CRITICAL,
 BLACK: 100,
} as const;

const COLOR_TOKENS = {
 BLUE: { h: 199, s: 89, l: 48 }, // Premier seuil de pollution
 VIOLET: { h: 262, s: 80, l: 50 }, // Critique
 RED: { h: 2, s: 82, l: 62 }, // Fort (rouge clair)
 ORANGE: { h: 35, s: 90, l: 50 }, // Moyen
 GREEN: { h: 142, s: 70, l: 45 }, // Lieu propre explicite
 BLACK: { h: 0, s: 0, l: 8 }, // Pollution extrême
};

export const ACTION_POLLUTION_COLOR_STOPS = [
 { key: "blue", label: "Bleu · premier seuil de pollution", threshold: ACTION_POLLUTION_COLOR_THRESHOLDS.BLUE, token: COLOR_TOKENS.BLUE },
 { key: "orange", label: "Orange · pollution moyenne", threshold: ACTION_POLLUTION_COLOR_THRESHOLDS.ORANGE, token: COLOR_TOKENS.ORANGE },
 { key: "red", label: "Rouge · pollution forte", threshold: ACTION_POLLUTION_COLOR_THRESHOLDS.RED, token: COLOR_TOKENS.RED },
 { key: "violet", label: "Violet · pollution critique", threshold: ACTION_POLLUTION_COLOR_THRESHOLDS.VIOLET, token: COLOR_TOKENS.VIOLET },
 { key: "black", label: "Noir · pollution extrême", threshold: ACTION_POLLUTION_COLOR_THRESHOLDS.BLACK, token: COLOR_TOKENS.BLACK },
] as const;

export const DEFAULT_VISIBLE_CATEGORIES: Record<MarkerCategory, boolean> = {
 orange: true,
 red: true,
 violet: true,
 black: true,
 green: true,
 blue: true,
 unavailable: true,
 ashtray: true,
 bin: true,
 combo: true,
};

export function resolveItemPollutionScores(
 item: ActionMapItem,
 references?: PollutionScoreReferences | null,
): {
 wasteScore: number | null;
 buttsScore: number | null;
 severityScore: number | null;
} {
 const score = resolveActionPollutionScore(item, references, {
   scope: "global",
 });

 return {
   wasteScore: score.wasteScore,
   buttsScore: score.buttsScore,
   severityScore: score.score,
 };
}

export function resolveDynamicColor(score: number): string {
 const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
 const normalizedScore = Math.max(0, Math.min(100, Number(score) || 0));
 const stops = ACTION_POLLUTION_COLOR_STOPS;
 const upperIndex = stops.findIndex((stop) => normalizedScore <= stop.threshold);
 const index = upperIndex <= 0 ? 1 : upperIndex;
 const lower = stops[index - 1];
 const upper = stops[index];
 const span = upper.threshold - lower.threshold;
 const t = span === 0 ? 1 : (normalizedScore - lower.threshold) / span;
 const h = lerp(lower.token.h, upper.token.h, t);
 const s = lerp(lower.token.s, upper.token.s, t);
 const l = lerp(lower.token.l, upper.token.l, t);
 return `hsl(${h}, ${s}%, ${l}%)`;
}

export const CLEAN_PLACE_COLOR = `hsl(${COLOR_TOKENS.GREEN.h}, ${COLOR_TOKENS.GREEN.s}%, ${COLOR_TOKENS.GREEN.l}%)`;
export const TRASH_SPOTTER_NEUTRAL_COLOR = "#64748b";

export type MarkerCategoryResolutionOptions = {
 displayMode?: CurrentPlaceStateMode;
 scoreScope?: PollutionScoreScope;
 now?: string | Date | number;
 currentPlaceState?: CurrentPlaceState | null;
 referencesLoading?: boolean;
  scoreMethod?: PollutionScoreDisplayMethod;
};

type ActionColorReason = "measurements_missing" | "zero_collection" | "reference_unavailable" | "method_data_unavailable" | "loading";

export const ACTION_COLOR_REASON_LABELS: Record<ActionColorReason, string> = {
 measurements_missing: "Mesures absentes",
 zero_collection: "Collecte nulle déclarée",
 reference_unavailable: "Référence indisponible",
  method_data_unavailable: "Donnée requise par cette méthode indisponible",
 loading: "Référence en cours de chargement",
};

/** Presentation only: a score rounded to zero is not a zero collection. */
export function resolveActionCollectionColorExclusion(
 item: ActionMapItem,
): "measurements_missing" | "zero_collection" | null {
 if (mapItemType(item) !== "action") return null;
 const amounts = [mapItemWasteKg(item), mapItemCigaretteButts(item)];
 if (amounts.every((amount) => amount === null)) return "measurements_missing";
 if (amounts.includes(0) && amounts.every((amount) => amount === null || amount === 0)) {
   return "zero_collection";
 }
 return null;
}

export function resolveActionColorReason(
 item: ActionMapItem,
 references?: PollutionScoreReferences | null,
 options: MarkerCategoryResolutionOptions = {},
): ActionColorReason | null {
 if (mapItemType(item) !== "action") return null;
 const collectionExclusion = resolveActionCollectionColorExclusion(item);
 if (collectionExclusion) return collectionExclusion;
  const scoreMethod = options.scoreMethod ?? DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD;
  const hasMethodMeasurements = hasMeasurementsForMethod(item, scoreMethod);
  if (!hasMethodMeasurements) return "method_data_unavailable";
 if (options.referencesLoading && !references) return "loading";
 return resolveCategoryScore(item, references, options) === null ? "reference_unavailable" : null;
}

function hasMeasurementsForMethod(item: ActionMapItem, method: PollutionScoreDisplayMethod): boolean {
  if (method === "maximum") return true;
  const waste = mapItemWasteKg(item);
  const butts = mapItemCigaretteButts(item);
  if (method === "average") return waste !== null && waste !== undefined && butts !== null && butts !== undefined;
  return method === "butts"
    ? butts !== null && butts !== undefined
    : waste !== null && waste !== undefined;
}

function resolveCategoryScore(
 item: ActionMapItem,
 references?: PollutionScoreReferences | null,
 options: MarkerCategoryResolutionOptions = {},
): number | null {
 const itemType = mapItemType(item);
 if (itemType === "clean_place") {
   return null;
 }

 if (itemType === "spot") {
   return mapItemObservedPollutionScore(item);
 }

 return resolveActionPollutionScore(item, references, {
   scope: options.scoreScope ?? "global",
   now: options.now ?? new Date(),
   displayMode: options.displayMode ?? "observed",
   currentPlaceState: options.currentPlaceState ?? null,
   method: options.scoreMethod ?? DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD,
 }).score;
}

export function classifyPollutionColor(
 item: ActionMapItem,
 references?: PollutionScoreReferences | null,
 options: MarkerCategoryResolutionOptions = {},
): Exclude<MarkerCategory,"ashtray" |"bin" | "combo"> {
 if (mapItemType(item) === "clean_place") return"green";
 if (resolveActionColorReason(item, references, options) !== null) return"unavailable";
 const score = resolveCategoryScore(item, references, options);
 if (score === null) return"unavailable";
 if (score >= ACTION_POLLUTION_COLOR_THRESHOLDS.BLACK) return"black";
 if (score >= ACTION_POLLUTION_COLOR_THRESHOLDS.VIOLET) return"violet";
 if (score >= ACTION_POLLUTION_COLOR_THRESHOLDS.RED) return"red";
 if (score >= ACTION_POLLUTION_COLOR_THRESHOLDS.ORANGE) return"orange";
 return"blue";
}

export function deriveMarkerCategories(
 item: ActionMapItem,
 references?: PollutionScoreReferences | null,
 options: MarkerCategoryResolutionOptions = {},
): MarkerCategory[] {
 if (resolveActionColorReason(item, references, options) === "loading") return [];
 const categories: MarkerCategory[] = [classifyPollutionColor(item, references, options)];
 const infrastructureNeed = resolveInfrastructureNeed(item, references);

 if (infrastructureNeed) {
 categories.push(infrastructureNeed);
 }

 return categories;
}

export function resolveInfrastructureNeed(
 item: ActionMapItem,
 references?: PollutionScoreReferences | null,
): InfrastructureNeed | null {
 if (mapItemType(item) !== "action") return null;
 const pollutionScores = resolveItemPollutionScores(item, references);
 const wasteScore = pollutionScores.wasteScore;
 const buttsScore = pollutionScores.buttsScore;
 const needsBin = wasteScore !== null && wasteScore >= INFRASTRUCTURE_ALERT_THRESHOLD;
 const needsAshtray = buttsScore !== null && buttsScore >= INFRASTRUCTURE_ALERT_THRESHOLD;

 if (needsBin && needsAshtray) {
 return"combo";
 }
 if (needsAshtray) {
 return"ashtray";
 }
 if (needsBin) {
 return"bin";
 }
 return null;
}

export function resolveInfrastructureEmoji(
 item: ActionMapItem,
 references?: PollutionScoreReferences | null,
): string | null {
 const need = resolveInfrastructureNeed(item, references);
 if (need ==="combo") {
 return"💰";
 }
 if (need ==="ashtray") {
 return"🚬";
 }
 if (need ==="bin") {
 return"🗑️";
 }
 return null;
}

export function isVisibleWithCategoryFilter(
 item: ActionMapItem,
 visibleCategories: Record<MarkerCategory, boolean>,
 references?: PollutionScoreReferences | null,
 options: MarkerCategoryResolutionOptions = {},
): boolean {
 if (resolveActionColorReason(item, references, options) === "loading") return true;
 const categories = deriveMarkerCategories(item, references, options);
 return categories.some((category) => visibleCategories[category]);
}
