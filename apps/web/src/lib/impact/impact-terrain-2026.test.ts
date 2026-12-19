import { describe, expect, it } from "vitest";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import {
  BUTTS_PER_KG_REFERENCE,
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1,
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2,
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3,
  CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT,
  buildImpactTerrain2026Methodology,
  computeButtsCount,
  estimateButtsWeightKg,
  computeImpactTerrain2026Co2Conversions,
  computeImpactTerrain2026WaterConversions,
  compareFrenchAnnualEnvironmentalAmounts,
  CO2_GRAMS_PER_CAR_KILOMETER,
  CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT,
  FRENCH_ANNUAL_PER_CAPITA_REFERENCES,
  FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_KG_CO2E_2025,
  FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_TONNES_CO2E_2025,
  FRENCH_PERSON_ANNUAL_RESIDENTIAL_ELECTRICITY_KWH_2025,
  FRENCH_PERSON_ANNUAL_WATER_LITERS,
  FRENCH_POPULATION_2025,
  FRENCH_RESIDENTIAL_ELECTRICITY_TWH_2025,
  KWH_PER_TWH,
  KG_PER_TONNE,
  OLYMPIC_POOL_LITERS,
  PARIS_MOSCOW_ROAD_DISTANCE_KM,
  computeImpactTerrain2026StreetCleaningSavings,
  residentialElectricityKwhPerPerson,
  STREET_CLEANING_EUROS_PER_WASTE_KG,
  VOLUNTEER_ACTION_EUROS_PER_HOUR,
  WATER_LITERS_PER_CIGARETTE_BUTT,
} from "./impact-terrain-2026";

