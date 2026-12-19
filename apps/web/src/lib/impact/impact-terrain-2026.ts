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
  WATER_LITERS_PER_CIGARETTE_BUTT,
  type FrenchAnnualReferenceId,
} from "./impact-terrain-2026-constants";
import { IMPACT_TERRAIN_2026_SEMANTIC_LAYERS } from "./impact-terrain-2026-semantic-layers";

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

const text = (
  fr: string,
  en: string,
): ImpactTerrain2026LocalizedText => ({ fr, en });

export function buildImpactTerrain2026Methodology(): ImpactTerrain2026Methodology {
  const { factors, sources, version } = IMPACT_PROXY_CONFIG;

  return {
    version,
    scope: text(
      "Actions approuvées et visibles, après application du périmètre public de la surface qui consomme l’agrégat.",
      "Approved and visible actions after applying the public surface scope used by the aggregate.",
    ),
    semanticLayers: IMPACT_TERRAIN_2026_SEMANTIC_LAYERS,
    kpis: [
      {
        key: "wasteKg",
        label: text("Déchets récoltés", "Collected waste"),
        semantics: {
          terrainData: text(
            "Poids déclaré lorsque la mesure est renseignée ; une absence de poids reste inconnue.",
            "Declared weight when the measurement is provided; an absent weight remains unknown.",
          ),
          aggregation: text(
            "On additionne uniquement les poids déclarés connus ; les mégots restent un KPI distinct.",
            "Only known declared weights are summed; cigarette butts remain a separate KPI.",
          ),
          result: text(
            "Résultat terrain agrégé en kilogrammes ; il ne prétend pas mesurer les déchets non déclarés.",
            "Aggregated field result in kilograms; it does not claim to measure undeclared waste.",
          ),
          pedagogicalConversion: text(
            `Repères de lecture : 1 sac de 50 L indicatif = ${WASTE_KG_PER_50L_BAG} kg ; 1 Vélib' mécanique indicatif = ${WASTE_KG_PER_MECHANICAL_BICYCLE} kg.`,
            `Reading aids: 1 indicative 50 L bag = ${WASTE_KG_PER_50L_BAG} kg; 1 indicative mechanical Vélib' = ${WASTE_KG_PER_MECHANICAL_BICYCLE} kg.`,
          ),
        },
        formula: text(
          "wasteKg_action = wasteKg_declare lorsque renseigné, sinon NULL ; total = somme des wasteKg connus ; couverture = actions avec wasteKg connu / actions éligibles",
          "wasteKg_action = declared wasteKg when provided, otherwise NULL; total = sum of known wasteKg values; coverage = actions with known wasteKg / eligible actions",
        ),
        assumptions: [
          text(
            "NULL signifie mesure inconnue ou non réalisée ; 0 signifie mesure explicitement nulle.",
            "NULL means unknown or unperformed measurement; 0 means an explicitly measured zero.",
          ),
          text(
            "Une masse de mégots historique ou estimée ne remplit pas wasteKg.",
            "Historical or estimated cigarette-butt mass does not fill wasteKg.",
          ),
        ],
        references: [
          text(
            "Contrat d’action et calculateur runtime CleanMyMap.",
            "CleanMyMap action contract and runtime calculator.",
          ),
          text(
            "Les mégots sont comptés séparément et ne sont pas convertis en wasteKg.",
            "Cigarette butts are counted separately and are not converted into wasteKg.",
          ),
        ],
        limits: [
          text(
            "Un poids déclaré reste une déclaration terrain ; le proxy mégots ne transforme pas une estimation en pesée.",
            "A declared weight remains field-reported; the cigarette-butt proxy does not turn an estimate into a weighing.",
          ),
        ],
      },
      {
        key: "butts",
        label: text("Mégots retirés", "Cigarette butts removed"),
        semantics: {
          terrainData: text(
            "Nombre de mégots déclaré ou enregistré dans l’action.",
            "Cigarette-butt count declared or recorded in the action.",
          ),
          aggregation: text(
            "Somme des nombres de mégots non négatifs sur les actions éligibles.",
            "Sum of non-negative cigarette-butt counts across eligible actions.",
          ),
          result: text(
            "Résultat terrain agrégé en unités ; ce KPI ne déduit pas un nombre à partir du poids.",
            "Aggregated field result in units; this KPI does not infer a count from weight.",
          ),
          pedagogicalConversion: text(
            `Repères de lecture indicatifs : ${BUTT_LENGTH_METERS * 100} cm par mégot pour la longueur mise bout à bout ; la masse provient du calcul qualifié lorsqu’un état est disponible.`,
            `Indicative reading aids: ${BUTT_LENGTH_METERS * 100} cm per butt for end-to-end length; mass comes from the qualified calculation when a condition is available.`,
          ),
        },
        formula: text(
          `butts_action = max(0, cigaretteButts) ; distance_m = butts_total × ${BUTT_LENGTH_METERS} ; masse_estimée_kg = somme(nombre_état × grammes_par_mégot_état / 1 000) ; version = ${CIGARETTE_BUTTS_MASS_CONVERSION_VERSION}`,
          `butts_action = max(0, cigaretteButts); distance_m = total_butts × ${BUTT_LENGTH_METERS}; estimated_mass_kg = sum(condition_count × grams_per_butt_condition / 1,000); version = ${CIGARETTE_BUTTS_MASS_CONVERSION_VERSION}`,
        ),
        assumptions: [
          text(
            "Le compteur est traité comme une déclaration ou observation d’action, pas comme une mesure instrumentale universelle.",
            "The count is treated as an action report or observation, not as a universal instrument measurement.",
          ),
        ],
        references: [
          text(
            "Champ cigaretteButts du contrat d’action.",
            "cigaretteButts field in the action contract.",
          ),
          text(
            "World Cleanup Day France, mode opératoire 2025 ; Mégothon, guide collectivité : 0,22 g sec, 0,50 g humide ; le proxy théorique provisoire mouillé v3 est 0,90 g. Le proxy volume v3 reste de 600 mégots/L, sans différence démontrée selon l’état (v2 historique : 700/L).",
            "World Cleanup Day France 2025 operating guide; Mégothon local-authority guide: 0.22 g dry, 0.50 g damp; the provisional theoretical wet v3 proxy is 0.90 g. The v3 volume proxy remains 600 butts/L, with no demonstrated state difference (historical v2: 700/L).",
          ),
        ],
        limits: [
          text(
            "La répartition qualifiée ne comprend que les mégots dont l’état est réellement disponible ; les autres restent non qualifiés.",
            "The qualified distribution only includes butts whose condition is actually available; the others remain unqualified.",
          ),
          text(
            "Ces masses sont des ordres de grandeur variables, pas une densité ni une masse physique universelle. Le proxy mouillé de 0,90 g est théorique et provisoire, non une mesure universelle.",
            "These masses are variable orders of magnitude, not a density or universal physical mass. The 0.90 g wet proxy is theoretical and provisional, not a universal measurement.",
          ),
        ],
      },
      {
        key: "volunteers",
        label: text("Bénévoles mobilisés", "Volunteers mobilized"),
        semantics: {
          terrainData: text(
            "Nombre de participants déclaré dans chaque action via volunteersCount.",
            "Number of participants declared for each action through volunteersCount.",
          ),
          aggregation: text(
            "participantsTotal = somme(volunteersCount) sur les actions éligibles ; chaque action de répartition compte une seule fois.",
            "participantsTotal = sum(volunteersCount) across eligible actions; each distribution action is counted once.",
          ),
          result: text(
            "Agrégat de mobilisation. Le type d’organisateur sépare les structures ; une action spontanée est classée d’après son nombre de participants.",
            "Mobilization aggregate. Organizer type separates structures; a spontaneous action is classified from its participant count.",
          ),
          pedagogicalConversion: text(
            "La répartition peut présenter Solo, Duo, Trio, Quatuor, Quintet, Sextet, etc., sans plafond artificiel.",
            "The distribution can present Solo, Duo, Trio, Quatuor, Quintet, Sextet, etc., with no artificial cap.",
          ),
        },
        formula: text(
          "participantsTotal = somme(max(0, volunteersCount)) ; actionDistribution = une catégorie par action selon organizerType",
          "participantsTotal = sum(max(0, volunteersCount)); actionDistribution = one category per action from organizerType",
        ),
        assumptions: [
          text(
            "Une donnée legacy sans type exploitable tombe dans Autres avec un warning administratif, sans inférer depuis le nom de l’organisateur.",
            "Legacy data without an exploitable type falls into Autres with an administrative warning; no organizer-name inference is made.",
          ),
        ],
        references: [
          text(
            "Agrégat public load_public_landing_action_summary et référentiel canonique Organisateur.",
            "Public load_public_landing_action_summary aggregate and canonical Organizer directory.",
          ),
        ],
        limits: [
          text(
            "participantsTotal n’est pas une mesure de personnes uniques sur plusieurs actions.",
            "participantsTotal is not a measure of unique people across multiple actions.",
          ),
        ],
      },
      {
        key: "co2",
        label: text("CO₂ évité", "CO₂ avoided"),
        semantics: {
          terrainData: text(
            "Masse de déchets retenue par les actions éligibles ; le CO₂ n’est pas mesuré directement sur le terrain.",
            "Waste mass retained by eligible actions; CO₂ is not directly measured in the field.",
          ),
          aggregation: text(
            "L’agrégat de masse est transmis au calculateur avant application du facteur CO₂e.",
            "The waste-mass aggregate is passed to the calculator before applying the CO₂e factor.",
          ),
          result: text(
            "Proxy d’impact exprimé en kilogrammes de CO₂e évités, à lire comme un ordre de grandeur reproductible.",
            "Impact proxy expressed as kilograms of avoided CO₂e, to be read as a reproducible order of magnitude.",
          ),
          pedagogicalConversion: text(
            `Conversions pédagogiques : CO₂_g = CO₂e_kg × 1 000 ; km voiture = CO₂_g / ${CO2_GRAMS_PER_CAR_KILOMETER} ; part Paris–New York = CO₂_g / ${CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT} ; part Paris–Moscou en voiture = CO₂_g / (${PARIS_MOSCOW_ROAD_DISTANCE_KM} × ${CO2_GRAMS_PER_CAR_KILOMETER}). Ces équivalences ne constituent pas une mesure d’émissions évitées.`,
            `Pedagogical conversions: CO₂_g = CO₂e_kg × 1,000; car km = CO₂_g / ${CO2_GRAMS_PER_CAR_KILOMETER}; Paris–New York flight share = CO₂_g / ${CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT}; Paris–Moscow car-trip share = CO₂_g / (${PARIS_MOSCOW_ROAD_DISTANCE_KM} × ${CO2_GRAMS_PER_CAR_KILOMETER}). These equivalents are not a measurement of avoided emissions.`,
          ),
        },
        formula: text(
          `CO₂e_kg = totalWasteKg × ${factors.co2KgPerWasteKg} ; CO₂_g = CO₂e_kg × 1 000 ; km_voiture = CO₂_g / ${CO2_GRAMS_PER_CAR_KILOMETER} ; part_vol_Paris_NY = CO₂_g / ${CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT} ; part_Paris_Moscou_voiture = CO₂_g / (${PARIS_MOSCOW_ROAD_DISTANCE_KM} × ${CO2_GRAMS_PER_CAR_KILOMETER})`,
          `CO₂e_kg = totalWasteKg × ${factors.co2KgPerWasteKg}; CO₂_g = CO₂e_kg × 1,000; car_km = CO₂_g / ${CO2_GRAMS_PER_CAR_KILOMETER}; Paris_NY_flight_share = CO₂_g / ${CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT}; Paris_Moscow_car_trip_share = CO₂_g / (${PARIS_MOSCOW_ROAD_DISTANCE_KM} × ${CO2_GRAMS_PER_CAR_KILOMETER})`,
        ),
        assumptions: [
          text(
            "Le facteur représente un proxy moyen de mix de déchets ; il ne décrit pas la composition exacte de chaque collecte.",
            "The factor is an average waste-mix proxy; it does not describe the exact composition of each collection.",
          ),
        ],
        references: [
          text(sources.co2, sources.co2),
          text(
            `Références de conversion : ${CO2_GRAMS_PER_CAR_KILOMETER} g CO₂e/km ; ${CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT.toLocaleString("fr-FR")} g CO₂e pour une part de vol Paris–New York ; ${PARIS_MOSCOW_ROAD_DISTANCE_KM.toLocaleString("fr-FR")} km par route pour Paris–Moscou.`,
            `Conversion references: ${CO2_GRAMS_PER_CAR_KILOMETER} g CO₂e/km; ${CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT.toLocaleString("en-US")} g CO₂e for a Paris–New York flight share; ${PARIS_MOSCOW_ROAD_DISTANCE_KM.toLocaleString("en-US")} road km for Paris–Moscow.`,
          ),
          text(`Version runtime : ${version}.`, `Runtime version: ${version}.`),
        ],
        limits: [
          text(
            "Le résultat n’est ni une mesure instrumentale, ni une certification carbone, ni une preuve d’émissions évitées au sens réglementaire.",
            "The result is neither an instrument measurement, a carbon certification, nor regulatory proof of avoided emissions.",
          ),
        ],
      },
      {
        key: "water",
        label: text("Eau préservée", "Water preserved"),
        semantics: {
          terrainData: text(
            "Nombre de mégots retirés par les actions éligibles ; l’eau n’est pas mesurée directement.",
            "Number of cigarette butts removed by eligible actions; water is not directly measured.",
          ),
          aggregation: text(
            "L’agrégat de mégots est multiplié par le facteur de risque hydrique configuré.",
            "The cigarette-butt aggregate is multiplied by the configured water-risk factor.",
          ),
          result: text(
            "Proxy exprimé en litres potentiellement préservés, et non volume d’eau effectivement traité.",
            "Proxy expressed as potentially preserved liters, not as a volume of water actually treated.",
          ),
          pedagogicalConversion: text(
            `Conversions pédagogiques : piscines = eau_L / ${OLYMPIC_POOL_LITERS.toLocaleString("fr-FR")} ; années de consommation = eau_L / ${FRENCH_PERSON_ANNUAL_WATER_LITERS.toLocaleString("fr-FR")}. Il s’agit d’un proxy de potentiel, pas d’une mesure directe.`,
            `Pedagogical conversions: pools = water_L / ${OLYMPIC_POOL_LITERS.toLocaleString("en-US")}; consumption years = water_L / ${FRENCH_PERSON_ANNUAL_WATER_LITERS.toLocaleString("en-US")}. This is a potential proxy, not a direct measurement.`,
          ),
        },
        formula: text(
          `eau_L = totalButts × ${factors.waterLitersPerCigaretteButt} ; piscines = eau_L / ${OLYMPIC_POOL_LITERS} ; années = eau_L / ${FRENCH_PERSON_ANNUAL_WATER_LITERS}`,
          `water_L = totalButts × ${factors.waterLitersPerCigaretteButt}; pools = water_L / ${OLYMPIC_POOL_LITERS}; years = water_L / ${FRENCH_PERSON_ANNUAL_WATER_LITERS}`,
        ),
        assumptions: [
          text(
            "Le facteur est un proxy de pollution potentielle par mégot et non une mesure locale de lixiviation.",
            "The factor is a potential-cigarette-butt-pollution proxy, not a local leaching measurement.",
          ),
        ],
        references: [
          text(sources.water, sources.water),
          text(
            `Références de conversion : ${WATER_LITERS_PER_CIGARETTE_BUTT} L par mégot ; ${OLYMPIC_POOL_LITERS.toLocaleString("fr-FR")} L pour une piscine olympique ; ${FRENCH_PERSON_ANNUAL_WATER_LITERS.toLocaleString("fr-FR")} L/an/personne.`,
            `Conversion references: ${WATER_LITERS_PER_CIGARETTE_BUTT} L per cigarette butt; ${OLYMPIC_POOL_LITERS.toLocaleString("en-US")} L for an Olympic pool; ${FRENCH_PERSON_ANNUAL_WATER_LITERS.toLocaleString("en-US")} L/person/year.`,
          ),
          text(`Version runtime : ${version}.`, `Runtime version: ${version}.`),
        ],
        limits: [
          text(
            "Le résultat ne permet pas d’affirmer qu’un volume équivalent d’eau a été dépollué ou économisé.",
            "The result does not establish that an equivalent volume of water was cleaned or saved.",
          ),
        ],
      },
      {
        key: "euro",
        label: text("Économie de voirie", "Road-service savings"),
        semantics: {
          terrainData: text(
            "Masse de déchets retenue par les actions ; le coût réel d’une intervention de voirie n’est pas observé dans le contrat d’action.",
            "Waste mass retained by actions; the actual cost of a road-service intervention is not observed in the action contract.",
          ),
          aggregation: text(
            "Le calcul runtime actuel agrège la masse puis applique le facteur euro par kilogramme.",
            "The current runtime calculation aggregates waste mass and applies the euro-per-kilogram factor.",
          ),
          result: text(
            "Deux estimations indépendantes sont produites : une valorisation par masse et une valorisation par temps. La fourchette publique prend leurs bornes sans les moyenner.",
            "Two independent estimates are produced: waste-mass valuation and action-time valuation. The public range uses their bounds without averaging them.",
          ),
          pedagogicalConversion: text(
            `Valorisation par le temps : une heure d’action bénévole est comparée à une heure de travail humain consacrée à une tâche équivalente, soit ${VOLUNTEER_ACTION_EUROS_PER_HOUR.toLocaleString("fr-FR", { minimumFractionDigits: 2 })} €/h. Valorisation par la masse : la masse retirée sert de proxy du service de collecte, logistique, transport, traitement et orientation, soit ${STREET_CLEANING_EUROS_PER_WASTE_KG.toLocaleString("fr-FR", { minimumFractionDigits: 1 })} €/kg ou ${String(STREET_CLEANING_EUROS_PER_WASTE_KG * 1_000).replace(".", ",")} €/tonne.`,
            `Time valuation: one hour of volunteer action is compared with one hour of human work devoted to an equivalent task, at ${VOLUNTEER_ACTION_EUROS_PER_HOUR.toFixed(2)} €/h. Mass valuation: removed waste is a proxy for collection, logistics, transport, treatment and routing service, at ${STREET_CLEANING_EUROS_PER_WASTE_KG.toFixed(1)} €/kg or ${(STREET_CLEANING_EUROS_PER_WASTE_KG * 1_000).toFixed(0)} €/tonne.`,
          ),
        },
        formula: text(
          `economie_dechets = totalWasteKg × ${STREET_CLEANING_EUROS_PER_WASTE_KG} ; heures_action = somme(durationMinutes) / 60 ; economie_temps = heures_action × ${VOLUNTEER_ACTION_EUROS_PER_HOUR} ; economie_min = min(economie_dechets, economie_temps) ; economie_max = max(economie_dechets, economie_temps)`,
          `waste_estimate = totalWasteKg × ${STREET_CLEANING_EUROS_PER_WASTE_KG}; action_hours = sum(durationMinutes) / 60; time_estimate = action_hours × ${VOLUNTEER_ACTION_EUROS_PER_HOUR}; lower_bound = min(waste_estimate, time_estimate); upper_bound = max(waste_estimate, time_estimate)`,
        ),
        assumptions: [
          text(
            "La durée est cumulée par action et n’est jamais multipliée par volunteersCount : il s’agit d’heures d’action, pas de personnes-heures.",
            "Duration is summed per action and is never multiplied by volunteersCount: these are action hours, not person-hours.",
          ),
          text(
            "12,31 €/h est une référence méthodologique CleanMyMap ; aucune qualification de SMIC légal brut 2026 n’est revendiquée sans source primaire déposée.",
            "12.31 €/h is a CleanMyMap methodological reference; no claim is made that it is the 2026 legal gross minimum wage without a primary source committed to the repository.",
          ),
        ],
        references: [
          text(
            `Références méthodologiques CleanMyMap : ${STREET_CLEANING_EUROS_PER_WASTE_KG.toLocaleString("fr-FR", { minimumFractionDigits: 1 })} €/kg (${String(STREET_CLEANING_EUROS_PER_WASTE_KG * 1_000).replace(".", ",")} €/tonne) et ${VOLUNTEER_ACTION_EUROS_PER_HOUR.toLocaleString("fr-FR", { minimumFractionDigits: 2 })} €/h.`,
            `CleanMyMap methodological references: ${STREET_CLEANING_EUROS_PER_WASTE_KG.toFixed(1)} €/kg (${(STREET_CLEANING_EUROS_PER_WASTE_KG * 1_000).toFixed(0)} €/tonne) and ${VOLUNTEER_ACTION_EUROS_PER_HOUR.toFixed(2)} €/h.`,
          ),
          text(
            "Ordre de grandeur pédagogique : 900 €/tonne ; certains déchets diffus ou nécessitant un traitement spécifique peuvent être décrits autour de 1 000–1 500 €/tonne. Ces repères ne sont attribués ni à l’ADEME ni à une autre organisation dans ce contrat.",
            "Pedagogical order of magnitude: 900 €/tonne; some diffuse waste or waste requiring specific treatment may be described around 1,000–1,500 €/tonne. These references are not attributed to ADEME or another organization in this contract.",
          ),
          text(
            "L’agrégat public fournit totalDurationMinutes ; les deux méthodes restent séparées et aucune moyenne n’est calculée.",
            "The public aggregate provides totalDurationMinutes; the two methods remain separate and are not averaged.",
          ),
        ],
        limits: [
          text(
            "La fourchette est une estimation méthodologique et non une dépense comptable réellement économisée euro pour euro, une facture évitée ou une valorisation contractuelle.",
            "The range is a methodological estimate, not an accounting expense actually saved euro for euro, an avoided invoice, or a contractual valuation.",
          ),
        ],
      },
    ],
  };
}
