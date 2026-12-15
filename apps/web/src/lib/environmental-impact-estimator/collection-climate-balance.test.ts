import { describe, expect, it } from "vitest";
import { maximizeCarbonInBudgetV2, type Input } from "./ai-cleanwalk-goal-solver-v2";
import { referenceCollectionClimateInput, scenarioVariationsForInput } from "./collection-illustrative-model";
import { projectAdditionalCollectionTravel, projectCollectionClimateBalance, projectCollectionTreatmentLedger, type CollectionClimateScenario, type CollectionTravelActivity } from "./collection-treatment-ledger";
import { getScientificFactor } from "./scientific-registry";
import type { ScenarioLevel } from "./collection-scenario-parameters";

const scenario: CollectionClimateScenario = {
  rejectedDestination: "INCINERATION", plasticIncineration: "OECD_SENSITIVITY",
  rejectedDisposalBoundary: "ADDITIONAL_TO_BNR",
  postTreatmentLossBoundary: "UNKNOWN",
  additionalKgCo2e: { travel: 17, logistics: null, equipment: null, other: null },
};
const base: Input = {
  targets: { carbon: { mode: "DISABLED" }, water: { mode: "DISABLED" }, butts: { mode: "DISABLED" } },
  materials: [], buttFlows: [{ id: "none", share: 1, destination: "NO_RECYCLING_CREDIT", treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }],
  wasteRate: 5, buttRate: 200, rateVersion: "fixture", preferredPercent: 40, maxPersonHours: 24,
  riskLitersPerButt: { id: "risk", version: "fixture", value: 500, unit: "L_risk/butt", scope: "pedagogical_equivalence", source: "fixture", solidity: 1 },
};

function fixture(level: ScenarioLevel, mode: CollectionClimateScenario["plasticIncineration"]) {
  const options = { ...scenario, plasticIncineration: mode };
  const input = referenceCollectionClimateInput(base, level, "INCINERATION_NO_RECOVERY", options);
  const selected = maximizeCarbonInBudgetV2(input).selected;
  // The numeric example covers waste only. No cigarette-butt inventory is supplied.
  const position = { ...selected, buttsCount: 0 };
  return { input, position, balance: projectCollectionClimateBalance(input, position, options)! };
}

