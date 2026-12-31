import { describe, expect, it } from "vitest";
import {
  buildQuestSummaryProjection,
  computeLevelUpKeyDelta,
  computeQuestBadgeProgress,
  evaluateHintUnlock,
  evaluatePhaseTwoAccess,
  getHintKeyCost,
  hashQuestSecret,
  validateQuestQuotaRecord,
  verifyQuestSecret,
} from "./quest-policy";
import type {
  QuestItemDefinition,
  QuestUserItemRecord,
  QuestUserStateRecord,
} from "./quest-types";

const SYNTHETIC_SALT = "synthetic-test-salt-1234";

function makeDefinition(
  overrides: Partial<QuestItemDefinition> & { itemCode: string; sortOrder: number },
): QuestItemDefinition {
  return {
    symbolKey: `sym-${overrides.sortOrder}`,
    aiScope: "ai_resistant",
    sourceKind: "web",
    hasLocationHints: true,
    xpReward: 0.5,
    displayLabel: { fr: `Symbole ${overrides.sortOrder}`, en: `Symbol ${overrides.sortOrder}` },
    discoveryText: { fr: "Texte synthétique", en: "Synthetic text" },
    locationRecall: { fr: "Rappel synthétique", en: "Synthetic recall" },
    quoteText: { fr: "Citation fictive", en: "Fictional quote" },
    quoteAttribution: "Auteur fictif",
    locationHints: {
      1: { fr: "Indice loc 1 SECRET", en: "Loc hint 1 SECRET" },
      2: { fr: "Indice loc 2 SECRET", en: "Loc hint 2 SECRET" },
      3: { fr: "Indice loc 3 SECRET", en: "Loc hint 3 SECRET" },
    },
    finalItemHints: {
      1: { fr: "Indice final 1 SECRET", en: "Final hint 1 SECRET" },
      2: { fr: "Indice final 2 SECRET", en: "Final hint 2 SECRET" },
    },
    verificationHash: hashQuestSecret(`proof-${overrides.itemCode}`, SYNTHETIC_SALT),
    isActive: true,
    ...overrides,
  };
}

