import { SPECIALIZATION_VISUALS, COLLECTION_VISUALS } from "./badge-visual-identity";
import {
  CURRENT_MILESTONES,
  CURRENT_SCHOOL_COLLECTIVE_RECOGNITIONS,
  CURRENT_INTERSTRUCTURE_COOPERATION,
} from "./current-milestones";
import { CURRENT_INFINITE_PROGRESSIONS } from "./current-progressions";
import type {
  GamificationBadgeDefinition,
  GamificationProgressionDefinition,
  MilestoneDefinition,
  ActionCollectiveRecognitionDefinition,
} from "./progression-types";
import { TERRAIN_SPECIALIZATIONS } from "./terrain-specializations";
import { TERRITORIAL_LEGEND_LEVELS } from "../territorial-legends/types";
import { territorialLegendFamilyId } from "../territorial-legends/rewards";
import { ENGAGEMENT_COLLECTIONS, ENGAGEMENT_POLICY_VERSION } from "./engagement-expansion-policy";

function progressionBadgeDefinition(
  progression: GamificationProgressionDefinition,
): GamificationBadgeDefinition {
  return {
    id: progression.badgeId ?? progression.badgeFamily,
    family: progression.badgeFamily,
    status: "CURRENT",
    label: progression.label,
    scale: progression.scale,
    metric: progression.metric,
    sourceDomain: progression.sourceDomain,
    visibility: progression.visibility,
    progressionId: progression.id,
    rule: { kind: "infinite_thresholds", description: progression.description },
    xpPolicy: progression.xpPolicy,
    aliases: [],
  };
}

function milestoneBadgeDefinition(
  milestone: MilestoneDefinition,
): GamificationBadgeDefinition {
  return {
    id: milestone.badgeId ?? milestone.id,
    family: `milestone:${milestone.id}`,
    status: "CURRENT",
    label: milestone.label,
    scale: "one_shot",
    metric: milestone.factKey,
    sourceDomain: milestone.sourceDomain,
    visibility: milestone.visibility,
    progressionId: null,
    rule: { kind: "one_shot", description: milestone.description },
    xpPolicy: milestone.xpPolicy,
    aliases: milestone.legacyId ? [milestone.legacyId] : [],
  };
}

function actionCollectiveBadgeDefinition(
  recognition: ActionCollectiveRecognitionDefinition,
): GamificationBadgeDefinition {
  return {
    id: recognition.badgeId,
    family: recognition.id === "interstructure_cooperation" ? "action-collective:interstructure_cooperation" : `school-action:${recognition.id}`,
    status: "CURRENT",
    label: recognition.label,
    scale: "one_shot",
    metric: recognition.factKey,
    sourceDomain: recognition.sourceDomain,
    visibility: recognition.visibility,
    progressionId: null,
    rule: { kind: "one_shot", description: recognition.description },
    xpPolicy: recognition.xpPolicy,
    aliases: [],
  };
}

const CURRENT_TERRAIN_SPECIALIZATION_BADGE_DEFINITIONS = TERRAIN_SPECIALIZATIONS.map((specialization) => ({
  id: specialization.badgeId,
  family: `terrain-specialization:${specialization.id}`,
  status: "CURRENT" as const,
  label: specialization.label,
  scale: SPECIALIZATION_VISUALS[specialization.id].scale,
  metric: "verified_role_attestation_actions",
  sourceDomain: specialization.sourceDomain,
  visibility: "current_user" as const,
  progressionId: specialization.parentProgressionId,
  subProgressionId: specialization.id,
  rule: { kind: "infinite_thresholds" as const, description: specialization.description },
  xpPolicy: {
    kind: "specialization_thresholds" as const,
    version: "terrain-specializations-2026.10-v1",
    xpPerTier: specialization.xpPerTier,
  },
  aliases: [],
}));

const CURRENT_ENGAGEMENT_COLLECTION_BADGE_DEFINITIONS = ENGAGEMENT_COLLECTIONS.map((collection) => ({
  id: `engagement_collection:${collection.id}`,
  family: `engagement:${collection.id}`,
  status: "CURRENT" as const,
  label: collection.label,
  scale: COLLECTION_VISUALS[collection.id].scale,
  metric: `${collection.proof}_count`,
  sourceDomain: `engagement_expansion:${collection.proof}`,
  visibility: "current_user" as const,
  progressionId: collection.xp > 0 ? collection.parent : null,
  subProgressionId: collection.id,
  rule: { kind: "repeatable_collection" as const, description: `Progression évolutive selon ${collection.label}.` },
  xpPolicy: collection.xp > 0
    ? { kind: "engagement_collection_thresholds" as const, version: ENGAGEMENT_POLICY_VERSION, xpPerTier: collection.xp, firstTierXp: collection.id === "parrainage" ? 0.5 : collection.xp }
    : { kind: "none" as const, reason: "Collection sans XP dédiée." },
  aliases: [],
}));

