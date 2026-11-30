import { ECONOMY_FAMILIES } from "./economy-calibration";
import {
  CURRENT_MILESTONES,
} from "./current-milestones";
import { CURRENT_INFINITE_PROGRESSIONS } from "./current-progressions";
import { cleanZoneTiersThrough, explorerTiersThrough, participantTiersThrough } from "../badges/families";
import { ACTION_BALANCE_GEM_CONFIG } from "./action-balance-calculation";
import { MONTHLY_REGULARITY_GEM_GRADES } from "./monthly-regularity";
import { buildGemGradeCatalog, MODERATION_GEM_CONFIG, ORGANISATION_GEM_CONFIG } from "./gem-progression";
import { QUIZ_BALANCE_MILESTONES, QUIZ_PROGRESS_MILESTONES } from "./quiz-milestones";
import {
  GAMIFICATION_REGISTRY,
  gamificationEventRegistry,
} from "./gamification-registry";
import {
  CURRENT_GAMIFICATION_RULES_VERSION,
  CURRENT_GAMIFICATION_RULES_REVISION,
  type GamificationCategory,
  type GamificationEventRegistration,
  type GamificationXpPolicy,
  type ProgressionEventType,
} from "./progression-types";
import { PRODUCT_FEEDBACK_THRESHOLDS } from "./gamification-feedback-facts";
import {
  TERRAIN_SPECIALIZATIONS,
  TERRAIN_SPECIALIZATION_EVENT_TYPE,
  TERRAIN_SPECIALIZATION_RULES_VERSION,
  TERRAIN_SPECIALIZATION_INTRODUCED_REVISION,
} from "./terrain-specializations";
import { CURRENT_TERRITORIAL_LEGEND_MECHANICS } from "./gamification-registry";
import { ENGAGEMENT_COLLECTIONS, ENGAGEMENT_MILESTONES, ENGAGEMENT_POLICY_VERSION } from "./engagement-expansion-policy";

type GamificationAwardPolicy =
  | { kind: "fixed"; amount: number }
  | { kind: "fact"; field: "xpAwarded" }
  | { kind: "none" };

type GamificationEligibility =
  | { kind: "canonical_fact"; factKey: string }
  | { kind: "never"; reason: string };

export type GamificationRule = {
  mechanicId: string;
  category: GamificationCategory;
  eventType: ProgressionEventType | null;
  progressionId: string | null;
  milestoneId: string | null;
  badgeId: string | null;
  sourceDomain: string;
  xpPolicy: GamificationXpPolicy;
  awardPolicy: GamificationAwardPolicy;
  eligibility: GamificationEligibility;
  thresholds: readonly number[];
  introducedInRulesRevision: number;
};

export type GamificationRulesV1 = {
  version: string;
  rulesRevision: number;
  mechanics: readonly GamificationRule[];
};

const EVENT_TYPES = Object.keys(gamificationEventRegistry()) as ProgressionEventType[];

function thresholdsForProgression(id: string): readonly number[] {
  switch (id) {
    case "participation": return participantTiersThrough(40).map((tier) => tier.threshold);
    case "exploration": return explorerTiersThrough(60).map((tier) => tier.min);
    case "clean_zones": return cleanZoneTiersThrough(50).map((tier) => tier.threshold);
    case "regularity": return MONTHLY_REGULARITY_GEM_GRADES.map((grade) => grade.threshold);
    case "versatility": return buildGemGradeCatalog(ACTION_BALANCE_GEM_CONFIG).map((grade) => grade.threshold);
    case "organisation": return buildGemGradeCatalog(ORGANISATION_GEM_CONFIG).map((grade) => grade.threshold);
    case "moderation": return buildGemGradeCatalog(MODERATION_GEM_CONFIG).map((grade) => grade.threshold);
    case "learning": return [...new Set([
      ...QUIZ_PROGRESS_MILESTONES.map((milestone) => milestone.threshold),
      ...QUIZ_BALANCE_MILESTONES.map((milestone) => milestone.threshold),
    ])].sort((left, right) => left - right);
    case "product_feedback": return PRODUCT_FEEDBACK_THRESHOLDS;
    default: return [];
  }
}

