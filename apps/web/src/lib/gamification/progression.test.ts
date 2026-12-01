import { describe, expect, it } from "vitest";
import {
  assessLevelRequirements,
  computeCurrentLevel,
  computePotentialLevel,
  minCollectiveEvents,
  minDiversityTypes,
  minVerifiedContributions,
  PROGRESSION_RULES_V2,
  xpRequired,
  xpStep,
  syncUserActionProgression,
} from "@/lib/gamification/progression";
import { deriveBadges } from "./progression/progression-formulas";
import type { UserProgressionStats } from "./progression/progression-types";

function makeStats(overrides: Partial<UserProgressionStats> = {}): UserProgressionStats {
  return {
    totalActions: 7,
    approvedActions: 7,
    validatedActions: 7,
    verifiedContributions: 7,
    verifiedContributionFamilies: ["organisation", "participation"],
    qualityAverage: 80,
    validationRatio: 1,
    diversityTypes: 2,
    collectiveEvents: 1,
    totalKg: 0,
    wasteKnownActions: 0,
    wasteCoverageRate: 0,
    totalButts: 0,
    ...overrides,
  };
}

describe("gamification progression formulas", () => {
  it("uses the v3 calibrated XP step schedule", () => {
    expect([1, 2, 3, 4, 10].map(xpStep)).toEqual([1.5, 2, 2.5, 3, 3]);
  });

  it("uses the v3 cumulative XP thresholds", () => {
    expect([1, 2, 3, 4, 5, 6].map(xpRequired)).toEqual([0, 1.5, 3.5, 6, 9, 12]);
  });

  it("keeps legacy contribution requirements non-blocking in v3", () => {
    expect([1, 6].map(minVerifiedContributions)).toEqual([0, 0]);
    expect([1, 4, 30].map(minDiversityTypes)).toEqual([0, 0, 0]);
    expect([1, 4, 8].map(minCollectiveEvents)).toEqual([0, 0, 0]);
  });

  it.each([
    [1, 0, 0, 0, null, null],
    [4, 0, 0, 0, null, null],
    [5, 0, 0, 0, null, null],
    [8, 0, 0, 0, null, null],
    [30, 0, 0, 0, null, null],
  ])(
    "uses v3 non-blocking compatibility thresholds for level %i",
    (level, verifiedContributions, diversityTypes, collectiveEvents, qualityAverage, validationRatio) => {
      const assessment = assessLevelRequirements(level, makeStats(), xpRequired(level));

      expect(PROGRESSION_RULES_V2.version).toBe("progression-rules-v3");
      expect(assessment.rulesVersion).toBe(PROGRESSION_RULES_V2.version);
      expect(assessment.thresholds).toEqual({
        minVerifiedContributions: verifiedContributions,
        minDiversityTypes: diversityTypes,
        minCollectiveEvents: collectiveEvents,
        minQualityAverage: qualityAverage,
        minValidationRatio: validationRatio,
      });
    },
  );

  it.each([
    [0, 1],
    [1, 1],
    [1.5, 2],
    [3, 2],
    [3.5, 3],
    [6, 4],
    [9, 5],
    [12, 6],
  ])("keeps calibrated XP boundaries stable at %i XP", (xp, expectedLevel) => {
    expect(computePotentialLevel(xp)).toBe(expectedLevel);
  });

  it("does not gate v3 level eligibility on legacy contribution guardrails", () => {
    const assessment = assessLevelRequirements(5, makeStats({
      verifiedContributions: 0,
      verifiedContributionFamilies: [],
      diversityTypes: 0,
      collectiveEvents: 0,
      qualityAverage: 0,
      validationRatio: 0,
    }), xpRequired(5));

    expect(assessment.eligible).toBe(true);
    expect(assessment.currentLevel).toBe(5);
    expect(assessment.missing).toEqual([]);
    expect(assessment.thresholds).toEqual({
      minVerifiedContributions: 0,
      minDiversityTypes: 0,
      minCollectiveEvents: 0,
      minQualityAverage: null,
      minValidationRatio: null,
    });
  });

  it("uses validated XP as the level source while retaining profile facts", () => {
    const stats = makeStats({ verifiedContributions: 6 });
    const assessment = assessLevelRequirements(5, stats, xpRequired(5));

    expect(assessment.xp).toEqual({ current: 9, required: 9, met: true });
    expect(assessment.potentialLevel).toBe(5);
    expect(assessment.currentLevel).toBe(5);
    expect(computeCurrentLevel(10, stats)).toBe(5);
    expect(assessment.eligible).toBe(true);
    expect(assessment.missing).toEqual([]);
    expect(assessment.current.verifiedContributions).toBe(6);
  });

  it.each([
    "participation",
    "organisation",
    "clean_zones",
    "learning",
    "moderation",
  ] as const)("allows a verified %s contributor to progress", (family) => {
    const stats = makeStats({
      verifiedContributions: 7,
      verifiedContributionFamilies: [family],
      diversityTypes: 2,
      collectiveEvents: 1,
      qualityAverage: family === "organisation" ? 80 : 0,
      validationRatio: family === "organisation" ? 1 : 0,
    });

    const assessment = assessLevelRequirements(5, stats, xpRequired(5));

    expect(assessment.eligible).toBe(true);
    expect(assessment.missing).toEqual([]);
  });

  it("applies the calibrated level to XP even when contribution facts are empty", () => {
    const assessment = assessLevelRequirements(
      5,
      makeStats({
        verifiedContributions: 0,
        verifiedContributionFamilies: [],
        diversityTypes: 0,
        collectiveEvents: 0,
      }),
      xpRequired(5),
    );

    expect(assessment.xp.met).toBe(true);
    expect(assessment.eligible).toBe(true);
    expect(assessment.currentLevel).toBe(5);
    expect(assessment.missing).toEqual([]);
  });

  it("keeps single-family facts while legacy diversity requirements remain non-blocking", () => {
    const assessment = assessLevelRequirements(
      5,
      makeStats({
        verifiedContributions: 7,
        verifiedContributionFamilies: ["organisation"],
        diversityTypes: 1,
      }),
      xpRequired(5),
    );

    expect(assessment.eligible).toBe(true);
    expect(assessment.current.verifiedContributionFamilies).toEqual(["organisation"]);
    expect(assessment.missing).toEqual([]);
  });

  it("explains a polyvalent contributor through verified families", () => {
    const families = [
      "participation",
      "organisation",
      "clean_zones",
      "learning",
      "moderation",
    ] as const;
    const assessment = assessLevelRequirements(
      5,
      makeStats({
        verifiedContributions: 7,
        verifiedContributionFamilies: [...families],
        diversityTypes: 5,
      }),
      xpRequired(5),
    );

    expect(assessment.current.verifiedContributions).toBe(7);
    expect(assessment.current.verifiedContributionFamilies).toEqual(families);
    expect(assessment.eligible).toBe(true);
  });

  it("exports syncUserActionProgression from the public barrel", () => {
    expect(typeof syncUserActionProgression).toBe("function");
  });

  it("keeps impact quantities out of the XP badge families", () => {
    const badges = deriveBadges({
      currentLevel: 1,
      qualityAverage: 90,
      validationRatio: 1,
      collectiveEvents: 0,
      totalKg: 500,
      totalButts: 10_000,
      wasteCoverageRate: 100,
    });

    expect(badges).not.toEqual(
      expect.arrayContaining([
        "Force de la Nature (Argent)",
        "Héros du Nettoyage (Or)",
        "Expert Mégots (Or)",
      ]),
    );
    expect(badges).toContain("Sentinelle Exemplaire");
  });
});
