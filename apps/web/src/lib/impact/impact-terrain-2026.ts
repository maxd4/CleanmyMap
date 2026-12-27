import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import type { ActionMegotsCondition } from "@/lib/actions/types";
import {
  CO2_GRAMS_PER_CAR_KILOMETER,
  CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT,
  FRENCH_ANNUAL_PER_CAPITA_REFERENCES,
  FRENCH_PERSON_ANNUAL_WATER_LITERS,
  OLYMPIC_POOL_LITERS,
  PARIS_MOSCOW_ROAD_DISTANCE_KM,
  STREET_CLEANING_EUROS_PER_WASTE_KG,
  VOLUNTEER_ACTION_EUROS_PER_HOUR,
  type FrenchAnnualReferenceId,
} from "./impact-terrain-2026-constants";
import { createImpactTerrain2026Methodology } from "./impact-terrain-2026-methodology";

export {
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
  STREET_CLEANING_EUROS_PER_WASTE_KG,
  VOLUNTEER_ACTION_EUROS_PER_HOUR,
  WATER_LITERS_PER_CIGARETTE_BUTT,
  residentialElectricityKwhPerPerson,
} from "./impact-terrain-2026-constants";

export type FrenchAnnualEnvironmentalAmounts = {
  waterLiters?: number | null;
  consumptionCarbonKgCo2e?: number | null;
  residentialElectricityKwh?: number | null;
};

export function compareFrenchAnnualEnvironmentalAmounts(amounts: FrenchAnnualEnvironmentalAmounts) {
  const compare = (id: FrenchAnnualReferenceId, amount: number | null | undefined) => ({
    reference: FRENCH_ANNUAL_PER_CAPITA_REFERENCES[id],
    fraction: amount == null || !Number.isFinite(amount)
      ? null
      : amount / FRENCH_ANNUAL_PER_CAPITA_REFERENCES[id].value,
    months: amount == null || !Number.isFinite(amount)
      ? null
      : (amount / FRENCH_ANNUAL_PER_CAPITA_REFERENCES[id].value) * 12,
  });
  return {
    water: compare("water", amounts.waterLiters),
    consumptionCarbon: compare("consumptionCarbon", amounts.consumptionCarbonKgCo2e),
    residentialElectricity: compare("residentialElectricity", amounts.residentialElectricityKwh),
  };
}

/**
 * Version kept for historical rows written before the WCD/Mégothon recalibration.
 * Its factors are deliberately never used as the default for new measurements.
 */
export const CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1 =
  "impact-terrain-2026-butts-mass-v1" as const;
export const CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2 =
  "impact-terrain-2026-butts-mass-v2" as const;
export const CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3 =
  "impact-terrain-2026-butts-mass-v3" as const;
export const CIGARETTE_BUTTS_MASS_CONVERSION_VERSION =
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3;
export type CigaretteButtsMassConversionVersion =
  | typeof CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1
  | typeof CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2
  | typeof CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3;

/**
 * Current clean-butt reference expressed as butts per kilogram. The runtime
 * uses the condition-specific grams-per-butt values below for all conversions.
 */
export const BUTTS_PER_KG_REFERENCE = 1_000 / 0.22;
export const WASTE_KG_PER_50L_BAG = 5;
export const WASTE_KG_PER_MECHANICAL_BICYCLE = 20;
export const BUTT_LENGTH_METERS = 0.025;

export const MEGOTS_CONDITIONS = ["propre", "humide", "mouille"] as const;

type CigaretteButtsMassFactors = Record<ActionMegotsCondition, number>;

/**
 * Grams per butt. The v3 `mouille` value (0.90 g) is a provisional theoretical
 * proxy, not a universal measurement; no independent wet-state mass or
 * state-specific volume difference has been demonstrated. Historical factors
 * remain available under their original version identities.
 */
export const CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT: Record<
  CigaretteButtsMassConversionVersion,
  CigaretteButtsMassFactors
> = {
  [CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1]: {
    propre: 1_000 / 2_500,
    humide: 1_000 / 1_750,
    mouille: 1, // V1 ratio: 1,000 / 1,000.
  },
  [CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2]: {
    propre: 0.22,
    humide: 0.5,
    mouille: 0.5,
  },
  [CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3]: {
    propre: 0.22,
    humide: 0.5,
    mouille: 0.9,
  },
};

function resolveMassFactors(
  version: string | null | undefined,
): CigaretteButtsMassFactors | null {
  if (!version) {
    return CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT[
      CIGARETTE_BUTTS_MASS_CONVERSION_VERSION
    ];
  }
  return version === CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1 ||
    version === CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2 ||
    version === CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3
    ? CIGARETTE_BUTTS_MASS_FACTORS_G_PER_BUTT[version]
    : null;
}

export function isCigaretteButtsMassConversionVersion(
  version: unknown,
): version is CigaretteButtsMassConversionVersion {
  return version === CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V1 ||
    version === CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V2 ||
    version === CIGARETTE_BUTTS_MASS_CONVERSION_VERSION_V3;
}

export const MEGOTS_CONDITION_LABELS: Record<
  ActionMegotsCondition,
  ImpactTerrain2026LocalizedText
> = {
  propre: { fr: "Propre", en: "Clean" },
  humide: { fr: "Humide", en: "Damp" },
  mouille: { fr: "Mouillé", en: "Wet" },
};

export function computeButtsCount(
  weightKg: number,
  condition: ActionMegotsCondition,
  version: string = CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
): number {
  if (!Number.isFinite(weightKg) || !MEGOTS_CONDITIONS.includes(condition)) {
    return 0;
  }

  const factors = resolveMassFactors(version);
  if (!factors) return 0;

  return Math.round(
    (Math.max(0, weightKg) * 1_000) / factors[condition],
  );
}

