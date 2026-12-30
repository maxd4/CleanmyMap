import type { AiModelRecord } from "./model-catalog";
import type {
  EnvironmentalDataQualityDiagnostic,
  ScientificFactorRegion,
} from "./scientific-registry";
import { ECOLOGITS_METADATA } from "./ecologits-methodology";
export type EcologitsComputationParams = {
  deploymentReference?: {
    id: string;
    version: string;
    source: string;
    tps: number | null;
    ttft: number | null;
  };
  /** Modèle du catalogue ou null */
  model?: AiModelRecord | null;
  /** Source-qualified architecture scenario. The official EcoLogits DAG remains the only physical engine. */
  architectureQualification?:
    | "EXTERNAL_DOCUMENTED"
    | "ECOLOGITS_ESTIMATE"
    | "CMM_HYPOTHESIS"
    | "VALIDATED_EQUIVALENCE";
  /** Paramètres actifs du modèle (en milliards) si personnalisés */
  customActiveParametersBillion?: number | null;
  /** Paramètres totaux du modèle (en milliards) si personnalisés */
  customTotalParametersBillion?: number | null;
  /** Tokens d'entrée (prompt, incluant éventuellement cachedTokens) */
  inputTokens?: number | null;
  /** Tokens de sortie (génération, incluant éventuellement reasoningTokensIncluded) */
  outputTokens?: number | null;
  /** Sous-ensemble de inputTokens servi depuis le KV-cache (0 <= cachedTokens <= inputTokens) */
  cachedTokens?: number | null;
  /** Sous-ensemble de outputTokens correspondant au raisonnement (0 <= reasoningTokensIncluded <= outputTokens) */
  reasoningTokensIncluded?: number | null;
  /** Qualification explicite de la granularité des tokens fournis. */
  usageGranularity?: EcologitsUsageGranularity;
  /** Nombre de requêtes associées (entier >= 1) */
  requestCount?: number | null;
  /** Latence mesurée ou durée totale d'inférence en secondes */
  durationSeconds?: number | null;
  /** Débit de génération connu en tokens/s (optionnel ; remplace la régression de latence si fourni) */
  tps?: number | null;
  /** Time-to-first-token par requête en secondes (optionnel) */
  ttft?: number | null;
  /** Concurrence serveur (batch size ; défaut EcoLogits = 64) */
  batchSize?: number | null;
  /** Quantification du modèle en bits (défaut EcoLogits = 16) */
  modelQuantizationBits?: number | null;
  /** Mémoire par GPU en Go (défaut EcoLogits = 80) */
  gpuMemoryGb?: number | null;
  /** PUE du data center (défaut: 1.15) */
  pue?: number;
  /** WUE direct de refroidissement du data center en L/kWh IT si connu */
  datacenterWue?: number | null;
  /** Région électrique */
  region?: ScientificFactorRegion | string | null;
  /** Opt-in factor version; omitted means the historical regional default. */
  electricityFactorId?: string;
  /** Scénario de sensibilité */
  scenario?: "low" | "central" | "high";
  /** Environnement d'exécution */
  executionEnvironment?: "cloud_api" | "local_device";
};

export type EcologitsUsageGranularity = "PER_REQUEST" | "AGGREGATE" | "UNKNOWN";

export function isEcologitsRequestGranularityQualified(params: {
  usageGranularity?: EcologitsUsageGranularity;
  requestCount?: number | null;
}): boolean {
  return (
    params.usageGranularity === "PER_REQUEST" &&
    (params.requestCount ?? 1) === 1
  );
}

export type EcologitsImpactsResult = {
  /** Indique si le calcul a été exécuté selon les équations officielles de la version reçue avec parité prouvée */
  isEcologitsCompliant: boolean;
  /** Nombre de GPU alloués par le dimensionnement mémoire EcoLogits, ou null si non applicable */
  gpuRequiredCount: number | null;
  /** Latence de génération retenue (en secondes), ou null si non applicable */
  generationLatencySeconds: number | null;
  /** Énergie informatique IT aux bornes du serveur (kWh), ou null si non calculable */
  itEnergyKwh: number | null;
  /** Énergie totale data center incluant le PUE (kWh), ou null si non calculable */
  facilityEnergyKwh: number | null;
  /** Émissions GES opérationnelles (Scope 2 location-based) en kgCO₂e, ou null si région inconnue/NA */
  operationalGwpKgCo2e: number | null;
  /** Émissions GES incorporées ACV matériel (Scope 3 amont) en kgCO₂e, ou null si inconnu/NA */
  embodiedGwpKgCo2e: number | null;
  /** Total GES ACV (opérationnel + incorporé) en kgCO₂e, ou null si l'une des composantes est inconnue */
  totalGwpKgCo2e: number | null;
  /** Eau directe consommée sur site pour le refroidissement (L), ou null si non calculable */
  directWaterLiters: number | null;
  /** Eau indirecte liée à la centrale électrique amont (L), ou null si non calculable */
  indirectWaterLiters: number | null;
  /** Eau totale (L), ou null si l'une des composantes directe ou indirecte manque */
  totalWaterLiters: number | null;
  /** Épuisement des ressources abiotiques incorporé (kgSb-eq), ou null si inconnu/NA */
  embodiedAdpeKgSbEq: number | null;
  /** Énergie primaire incorporée (MJ), ou null si inconnue/NA */
  embodiedPeMj: number | null;
  /** Diagnostic de qualité des données */
  diagnostic: EnvironmentalDataQualityDiagnostic;
  /** Notes méthodologiques et traçabilité */
  notes: string[];
  /** Avertissements méthodologiques */
  warnings: string[];
  /** Exactes entrées et valeurs de déploiement remises au DAG officiel lors de cette exécution. */
  calculationTrace?: {
    readonly engine: typeof ECOLOGITS_METADATA;
    readonly architecture: {
      readonly activeParametersBillion: number;
      readonly totalParametersBillion: number;
      readonly qualification:
        | EcologitsComputationParams["architectureQualification"]
        | "ECOLOGITS_EXACT";
      readonly source: string | null;
    };
    readonly usage: {
      readonly inputTokens: number;
      readonly outputTokens: number;
      readonly cachedTokens: number | null;
      readonly reasoningTokensIncluded: number | null;
      readonly usageGranularity: EcologitsUsageGranularity | null;
      readonly requestCount: number | null;
    };
    readonly deployment: {
      readonly pue: number;
      readonly batchSize: number;
      readonly quantizationBits: number;
      readonly gpuMemoryGb: number;
      readonly datacenterWue: number | null;
      readonly region: ScientificFactorRegion | string | null;
      readonly durationSeconds: number | null;
      readonly tokensPerSecond: number | null;
      readonly timeToFirstTokenSeconds: number | null;
      readonly gpuCount: number;
      readonly modelRequiredMemoryGb: number;
      readonly generationLatencySeconds: number;
      readonly serverEnergyKwh: number;
    };
    readonly factors: readonly {
      readonly id: string;
      readonly version: string;
      readonly value: number | null;
      readonly unit: string;
      readonly source: string;
      readonly role: string;
    }[];
    readonly dagOutputs: {
      readonly itEnergyKwh: number;
      readonly facilityEnergyKwh: number;
      readonly operationalGwpKgCo2e: number | null;
      readonly embodiedGwpKgCo2e: number;
      readonly directWaterLiters: number | null;
      readonly indirectWaterLiters: number | null;
      readonly embodiedAdpeKgSbEq: number;
      readonly embodiedPeMj: number;
    };
  };
};
