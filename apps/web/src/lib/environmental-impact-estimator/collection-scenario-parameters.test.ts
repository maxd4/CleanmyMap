import { describe, expect, it } from "vitest";
import {
  COLLECTION_ASSUMPTIONS,
  COLLECTION_ASSUMPTIONS_VERSION,
  COLLECTION_ASSUMPTIONS_PROVENANCE,
  COLLECTION_ILLUSTRATIVE_MIX,
  collectionScenario,
  COLLECTION_PROFILES,
  COLLECTION_TIME_BUDGETS,
  resolveCollectionSchedule,
  profileQuantities,
} from "./collection-scenario-parameters";

describe("V2 collection scenario scientific references", () => {
  it("defines exactly three uncalibrated simultaneous profiles and preserves independent composition assumptions", () => {
    const rates = collectionScenario("central");
    expect(COLLECTION_ASSUMPTIONS_VERSION).toBe("collection-mixed-profiles-v3.0");
    expect(COLLECTION_PROFILES.map(({ id }) => id)).toEqual(["butts-dominant", "central", "waste-dominant"]);
    expect(COLLECTION_PROFILES.map(({ buttsPerPersonHour }) => [1.5 * 5, Math.floor(1.5 * buttsPerPersonHour)])).toEqual([[7.5, 450], [7.5, 300], [7.5, 150]]);
    expect(rates.wasteRate).toBe(5);
    expect(COLLECTION_ASSUMPTIONS.buttTreatmentFraction.provenance).toContain("HYPOTHESIS/PROXY");
    expect(COLLECTION_ASSUMPTIONS_PROVENANCE).toContain("GPT-6.2 Sol en raisonnement élevé");
  });

  it("keeps event duration separate from person-hours and requires explicit cumulative availability for multiple events", () => {
    const base = { consumptionPeriod: "month" as const, deliveryHorizon: "quarter" as const, individualAvailabilityHours: 4, cleanwalkDurationHours: 1.5, participants: 8, cleanwalkCount: 1, cumulativeAvailablePersonHours: null, preparationHours: 2 };
    expect(resolveCollectionSchedule(base)).toMatchObject({ oneEventPersonHours: 12, maxPersonHours: 12, preparationHoursExcluded: 2 });
    expect(resolveCollectionSchedule({ ...base, cleanwalkCount: 3 }).maxPersonHours).toBeNull();
    expect(resolveCollectionSchedule({ ...base, cleanwalkCount: 3, cumulativeAvailablePersonHours: 30 }).maxPersonHours).toBe(30);
    expect(resolveCollectionSchedule({ ...base, cleanwalkCount: 3, cumulativeAvailablePersonHours: 50 }).maxPersonHours).toBe(32);
    expect(COLLECTION_TIME_BUDGETS).toEqual({ day: 1, week: 2, month: 4, quarter: 6, halfYear: 8, year: 10 });
  });

  it("floors integer butts at boundary durations for all three profiles", () => {
    for (const profile of COLLECTION_PROFILES) {
      expect(profileQuantities(profile.id, 0)).toEqual({ wasteKg: 0, buttsCount: 0, ratio: profile.buttsPerPersonHour / 5 });
      expect(profileQuantities(profile.id, 1).wasteKg).toBe(5);
      expect(profileQuantities(profile.id, 1.5)).toMatchObject({ wasteKg: 7.5, buttsCount: profile.buttsPerPersonHour * 1.5 });
      expect(profileQuantities(profile.id, 10).wasteKg).toBe(50);
    }
    expect(() => profileQuantities("central", -1)).toThrow();
  });

  it("keeps mixture shares normalized and composition provenance explicitly synthetic", () => {
    expect(COLLECTION_ILLUSTRATIVE_MIX.provenance).toContain("HYPOTHESIS/PROXY");
    for (const mix of [
      COLLECTION_ILLUSTRATIVE_MIX.plasticHeavy,
      COLLECTION_ILLUSTRATIVE_MIX.central,
      COLLECTION_ILLUSTRATIVE_MIX.metalRich,
    ]) {
      expect(Object.values(mix).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
    }
  });
});