function currentRuleForEvent(
  eventType: ProgressionEventType,
  registration: GamificationEventRegistration,
): GamificationRule | null {
  if (registration.classification === "non_progression" || registration.classification === "impact_badge") {
    return null;
  }

  if (registration.classification === "progression") {
    const definition = CURRENT_INFINITE_PROGRESSIONS.find(
      (candidate) => candidate.id === registration.progressionId,
    );
    if (!definition) return null;

    return {
      mechanicId: definition.id,
      category: "XP_PROGRESSION",
      eventType,
      progressionId: definition.id,
      milestoneId: null,
      badgeId: null,
      sourceDomain: definition.sourceDomain,
      xpPolicy: definition.xpPolicy,
      awardPolicy: { kind: "fact", field: "xpAwarded" },
      eligibility: { kind: "canonical_fact", factKey: definition.metric },
      thresholds: thresholdsForProgression(definition.id),
      introducedInRulesRevision: definition.introducedInRulesRevision,
    };
  }

  const definition = CURRENT_MILESTONES.find(
    (candidate) => candidate.id === registration.milestoneId,
  );
  if (!definition) return null;

  return {
    mechanicId: definition.id,
    category: definition.category,
    eventType,
    progressionId: null,
    milestoneId: definition.id,
    badgeId: definition.badgeId,
    sourceDomain: definition.sourceDomain,
    xpPolicy: definition.xpPolicy,
    awardPolicy: definition.xpAwarded > 0
      ? { kind: "fixed", amount: definition.xpAwarded }
      : { kind: "none" },
    eligibility: { kind: "canonical_fact", factKey: definition.factKey },
    thresholds: [],
    introducedInRulesRevision: definition.introducedInRulesRevision,
  };
}

function buildEngagementRules(): GamificationRule[] {
  const collections = ENGAGEMENT_COLLECTIONS.map((collection): GamificationRule => ({
    mechanicId: `engagement_collection:${collection.id}`,
    category: collection.xp > 0 ? "XP_PROGRESSION" : "BADGE_ONLY",
    eventType: "engagement_collection_tier",
    progressionId: collection.xp > 0 ? collection.parent : null,
    milestoneId: null,
    badgeId: `engagement_collection:${collection.id}`,
    sourceDomain: `engagement_expansion:${collection.proof}`,
    xpPolicy: collection.xp > 0
      ? { kind: "engagement_collection_thresholds", version: ENGAGEMENT_POLICY_VERSION, xpPerTier: collection.xp, firstTierXp: collection.id === "parrainage" ? 0.5 : collection.xp }
      : { kind: "none", reason: "Collection évolutive sans XP dédiée." },
    awardPolicy: { kind: "fact", field: "xpAwarded" },
    eligibility: { kind: "canonical_fact", factKey: `engagement_collection:${collection.id}` },
    thresholds: [],
    introducedInRulesRevision: CURRENT_GAMIFICATION_RULES_REVISION,
  }));
  const milestones = ENGAGEMENT_MILESTONES.map((milestone): GamificationRule => ({
    mechanicId: `engagement_milestone:${milestone.id}`,
    category: milestone.xp > 0 ? "XP_MILESTONE" : "BADGE_ONLY",
    eventType: "engagement_milestone_unlock",
    progressionId: null,
    milestoneId: `engagement_milestone:${milestone.id}`,
    badgeId: `engagement_milestone:${milestone.id}`,
    sourceDomain: "engagement_expansion_policy + preuves métier qualifiées",
    xpPolicy: milestone.xp > 0
      ? { kind: "fixed_one_shot", amount: milestone.xp }
      : { kind: "none", reason: "Jalon descriptif sans XP supplémentaire." },
    awardPolicy: milestone.xp > 0 ? { kind: "fixed", amount: milestone.xp } : { kind: "none" },
    eligibility: { kind: "canonical_fact", factKey: `engagement_milestone:${milestone.id}` },
    thresholds: [],
    introducedInRulesRevision: CURRENT_GAMIFICATION_RULES_REVISION,
  }));
  return [...collections, ...milestones];
}