describe("quest-policy", () => {
  it("hashes and verifies normalized proofs in constant time", () => {
    const expected = hashQuestSecret("  Alpha   Beta  ", SYNTHETIC_SALT);
    expect(verifyQuestSecret("alpha beta", expected, SYNTHETIC_SALT)).toBe(true);
    expect(verifyQuestSecret("alpha gamma", expected, SYNTHETIC_SALT)).toBe(false);
    expect(verifyQuestSecret("", expected, SYNTHETIC_SALT)).toBe(false);
    expect(verifyQuestSecret("a".repeat(300), expected, SYNTHETIC_SALT)).toBe(false);
    expect(verifyQuestSecret("alpha beta", "not-hex", SYNTHETIC_SALT)).toBe(false);
    expect(verifyQuestSecret("alpha beta", expected, "short")).toBe(false);
  });

  it("computes badge progress thresholds cleanly", () => {
    expect(computeQuestBadgeProgress(0, 10)).toEqual({
      discoveredCount: 0,
      totalItems: 10,
      tierRank: 0,
      currentThreshold: 0,
      nextThreshold: 1,
      progressPercent: 0,
    });
    expect(computeQuestBadgeProgress(1, 10).tierRank).toBe(1);
    expect(computeQuestBadgeProgress(2, 10).nextThreshold).toBe(3);
    expect(computeQuestBadgeProgress(3, 10).tierRank).toBe(2);
    expect(computeQuestBadgeProgress(6, 10).tierRank).toBe(3);
    expect(computeQuestBadgeProgress(10, 10)).toEqual({
      discoveredCount: 10,
      totalItems: 10,
      tierRank: 4,
      currentThreshold: 10,
      nextThreshold: null,
      progressPercent: 100,
    });
    expect(computeQuestBadgeProgress(15, 10).discoveredCount).toBe(10);
  });

  it("returns expected key costs and rejects unavailable or skipped hint levels", () => {
    expect(getHintKeyCost("location", 1, true)).toBe(0);
    expect(getHintKeyCost("location", 2, true)).toBe(1);
    expect(getHintKeyCost("location", 3, true)).toBe(2);
    expect(getHintKeyCost("location", 1, false)).toBe(0);
    expect(getHintKeyCost("final_item", 1)).toBe(0);
    expect(getHintKeyCost("final_item", 2)).toBe(1);
    expect(getHintKeyCost("final_global", 1)).toBe(1);
    expect(getHintKeyCost("final_global", 3)).toBe(3);

    expect(
      evaluateHintUnlock({
        scope: "location",
        requestedLevel: 1,
        currentMaxLevel: 0,
        keysBalance: 0,
        hasLocationHints: false,
      }),
    ).toEqual({ ok: false, reason: "no_hints_available", requiredKeys: 0 });

    expect(
      evaluateHintUnlock({
        scope: "location",
        requestedLevel: 1,
        currentMaxLevel: 1,
        keysBalance: 0,
      }),
    ).toEqual({ ok: true, alreadyUnlocked: true, cost: 0 });

    expect(
      evaluateHintUnlock({
        scope: "location",
        requestedLevel: 3,
        currentMaxLevel: 1,
        keysBalance: 5,
      }),
    ).toEqual({ ok: false, reason: "level_locked", requiredKeys: 2 });

    expect(
      evaluateHintUnlock({
        scope: "location",
        requestedLevel: 2,
        currentMaxLevel: 1,
        keysBalance: 0,
      }),
    ).toEqual({ ok: false, reason: "insufficient_keys", requiredKeys: 1 });

    expect(
      evaluateHintUnlock({
        scope: "location",
        requestedLevel: 2,
        currentMaxLevel: 1,
        keysBalance: 2,
      }),
    ).toEqual({ ok: true, alreadyUnlocked: false, cost: 1 });
  });

  it("computes claimable keys from discovery tiers and last claimed tier", () => {
    const cases = [
      { discovered: 0, claimed: 1, delta: 0 },
      { discovered: 2, claimed: 1, delta: 0 },
      { discovered: 3, claimed: 1, delta: 1 },
      { discovered: 5, claimed: 1, delta: 1 },
      { discovered: 6, claimed: 1, delta: 2 },
      { discovered: 9, claimed: 1, delta: 2 },
      { discovered: 10, claimed: 1, delta: 3 },
      { discovered: 3, claimed: 2, delta: 0 },
      { discovered: 6, claimed: 2, delta: 1 },
      { discovered: 10, claimed: 4, delta: 0 },
    ];
    for (const testCase of cases) {
      expect(computeLevelUpKeyDelta(testCase.discovered, testCase.claimed)).toBe(testCase.delta);
    }
    expect(computeLevelUpKeyDelta(-1, 1)).toBe(0);
  });

  it("never leaks locked hint texts, hashes, or undiscovered labels in summary", () => {
    const alphaDefinition = makeDefinition({ itemCode: "slot-alpha", sortOrder: 1 });
    const definitions = [
      alphaDefinition,
      makeDefinition({ itemCode: "slot-beta", sortOrder: 2, hasLocationHints: false }),
      makeDefinition({ itemCode: "slot-inactive", sortOrder: 3, isActive: false }),
    ];
    const items: QuestUserItemRecord[] = [
      {
        itemCode: "slot-alpha",
        discoveredAt: "2026-12-30T10:00:00Z",
        maxLocationHintLevel: 0,
        maxFinalItemHintLevel: 1,
        grantedNoHintKey: true,
        xpAwarded: 0.5,
      },
    ];
    const state: QuestUserStateRecord = {
      userId: "user-1",
      keysBalance: 2,
      keysEarnedTotal: 2,
      keysSpentTotal: 0,
      lastLevelKeyClaimed: 1,
      distinctVisitDays: 1,
      lastVisitDate: "2026-12-30",
      introSeenAt: null,
      phaseTwoUnlockedAt: null,
      finalSolvedAt: null,
      maxFinalGlobalHintLevel: 0,
    };

    const summary = buildQuestSummaryProjection({
      state,
      items,
      definitions,
    });
    const serialized = JSON.stringify(summary);

    expect(summary.totalItems).toBe(2);
    expect(summary.discoveredCount).toBe(1);
    expect(summary.keysBalance).toBe(2);
    expect(summary.itemsSolvedWithoutHints).toBe(1);
    expect(summary.introPending).toBe(true);
    expect(summary.slots).toHaveLength(2);
    expect(summary.slots[0]?.displayLabel?.fr).toBe("Symbole 1");
    expect(summary.slots[1]?.displayLabel).toBeNull();
    expect(summary.slots[1]?.locationRecall).toBeNull();
    expect(summary.slots[1]?.quoteText).toBeNull();
    expect(serialized).not.toContain("SECRET");
    expect(serialized).not.toContain(alphaDefinition.verificationHash);
    expect(serialized).not.toContain("slot-inactive");
  });

  it("gates Phase II strictly for anonymous, wrong slug, early, and unlocked users", () => {
    expect(
      evaluatePhaseTwoAccess({
        userId: null,
        slugMatches: true,
        discoveredCount: 10,
        totalItems: 10,
        phaseTwoUnlockedAt: "2026-12-30T12:00:00Z",
      }),
    ).toBe("not_found");
    expect(
      evaluatePhaseTwoAccess({
        userId: "user-1",
        slugMatches: false,
        discoveredCount: 10,
        totalItems: 10,
        phaseTwoUnlockedAt: null,
      }),
    ).toBe("not_found");
    expect(
      evaluatePhaseTwoAccess({
        userId: "user-1",
        slugMatches: true,
        discoveredCount: 9,
        totalItems: 10,
        phaseTwoUnlockedAt: null,
      }),
    ).toBe("too_early");
    expect(
      evaluatePhaseTwoAccess({
        userId: "user-1",
        slugMatches: true,
        discoveredCount: 10,
        totalItems: 10,
        phaseTwoUnlockedAt: null,
      }),
    ).toBe("unlocked");
  });

  it("requires justification for heavy_exception quota profiles", () => {
    expect(
      validateQuestQuotaRecord({
        mechanicCode: "slot-alpha",
        profile: "light",
        supabaseSummary: "1 row read",
        vercelSummary: "lazy chunk",
        boundsSummary: "1 call max",
      }).valid,
    ).toBe(true);
    expect(
      validateQuestQuotaRecord({
        mechanicCode: "slot-beta",
        profile: "heavy_exception",
        supabaseSummary: "multi read",
        vercelSummary: "asset",
        boundsSummary: "capped",
      }).valid,
    ).toBe(false);
  });
});