describe("Impact terrain 2026 methodology domain", () => {
  it("defines the six homepage KPIs through one shared semantic contract", () => {
    const methodology = buildImpactTerrain2026Methodology();

    expect(methodology.kpis).toHaveLength(6);
    expect(methodology.kpis.map((kpi) => kpi.key)).toEqual([
      "wasteKg",
      "butts",
      "volunteers",
      "co2",
      "water",
      "euro",
    ]);
    expect(new Set(methodology.kpis.map((kpi) => kpi.key)).size).toBe(6);
    expect(methodology.semanticLayers).toHaveLength(5);

    for (const kpi of methodology.kpis) {
      expect(kpi.semantics.terrainData.fr).toBeTruthy();
      expect(kpi.semantics.aggregation.fr).toBeTruthy();
      expect(kpi.semantics.result.fr).toBeTruthy();
      expect(kpi.semantics.pedagogicalConversion.fr).toBeTruthy();
      expect(kpi.formula.fr).toBeTruthy();
      expect(kpi.assumptions.length).toBeGreaterThan(0);
      expect(kpi.references.length).toBeGreaterThan(0);
      expect(kpi.limits.length).toBeGreaterThan(0);
    }
  });

  it("uses the configured runtime factors instead of duplicating proxy constants", () => {
    const methodology = buildImpactTerrain2026Methodology();
    const byKey = Object.fromEntries(
      methodology.kpis.map((kpi) => [kpi.key, kpi]),
    );

    expect(BUTTS_PER_KG_REFERENCE).toBeCloseTo(1_000 / 0.22, 10);
    expect(CIGARETTE_BUTTS_MASS_CONVERSION_VERSION).toBe(CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3);
    expect(CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT[CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1]).toEqual({
      propre: 0.4,
      humide: 1_000 / 1_750,
      mouille: 1,
    });
    expect(CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT[CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2]).toEqual({
      propre: 0.22,
      humide: 0.5,
      mouille: 0.5,
    });
    expect(CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT[CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3]).toEqual({
      propre: 0.22,
      humide: 0.5,
      mouille: 0.9,
    });
    expect(computeButtsCount(0.9, "mouille", CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3)).toBe(1_000);
    expect(estimateButtsWeightKg(1_000, "mouille", CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3)).toBe(0.9);
    expect(computeButtsCount(0.9, "mouille", CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2)).toBe(1_800);
    expect(estimateButtsWeightKg(1_000, "mouille", CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2)).toBe(0.5);
    expect(byKey.co2?.formula.fr).toContain(
      String(IMPACT_PROXY_CONFIG.factors.co2KgPerWasteKg),
    );
    expect(byKey.water?.formula.fr).toContain(
      String(IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt),
    );
    expect(byKey.euro?.formula.fr).toContain(
      String(IMPACT_PROXY_CONFIG.factors.euroSavedPerWasteKg),
    );
    expect(byKey.wasteKg?.formula.fr).not.toContain(
      String(BUTTS_PER_KG_REFERENCE),
    );
  });

  it("keeps the pedagogical conversion constants in one domain source", () => {
    expect(CO2_GRAMS_PER_CAR_KILOMETER).toBe(142);
    expect(CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT).toBe(1_000_000);
    expect(PARIS_MOSCOW_ROAD_DISTANCE_KM).toBe(2_840);
    expect(WATER_LITERS_PER_CIGARETTE_BUTT).toBe(500);
    expect(OLYMPIC_POOL_LITERS).toBe(2_500_000);
    expect(FRENCH_PERSON_ANNUAL_WATER_LITERS).toBe(55_000);

    expect(computeImpactTerrain2026Co2Conversions(10).co2eGrams).toBe(12_000);
    expect(computeImpactTerrain2026WaterConversions(1_000).waterLiters).toBe(
      500_000,
    );

    const methodology = buildImpactTerrain2026Methodology();
    const byKey = Object.fromEntries(
      methodology.kpis.map((kpi) => [kpi.key, kpi]),
    );
    expect(byKey.co2?.formula.fr).toContain("CO₂_g = CO₂e_kg × 1 000");
    expect(byKey.water?.formula.fr).toContain("piscines = eau_L / 2500000");
    expect(byKey.euro?.formula.fr).toContain("heures_action = somme(durationMinutes) / 60");
    expect(byKey.euro?.formula.fr).toContain("economie_min = min");
    expect(byKey.euro?.references.map((reference) => reference.fr).join(" ")).toContain(
      "12,31 €/h",
    );
  });

  it("keeps French annual water, consumption-carbon, and residential-electricity references qualified", () => {
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.water.value).toBe(FRENCH_PERSON_ANNUAL_WATER_LITERS);
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.water.year).toBeNull();
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.water.version).toBe("cleanmymap-historical-water-reference-v1");
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.water.provenance.fr).toContain("source statistique initiale");

    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.consumptionCarbon.value).toBe(FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_KG_CO2E_2025);
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.consumptionCarbon.value).toBe(8_300);
    expect(FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_TONNES_CO2E_2025 * KG_PER_TONNE).toBe(8_300);
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.consumptionCarbon.unit.fr).toBe("kg CO₂e/personne/an");
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.consumptionCarbon.limitations.fr).toContain("distincte des émissions territoriales");

    expect(KWH_PER_TWH).toBe(1_000_000_000);
    expect(residentialElectricityKwhPerPerson(FRENCH_RESIDENTIAL_ELECTRICITY_TWH_2025, FRENCH_POPULATION_2025))
      .toBeCloseTo(FRENCH_PERSON_ANNUAL_RESIDENTIAL_ELECTRICITY_KWH_2025, 12);
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.residentialElectricity.year).toBe(2025);
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.residentialElectricity.populationReferenceDate).toBe("2025-01-01");
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.residentialElectricity.provenance.en).toContain("Insee");
    expect(FRENCH_ANNUAL_PER_CAPITA_REFERENCES.residentialElectricity.limitations.fr).toContain("ni la consommation électrique nationale tous secteurs");
    expect(() => residentialElectricityKwhPerPerson(1, 0)).toThrow(RangeError);

    const comparisons = compareFrenchAnnualEnvironmentalAmounts({
      waterLiters: FRENCH_PERSON_ANNUAL_WATER_LITERS,
      consumptionCarbonKgCo2e: FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_KG_CO2E_2025 / 2,
      residentialElectricityKwh: FRENCH_PERSON_ANNUAL_RESIDENTIAL_ELECTRICITY_KWH_2025 * 2,
    });
    expect(comparisons.water.fraction).toBe(1);
    expect(comparisons.consumptionCarbon.fraction).toBe(0.5);
    expect(comparisons.residentialElectricity.fraction).toBe(2);
    expect(compareFrenchAnnualEnvironmentalAmounts({ waterLiters: null }).water.fraction).toBeNull();
  });

  it("calculates the two independent street-cleaning valuations and their range", () => {
    const result = computeImpactTerrain2026StreetCleaningSavings({
      wasteKg: 10,
      durationMinutes: 90,
    });

    expect(STREET_CLEANING_EUROS_PER_WASTE_KG).toBe(1.5);
    expect(VOLUNTEER_ACTION_EUROS_PER_HOUR).toBe(12.31);
    expect(result).toEqual({
      wasteKg: 10,
      durationMinutes: 90,
      actionHours: 1.5,
      massEstimateEuros: 15,
      timeEstimateEuros: 18.465,
      lowerBoundEuros: 15,
      upperBoundEuros: 18.465,
    });
    expect(
      computeImpactTerrain2026StreetCleaningSavings({
        wasteKg: 0,
        durationMinutes: 0,
      }).upperBoundEuros,
    ).toBe(0);
  });

  it("keeps invalid counts safe while exposing unavailable mass conversions", () => {
    expect(computeButtsCount(Number.NaN, "propre")).toBe(0);
    expect(computeButtsCount(Number.POSITIVE_INFINITY, "propre")).toBe(0);
    expect(computeButtsCount(1, "unknown" as never)).toBe(0);
    expect(computeButtsCount(1, "humide")).toBe(2_000);
    expect(estimateButtsWeightKg(2_000, "humide")).toBeCloseTo(1, 10);
    expect(estimateButtsWeightKg(1_000, "unknown" as never)).toBeCloseTo(0.22, 10);
    expect(
      estimateButtsWeightKg(1_000, "propre", "historical-unknown"),
    ).toBeNull();
    expect(
      estimateButtsWeightKg(0, "propre", "historical-unknown"),
    ).toBe(0);
    expect(computeButtsCount(1, "humide", CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1)).toBe(1_750);
    expect(estimateButtsWeightKg(1_750, "humide", CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1)).toBeCloseTo(1, 10);
  });

  it("keeps proxy conversion outputs finite and non-negative for ordinary extreme inputs", () => {
    const co2 = computeImpactTerrain2026Co2Conversions(1_000_000);
    const water = computeImpactTerrain2026WaterConversions(1_000_000);

    expect(co2.co2eKg).toBe(1_200_000);
    expect(co2.co2eGrams).toBe(1_200_000_000);
    expect(Object.values(co2).every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
    expect(Object.values(water).every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
    expect(computeImpactTerrain2026Co2Conversions(-10).co2eKg).toBe(0);
    expect(computeImpactTerrain2026WaterConversions(Number.NaN).waterLiters).toBe(0);
  });
});
