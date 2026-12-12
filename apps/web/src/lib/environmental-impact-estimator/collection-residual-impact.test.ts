import { describe, expect, it } from "vitest";
import { projectResidualImpact, residualMassFromPosition } from "./collection-residual-impact";
import type { Position } from "./ai-cleanwalk-goal-solver-v2";

describe("additional residual treatment comparison", () => {
  it("keeps induced impacts and the absence of BNR credit separate", () => {
    const r = projectResidualImpact(100, "INCINERATION_WITH_RECOVERY");
    expect(r.selectedInducedKgCo2e).toBeCloseTo(37.4);
    expect(r.allLandfilledInducedKgCo2e).toBeCloseTo(41.2);
    expect(r.inducedDifferenceKgCo2e).toBeCloseTo(3.8);
    expect(r.recyclingCreditKgCo2e).toBe(0);
    expect(r.netBenefitVsLitteringKgCo2e).toBeNull();
  });
  it("preserves unknown destinations and does not normalize the French mix", () => {
    const r = projectResidualImpact(100, "UNKNOWN");
    expect(r.selectedInducedKgCo2e).toBeNull();
    expect(r.recyclingCreditKgCo2e).toBeNull();
    expect(r.paris.inducedKgCo2e).toBeCloseTo(37.4998, 3);
    expect(r.france.knownInducedKgCo2e).toBeCloseTo(35.024, 3);
    expect(r.france.otherShare).toBeCloseTo(.087);
    expect(r.france.totalInducedKgCo2e).toBeNull();
  });
  it("uses exported energy and keeps historic substitution illustrative", () => {
    const r = projectResidualImpact(100, "LANDFILL");
    expect(r.allIncineratedEnergy.heatKwh).toBeCloseTo(141.78065, 2);
    expect(r.allIncineratedEnergy.electricityKwh).toBeCloseTo(9.07495, 2);
    expect(r.allIncineratedEnergy.historicalGrossSubstitutionKgCo2e).toBeCloseTo(40.320, 2);
    expect(r.allIncineratedEnergy.heatBreakEvenKgCo2ePerKwh).toBeCloseTo(.26379, 4);
    expect(r.selectedInducedKgCo2e).toBeCloseTo(41.2);
    expect(r.netBenefitVsLitteringKgCo2e).toBeNull();
    expect(r.restoredEcosystemServicesEur).toBeNull();
    expect(r.parisClimatePolicyValueEur2023).toBeCloseTo(9.6, 2);
  });
  it("distinguishes known zero from absent or invalid mass", () => {
    for (const n of [null, -1, NaN, Infinity]) {
      const r = projectResidualImpact(n, "LANDFILL");
      expect(r.massKg).toBeNull();
      expect(r.selectedInducedKgCo2e).toBeNull();
      expect(r.allIncineratedEnergy.heatKwh).toBeNull();
      expect(r.netBenefitVsLitteringKgCo2e).toBeNull();
    }
    const r = projectResidualImpact(0, "UNKNOWN");
    expect(r.selectedInducedKgCo2e).toBe(0);
    expect(r.france.totalInducedKgCo2e).toBe(0);
    expect(r.netBenefitVsLitteringKgCo2e).toBe(0);
  });
  it("reads only the explicit additional stream and never sums rejects twice", () => {
    const pos = { wasteKg: 150, materials: [{ id: "plastic-residual", collectedKg: 20 }, { id: "mixed-residual-extra", collectedKg: 50 }] } as Position;
    expect(residualMassFromPosition(pos)).toBe(50);
    expect(residualMassFromPosition({ ...pos, materials: [] })).toBe(0);
    expect(residualMassFromPosition({ ...pos, wasteKg: null })).toBeNull();
    expect(residualMassFromPosition(null)).toBeNull();
    expect(projectResidualImpact(50, "INCINERATION_NO_RECOVERY").selectedInducedKgCo2e).toBeCloseTo(18.7);
  });
});
