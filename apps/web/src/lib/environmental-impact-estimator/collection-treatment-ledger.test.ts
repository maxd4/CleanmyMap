import { describe, expect, it } from "vitest";
import { projectCollectionTreatmentLedger } from "./collection-treatment-ledger";
import { solveAiCleanwalkGoalsV2, type Input, type MaterialFlow, type Position } from "./ai-cleanwalk-goal-solver-v2";
import { addResidualWasteToComposition } from "./collection-residual-composition";
import { projectKnownRecyclingComparison } from "./collection-recycling-visualization";
import { calculateClimateContributions } from "./ai-climate-contributions";

const factor = { id: "test", version: "test", source: "fixture", unit: "kgCO2e/kg_MPR", scope: "collection_recycling", solidity: 1, value: 2 };
const recycling: MaterialFlow = { id: "plastic-recycling", material: "PLASTIC", share: .6, destination: "RECYCLING", collectionAllowed: true, treatedFraction: .8, incorporationYield: .75, carbonPerKgMpr: factor, waterPerKgMpr: null };
const residual: MaterialFlow = { ...recycling, id: "plastic-residual", share: .4, destination: "LANDFILL", treatedFraction: null, incorporationYield: null, carbonPerKgMpr: null };
const additional: MaterialFlow = { ...residual, id: "mixed-residual-extra", material: "MIXED_RESIDUAL", destination: "INCINERATION_WITH_RECOVERY", share: .2 };
const rows = [{ ...recycling, share: .5 }, { ...residual, share: .3 }, additional];
function position(materials: readonly MaterialFlow[] = rows, total: number = 100): Position {
  // Match the projected V2 row contract; no actual treatment data implied.
  return { wasteKg: total, buttsCount: 0, materials: materials.map(r => {
    const collectedKg = total * r.share;
    const treatedKg = r.destination === "RECYCLING" ? collectedKg * (r.treatedFraction ?? 1) : null;
    return { id: r.id, material: r.material, collectedKg, orientedKg: collectedKg, treatedKg,
      incorporatedKg: treatedKg === null || r.incorporationYield === null ? null : treatedKg * r.incorporationYield,
      recyclingCarbon: null, netWaterSavings: null, fossilEnergySavings: null, treatmentEmissionsKgCo2e: null, netTreatmentClimateKgCo2e: null };
  }) } as Position;
}
const base: Input = {
  materials: [recycling, residual], targets: { carbon: { mode: "ACTIVE", value: 100 }, water: { mode: "DISABLED" }, butts: { mode: "DISABLED" } },
  buttFlows: [{ id: "butts", share: 1, destination: "NO_RECYCLING_CREDIT", treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }],
  preferredPercent: 0, wasteRate: 5, buttRate: 180, maxPersonHours: null, rateVersion: "test", riskLitersPerButt: { ...factor, id: "risk", value: 500, unit: "L_risk/butt" },
  residualDestination: "LANDFILL",
};

