import { describe, expect, it } from "vitest";
import { UNKNOWN_COLLECTION_ROUTING, type CollectionDeclaration } from "@/lib/waste/collection-declaration";
import { materialFactor, requiredCollectionKgForCarbon } from "./collection-material-factors";
import { parisMixedSortingScenarioReference, projectCollectionEnvironment, type CollectionFractionEvidence } from "./collection-environment-projection";
import { solveAiCleanwalkGoalsV2, type MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";

const route = { ...UNKNOWN_COLLECTION_ROUTING, status: "declared" as const, destination: "provider" as const,
  destinationName: "Filière locale", treatment: "material" as const };
const declaration = (overrides: Partial<CollectionDeclaration> = {}): CollectionDeclaration => ({
  version: 1, mode: "detailed", simpleKg: { recyclablesKg: null, glassKg: null, householdWasteKg: null },
  detailedKg: { plastic: 10, aluminium: 2, metal: 3, mixed_residual: 5 }, remainderKg: 0, specialKg: null,
  wasteRouting: route, buttsRouting: { ...UNKNOWN_COLLECTION_ROUTING }, ...overrides,
});
const project = (d = declaration(), extra: Partial<Parameters<typeof projectCollectionEnvironment>[0]> = {}) =>
  projectCollectionEnvironment({ declaration: d, wasteKg: 20, butts: 2, scenario: "central", ...extra });

describe("collection environmental projection", () => {
  it("uses the same conditional BNR coefficient in both directions and keeps unknown mass visible", () => {
    const result = project();
    const plastic = result.physical.rows.find(row => row.material === "plastic");
    expect(plastic?.incorporatedKg).toBeCloseTo(10 * .6 * .75);
    expect(plastic?.carbonKgCo2e).toBeCloseTo(10 * .6 * .75 * 2.702);
    expect(result.climate.totalKgCo2e).toBeNull();
    expect(result.climate.knownContributionKgCo2e).toBeCloseTo((10 * 2.702 + 2 * 6.407) * .6 * .75);
    expect(result.climate.coverage).toBeCloseTo(12 / 20);
    expect(result.climate.excludedKg).toBe(5);
    expect(result.physical.rows.find(row => row.material === "metal")?.carbonKgCo2e).toBeNull();
    expect(result.physical.rows.find(row => row.material === "mixed_residual")?.carbonKgCo2e).toBe(0);
    expect(result.waterRisk).toMatchObject({ liters: 1000, qualification: "educational_proxy" });
    expect(result.climate.netKgCo2e).toBeNull();
    const flow: MaterialFlow = { id: "p", material: "PLASTIC", share: 1, collectionAllowed: true,
      destination: "RECYCLING", admissionFraction: .6, treatedFraction: 1, incorporationYield: .75,
      carbonPerKgMpr: plastic?.factor ?? null, waterPerKgMpr: null };
    const target = 10 * (materialFactor(flow, "carbon") ?? NaN);
    expect(requiredCollectionKgForCarbon(flow, target)).toBeCloseTo(10);
    const disabled = { mode: "DISABLED" as const };
    const solved = solveAiCleanwalkGoalsV2({ targets: { carbon: { mode: "ACTIVE", value: target }, water: disabled, butts: disabled },
      materials: [flow], buttFlows: [{ id: "none", share: 1, destination: "NO_RECYCLING_CREDIT", treatedFraction: null,
        acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }],
      wasteRate: 5, buttRate: 200, rateVersion: "test", preferredPercent: 0,
      riskLitersPerButt: { id: "risk", version: "test", value: 500, unit: "L_risk/butt", scope: "risk", source: "fixture", solidity: 1 } });
    expect(solved.selected.wasteKg).toBeCloseTo(10);
    expect(solved.selected.carbon?.total).toBeCloseTo(target);
    expect(materialFactor({ ...flow, carbonPerKgMpr: { ...flow.carbonPerKgMpr!, unit: "kgCO2e/kg_collected" } }, "carbon")).toBeNull();
    expect(requiredCollectionKgForCarbon({ ...flow, incorporationYield: 0 }, 1)).toBeNull();
  });

  it("never treats mixed recyclables or residuals as plastic and never credits an incompatible route", () => {
    const simple = declaration({ mode: "simple", simpleKg: { recyclablesKg: 4, glassKg: 2, householdWasteKg: 3 },
      detailedKg: { plastic: 100 }, remainderKg: 100, specialKg: 1 });
    const result = project(simple, { wasteKg: 10 });
    expect(result.physical.rows.map(r => r.material)).toEqual(["mixed_recyclables", "glass", "mixed_residual", "special"]);
    expect(result.physical.rows[0].carbonKgCo2e).toBeNull();
    expect(result.physical.rows[1].carbonKgCo2e).toBeGreaterThan(0);
    const energy = project({ ...simple, wasteRouting: { ...route, treatment: "energy" } }, { wasteKg: 10 });
    expect(energy.physical.rows[1].carbonKgCo2e).toBeNull();
    expect(project(simple, { wasteKg: 9 }).physical.wasteKg).toBeNull();
    expect(project(simple, { wasteKg: null, butts: null }).waterRisk.liters).toBeNull();
    expect(project(declaration(), { scenario: null }).climate.knownContributionKgCo2e).toBeNull();
  });

  it("prefers matching documented fractions, rejects mismatched scope and keeps Paris contextual", () => {
    const evidence: CollectionFractionEvidence = { material: "plastic", territory: "PARIS", year: 2024,
      boundary: "collected_to_recycling", unit: "fraction", value: .4, source: "documented fixture", version: "v1", qualification: "documented" };
    const result = project(declaration(), { context: { territory: "PARIS", year: 2024 }, fractions: [evidence] });
    expect(result.physical.rows[0].routingFraction).toMatchObject({ value: .4, qualification: "documented" });
    expect(result.physical.rows[0].incorporationYield?.value).toBe(.75);
    const mismatch = project(declaration(), { context: { territory: "PARIS", year: 2023 }, fractions: [evidence], scenario: null });
    expect(mismatch.physical.rows[0].carbonKgCo2e).toBeNull();
    const paris = parisMixedSortingScenarioReference();
    expect(paris?.sortingFraction).toBeCloseTo(77695 / 106364);
    expect(paris?.combinedScenarioFraction).toBeCloseTo(77695 / 106364 * .75);
    expect(paris?.qualification).toBe("contextual_hypothesis");
  });

  it("retains compatibility provenance only for an unambiguous matching boundary", () => {
    const context = { territory: "PARIS", year: 2024 };
    const compatibility = { material: "plastic" as const, ...context, boundary: "bnr_2021" as const,
      source: "fixture material route", version: "v1" };
    const result = project(declaration(), { context, materialCompatibility: [compatibility] });
    expect(result.physical.rows[0]).toMatchObject({ compatibility: "documented", compatibilityEvidence: compatibility });
    const ambiguous = project(declaration(), { context, materialCompatibility: [compatibility, compatibility], scenario: null });
    expect(ambiguous.physical.rows[0]).toMatchObject({ compatibility: null, compatibilityEvidence: null, carbonKgCo2e: null });
    const wrongYear = project(declaration(), { context: { ...context, year: 2023 }, materialCompatibility: [compatibility], scenario: null });
    expect(wrongYear.physical.rows[0].compatibilityEvidence).toBeNull();
  });
});