/** Canonical identities for repeatable SPOGOMI collection instances. */
export const CURRENT_SPOGOMI_BADGE_DEFINITIONS = [
  ["spogomi_collector", "Ramasseur SPOGOMI", "Collecte réellement effectuée et présence confirmée."],
  ["spogomi_referee", "Arbitre SPOGOMI", "Mission d’arbitrage réellement effectuée et certifiée."],
  ["spogomi_points_bronze", "Équipe — Bronze", "Équipe classée 3e aux points par la projection officielle."],
  ["spogomi_points_silver", "Équipe — Argent", "Équipe classée 2e aux points par la projection officielle."],
  ["spogomi_points_gold", "Équipe — Or", "Équipe classée 1re aux points par la projection officielle."],
  ["spogomi_butts_bronze", "Mégots — Bronze", "Équipe classée 3e au classement mégots officiel."],
  ["spogomi_butts_silver", "Mégots — Argent", "Équipe classée 2e au classement mégots officiel."],
  ["spogomi_butts_gold", "Mégots — Or", "Équipe classée 1re au classement mégots officiel."],
  ["spogomi_double_podium", "Double podium", "Même équipe dans les trois premières places des deux classements officiels."],
  ["spogomi_organizer", "Organisation SPOGOMI", "Mission effective d’organisation certifiée."],
].map(([id, label, description]) => ({
  id,
  family: `spogomi:${id}`,
  status: "CURRENT" as const,
  label,
  scale: "collection" as const,
  metric: "spogomi_award_instance",
  sourceDomain: "spogomi_collection_awards reconstruits depuis les faits certifiés",
  visibility: "current_user" as const,
  progressionId: null,
  rule: { kind: "repeatable_collection" as const, description },
  xpPolicy: { kind: "none" as const, reason: "Les exemplaires SPOGOMI répétables sont BADGE_ONLY." },
  aliases: [],
}));

/** Five evolving families; conquest and longevity are represented as tiers. */
const CURRENT_TERRITORIAL_LEGEND_BADGE_DEFINITIONS = TERRITORIAL_LEGEND_LEVELS.map((level) => ({
  id: territorialLegendFamilyId(level),
  family: territorialLegendFamilyId(level),
  status: "CURRENT" as const,
  label: `Légende territoriale — ${level}`,
  scale: "territorial" as const,
  metric: "conquest_and_longevity_days",
  sourceDomain: "territorial_legend_hold_periods + territorial_legend_award_proofs",
  visibility: "current_user" as const,
  progressionId: null,
  rule: {
    kind: "infinite_thresholds" as const,
    description: "Conquête annuelle puis détention continue à 7, 30, 90 et 180 jours, avec reconnaissance de fin de saison.",
  },
  xpPolicy: {
    kind: "none" as const,
    reason: "Les Légendes territoriales sont BADGE_ONLY sans XP.",
  },
  aliases: [],
})) satisfies readonly GamificationBadgeDefinition[];

/** Canonical badge identity catalog for every gamification surface. */
export const CURRENT_BADGE_DEFINITIONS = [
  ...CURRENT_INFINITE_PROGRESSIONS.map(progressionBadgeDefinition),
  ...CURRENT_TERRAIN_SPECIALIZATION_BADGE_DEFINITIONS,
  ...CURRENT_ENGAGEMENT_COLLECTION_BADGE_DEFINITIONS,
  ...CURRENT_MILESTONES.map(milestoneBadgeDefinition),
  ...CURRENT_SCHOOL_COLLECTIVE_RECOGNITIONS.map(actionCollectiveBadgeDefinition),
  actionCollectiveBadgeDefinition(CURRENT_INTERSTRUCTURE_COOPERATION),
  ...CURRENT_SPOGOMI_BADGE_DEFINITIONS,
  ...CURRENT_TERRITORIAL_LEGEND_BADGE_DEFINITIONS,
] as const satisfies readonly GamificationBadgeDefinition[];

