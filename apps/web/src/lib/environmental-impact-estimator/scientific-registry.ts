/**
 * Registre canonique des facteurs environnementaux et contrats scientifiques.
 *
 * Partagé entre l'estimateur environnemental existant (CleanMyMap site & projet)
 * et « Mon empreinte IA » (utilisation personnelle déclarée & scénarios).
 *
 * INVARIANTS MAJEURS :
 * 1. Périmètres comptables étanches : Ne jamais fusionner fonctionnement CleanMyMap,
 *    développement projet, utilisation personnelle déclarée et scénarios.
 * 2. Unidirectionnalité physique : kWh × facteur -> CO2e / eau. Jamais de division inverse.
 * 3. Ne jamais convertir le proxy générique aiCalls en facteur par token.
 * 4. Ne jamais appliquer automatiquement les coefficients américains à une infrastructure inconnue.
 * 5. Seules les catégories disposant de méthodes sourcées produisent des estimations physiques.
 * 6. Diagnostic déterministe de qualité des données : aucun score de confiance numérique arbitraire.
 * 7. Absence totale de double comptage (IT vs PUE, eau directe/indirecte, carbone/ACV).
 */
import {
  resolveRegionalElectricityFactor,
  resolveRegionalIndirectWaterFactor,
} from "./ecologits-geographic-factors";

type ScientificProofStatus =
  | "OBSERVED"
  | "DERIVED"
  | "DECLARED"
  | "ASSUMPTION"
  | "PROXY"
  | "NA";

/** Qualitative confidence only; this is not a probability or a numerical correction. */
export type ScientificConfidenceLevel = "HIGH" | "MEDIUM" | "LOW";

type AiModelAttentionArchitecture = "MHA" | "GQA" | "MQA" | "MLA" | "SLIDING_WINDOW" | "LOCAL_GLOBAL_HYBRID" | "SPARSE" | "COMPRESSED" | "LINEAR" | "UNKNOWN";
/** Versioned public configuration evidence; only supported global forms enter hybrid cache equations. */
export type AiModelDocumentedConfiguration = Readonly<{
  attention: AiModelAttentionArchitecture;
  layers: number | null;
  modelDimension: number | null;
  /** Derived query projection width; not necessarily equal to transformer hidden width. */
  queryProjectionDimension?: number | null;
  queryHeads: number | null;
  kvHeads: number | null;
  headDimension: number | null;
  kvCacheDimension: number | null;
  contextLengthTokens: number | null; maxInputTokens?: number | null; maxOutputTokens?: number | null;
  weightPrecisionBits: number | null;
  kvPrecisionBits: number | null;
  expertCount: number | null;
  activeExperts: number | null;
  layerPattern?: readonly string[];
  sourceVersion: string;
  reviewedOn: string;
  confidence: ScientificConfidenceLevel;
  limitations: readonly string[];
}>;

export { findAiAcceleratorProfile } from "./scientific-accelerator-profiles";
export type { AiModelArchitectureScenario } from "./model-selection-types";

export type AccountingScopeType =
  | "CLEANMYMAP_PRODUCTION"
  | "CLEANMYMAP_DEVELOPMENT"
  | "PERSONAL_AI_USAGE"
  | "HYPOTHETICAL_SCENARIO"
  | "NOT_CALCULABLE";

/** Physical country, ISO 3166-1 alpha-2, or an explicit historical scenario label. */
export type ScientificFactorRegion = string;

export type ScientificFactorScope =
  | "operational_scope_2"
  | "electricity_usage_gwp"
  | "indirect_water"
  | "ai_query_reference_water"
  | "ai_query_reference_energy"
  | "ai_inference_energy"
  | "embodied_carbon_overhead"
  | "pedagogical_equivalence"
  | "multimodal_image"
  | "multimodal_audio"
  | "multimodal_video"
  | "collection_recycling"
  | "waste_treatment";

type ScientificPhysicalUnit =
  | "kgCO2e/kWh"
  | "L/kWh"
  | "L/query"
  | "kWh/query"
  | "kWh/million_tokens"
  | "kWh/image"
  | "kWh/minute"
  | "kWh/second"
  | "kgCO2e/100km"
  | "kgCO2e/kg_MPR"
  | "kgCO2e/kg"
  | "kgCO2e/butt"
  | "kWh_fossil/kg_MPR"
  | "kWh_total/kg_MPR"
  | "fraction";

export type MultimodalCategory = "text" | "image" | "audio" | "video";

export type EnvironmentalDataQualityDiagnostic =
  | "MEASURED"
  | "DECLARED"
  | "DOCUMENTED_MODEL"
  | "PROXY_SCENARIO"
  | "NOT_CALCULABLE";

export type ScientificFactorRecord = {
  readonly id: string;
  readonly version: string;
  readonly label: string;
  readonly source: string;
  readonly sourceUrls: readonly string[];
  readonly date: string;
  readonly region: ScientificFactorRegion;
  readonly scope: ScientificFactorScope;
  readonly unit: ScientificPhysicalUnit;
  readonly value: number | null;
  readonly hypotheses: readonly string[];
  readonly proofStatus: ScientificProofStatus;
  readonly isProxy: boolean;
};

