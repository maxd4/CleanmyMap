import type {
  LevelRequirementAssessment,
  LevelRequirementCondition,
  UserProgressionStats,
} from "./progression-types";
import { PROGRESSION_RULES_V3 } from "./progression-rules";
import { economyLevel } from "./economy-calibration";

export {
  PROGRESSION_RULES_V3,
} from "./progression-rules";

export function xpStep(level: number): number {
  return PROGRESSION_RULES_V3.xpStep(level);
}

export function xpRequired(level: number): number {
  return PROGRESSION_RULES_V3.xpRequired(level);
}

export function minVerifiedContributions(level: number): number {
  return PROGRESSION_RULES_V3.minVerifiedContributions(level);
}

export function minDiversityTypes(level: number): number {
  return PROGRESSION_RULES_V3.minDiversityTypes(level);
}

export function minCollectiveEvents(level: number): number {
  return PROGRESSION_RULES_V3.minCollectiveEvents(level);
}

function buildRequirementConditions(
  level: number,
  stats: UserProgressionStats,
): {
  thresholds: LevelRequirementAssessment["thresholds"];
  conditions: LevelRequirementCondition[];
} {
  const thresholds = {
    minVerifiedContributions: PROGRESSION_RULES_V3.minVerifiedContributions(level),
    minDiversityTypes: PROGRESSION_RULES_V3.minDiversityTypes(level),
    minCollectiveEvents: PROGRESSION_RULES_V3.minCollectiveEvents(level),
    minQualityAverage: PROGRESSION_RULES_V3.minQualityAverage(level),
    minValidationRatio: PROGRESSION_RULES_V3.minValidationRatio(level),
  };
  const conditions: LevelRequirementCondition[] = [
    {
      id: "minVerifiedContributions",
      current: stats.verifiedContributions,
      required: thresholds.minVerifiedContributions,
      met: false,
    },
    {
      id: "minDiversityTypes",
      current: stats.diversityTypes,
      required: thresholds.minDiversityTypes,
      met: false,
    },
    {
      id: "minCollectiveEvents",
      current: stats.collectiveEvents,
      required: thresholds.minCollectiveEvents,
      met: false,
    },
  ];

  return { thresholds, conditions };
}

function assessContributionRequirements(
  level: number,
  stats: UserProgressionStats,
): {
  thresholds: LevelRequirementAssessment["thresholds"];
  conditions: LevelRequirementCondition[];
  satisfied: LevelRequirementCondition[];
  missing: LevelRequirementCondition[];
  met: boolean;
} {
  const { thresholds, conditions } = buildRequirementConditions(level, stats);
  const evaluatedConditions = conditions.map((condition) => ({
    ...condition,
    // Keep the current `< threshold` rule as the source of truth.
    met: !(condition.current < condition.required),
  }));
  const satisfied = evaluatedConditions.filter((condition) => condition.met);
  const missing = evaluatedConditions.filter((condition) => !condition.met);

  return {
    thresholds,
    conditions: evaluatedConditions,
    satisfied,
    missing,
    met: missing.length === 0,
  };
}

export function assessLevelRequirements(
  level: number,
  stats: UserProgressionStats,
  xpTotal: number,
): LevelRequirementAssessment {
  const contributionAssessment = assessContributionRequirements(level, stats);
  const potentialLevel = computePotentialLevel(xpTotal);
  const currentLevel = potentialLevel;
  const requiredXp = PROGRESSION_RULES_V3.xpRequired(level);

  return {
    rulesVersion: PROGRESSION_RULES_V3.version,
    level,
    eligible: xpTotal >= requiredXp,
    met: contributionAssessment.met,
    xp: {
      current: xpTotal,
      required: requiredXp,
      met: xpTotal >= requiredXp,
    },
    potentialLevel,
    currentLevel,
    conditions: contributionAssessment.conditions,
    satisfied: contributionAssessment.satisfied,
    missing: contributionAssessment.missing,
    thresholds: contributionAssessment.thresholds,
    current: {
      verifiedContributions: stats.verifiedContributions,
      verifiedContributionFamilies: [...stats.verifiedContributionFamilies],
      validatedActions: stats.validatedActions,
      diversityTypes: stats.diversityTypes,
      collectiveEvents: stats.collectiveEvents,
      qualityAverage: Math.round(stats.qualityAverage * 10) / 10,
      validationRatio: Math.round(stats.validationRatio * 1000) / 1000,
    },
  };
}

export function computePotentialLevel(xpTotal: number): number {
  return economyLevel(xpTotal);
}

export function computeCurrentLevel(
  xpTotal: number,
): number {
  return computePotentialLevel(xpTotal);
}