describe("signed collection climate scenarios", () => {
  it.each([
    ["low", 30, 19.20, 10.80, 90, 29.40, 39.645, 33.660, 5.985, 90.2844, -50.6394, -67.6394],
    ["central", 53, 43.15, 9.85, 67, 16.80, 105.2364, 25.058, 80.1784, 57.4148, 47.8216, 30.8216],
    ["high", 73, 67.22, 5.78, 47, 4.20, 179.51892, 17.578, 161.94092, 25.6672, 153.85172, 136.85172],
  ] as const)("reproduces %s mass conservation and signed sensitivity", (level, admitted, incorporated, loss, residual, plastic, benefit, omr, omrSigned, oecd, signed, afterTravel) => {
    const { input, position, balance } = fixture(level, "OECD_SENSITIVITY");
    const ledger = projectCollectionTreatmentLedger(input, position)!;
    const treated = position.materials.reduce((sum, row) => sum + (row.treatedKg ?? 0), 0);
    const inc = position.materials.reduce((sum, row) => sum + (row.incorporatedKg ?? 0), 0);
    expect(treated).toBeCloseTo(admitted);
    expect(inc).toBeCloseTo(incorporated);
    expect(ledger.postTreatmentLossKg).toBeCloseTo(loss);
    expect(treated + ledger.residualKnownMassKg).toBeCloseTo(120);
    expect(ledger.residualKnownMassKg).toBeCloseTo(residual);
    expect(balance.routeMasses.plasticIncineratedKg).toBeCloseTo(plastic);
    expect(balance.referenceRecyclingBenefitKnownKgCo2e).toBeCloseTo(benefit);
    expect(balance.inducedDisposalKnownKgCo2e).toBeCloseTo(oecd);
    expect(balance.partialSignedKgCo2e).toBeCloseTo(afterTravel);
    const withoutTravel = { ...scenario, additionalKgCo2e: { travel: 0, logistics: 0, equipment: 0, other: 0 } };
    const s = projectCollectionClimateBalance(input, position, withoutTravel)!;
    expect(s.partialSignedKgCo2e).toBeCloseTo(signed);
    const omrResult = fixture(level, "OMR_PROXY").balance;
    expect(omrResult.inducedDisposalKnownKgCo2e).toBeCloseTo(omr);
    expect(omrResult.partialSignedKgCo2e + 17).toBeCloseTo(omrSigned);
    expect(balance.conventionalSignedKgCo2e).toBeNull();
    expect(balance.netCleanupBenefitKgCo2e).toBeNull();
  });

  it("preserves historical glass, labels the candidate, and prevents qualified carbon targets", () => {
    expect(getScientificFactor("ademe-bnr-glass-incorporation-2021", "2021.1").value).toBe(1.948);
    expect(getScientificFactor("ademe-bnr-glass-incorporation-2021-exploratory", "2021.2-exploratory").value).toBe(.948);
    const { input } = fixture("central", "OMR_PROXY");
    const result = maximizeCarbonInBudgetV2({ ...input, targets: { ...base.targets, carbon: { mode: "ACTIVE", value: 1 } } });
    expect(result.selected.constraints.carbon).toBe("UNKNOWN");
    expect(result.optimal).toBeNull();
  });

  it("keeps characterized inputs, missing boundaries and invalid charges distinct", () => {
    const { input, position } = fixture("central", "OMR_PROXY");
    const observed = [input.materials[0]!, { ...input.materials[4]!, share: 1 - input.materials[0]!.share }];
    expect(referenceCollectionClimateInput(base, "central", "UNKNOWN", scenario, observed).materials).toEqual(observed);
    expect(projectCollectionClimateBalance(input, { ...position, buttsCount: 1 }, scenario)?.missing).toContain("BUTT_TREATMENT_BOUNDARY");
    expect(() => projectCollectionClimateBalance(input, position, { ...scenario, additionalKgCo2e: { ...scenario.additionalKgCo2e, travel: -1 } })).toThrow();
    const unknown = referenceCollectionClimateInput(base, "central", "UNKNOWN", { ...scenario, rejectedDestination: "UNKNOWN" });
    const projected = maximizeCarbonInBudgetV2(unknown).selected;
    expect(projectCollectionClimateBalance(unknown, projected, unknown.climateScenario!)?.missing).toContain("RESIDUAL_DESTINATION");
  });

  it("does not charge rejects already covered by BNR and varies admission only once", () => {
    const { input, position, balance } = fixture("central", "OECD_SENSITIVITY");
    const covered = projectCollectionClimateBalance(input, position, { ...scenario, rejectedDisposalBoundary: "INCLUDED_IN_BNR" })!;
    expect(covered.inducedDisposalKnownKgCo2e).toBeCloseTo(40 * .374);
    expect(covered.partialSignedKgCo2e).toBeGreaterThan(balance.partialSignedKgCo2e);
    const unknown = projectCollectionClimateBalance(input, position, { ...scenario, rejectedDisposalBoundary: "UNKNOWN" })!;
    expect(unknown.missing).toContain("REJECT_DISPOSAL_BOUNDARY");
    const variations = scenarioVariationsForInput(input);
    const low = variations.find(item => item.id === "reference-glass-admission")!.low;
    expect(low.materials.find(flow => flow.material === "GLASS")).toMatchObject({ admissionFraction: .6, treatedFraction: 1 });
    expect(low.materials.find(flow => flow.material === "PLASTIC")?.admissionFraction).toBe(.6);
  });

  it("deduplicates vehicle trips and distinguishes vehicle-km from person-km", () => {
    const trip: CollectionTravelActivity = {
      tripId: "car-1", mode: "car", roundTripKm: 20, persons: 3,
      factor: { id: "fixture-car", version: "1", source: "fixture", scope: "additional_collection", unit: "kgCO2e/vehicle-km", value: .2 },
    };
    expect(projectAdditionalCollectionTravel([trip])).toBe(4);
    expect(projectAdditionalCollectionTravel([{ ...trip, factor: { ...trip.factor, unit: "kgCO2e/person-km" } }])).toBe(12);
    expect(projectAdditionalCollectionTravel(null)).toBeNull();
    expect(() => projectAdditionalCollectionTravel([trip, trip])).toThrow();
    const { input, position } = fixture("central", "OMR_PROXY");
    expect(() => projectCollectionClimateBalance(input, position, { ...scenario, travelActivities: [trip] })).toThrow("Duplicate travel charge");
    expect(projectCollectionClimateBalance(input, position, { ...scenario, travelActivities: [trip],
      additionalKgCo2e: { travel: null, logistics: 0, equipment: 0, other: 0 },
      rejectedDisposalBoundary: "ADDITIONAL_TO_BNR", postTreatmentLossBoundary: "INCLUDED_IN_BNR",
    })?.conventionalSignedKgCo2e).toBeCloseTo(105.2364 - 57.4148 - 4);
  });
});
