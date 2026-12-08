/**
 * Pedagogical references shared by the Impact terrain 2026 domain.
 *
 * Runtime proxy factors remain configurable through impact-proxy-config.ts;
 * these values are the stable conversion references shown by the methodology.
 */
export const CO2_GRAMS_PER_CAR_KILOMETER = 142;
export const CO2_GRAMS_PER_PARIS_NEW_YORK_FLIGHT = 1_000_000;
export const PARIS_MOSCOW_ROAD_DISTANCE_KM = 2_840;
export const WATER_LITERS_PER_CIGARETTE_BUTT = 500;
export const OLYMPIC_POOL_LITERS = 2_500_000;
export const FRENCH_PERSON_ANNUAL_WATER_LITERS = 55_000;

/** French annual per-capita comparison references; these are context, not estimator factors. */
export const KG_PER_TONNE = 1_000;
export const FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_TONNES_CO2E_2025 = 8.3;
export const FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_KG_CO2E_2025 =
  FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_TONNES_CO2E_2025 * KG_PER_TONNE;
export const FRENCH_RESIDENTIAL_ELECTRICITY_TWH_2025 = 152.75;
export const FRENCH_POPULATION_2025 = 68_852_000;
export const KWH_PER_TWH = 1_000_000_000;
export const FRENCH_PERSON_ANNUAL_RESIDENTIAL_ELECTRICITY_KWH_2025 =
  residentialElectricityKwhPerPerson(FRENCH_RESIDENTIAL_ELECTRICITY_TWH_2025, FRENCH_POPULATION_2025);

export type FrenchAnnualReferenceId = "water" | "consumptionCarbon" | "residentialElectricity";
export type LocalizedReferenceText = Readonly<{ fr: string; en: string }>;
export type FrenchAnnualReference = Readonly<{
  id: FrenchAnnualReferenceId;
  name: LocalizedReferenceText;
  value: number;
  unit: LocalizedReferenceText;
  year: number | null;
  populationReferenceDate?: string;
  geography: LocalizedReferenceText;
  method: LocalizedReferenceText;
  provenance: LocalizedReferenceText;
  version: string;
  sourceUrls: readonly string[];
  limitations: LocalizedReferenceText;
}>;