function buildEconomyRules(): GamificationRule[] {
  return CURRENT_INFINITE_PROGRESSIONS.flatMap(definition =>
    (["economy_base_credit", "economy_tier_unlock"] as const).map((eventType): GamificationRule => ({
      mechanicId: definition.id, category: "XP_PROGRESSION", eventType,
      progressionId: definition.id, milestoneId: null,
      badgeId: eventType === "economy_tier_unlock" ? definition.badgeId : null,
      sourceDomain: definition.sourceDomain,
      xpPolicy: definition.xpPolicy, awardPolicy: { kind: "fact", field: "xpAwarded" },
      eligibility: { kind: "canonical_fact", factKey: definition.metric },
      thresholds: ECONOMY_FAMILIES[definition.id].schedule.first,
      introducedInRulesRevision: definition.introducedInRulesRevision,
    })),
  );
}

function buildCurrentRules(): GamificationRulesV1 {
  const eventRules = EVENT_TYPES
    .map((eventType) => currentRuleForEvent(eventType, gamificationEventRegistry()[eventType]))
    .filter((rule): rule is GamificationRule => rule !== null);

  const nonGamifiedRules: GamificationRule[] = GAMIFICATION_REGISTRY
    .filter((mechanic) => mechanic.category === "NON_GAMIFIED")
    .map((mechanic) => ({
      mechanicId: mechanic.id,
      category: "NON_GAMIFIED",
      eventType: null,
      progressionId: null,
      milestoneId: null,
      badgeId: null,
      sourceDomain: mechanic.sourceDomain,
      xpPolicy: mechanic.xpPolicy,
      awardPolicy: { kind: "none" },
      eligibility: { kind: "never", reason: mechanic.description },
      thresholds: [],
      introducedInRulesRevision: mechanic.introducedInRulesRevision,
    }));

  const terrainSpecializationRules: GamificationRule[] = TERRAIN_SPECIALIZATIONS.map((specialization) => ({
    mechanicId: `terrain_specialization:${specialization.id}`,
    category: "XP_PROGRESSION",
    eventType: TERRAIN_SPECIALIZATION_EVENT_TYPE,
    progressionId: specialization.parentProgressionId,
    milestoneId: null,
    badgeId: specialization.badgeId,
    sourceDomain: specialization.sourceDomain,
    xpPolicy: {
      kind: "specialization_thresholds",
      version: TERRAIN_SPECIALIZATION_RULES_VERSION,
      xpPerTier: specialization.xpPerTier,
    },
    awardPolicy: { kind: "fact", field: "xpAwarded" },
    eligibility: { kind: "canonical_fact", factKey: "validated_role_attestation" },
    thresholds: [],
    introducedInRulesRevision: TERRAIN_SPECIALIZATION_INTRODUCED_REVISION,
  }));

  const territorialLegendRules: GamificationRule[] = CURRENT_TERRITORIAL_LEGEND_MECHANICS.map((mechanic) => ({
    mechanicId: mechanic.id,
    category: "BADGE_ONLY",
    eventType: mechanic.eventType,
    progressionId: null,
    milestoneId: null,
    badgeId: mechanic.badgeId,
    sourceDomain: mechanic.sourceDomain,
    xpPolicy: mechanic.xpPolicy,
    awardPolicy: { kind: "none" },
    eligibility: { kind: "canonical_fact", factKey: mechanic.id },
    thresholds: [],
    introducedInRulesRevision: mechanic.introducedInRulesRevision,
  }));

  return {
    version: CURRENT_GAMIFICATION_RULES_VERSION,
    rulesRevision: CURRENT_GAMIFICATION_RULES_REVISION,
    mechanics: [...eventRules, ...buildEconomyRules(), ...terrainSpecializationRules, ...territorialLegendRules, ...buildEngagementRules(), ...nonGamifiedRules],
  };
}

/** The only CURRENT ruleset used by reconstruction and reconciliation. */
export const GAMIFICATION_RULES_V1 = buildCurrentRules();

/** Explicit versioned name for callers that need to pin a ruleset in tests. */
