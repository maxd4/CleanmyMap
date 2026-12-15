import { describe, expect, it } from "vitest";
import { projectKnownRecyclingComparison, rankRecyclingExamples, type RecyclingSettings } from "./collection-recycling-visualization";
import { resolveCollectionMaterialFactors } from "./collection-science-adapter";
import type { MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";

const central = { orientation: .6, treatment: 1, yield: .75 };
const settings: RecyclingSettings = { metal: central, glass: central, plastic: central };
const row = (material: "PLASTIC" | "ALUMINIUM" | "GLASS", share: number, overrides: Partial<MaterialFlow> = {}): MaterialFlow => ({
  id: material, material, share, destination: "RECYCLING", collectionAllowed: true,
  treatedFraction: 1, incorporationYield: .75,
  carbonPerKgMpr: resolveCollectionMaterialFactors(material, material === "PLASTIC" ? "plastic" : material === "GLASS" ? "glass" : "metal", true).carbon,
  waterPerKgMpr: null, ...overrides,
});
const flows = [row("PLASTIC", .3), row("ALUMINIUM", .06), row("GLASS", .24), row("PLASTIC", .2, { id: "plastic-residual", destination: "UNKNOWN", incorporationYield: null, carbonPerKgMpr: null }), row("ALUMINIUM", .04, { id: "metal-residual", destination: "UNKNOWN", incorporationYield: null, carbonPerKgMpr: null }), row("GLASS", .16, { id: "glass-residual", destination: "UNKNOWN", incorporationYield: null, carbonPerKgMpr: null })];

describe("recycling reference and composition visualization", () => {
  it("ranks material-level factors using the editable fractions, not national rates", () => {
    const ranked = rankRecyclingExamples(settings, true);
    expect(ranked.map(item => item.material)).toEqual(["ALUMINIUM", "PLASTIC", "STEEL", "GLASS"]);
    expect(ranked[0]!.knownCreditPerCollectedKg).toBeCloseTo(6.407 * .45);
    expect(ranked[0]!.incorporatedFraction).toBeCloseTo(.45);
    expect(ranked[0]!.nationalRate).toBe(40);
    expect(ranked.find(item => item.material === "STEEL")!.nationalRate).toBe(92);
  });
  it("changes ordering and displayed potential when a category's orientation or yield changes", () => {
    const ranked = rankRecyclingExamples({ ...settings, metal: { ...central, orientation: .1 } }, true);
    expect(ranked[0]!.material).toBe("PLASTIC");
    expect(ranked.find(item => item.material === "ALUMINIUM")!.knownCreditPerCollectedKg).toBeCloseTo(6.407 * .075);
    const changed = rankRecyclingExamples({ ...settings, plastic: { ...central, treatment: .5, yield: .5 } }, true);
    expect(changed.find(item => item.material === "PLASTIC")!.incorporatedFraction).toBeCloseTo(.15);
  });
  it("keeps admission and post-treatment incorporation separate for the reference scenario", () => {
    const ranked = rankRecyclingExamples({ ...settings, glass: { orientation: 1, admission: .85, treatment: 1, yield: .95 } }, true);
    const glass = ranked.find(item => item.material === "GLASS")!;
    expect(glass.admission).toBe(.85);
    expect(glass.incorporatedFraction).toBeCloseTo(.85 * .95);
    expect(glass.knownCreditPerCollectedKg).toBeCloseTo(.85 * .95 * .948);
  });
  it("distinguishes disabled, zero and invalid settings", () => {
    expect(rankRecyclingExamples(settings, false).every(item => item.knownCreditPerCollectedKg === 0 && item.incorporatedFraction === 0)).toBe(true);
    expect(rankRecyclingExamples({ ...settings, metal: { ...central, orientation: null } }, true).filter(item => item.category === "metal").every(item => item.knownCreditPerCollectedKg === null)).toBe(true);
    expect(rankRecyclingExamples({ ...settings, glass: { ...central, orientation: 0 } }, true).find(item => item.material === "GLASS")!.knownCreditPerCollectedKg).toBe(0);
  });
  it("projects the exact composition using V2 recycling contributions, retaining unknown residuals", () => {
    const result = projectKnownRecyclingComparison({ materials: flows }, 120.75, 6.9)!;
    const rate = .45 * (.5 * 2.702 + .1 * 6.407 + .4 * .948);
    expect(result.knownRate).toBeCloseTo(rate);
    expect(result.currentKg).toBeCloseTo(120.75 / rate);
    expect(result.franceKg).toBeCloseTo(6.9 / rate);
    expect(result.rows.find(item => item.material === "PLASTIC")!.share).toBeCloseTo(.5);
    expect(result.rows.reduce((sum, item) => sum + item.currentKg!, 0)).toBeCloseTo(result.currentKg!);
    expect(result.hasUnknown).toBe(true);
  });
  it("responds to changed composition, yield and target", () => {
    const base = projectKnownRecyclingComparison({ materials: [row("PLASTIC", 1)] }, 10, 2)!;
    const twice = projectKnownRecyclingComparison({ materials: [row("PLASTIC", 1)] }, 20, 4)!;
    const metal = projectKnownRecyclingComparison({ materials: [row("ALUMINIUM", 1)] }, 10, 2)!;
    const lowYield = projectKnownRecyclingComparison({ materials: [row("PLASTIC", 1, { incorporationYield: .25 })] }, 10, 2)!;
    expect(twice.currentKg).toBeCloseTo(2 * base.currentKg!);
    expect(metal.currentKg!).toBeLessThan(base.currentKg!);
    expect(lowYield.currentKg).toBeCloseTo(3 * base.currentKg!);
  });
  it("retains unknown recycling factor without a false full carbon total", () => {
    const result = projectKnownRecyclingComparison({ materials: [row("ALUMINIUM", .5, { carbonPerKgMpr: null }), row("PLASTIC", .5)] }, 5, null)!;
    expect(result.hasUnknown).toBe(true);
    expect(result.rows.find(item => item.material === "ALUMINIUM")!.unknownRecycling).toBe(true);
    expect(result.franceKg).toBeNull();
    expect(result.knownRate).toBeCloseTo(.5 * .75 * 2.702);
  });
  it("never divides by zero, and suppresses invalid or unconfirmed inputs", () => {
    expect(projectKnownRecyclingComparison(null, 5, 1)).toBeNull();
    const zero = projectKnownRecyclingComparison({ materials: [row("PLASTIC", 1, { incorporationYield: 0 })] }, 5, 0)!;
    expect(zero.currentKg).toBeNull();
    expect(zero.franceKg).toBe(0);
    const invalid = projectKnownRecyclingComparison({ materials: [row("PLASTIC", 1)] }, Infinity, -1)!;
    expect(invalid.currentKg).toBeNull();
    expect(invalid.franceKg).toBeNull();
  });
});
