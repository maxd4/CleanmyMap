import { describe, expect, it } from "vitest";
import { buildActionDataContract } from "./contracts/contract-model";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import {
  BUTTS_PER_KG_REFERENCE,
  buildActionImpactMethodology,
  computeActionImpactKpis,
  estimateActionWasteKg,
  resolveActionWasteKgSource,
  sumActionImpactKpis,
} from "./impact-calculators";
import { aggregateCigaretteButtsLots, type ActionCigaretteButtsMeasurements } from "@/lib/waste/cigarette-butts";
import { normalizeCigaretteButtsMeasurements } from "@/lib/waste/cigarette-butts-lot-normalization";
import { UNKNOWN_COLLECTION_ROUTING } from "@/lib/waste/collection-declaration";

function makeContract(
  overrides: Partial<Parameters<typeof buildActionDataContract>[0]> = {},
) {
  return buildActionDataContract({
    id: "impact-test",
    type: "action",
    status: "approved",
    source: "test",
    observedAt: "2026-08-25",
    locationLabel: "Lieu de test",
    latitude: 48.85,
    longitude: 2.35,
    ...overrides,
  });
}

describe("canonical action impact calculation", () => {
  it("keeps declared waste as the selected source", () => {
    const impact = computeActionImpactKpis(
      makeContract({ wasteKg: 12, cigaretteButts: 10, volunteersCount: 4, durationMinutes: 10 }),
    );

    expect(impact).toMatchObject({
      wasteKg: 12,
      wasteKgSource: "declared",
      butts: 10,
      volunteers: 4,
      co2AvoidedKg: 14.399999999999999,
      waterSavedLiters: 5000,
      streetCleaningSavings: {
        wasteKg: 12,
        durationMinutes: 10,
        actionHours: 10 / 60,
        massEstimateEuros: 18,
        timeEstimateEuros: (10 / 60) * 12.31,
        lowerBoundEuros: (10 / 60) * 12.31,
        upperBoundEuros: 18,
      },
      euroSaved: 18,
    });
  });

  it("keeps waste unavailable when only cigarette butts are present", () => {
    const impact = computeActionImpactKpis(
      makeContract({ cigaretteButts: 3750 }),
    );

    expect(impact).toMatchObject({
      wasteKg: 0,
      wasteKnown: false,
      wasteKgSource: "none",
      co2AvoidedKg: 0,
      euroSaved: 0,
    });
  });

  it("does not qualify invalid declared waste as a measured value", () => {
    expect(
      [-1, Number.NaN, Number.POSITIVE_INFINITY].map((wasteKg) => {
        const contract = { metadata: { wasteKg } };
        return [estimateActionWasteKg(contract), resolveActionWasteKgSource(contract)];
      }),
    ).toEqual([
      [null, "none"],
      [null, "none"],
      [null, "none"],
    ]);
  });

  it("keeps a missing declared waste value unmeasured", () => {
    const contract = { metadata: { wasteKg: undefined } };
    const nullContract = { metadata: { wasteKg: null } };

    expect(estimateActionWasteKg(contract)).toBeNull();
    expect(resolveActionWasteKgSource(contract)).toBe("none");
    expect(estimateActionWasteKg(nullContract)).toBeNull();
    expect(resolveActionWasteKgSource(nullContract)).toBe("none");
  });

  it("keeps an explicitly declared zero waste value measured", () => {
    const contract = { metadata: { wasteKg: 0 } };

    expect(estimateActionWasteKg(contract)).toBe(0);
    expect(resolveActionWasteKgSource(contract)).toBe("declared");
    expect(computeActionImpactKpis(contract)).toMatchObject({
      wasteKg: 0,
      wasteKnown: true,
      wasteKgSource: "declared",
    });
  });

  it("does not turn qualified cigarette-butt mass into waste", () => {
    const impact = computeActionImpactKpis(
      makeContract({
        cigaretteButts: 1_000,
        wasteBreakdown: { megotsCondition: "mouille" },
      }),
    );

    expect(impact.wasteKg).toBe(0);
    expect(impact.wasteKnown).toBe(false);
    expect(impact.wasteKgSource).toBe("none");
  });

  it("does not use the cigarette-butt breakdown as total waste", () => {
    const impact = computeActionImpactKpis(
      makeContract({
        wasteBreakdown: { megotsKg: 2.4 },
      }),
    );

    expect(impact).toMatchObject({
      wasteKg: 0,
      wasteKnown: false,
      wasteKgSource: "none",
      co2AvoidedKg: 0,
      euroSaved: 0,
    });
  });

  it("does not invent collection impact for a spot without metrics", () => {
    const impact = computeActionImpactKpis(
      makeContract({ type: "spot" }),
    );

    expect(impact).toEqual({
      collectionBalance: null,
      wasteKg: 0,
      wasteKnown: false,
      wasteKgSource: "none",
      butts: 0,
      buttsKnown: false,
      buttsCounted: null,
      buttsEstimated: null,
      buttsCompositionKnown: false,
      buttsMassKg: null,
      buttsMassProvenance: null,
      buttsMassConversionVersions: [],
      buttsRecalculationStatus: null,
      volunteers: 0,
      volunteersKnown: false,
      co2AvoidedKg: 0,
      waterSavedLiters: 0,
      streetCleaningSavings: {
        wasteKg: 0,
        durationMinutes: 0,
        actionHours: 0,
        massEstimateEuros: 0,
        timeEstimateEuros: 0,
        lowerBoundEuros: 0,
        upperBoundEuros: 0,
      },
      euroSaved: 0,
    });
  });

  it("passes the declared collection breakdown into the collection balance", () => {
    const route = {
      ...UNKNOWN_COLLECTION_ROUTING,
      status: "declared" as const,
      treatment: "material" as const,
      destination: "provider" as const,
      destinationName: "Filière test",
    };
    const collectionDeclaration = {
      version: 1 as const,
      mode: "simple" as const,
      simpleKg: { recyclablesKg: 2, glassKg: 3, householdWasteKg: 5 },
      detailedKg: {},
      remainderKg: null,
      specialKg: null,
      wasteRouting: route,
      buttsRouting: route,
    };

    const impact = computeActionImpactKpis(makeContract({
      wasteKg: 10,
      cigaretteButts: 4,
      wasteBreakdown: { collectionDeclaration },
    }));

    expect(impact.collectionBalance).not.toBeNull();
    expect(impact.collectionBalance).toMatchObject({
      inputStatus: "valid",
      waterRisk: { liters: 2_000 },
    });
  });

  it("keeps waste unavailable for 13,875 cigarette butts without a waste measure", () => {
    const impact = computeActionImpactKpis(
      makeContract({ cigaretteButts: 13_875 }),
    );

    expect(impact.wasteKg).toBe(0);
    expect(impact.wasteKnown).toBe(false);
    expect(impact.wasteKgSource).toBe("none");
    expect(impact.co2AvoidedKg).toBe(0);
    expect(impact.euroSaved).toBe(0);
  });

  it("aggregates all canonical KPIs from the same contract corpus", () => {
    const totals = sumActionImpactKpis([
      makeContract({ wasteKg: 2, cigaretteButts: 100, volunteersCount: 2 }),
      makeContract({ cigaretteButts: 2500, volunteersCount: 1 }),
    ]);

    expect(totals).toEqual({
      wasteKg: 2,
      wasteKnown: true,
      wasteKnownActions: 1,
      wasteActionCount: 2,
      wasteCoverageRate: 50,
      buttsKnownActions: 2,
      buttsActionCount: 2,
      buttsCoverageRate: 100,
      buttsCounted: 0,
      buttsEstimated: 0,
      buttsCompositionKnownActions: 0,
      buttsCompositionActionCount: 2,
      buttsCountedShare: null,
      buttsEstimatedShare: null,
      buttsMassKg: null,
      buttsMassProvenance: null,
      buttsMassConversionVersions: [],
      buttsRecalculationStatus: null,
      buttsKnown: true,
      butts: 2600,
      volunteers: 3,
      volunteersKnown: true,
      volunteersKnownActions: 2,
      volunteersActionCount: 2,
      volunteersCoverageRate: 100,
      co2AvoidedKg: expect.closeTo(2.4, 10),
      waterSavedLiters: 1_300_000,
      streetCleaningSavings: {
        wasteKg: 2,
        durationMinutes: 0,
        actionHours: 0,
        massEstimateEuros: 3,
        timeEstimateEuros: 0,
        lowerBoundEuros: 0,
        upperBoundEuros: 3,
      },
      euroSaved: 3,
    });
  });

  it("reports counted and estimated lot composition without changing the butt total", () => {
    const cigaretteButtsMeasurements = {
      cigaretteButtsLotsSummary: {
        totalCount: 400,
        countedCount: 100,
        estimatedCount: 300,
        totalMassKg: 0.2,
        measuredMassKg: 0,
        estimatedMassKg: 0.2,
        totalVolumeLiters: 0.5,
        countedShare: 0.25,
        estimatedShare: 0.75,
      },
    } as ActionCigaretteButtsMeasurements;
    const impact = computeActionImpactKpis(
      makeContract({
        cigaretteButts: 400,
        cigaretteButtsMeasurements,
      }),
    );

    expect(impact).toMatchObject({
      butts: 400,
      buttsCounted: 100,
      buttsEstimated: 300,
      buttsCompositionKnown: true,
    });
    expect(sumActionImpactKpis([makeContract({
      cigaretteButts: 400,
      cigaretteButtsMeasurements,
    })])).toMatchObject({
      buttsCounted: 100,
      buttsEstimated: 300,
      buttsCountedShare: 0.25,
      buttsEstimatedShare: 0.75,
      buttsCompositionKnownActions: 1,
    });
  });

  it("keeps a measured zero mass as measured", () => {
    const lots = aggregateCigaretteButtsLots([{
      id: "measured-zero",
      source: "mass_kg",
      value: 0,
      condition: "propre",
    }]);
    const measurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsLots: lots.lots,
      cigaretteButtsLotResults: lots.results,
      cigaretteButtsLotsSummary: lots.summary,
    });

    expect(computeActionImpactKpis(makeContract({
      cigaretteButts: 0,
      cigaretteButtsMeasurements: measurements,
    }))).toMatchObject({
      buttsMassKg: 0,
      buttsMassProvenance: "measured",
    });
  });

  it("keeps a counted zero mass as an estimated conversion", () => {
    const lots = aggregateCigaretteButtsLots([{
      id: "counted-zero",
      source: "count",
      value: 0,
      condition: "propre",
    }]);
    const measurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsLots: lots.lots,
      cigaretteButtsLotResults: lots.results,
      cigaretteButtsLotsSummary: lots.summary,
    });

    expect(computeActionImpactKpis(makeContract({
      cigaretteButts: 0,
      cigaretteButtsMeasurements: measurements,
    }))).toMatchObject({
      buttsMassKg: 0,
      buttsMassProvenance: "estimated",
    });
  });

  it("uses lot sources for mixed measured and estimated mass provenance", () => {
    const lots = aggregateCigaretteButtsLots([
      {
        id: "measured-zero",
        source: "mass_kg",
        value: 0,
        condition: "propre",
      },
      {
        id: "counted",
        source: "count",
        value: 1_000,
        condition: "propre",
      },
    ]);
    const measurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsLots: lots.lots,
      cigaretteButtsLotResults: lots.results,
      cigaretteButtsLotsSummary: lots.summary,
    });

    expect(computeActionImpactKpis(makeContract({
      cigaretteButts: lots.summary.totalCount,
      cigaretteButtsMeasurements: measurements,
    }))).toMatchObject({
      buttsMassKg: 0.22,
      buttsMassProvenance: "mixed",
    });
  });

  it("does not treat an unavailable participant measure as observed zero", () => {
    const unknown = computeActionImpactKpis(
      makeContract({ volunteersCount: null, durationMinutes: 60 }),
    );
    const zero = computeActionImpactKpis(
      makeContract({ volunteersCount: 0, durationMinutes: 60 }),
    );

    expect(unknown.volunteers).toBe(0);
    expect(unknown.volunteersKnown).toBe(false);
    expect(zero.volunteers).toBe(0);
    expect(zero.volunteersKnown).toBe(true);
    expect(sumActionImpactKpis([
      makeContract({ volunteersCount: null, durationMinutes: 60 }),
      makeContract({ volunteersCount: 0, durationMinutes: 60 }),
      makeContract({ volunteersCount: 7, durationMinutes: 60 }),
    ])).toMatchObject({
      volunteers: 7,
      volunteersKnownActions: 2,
      volunteersActionCount: 3,
      volunteersCoverageRate: (2 / 3) * 100,
    });
  });

  it("keeps invalid participant measures unavailable", () => {
    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const impact = computeActionImpactKpis(
        { metadata: { cigaretteButts: value, volunteersCount: value } },
      );

      expect(impact.butts).toBe(0);
      expect(impact.buttsKnown).toBe(false);
      expect(impact.volunteers).toBe(0);
      expect(impact.volunteersKnown).toBe(false);
    }
  });

  it("distinguishes an unknown butt measure from an explicitly measured zero", () => {
    expect(computeActionImpactKpis(makeContract({ cigaretteButts: null })).buttsKnown).toBe(false);
    expect(computeActionImpactKpis(makeContract({ cigaretteButts: 0 })).buttsKnown).toBe(true);
    expect(sumActionImpactKpis([
      makeContract({ cigaretteButts: null }),
      makeContract({ cigaretteButts: 0 }),
    ])).toMatchObject({
      butts: 0,
      buttsKnown: true,
      buttsKnownActions: 1,
      buttsActionCount: 2,
      buttsCoverageRate: 50,
    });
  });

  it("keeps an empty action corpus at zero coverage with no known waste", () => {
    expect(sumActionImpactKpis([])).toMatchObject({
      wasteKg: 0,
      wasteKnown: false,
      wasteKnownActions: 0,
      wasteActionCount: 0,
      wasteCoverageRate: 0,
      butts: 0,
      buttsKnown: false,
      buttsKnownActions: 0,
      buttsActionCount: 0,
      buttsCoverageRate: 0,
      volunteers: 0,
      volunteersKnown: false,
      volunteersKnownActions: 0,
      volunteersActionCount: 0,
      volunteersCoverageRate: 0,
      streetCleaningSavings: {
        wasteKg: 0,
        durationMinutes: 0,
        actionHours: 0,
        massEstimateEuros: 0,
        timeEstimateEuros: 0,
        lowerBoundEuros: 0,
        upperBoundEuros: 0,
      },
    });
  });

  it("calculates independent mass/time estimates and bounds without volunteer multiplication", () => {
    const totals = sumActionImpactKpis([
      makeContract({ wasteKg: 10, volunteersCount: 20, durationMinutes: 60 }),
      makeContract({ wasteKg: 0, volunteersCount: 50, durationMinutes: 30 }),
    ]);

    expect(totals.streetCleaningSavings).toEqual({
      wasteKg: 10,
      durationMinutes: 90,
      actionHours: 1.5,
      massEstimateEuros: 15,
      timeEstimateEuros: 18.465,
      lowerBoundEuros: 15,
      upperBoundEuros: 18.465,
    });
    expect(totals.wasteKnownActions).toBe(2);
  });

  it("exposes formulas from the same runtime constants as the calculator", () => {
    const methodology = buildActionImpactMethodology();

    expect(methodology.version).toBe(IMPACT_PROXY_CONFIG.version);
    expect(methodology.scope).toBe(
      "Actions approuvees et filtrees par la surface concernee.",
    );
    expect(methodology.buttsPerKg).toBe(BUTTS_PER_KG_REFERENCE);
    expect(methodology.formulas.butts).toBe("butts = max(0, cigaretteButts)");
    expect(methodology.formulas.volunteers).toContain("volunteersCount connus");
    expect(methodology.formulas.wasteKg).toContain("valeur déclarée");
    expect(methodology.formulas.wasteKg).not.toContain("cigaretteButts / 2500");
    expect(methodology.formulas.co2e).toContain(
      String(IMPACT_PROXY_CONFIG.factors.co2KgPerWasteKg),
    );
    expect(methodology.formulas.water).toContain(
      String(IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt),
    );
    expect(methodology.formulas.euro).toContain(
      String(IMPACT_PROXY_CONFIG.factors.euroSavedPerWasteKg),
    );
    expect(methodology.formulas.euro).toContain("somme(durationMinutes) / 60");
    expect(methodology.formulas.surface).toContain(
      String(IMPACT_PROXY_CONFIG.factors.surfaceM2PerWasteKg),
    );
    expect(methodology.formulas.surface).toContain("volunteerUnits * durationMinutes");
  });
});
