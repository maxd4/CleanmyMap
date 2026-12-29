import type { ProgressionRulesVersion, VerifiedContributionFamily } from "./progression-rules";

const MEASURED_WASTE_METHODS = ["balance_suspendue", "balance_au_sol"] as const;
const ESTIMATED_WASTE_METHODS = ["estimation_visuelle"] as const;

export function classifyWasteMeasurementMethod(
  value: unknown,
): "measured" | "estimated" | "unclassified" {
  if (typeof value !== "string") return "unclassified";
  if (MEASURED_WASTE_METHODS.some((method) => method === value)) return "measured";
  if (ESTIMATED_WASTE_METHODS.some((method) => method === value)) return "estimated";
  return "unclassified";
}

export type UserProgressionStats = {
  totalActions: number;
  approvedActions: number;
  validatedActions: number;
  verifiedContributions: number;
  verifiedContributionFamilies: VerifiedContributionFamily[];
  qualityAverage: number;
  validationRatio: number;
  diversityTypes: number;
  collectiveEvents: number;
  totalKg: number;
  measuredKg?: number;
  estimatedKg?: number;
  measuredWasteActions?: number;
  estimatedWasteActions?: number;
  unclassifiedWasteActions?: number;
  wasteKnownActions: number;
  wasteCoverageRate: number;
  totalButts: number;
};

type LevelRequirementId =
  | "minVerifiedContributions"
  | "minDiversityTypes"
  | "minCollectiveEvents"
  | "minQualityAverage"
  | "minValidationRatio";

export type LevelRequirementCondition = {
  id: LevelRequirementId;
  current: number;
  required: number;
  met: boolean;
};

export type LevelRequirementAssessment = {
  level: number;
  met: boolean;
  eligible: boolean;
  rulesVersion: ProgressionRulesVersion;
  xp: {
    current: number;
    required: number;
    met: boolean;
  };
  potentialLevel: number;
  currentLevel: number;
  conditions: LevelRequirementCondition[];
  satisfied: LevelRequirementCondition[];
  missing: LevelRequirementCondition[];
  thresholds: {
    minVerifiedContributions: number;
    minDiversityTypes: number;
    minCollectiveEvents: number;
    minQualityAverage: number | null;
    minValidationRatio: number | null;
  };
  current: {
    verifiedContributions: number;
    verifiedContributionFamilies: VerifiedContributionFamily[];
    validatedActions: number;
    diversityTypes: number;
    collectiveEvents: number;
    qualityAverage: number;
    validationRatio: number;
  };
};