export const ANTI_DOUBLE_COUNTING_RULES = [
  {
    id: "NO_IT_FACILITY_DOUBLE_COUNT",
    title: "Énergie IT vs Énergie totale Data Center (PUE)",
    rule: "L'énergie totale d'un centre de données inclut déjà l'énergie IT multipliée par le PUE (E_total = E_IT × PUE). Ne jamais additionner E_total et E_IT pour une même charge.",
  },
  {
    id: "NO_WATER_DOUBLE_COUNT",
    title: "Eau directe vs Eau indirecte",
    rule: "L'eau indirecte liée à la production d'électricité (kWh × f_W) ne s'ajoute à l'eau directe sur site que si cette dernière n'intègre pas déjà le cycle amont de la centrale électrique.",
  },
  {
    id: "NO_ACV_EMBODIED_DOUBLE_COUNT",
    title: "Carbone opérationnel vs Carbone incorporé",
    rule: "La majoration de sensibilité ACV partielle (+30%) s'applique au carbone opérationnel sans imputer à nouveau la fabrication des mêmes serveurs ou GPU dans un autre poste matériel.",
  },
  {
    id: "NO_CROSS_SCOPE_DOUBLE_COUNT",
    title: "Séparation hermétique des périmètres comptables",
    rule: "Les opérations du site CleanMyMap (CLEANMYMAP_PRODUCTION), son développement assisté par IA (CLEANMYMAP_DEVELOPMENT) et les usages personnels des utilisateurs (PERSONAL_AI_USAGE) sont des périmètres strictement indépendants. Aucun chevauchement ni double comptage n'est permis entre eux.",
  },
  {
    id: "NO_TOKEN_TIME_DOUBLE_COUNT",
    title: "Tokens vs Temps actif",
    rule: "Pour une même session ou activité IA, ne jamais sommer une estimation calculée sur les tokens et une estimation calculée sur la durée de conversation/session.",
  },
  {
    id: "NO_REVERSE_CO2_TO_KWH",
    title: "Unidirectionnalité physique de la conversion électrique",
    rule: "La conversion électrique ne s'effectue que dans le sens physique kWh réel × f_C = kgCO2e. Il est strictement interdit de diviser un CO2e proxy par un facteur d'émission pour fabriquer un prétendu 'kWh électrique mesuré'.",
  },
] as const;

import { SCIENTIFIC_FACTOR_REGISTRY } from "./scientific-factor-records";
export { SCIENTIFIC_FACTOR_REGISTRY } from "./scientific-factor-records";



/**
 * Récupère un facteur scientifique par son identifiant et optionnellement sa version.
 */
export function getScientificFactor(id: string, version?: string): ScientificFactorRecord {
  const factor = SCIENTIFIC_FACTOR_REGISTRY.find(
    (item) => item.id === id && (!version || item.version === version),
  );
  if (!factor) {
    throw new Error(
      `Facteur scientifique introuvable dans le registre canonique : id="${id}"${version ? ` version="${version}"` : ""}.`,
    );
  }
  return factor;
}

/**
 * Récupère la valeur numérique garantie d'un facteur scientifique canonique.
 */
export function requireNumericScientificFactorValue(id: string, version?: string): number {
  const factor = getScientificFactor(id, version);
  if (typeof factor.value !== "number" || !Number.isFinite(factor.value)) {
    throw new Error(
      `Le facteur scientifique "${id}" ne possède pas de valeur numérique exploitable.`,
    );
  }
  return factor.value;
}

/**
 * Filtre les facteurs du registre canonique par région ou périmètre.
 */
export function listScientificFactors(filter?: {
  region?: ScientificFactorRegion;
  scope?: ScientificFactorScope;
}): ScientificFactorRecord[] {
  return SCIENTIFIC_FACTOR_REGISTRY.filter((factor) => {
    if (filter?.region && factor.region !== filter.region) return false;
    if (filter?.scope && factor.scope !== filter.scope) return false;
    return true;
  });
}

/**
 * GARDE-FOU SCIENTIFIQUE 1 :
 * Interdiction absolue de convertir le proxy générique aiCalls en facteur par token.
 */
export function assertNoGenericAiCallsToTokensConversion(params: {
  metricKey: string;
  targetUnit: string;
}): void {
  if (
    params.metricKey.toLowerCase().includes("aicalls") &&
    params.targetUnit.toLowerCase().includes("token")
  ) {
    throw new Error(
      "VIOLATION DU CONTRAT SCIENTIFIQUE : Le proxy générique aiCalls (détections photos / inférences applicatives) ne doit jamais être converti en facteur par token LLM.",
    );
  }
}

/**
 * GARDE-FOU SCIENTIFIQUE 2 : résolution du facteur électrique régional.
 * Si l'infrastructure est inconnue, les coefficients américains ne sont pas appliqués automatiquement.
 */
export function resolveElectricityFactorForRegion(
  region: ScientificFactorRegion | string | null | undefined,
  factorId?: string,
): ScientificFactorRecord | null {
  return resolveRegionalElectricityFactor(region, factorId, getScientificFactor);
}

/** Resolve off-site electricity water independently of carbon and on-site WUE. */
export function resolveIndirectWaterFactorForRegion(region: string | null | undefined): ScientificFactorRecord | null {
  return resolveRegionalIndirectWaterFactor(region, getScientificFactor);
}

/**
 * Évalue le diagnostic déterministe de qualité des données.
 * Conforme à la règle : Aucun score de confiance numérique arbitraire.
 */
export function evaluateDataQualityDiagnostic(params: {
  hasDirectMeasurement?: boolean;
  hasDeclaredInput?: boolean;
  hasDocumentedModel?: boolean;
  isScenarioOrRegionalProxy?: boolean;
  isMissingOrUnmeasured?: boolean;
}): EnvironmentalDataQualityDiagnostic {
  if (params.isMissingOrUnmeasured) {
    return "NOT_CALCULABLE";
  }
  if (params.hasDirectMeasurement) {
    return "MEASURED";
  }
  if (params.hasDeclaredInput) {
    return "DECLARED";
  }
  if (params.hasDocumentedModel) {
    return "DOCUMENTED_MODEL";
  }
  if (params.isScenarioOrRegionalProxy) {
    return "PROXY_SCENARIO";
  }
  return "NOT_CALCULABLE";
}
