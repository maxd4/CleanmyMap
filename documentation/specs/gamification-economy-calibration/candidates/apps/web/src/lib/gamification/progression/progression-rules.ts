import { ECONOMY_MAX_LEVEL, economyLevelRequired } from "./economy-calibration";

const PROGRESSION_RULES_VERSION = "progression-rules-v3" as const;

export type ProgressionRulesVersion = typeof PROGRESSION_RULES_VERSION;

const VERIFIED_CONTRIBUTION_FAMILIES = [
  "participation",
  "organisation",
  "clean_zones",
  "learning",
  "moderation",
  "cartography",
] as const;

export type VerifiedContributionFamily =
  (typeof VERIFIED_CONTRIBUTION_FAMILIES)[number];

export type ProgressionRulesV2 = Readonly<{
  version: ProgressionRulesVersion;
  maxLevel: number;
  xpStep: (level: number) => number;
  xpRequired: (level: number) => number;
  verifiedContributionFamilies: readonly VerifiedContributionFamily[];
  minVerifiedContributions: (level: number) => number;
  minDiversityTypes: (level: number) => number;
  minCollectiveEvents: (level: number) => number;
  minQualityAverage: (level: number) => number | null;
  minValidationRatio: (level: number) => number | null;
}>;

/** Candidate v3; historical export name retained for callers. */
export const PROGRESSION_RULES_V2: ProgressionRulesV2 = Object.freeze({
  version: PROGRESSION_RULES_VERSION,
  maxLevel: ECONOMY_MAX_LEVEL,
  verifiedContributionFamilies: VERIFIED_CONTRIBUTION_FAMILIES,
  xpStep(level: number): number {
    if (!Number.isFinite(level) || level < 1) return 1.5;
    const n = Math.min(ECONOMY_MAX_LEVEL, Math.floor(level));
    return n === ECONOMY_MAX_LEVEL ? 0 : economyLevelRequired(n + 1) - economyLevelRequired(n);
  },
  xpRequired(level: number): number {
    if (!Number.isFinite(level) || level <= 1) return 0;
    return economyLevelRequired(Math.min(ECONOMY_MAX_LEVEL, Math.floor(level)));
  },
  // These compatibility requirements are non-blocking in v3.
  minVerifiedContributions(): number { return 0; },
  minDiversityTypes(): number { return 0; },
  minCollectiveEvents(): number { return 0; },
  minQualityAverage(): null { return null; },
  minValidationRatio(): null { return null; },
});