describe("treatment ledger and cross-lot contracts", () => {
  it("includes non-recycled material and untreated fractions once, keeps incorporation losses separate", () => {
    const r = projectCollectionTreatmentLedger({ materials: rows }, position())!;
    expect(r.additionalKg).toBe(20);
    expect(r.otherNonRecyclingKg).toBe(30);
    expect(r.notTreatedKg).toBe(10);
    expect(r.postTreatmentLossKg).toBe(10);
    expect(r.residualKnownMassKg).toBe(60);
    expect(r.routeMasses).toEqual({ incinerationKg: 20, landfillKg: 30, unspecifiedKg: 10 });
    expect(r.knownInducedKgCo2e).toBeCloseTo(20 * .374 + 30 * .412);
    expect(r.selectedResidualInducedKgCo2e).toBeNull();
    expect(r.scenarios.allIncineratedInducedKgCo2e).toBeCloseTo(60 * .374);
    expect(r.netCleanupBenefitKgCo2e).toBeNull();
  });
  it("never adds treatment costs for manufacturing losses or separate reuse/specialized routes", () => {
    const flows: MaterialFlow[] = [{ ...recycling, share: .5, treatedFraction: 1 }, { ...residual, share: .5, destination: "REUSE" }];
    const r = projectCollectionTreatmentLedger({ materials: flows }, position(flows))!;
    expect(r.postTreatmentLossKg).toBeCloseTo(12.5);
    expect(r.otherSeparateRouteKg).toBe(50);
    expect(r.residualKnownMassKg).toBe(0);
    expect(r.selectedResidualInducedKgCo2e).toBe(0);
    expect(r.netCleanupBenefitKgCo2e).toBeNull();
  });
  it("does not assign a disposal factor to NO_RECYCLING_CREDIT or UNKNOWN", () => {
    for (const destination of ["NO_RECYCLING_CREDIT", "UNKNOWN"] as const) {
      const flows = [{ ...residual, share: 1, destination }];
      const r = projectCollectionTreatmentLedger({ materials: flows }, position(flows))!;
      expect(r.routeMasses.unspecifiedKg).toBe(100);
      expect(r.knownInducedKgCo2e).toBe(0);
      expect(r.selectedResidualInducedKgCo2e).toBeNull();
      expect(r.scenarios.paris.inducedKgCo2e).toBeCloseTo(37.5, 2);
    }
  });
  it("provides a residual subtotal for explicitly chosen routes only", () => {
    const flows = [{ ...residual, share: .6 }, { ...additional, share: .4 }];
    const r = projectCollectionTreatmentLedger({ materials: flows }, position(flows))!;
    expect(r.selectedResidualInducedKgCo2e).toBeCloseTo(60 * .412 + 40 * .374);
    expect(r.scenarios.france.totalInducedKgCo2e).toBeNull();
  });
  it("retains unknown treatment and incorporation splits as missing coverage", () => {
    const p = position();
    p.materials[0]!.treatedKg = null;
    const a = projectCollectionTreatmentLedger({ materials: rows }, p)!;
    expect(a.unknownTreatmentSplitKg).toBe(50);
    expect(a.completeResidualMass).toBe(false);
    expect(a.selectedResidualInducedKgCo2e).toBeNull();
    const q = position(); q.materials[0]!.incorporatedKg = null;
    expect(projectCollectionTreatmentLedger({ materials: rows }, q)?.unknownIncorporationSplitKg).toBe(40);
  });
  it("rejects inconsistent ids, mass, fractions or impossible treatment", () => {
    const p = position(); p.materials[0]!.collectedKg += 1;
    expect(projectCollectionTreatmentLedger({ materials: rows }, p)).toBeNull();
    const q = position(); q.materials[0]!.treatedKg = 100;
    expect(projectCollectionTreatmentLedger({ materials: rows }, q)).toBeNull();
    const r = position(); r.materials[0]!.incorporatedKg = 45;
    expect(projectCollectionTreatmentLedger({ materials: rows }, r)).toBeNull();
    const s = position(); s.materials[1]!.id = s.materials[0]!.id;
    expect(projectCollectionTreatmentLedger({ materials: rows }, s)).toBeNull();
    expect(projectCollectionTreatmentLedger({ materials: rows }, null)).toBeNull();
    expect(projectCollectionTreatmentLedger(null, position())).toBeNull();
  });
  it("distinguishes known zero from missing position or remaining butts", () => {
    const p = position(rows, 0);
    const r = projectCollectionTreatmentLedger({ materials: rows }, p)!;
    expect(r.selectedResidualInducedKgCo2e).toBe(0);
    expect(r.netCleanupBenefitKgCo2e).toBe(0);
    expect(projectCollectionTreatmentLedger({ materials: rows }, { ...p, buttsCount: 1 })?.netCleanupBenefitKgCo2e).toBeNull();
  });
  it("consumes actual solver positions without changing the carbon target or material chart", () => {
    const materials = addResidualWasteToComposition(base.materials, 50, "INCINERATION_WITH_RECOVERY", true);
    const input = { ...base, materials };
    const p = solveAiCleanwalkGoalsV2(input).selected;
    const before = structuredClone(p);
    const r = projectCollectionTreatmentLedger(input, p)!;
    expect(r.residualKnownMassKg).toBeCloseTo(p.wasteKg! * (1/3 + 2/3 * .4 + 2/3 * .6 * .2));
    expect(p.carbon?.total).toBeCloseTo(100);
    expect(p).toEqual(before);
    const graph = projectKnownRecyclingComparison(input, 100, 10)!;
    expect(graph.currentKg).toBeCloseTo(p.wasteKg!);
    expect(graph.franceKg).toBeCloseTo(p.wasteKg! / 10);
  });
  it("scales the same material mix from one-billion-token France/US reference energy", () => {
    const climate = calculateClimateContributions({ executionEnvironment: "cloud_api", physicalTotals: { facilityEnergyKwh: 345, operationalKgCo2e: 120.75 } })!;
    const materials = addResidualWasteToComposition(base.materials, 50, "INCINERATION_WITH_RECOVERY", true);
    const graph = projectKnownRecyclingComparison({ materials }, climate.targets.current, climate.targets.fr)!;
    expect(graph.currentKg! / graph.franceKg!).toBeCloseTo(17.5);
    expect(climate.costs[0]!.amounts.current).toBeCloseTo(3.381);
    expect(climate.costs[0]!.amounts.fr).toBeCloseTo(.1932);
  });
});
