import { describe, expect, it } from "vitest";
import {
  buildImpactTerrain2026PublicResults,
  buildImpactTerrain2026PublicResultsFromActions,
  buildImpactTerrain2026PublicResultsFromAggregate,
} from "./impact-terrain-2026-results";
import {
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1,
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2,
} from "./impact-terrain-2026";
import { aggregateCigaretteButtsLots } from "@/lib/waste/cigarette-butts";
import { normalizeCigaretteButtsMeasurements } from "@/lib/waste/cigarette-butts-lot-normalization";

describe("Impact terrain 2026 public results", () => {
  it("converts waste into 50 L bags and mechanical Vélib' equivalents", () => {
    expect(
      buildImpactTerrain2026PublicResults({ wasteKg: 10 }),
    ).toMatchObject({
      wasteKg: 10,
      wasteBagsEquivalent: 2,
      wasteMechanicalBicyclesEquivalent: 0.5,
    });
    expect(buildImpactTerrain2026PublicResults({ wasteKg: 0 })).toMatchObject({
      wasteBagsEquivalent: 0,
      wasteMechanicalBicyclesEquivalent: 0,
    });
    expect(
      buildImpactTerrain2026PublicResults({ wasteKg: 2.5 }),
    ).toMatchObject({
      wasteBagsEquivalent: 0.5,
      wasteMechanicalBicyclesEquivalent: 0.125,
    });
  });

  it("publishes CO₂e and water conversions from the canonical runtime results", () => {
    const result = buildImpactTerrain2026PublicResults({
      wasteKg: 10,
      buttsTotal: 1_000,
    });

    expect(result.co2eKg).toBe(12);
    expect(result.co2eGrams).toBe(12_000);
    expect(result.co2CarKilometers).toBeCloseTo(12_000 / 142, 10);
    expect(result.co2ParisMoscowCarTrips).toBeCloseTo(12_000 / (2_840 * 142), 10);
    expect(result.co2ParisNewYorkFlightShares).toBeCloseTo(12_000 / 1_000_000, 10);
    expect(result.waterLiters).toBe(500_000);
    expect(result.waterOlympicPools).toBeCloseTo(500_000 / 2_500_000, 10);
    expect(result.waterFrenchPersonYears).toBeCloseTo(500_000 / 55_000, 10);
  });

  it("keeps only non-zero qualified butt conditions and tracks unqualified data", () => {
    const result = buildImpactTerrain2026PublicResults({
      buttsTotal: 1_000,
      qualifiedButtsByCondition: { propre: 100, humide: 200, mouille: 0 },
    });

    expect(result.buttsByCondition).toEqual([
      expect.objectContaining({ condition: "propre", count: 100 }),
      expect.objectContaining({ condition: "humide", count: 200 }),
    ]);
    expect(result.qualifiedButtsTotal).toBe(300);
    expect(result.unqualifiedButtsTotal).toBe(700);
    expect(result.buttsByCondition.some((entry) => entry.count === 0)).toBe(false);
    expect(result.estimatedButtsWeightKg).toBeCloseTo(100 * 0.22 / 1_000 + 200 * 0.5 / 1_000, 10);
    expect(result.buttsDistanceMeters).toBe(25);
  });

  it("uses the qualified condition in the canonical action mass result", () => {
    const result = buildImpactTerrain2026PublicResultsFromActions([
      {
        wasteKg: 0,
        cigaretteButts: 700,
        wasteBreakdown: { megotsCondition: "mouille" },
      },
      {
        wasteKg: 0,
        cigaretteButts: 300,
        wasteBreakdown: null,
      },
    ]);

    expect(result.buttsTotal).toBe(1_000);
    expect(result.qualifiedButtsTotal).toBe(700);
    expect(result.unqualifiedButtsTotal).toBe(300);
    expect(result.estimatedButtsWeightKg).toBeCloseTo(700 * 1 / 1_000, 10);
  });

  it("keeps mixed historical and current lot versions separate in the public result", () => {
    const current = normalizeCigaretteButtsMeasurements({
      cigaretteButtsLots: [{ id: "current", source: "count", value: 1_000, condition: "propre" }],
    });
    const historical = normalizeCigaretteButtsMeasurements({
      cigaretteButtsLots: [{ id: "historical", source: "count", value: 1_000, condition: "humide" }],
    });
    const historicalResult = historical.cigaretteButtsLotResults![0]!;
    const historicalSnapshot = {
      ...historical,
      cigaretteButtsLotResults: [{
        ...historicalResult,
        massKg: 1 / 1.75,
        massConversionFormulaVersion: "impact-terrain-2026-butts-mass-v1",
      }],
    };

    const result = buildImpactTerrain2026PublicResultsFromActions([
      { wasteKg: 0, cigaretteButts: 1_000, cigaretteButtsMeasurements: current },
      { wasteKg: 0, cigaretteButts: 1_000, cigaretteButtsMeasurements: historicalSnapshot },
    ]);

    expect(result.buttsTotal).toBe(2_000);
    expect(result.estimatedButtsWeightKg).toBeCloseTo(0.22 + 1 / 1.75, 10);
    expect(result.buttsMassProvenance).toBe("estimated");
    expect(result.buttsMassConversionVersions).toEqual([
      "impact-terrain-2026-butts-mass-v3",
      "impact-terrain-2026-butts-mass-v1",
    ]);
  });

  it("normalizes the structured RPC result without inventing a condition", () => {
    const result = buildImpactTerrain2026PublicResultsFromAggregate({
      wasteKg: "20",
      cigaretteButts: "500",
      buttsByCondition: [
        { condition: "propre", count: 100 },
        { condition: "unknown", count: 400 },
        { condition: "humide", count: 0 },
      ],
    });

    expect(result.buttsByCondition).toEqual([
      expect.objectContaining({ condition: "propre", count: 100 }),
    ]);
    expect(result.unqualifiedButtsTotal).toBe(400);
    expect(result.estimatedButtsWeightKg).toBeCloseTo(100 * 0.4 / 1_000, 10);
    expect(
      buildImpactTerrain2026PublicResultsFromAggregate({
        cigaretteButts: "400",
        buttsByCondition: [{ condition: "unknown", count: 400 }],
      }).estimatedButtsWeightKg,
    ).toBeNull();
  });

  it("keeps v1, v2, v3 and measured masses when the aggregate carries canonical contributions", () => {
    const v3 = aggregateCigaretteButtsLots(
      [{ id: "v3", source: "count", value: 1_000, condition: "mouille" }],
    );
    const v2 = aggregateCigaretteButtsLots(
      [{ id: "v2", source: "count", value: 1_000, condition: "propre" }],
      { massConversionVersion: CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2 },
    );
    const v1 = aggregateCigaretteButtsLots(
      [{ id: "v1", source: "count", value: 1_000, condition: "propre" }],
      { massConversionVersion: CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1 },
    );
    const measured = aggregateCigaretteButtsLots(
      [{ id: "measured", source: "mass_kg", value: 0.22, condition: "propre" }],
      { massConversionVersion: CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2 },
    );
    const detailed = buildImpactTerrain2026PublicResultsFromActions([
      { wasteKg: 0, cigaretteButts: v2.summary.totalCount, cigaretteButtsMeasurements: {
        cigaretteButtsLotResults: v2.results,
      } as never },
      { wasteKg: 0, cigaretteButts: v3.summary.totalCount, cigaretteButtsMeasurements: {
        cigaretteButtsLotResults: v3.results,
      } as never },
      { wasteKg: 0, cigaretteButts: v1.summary.totalCount, cigaretteButtsMeasurements: {
        cigaretteButtsLotResults: v1.results,
      } as never },
      { wasteKg: 0, cigaretteButts: measured.summary.totalCount, cigaretteButtsMeasurements: {
        cigaretteButtsLotResults: measured.results,
      } as never },
    ]);
    const aggregate = buildImpactTerrain2026PublicResultsFromAggregate({
      cigaretteButts: detailed.buttsTotal,
      buttsByCondition: [{
        condition: "propre",
        count: detailed.buttsByCondition[0]?.count,
        massContributions: [
          ...v2.results,
          ...v3.results,
          ...v1.results,
          ...measured.results,
        ].map((result) => ({
          count: result.count,
          massKg: result.massKg,
          massProvenance: result.massProvenance === "measured" ? "measured" : "estimated",
          conversionVersion: result.massConversionFormulaVersion,
        })),
      }],
    });

    expect(aggregate.estimatedButtsWeightKg).toBeCloseTo(
      detailed.estimatedButtsWeightKg!,
      10,
    );
    expect(aggregate.buttsMassProvenance).toBe("mixed");
    expect(aggregate.buttsMassConversionVersions).toEqual([
      CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2,
      "impact-terrain-2026-butts-mass-v3",
      CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1,
    ]);
  });

  it("keeps an unknown historical mass unknown instead of applying v1", () => {
    const result = buildImpactTerrain2026PublicResultsFromAggregate({
      cigaretteButts: 1_000,
      buttsByCondition: [{
        condition: "propre",
        count: 1_000,
        massContributions: [{
          count: 1_000,
          massKg: null,
          massProvenance: "unknown",
          conversionVersion: "historical-unknown",
        }],
      }],
    });

    expect(result.estimatedButtsWeightKg).toBeNull();
    expect(result.buttsMassProvenance).toBe("unknown");
    expect(result.buttsMassConversionVersions).toEqual(["historical-unknown"]);
  });

  it("preserves unknown lot provenance in detailed results", () => {
    const result = buildImpactTerrain2026PublicResultsFromActions([{
      wasteKg: 0,
      cigaretteButts: 1_000,
      cigaretteButtsMeasurements: {
        cigaretteButtsLotResults: [{
          id: "unknown",
          source: "count",
          value: 1_000,
          condition: "propre",
          count: 1_000,
          massKg: null,
          rawMassKg: null,
          rawVolumeLiters: null,
          countProvenance: "counted",
          massProvenance: "unknown",
          massConversionFormulaVersion: "historical-unknown",
          volumeConversionFormulaVersion: null,
        } as never],
      } as never,
    }]);

    expect(result.estimatedButtsWeightKg).toBeNull();
    expect(result.buttsMassProvenance).toBe("unknown");
    expect(result.buttsMassConversionVersions).toEqual(["historical-unknown"]);
  });

  it("keeps an observed zero distinct from absent aggregate data", () => {
    const observedZero = buildImpactTerrain2026PublicResultsFromAggregate({
      wasteKg: 0,
      wasteKnownActions: 1,
      wasteActionCount: 1,
      cigaretteButts: 0,
      buttsByCondition: [],
    });
    const absent = buildImpactTerrain2026PublicResultsFromAggregate({
      wasteKg: null,
      wasteKnownActions: 0,
      wasteActionCount: 1,
      cigaretteButts: null,
      buttsByCondition: null,
    });

    expect(observedZero.wasteKg).toBe(0);
    expect(observedZero.wasteKnownActions).toBe(1);
    expect(observedZero.wasteCoverageRate).toBe(100);
    expect(absent.wasteKg).toBe(0);
    expect(absent.wasteKnownActions).toBe(0);
    expect(absent.wasteCoverageRate).toBe(0);
    expect(absent.estimatedButtsWeightKg).toBe(0);
  });

  it("clamps malformed and excessive condition totals without negative unqualified data", () => {
    const result = buildImpactTerrain2026PublicResultsFromAggregate({
      wasteKg: Number.NaN,
      wasteKnownActions: -1,
      wasteActionCount: Number.POSITIVE_INFINITY,
      cigaretteButts: 10,
      buttsByCondition: [{ condition: "propre", count: 20 }],
    });

    expect(result.wasteKg).toBe(0);
    expect(result.wasteKnownActions).toBe(0);
    expect(result.wasteCoverageRate).toBe(0);
    expect(result.qualifiedButtsTotal).toBe(10);
    expect(result.unqualifiedButtsTotal).toBe(0);
    expect(result.unqualifiedButtsTotal).toBeGreaterThanOrEqual(0);
  });
});