const LEGACY_BADGE_DEFINITIONS = [
  {
    id: "legacy-level-recognition",
    family: "legacy-level-recognition",
    status: "LEGACY",
    label: "Reconnaissances de niveau historiques",
    scale: "legacy",
    metric: "current_level",
    sourceDomain: "progression-formulas.deriveBadges",
    visibility: "current_user",
    progressionId: null,
    rule: { kind: "legacy_compatibility", description: "Labels historiques conservés pour les anciens payloads de vitrine." },
    xpPolicy: { kind: "none", reason: "Le niveau et le statut ne sont pas des badges CURRENT." },
    aliases: [],
    legacyLabels: ["Contributeur regulier", "Contributeur confirme", "Pilier terrain", "Referent impact"],
    legacyThresholds: [
      { label: "Contributeur regulier", minimum: 3 },
      { label: "Contributeur confirme", minimum: 6 },
      { label: "Pilier terrain", minimum: 10 },
      { label: "Referent impact", minimum: 14 },
    ],
  },
  {
    id: "legacy-quality-recognition",
    family: "legacy-quality-recognition",
    status: "LEGACY",
    label: "Reconnaissances qualité historiques",
    scale: "legacy",
    metric: "quality_average",
    sourceDomain: "progression-formulas.deriveBadges",
    visibility: "current_user",
    progressionId: null,
    rule: { kind: "legacy_compatibility", description: "Labels historiques ; la qualité n'est pas une progression infinie." },
    xpPolicy: { kind: "none", reason: "La qualité ne constitue pas une monnaie XP." },
    aliases: [],
    legacyLabels: ["Sentinelle Exemplaire", "Données de Qualité"],
  },
  {
    id: "legacy-collective-recognition",
    family: "legacy-collective-recognition",
    status: "LEGACY",
    label: "Reconnaissances collectives historiques",
    scale: "legacy",
    metric: "collective_events",
    sourceDomain: "progression-formulas.deriveBadges",
    visibility: "current_user",
    progressionId: null,
    rule: { kind: "legacy_compatibility", description: "Labels historiques ; les progressions CURRENT portent les paliers utiles." },
    xpPolicy: { kind: "none", reason: "Aucun badge historique ne crée de XP supplémentaire." },
    aliases: [],
    legacyLabels: ["Pilier de Communauté", "Esprit d'Équipe"],
  },
  {
    id: "legacy-action-badges",
    family: "legacy-action-badges",
    status: "LEGACY",
    label: "Badges d'action historiques",
    scale: "legacy",
    metric: "validated_actions",
    sourceDomain: "badges/families.ts",
    visibility: "current_user",
    progressionId: null,
    rule: { kind: "legacy_compatibility", description: "Compatibilité des anciennes entrées de vitrine d'action." },
    xpPolicy: { kind: "none", reason: "L'organisation CURRENT utilise sa propre progression." },
    aliases: ["cleaner"],
    legacyLabels: ["Nettoyeur"],
  },
  {
    id: "forms",
    family: "forms",
    status: "LEGACY",
    label: "Forms",
    scale: "legacy",
    metric: "form_tier_unlock",
    sourceDomain: "form_tier_unlock / form_bonus",
    visibility: "not_exposed",
    progressionId: null,
    rule: { kind: "legacy_compatibility", description: "Forms reste une preuve de workflow et non une progression CURRENT." },
    xpPolicy: { kind: "none", reason: "Aucun badge Forms CURRENT." },
    aliases: ["form_tier_unlock", "form_bonus"],
  },
  {
    id: "mohs",
    family: "mohs",
    status: "LEGACY",
    label: "Mohs",
    scale: "mohs",
    metric: "wasteKg + cigaretteButts",
    sourceDomain: "mohs-impact-reconciliation",
    visibility: "current_user",
    progressionId: null,
    rule: { kind: "legacy_compatibility", description: "Lecture historique secondaire de l'impact, distincte des familles CURRENT." },
    xpPolicy: { kind: "none", reason: "Mohs ne crée pas une progression CURRENT concurrente." },
    aliases: ["mohs_waste", "mohs_butts"],
    legacyLabels: [
      "Expert Mégots (Or)", "Chasseur de Mégots (Argent)", "Ramasseur de Mégots (Bronze)",
      "Héros du Nettoyage (Or)", "Force de la Nature (Argent)", "Bras Armé (Bronze)",
    ],
  },
  {
    id: "sensitive-zone",
    family: "sensitive-zone",
    status: "LEGACY",
    label: "Zone sensible",
    scale: "gem",
    metric: "eligible_sensitive_zone_actions",
    sourceDomain: "sensitive_zone_progression proofs",
    visibility: "current_user",
    progressionId: null,
    rule: { kind: "legacy_compatibility", description: "Reconnaissance historique de qualification de zone, hors des neuf progressions CURRENT." },
    xpPolicy: { kind: "none", reason: "La qualification ne crée pas de solde XP indépendant." },
    aliases: ["sensitive_zone_action", "sensitive_zone_milestone"],
  },
] as const satisfies readonly GamificationBadgeDefinition[];

export const BADGE_DEFINITIONS = [
  ...CURRENT_BADGE_DEFINITIONS,
  ...LEGACY_BADGE_DEFINITIONS,
] as const satisfies readonly GamificationBadgeDefinition[];

/** Catalog exposed by personal progression surfaces. Action-scoped school
 * recognitions are read from the action attestation, never from a user XP
 * profile or personal badge inventory. */
export const PERSONAL_BADGE_DEFINITIONS = BADGE_DEFINITIONS.filter(
  (definition) => definition.visibility !== "action_collective",
);

export function findBadgeDefinition(idOrAlias: string): GamificationBadgeDefinition | undefined {
  return BADGE_DEFINITIONS.find((definition) =>
    definition.id === idOrAlias || (definition.aliases as readonly string[]).includes(idOrAlias),
  );
}

export function findBadgeDefinitionByFamily(family: string): GamificationBadgeDefinition | undefined {
  return BADGE_DEFINITIONS.find((definition) => definition.family === family);
}