export const FRENCH_ANNUAL_PER_CAPITA_REFERENCES: Readonly<Record<FrenchAnnualReferenceId, FrenchAnnualReference>> = {
  water: {
    id: "water",
    name: { fr: "Eau domestique annuelle — proxy historique CleanMyMap", en: "Annual domestic water — historical CleanMyMap proxy" },
    value: FRENCH_PERSON_ANNUAL_WATER_LITERS,
    unit: { fr: "L/personne/an", en: "L/person/year" },
    year: null,
    geography: { fr: "Repère domestique par personne conservé par CleanMyMap; périmètre géographique statistique d’origine non documenté", en: "Per-person domestic reference retained by CleanMyMap; original statistical geographic scope undocumented" },
    method: { fr: "Valeur historique utilisée comme proxy de consommation domestique annuelle, sans recalibrage", en: "Historical value used as a proxy for annual domestic consumption, without recalibration" },
    provenance: { fr: "Constante historique CleanMyMap FRENCH_PERSON_ANNUAL_WATER_LITERS; source statistique initiale non enregistrée", en: "Historical CleanMyMap constant FRENCH_PERSON_ANNUAL_WATER_LITERS; original statistical source not recorded" },
    version: "cleanmymap-historical-water-reference-v1",
    sourceUrls: [],
    limitations: { fr: "Ne constitue ni une consommation mesurée, ni une estimation actuelle officielle, ni un volume d’eau dépollué ou économisé; année et population de référence inconnues.", en: "Not a measured consumption, current official estimate, or volume of water treated or saved; reference year and population are unknown." },
  },
  consumptionCarbon: {
    id: "consumptionCarbon",
    name: { fr: "Empreinte carbone annuelle de consommation", en: "Annual consumption carbon footprint" },
    value: FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_KG_CO2E_2025,
    unit: { fr: "kg CO₂e/personne/an", en: "kg CO₂e/person/year" },
    year: 2025,
    geography: { fr: "France; empreinte associée à la demande finale intérieure", en: "France; footprint associated with domestic final demand" },
    method: {
      fr: `${FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_TONNES_CO2E_2025.toLocaleString("fr-FR")} t CO₂e/personne converties avec ${KG_PER_TONNE.toLocaleString("fr-FR")} kg/t; estimation macroéconomique SDES/Insee des émissions intérieures et importées attribuées à la demande finale`,
      en: `${FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_TONNES_CO2E_2025.toLocaleString("en-US")} tonnes CO₂e/person converted with ${KG_PER_TONNE.toLocaleString("en-US")} kg/tonne; SDES/Insee macroeconomic estimate of domestic and imported emissions attributed to final demand`,
    },
    provenance: { fr: "SDES/Insee, publication 2026, empreinte carbone de la France de 1990 à 2025", en: "SDES/Insee, 2026 publication, France carbon footprint from 1990 to 2025" },
    version: "sdes-insee-consumption-carbon-footprint-2025/2026",
    sourceUrls: ["https://www.statistiques.developpement-durable.gouv.fr/lempreinte-carbone-de-la-france-de-1990-2025"],
    limitations: {
      fr: `Donnée 2025 provisoire et arrondie à ${FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_TONNES_CO2E_2025.toLocaleString("fr-FR")} t/personne; empreinte de consommation, distincte des émissions territoriales ou des seules émissions des unités résidentes.`,
      en: `Provisional 2025 figure rounded to ${FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_TONNES_CO2E_2025.toLocaleString("en-US")} tonnes/person; a consumption footprint, distinct from territorial emissions and emissions by resident units.`,
    },
  },
  residentialElectricity: {
    id: "residentialElectricity",
    name: { fr: "Consommation électrique résidentielle moyenne par habitant", en: "Average residential electricity consumption per person" },
    value: FRENCH_PERSON_ANNUAL_RESIDENTIAL_ELECTRICITY_KWH_2025,
    unit: { fr: "kWh/personne/an", en: "kWh/person/year" },
    year: 2025,
    populationReferenceDate: "2025-01-01",
    geography: { fr: "France; secteur résidentiel SDES et population France Insee", en: "France; SDES residential sector and Insee France population" },
    method: {
      fr: `${FRENCH_RESIDENTIAL_ELECTRICITY_TWH_2025.toLocaleString("fr-FR")} TWh d’électricité résidentielle réelle en 2025 × ${KWH_PER_TWH.toLocaleString("fr-FR")} kWh/TWh ÷ ${FRENCH_POPULATION_2025.toLocaleString("fr-FR")} habitants au 1er janvier 2025`,
      en: `${FRENCH_RESIDENTIAL_ELECTRICITY_TWH_2025.toLocaleString("en-US")} TWh actual residential electricity in 2025 × ${KWH_PER_TWH.toLocaleString("en-US")} kWh/TWh ÷ ${FRENCH_POPULATION_2025.toLocaleString("en-US")} residents on 1 January 2025`,
    },
    provenance: { fr: "SDES, Chiffres clés de l’énergie – édition 2026, bilan physique 2025; Insee, Population au 1er janvier, données 2025 provisoires", en: "SDES, Key energy figures – 2026 edition, 2025 physical balance; Insee, Population on 1 January, provisional 2025 data" },
    version: "sdes-energy-2026-residential-electricity-2025-insee-population-2025",
    sourceUrls: [
      "https://www.statistiques.developpement-durable.gouv.fr/edition-numerique/chiffres-cles-energie/15-electricite",
      "https://www.statistiques.developpement-durable.gouv.fr/edition-numerique/chiffres-cles-energie/20-bilans-de-lenergie-en-france",
      "https://www.insee.fr/fr/statistiques/5225246",
    ],
    limitations: { fr: "La consommation résidentielle réelle n’est pas corrigée du climat. Le dénominateur est la population au 1er janvier, pas une moyenne annuelle; l’Insee et le SDES publient des données 2025 provisoires. Ce repère de consommation finale n’est ni la consommation électrique nationale tous secteurs, ni l’énergie totale.", en: "Actual residential consumption is not climate-adjusted. The denominator is population on 1 January, not an annual average; Insee and SDES 2025 data are provisional. This final electricity use is neither national all-sector electricity nor total energy." },
  },
};

export function residentialElectricityKwhPerPerson(twh: number, population: number): number {
  if (!Number.isFinite(twh) || twh < 0 || !Number.isFinite(population) || population <= 0) {
    throw new RangeError("Residential electricity and population must be finite non-negative values with a positive population");
  }
  return twh * KWH_PER_TWH / population;
}

/** CleanMyMap methodological reference for waste-mass valuation. */
export const STREET_CLEANING_EUROS_PER_WASTE_KG = 1.5;

/** CleanMyMap methodological reference for action-time valuation. */
export const VOLUNTEER_ACTION_EUROS_PER_HOUR = 12.31;