export function estimateButtsWeightKg(
  count: number,
  condition?: ActionMegotsCondition | null,
  version?: CigaretteButtsMassConversionVersion,
): number;
export function estimateButtsWeightKg(
  count: number,
  condition: ActionMegotsCondition | null | undefined,
  version: string,
): number | null;
export function estimateButtsWeightKg(
  count: number,
  condition?: ActionMegotsCondition | null,
  version: string = CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
): number | null {
  if (!Number.isFinite(count) || count <= 0) {
    return 0;
  }

  const factors = resolveMassFactors(version);
  if (!factors) return null;
  const gramsPerButt = condition && MEGOTS_CONDITIONS.includes(condition)
    ? factors[condition]
    : factors.propre;
  return (count * gramsPerButt) / 1_000;
}

export type ImpactTerrain2026Co2Conversions = {
  co2eKg: number;
  co2eGrams: number;
  carKilometers: number;
  parisMoscowCarTrips: number;
  parisNewYorkFlightShares: number;
};

export function computeImpactTerrain2026Co2Conversions(
  wasteKg: number,
): ImpactTerrain2026Co2Conversions {
  const normalizedWasteKg = Number.isFinite(wasteKg)
    ? Math.max(0, wasteKg)
    : 0;
  const co2eKg =
    normalizedWasteKg * IMPACT_PROXY_CONFIG.factors.co2KgPerWasteKg;
  const co2eGrams = co2eKg * 1_000;

  return {
    co2eKg,
    co2eGrams,
    carKilometers: co2eGrams / CO2_GRAMS_PER_CAR_KILOMETER,
    parisMoscowCarTrips:
      co2eGrams /
      (PARIS_MOSCOW_ROAD_DISTANCE_KM * CO2_GRAMS_PER_CAR_KILOMETER),
    parisNewYorkFlightShares:
      co2eGrams / CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT,
  };
}

export type ImpactTerrain2026WaterConversions = {
  waterLiters: number;
  olympicPools: number;
  frenchPersonYears: number;
};

export function computeImpactTerrain2026WaterConversions(
  cigaretteButts: number,
): ImpactTerrain2026WaterConversions {
  const normalizedButts = Number.isFinite(cigaretteButts)
    ? Math.max(0, cigaretteButts)
    : 0;
  const waterLiters =
    normalizedButts *
    IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt;

  return {
    waterLiters,
    olympicPools: waterLiters / OLYMPIC_POOL_LITERS,
    frenchPersonYears: waterLiters / FRENCH_PERSON_ANNUAL_WATER_LITERS,
  };
}

export type ImpactTerrain2026StreetCleaningSavings = {
  wasteKg: number;
  durationMinutes: number;
  actionHours: number;
  massEstimateEuros: number;
  timeEstimateEuros: number;
  lowerBoundEuros: number;
  upperBoundEuros: number;
};

export function computeImpactTerrain2026StreetCleaningSavings(params: {
  wasteKg: number;
  durationMinutes: number;
}): ImpactTerrain2026StreetCleaningSavings {
  const wasteKg = Number.isFinite(params.wasteKg)
    ? Math.max(0, params.wasteKg)
    : 0;
  const durationMinutes = Number.isFinite(params.durationMinutes)
    ? Math.max(0, params.durationMinutes)
    : 0;
  const actionHours = durationMinutes / 60;
  const massEstimateEuros =
    wasteKg * STREET_CLEANING_EUROS_PER_WASTE_KG;
  const timeEstimateEuros = actionHours * VOLUNTEER_ACTION_EUROS_PER_HOUR;

  return {
    wasteKg,
    durationMinutes,
    actionHours,
    massEstimateEuros,
    timeEstimateEuros,
    lowerBoundEuros: Math.min(massEstimateEuros, timeEstimateEuros),
    upperBoundEuros: Math.max(massEstimateEuros, timeEstimateEuros),
  };
}

type ImpactTerrain2026KpiKey =
  | "wasteKg"
  | "butts"
  | "volunteers"
  | "co2"
  | "water"
  | "euro";

export type ImpactTerrain2026LocalizedText = {
  fr: string;
  en: string;
};

export type ImpactTerrain2026KpiMethod = {
  key: ImpactTerrain2026KpiKey;
  label: ImpactTerrain2026LocalizedText;
  semantics: {
    terrainData: ImpactTerrain2026LocalizedText;
    aggregation: ImpactTerrain2026LocalizedText;
    result: ImpactTerrain2026LocalizedText;
    pedagogicalConversion: ImpactTerrain2026LocalizedText;
  };
  formula: ImpactTerrain2026LocalizedText;
  assumptions: readonly ImpactTerrain2026LocalizedText[];
  references: readonly ImpactTerrain2026LocalizedText[];
  limits: readonly ImpactTerrain2026LocalizedText[];
};

export type ImpactTerrain2026Methodology = {
  version: string;
  scope: ImpactTerrain2026LocalizedText;
  semanticLayers: readonly ImpactTerrain2026LocalizedText[];
  kpis: readonly ImpactTerrain2026KpiMethod[];
};

export function buildImpactTerrain2026Methodology(): ImpactTerrain2026Methodology {
  return createImpactTerrain2026Methodology(IMPACT_PROXY_CONFIG, {
    wasteKgPer50LBag: WASTE_KG_PER_50L_BAG,
    wasteKgPerMechanicalBicycle: WASTE_KG_PER_MECHANICAL_BICYCLE,
    buttLengthMeters: BUTT_LENGTH_METERS,
    cigaretteButtsMassConversionVersion: CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
  });
}
