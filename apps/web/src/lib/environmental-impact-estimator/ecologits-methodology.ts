import {
  ECOLOGITS_GIT_SHA,
  ECOLOGITS_SYNCED_AT,
  ECOLOGITS_VERSION,
  computeLlmImpactsDag,
  type ComputeLlmImpactsDagParams,
  type ValueOrRange,
} from "@ecologits/ecologits.js";
import ecologitsPackage from "@ecologits/ecologits.js/package.json" with { type: "json" };
import ECOLOGITS_RECEPTION from "./ecologits-reception.json" with { type: "json" };
export const ECOLOGITS_METADATA = {
  packageName: ecologitsPackage.name,
  version: ecologitsPackage.version,
  coreVersion: ECOLOGITS_VERSION,
  sourceCommit: ECOLOGITS_GIT_SHA,
  syncedAt: ECOLOGITS_SYNCED_AT,
  license: ecologitsPackage.license,
  homeUrl: "https://ecologits.ai",
  referenceSourceUrl: "https://github.com/mlco2/ecologits.js",
  complianceVectorsUrl: ECOLOGITS_RECEPTION.vectorsUrl,
  specificationVersion: ECOLOGITS_RECEPTION.specificationVersion,
  vectorsVersion: ECOLOGITS_RECEPTION.vectorsVersion,
} as const;

function finitePhysicalScalar(
  value: ValueOrRange | undefined,
  key: string,
): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(
      `Physical integrity violation in EcoLogits DAG (${key}=${String(value)}): a finite non-negative scalar is required.`,
    );
  }
  return value;
}

function finiteDagScalar(
  result: Record<string, ValueOrRange>,
  key: string,
): number {
  return finitePhysicalScalar(result[key], key);
}

export function computeEcoLogitsDag(params: ComputeLlmImpactsDagParams) {
  const dag = computeLlmImpactsDag(params);
  const gpuEnergyPerGpuKwh = finiteDagScalar(dag, "gpu_energy");
  const generationLatencySeconds = finiteDagScalar(dag, "generation_latency");
  const modelRequiredMemoryGb = finiteDagScalar(dag, "model_required_memory");
  const gpuRequiredCount = finiteDagScalar(dag, "gpu_required_count");
  if (!Number.isInteger(gpuRequiredCount) || gpuRequiredCount < 1) {
    throw new Error(
      "Physical integrity violation in EcoLogits DAG (gpu_required_count).",
    );
  }

  const serverEnergyKwh = finiteDagScalar(dag, "server_energy");
  const requestItEnergyKwh = finiteDagScalar(dag, "request_it_energy");
  const requestEnergyKwh = finiteDagScalar(dag, "request_energy");
  const usageGwpKgCo2e = finiteDagScalar(dag, "request_usage_gwp");
  const usageAdpeKgSbEq = finiteDagScalar(dag, "request_usage_adpe");
  const usagePeMj = finiteDagScalar(dag, "request_usage_pe");
  const usageWcfLiters = finiteDagScalar(dag, "request_usage_wcf");
  const directWaterLiters =
    finiteDagScalar(dag, "request_it_energy") *
    finitePhysicalScalar(params.datacenterWue, "datacenterWue");
  const indirectWaterLiters =
    requestEnergyKwh *
    finitePhysicalScalar(params.ifElectricityMixWue, "ifElectricityMixWue");
  const embodiedGwpKgCo2e = finiteDagScalar(dag, "request_embodied_gwp");
  const embodiedAdpeKgSbEq = finiteDagScalar(dag, "request_embodied_adpe");
  const embodiedPeMj = finiteDagScalar(dag, "request_embodied_pe");

  return {
    gpuEnergyPerGpuKwh,
    generationLatencySeconds,
    modelRequiredMemoryGb,
    gpuRequiredCount,
    serverEnergyKwh,
    requestItEnergyKwh,
    requestEnergyKwh,
    usageGwpKgCo2e,
    usageAdpeKgSbEq,
    usagePeMj,
    usageWcfLiters,
    directWaterLiters,
    indirectWaterLiters,
    embodiedGwpKgCo2e,
    embodiedAdpeKgSbEq,
    embodiedPeMj,
    totalGwpKgCo2e: usageGwpKgCo2e + embodiedGwpKgCo2e,
    totalAdpeKgSbEq: usageAdpeKgSbEq + embodiedAdpeKgSbEq,
    totalPeMj: usagePeMj + embodiedPeMj,
    totalWcfLiters: usageWcfLiters,
  };
}

export type EcologitsEvaluationReport = {
  readonly version: string;
  readonly license: string;
  readonly coverage: {
    readonly supportedModalities: readonly string[];
    readonly supportedProviders: readonly string[];
    readonly architectureCoverage: string;
  };
  readonly units: {
    readonly energy: string;
    readonly gwp: string;
    readonly wcfWater: string;
    readonly adpe: string;
    readonly pe: string;
  };
  readonly strengths: readonly string[];
  readonly limitationsForCleanMyMap: readonly string[];
  readonly technicalCostAssessment: string;
};

/**
 * Fournit une évaluation scientifique et technique vérifiable de la version EcoLogits reçue.
 */
export function evaluateEcologitsMethodology(): EcologitsEvaluationReport {
  return {
    version: `${ECOLOGITS_METADATA.packageName}@${ECOLOGITS_METADATA.version} (core ${ECOLOGITS_METADATA.coreVersion})`,
    license: ECOLOGITS_METADATA.license,
    coverage: {
      supportedModalities: ["text"],
      supportedProviders: [
        "openai",
        "anthropic",
        "mistralai",
        "huggingface_hub",
        "cohere",
        "google_genai",
      ],
      architectureCoverage:
        "Modèles denses et MoE (Mixture of Experts) à paramètres actifs et totaux connus. Sans paramètres publiés (unreleased_proprietary), aucune conformité EcoLogits n'est revendiquée.",
    },
    units: {
      energy:
        "kWh (énergie finale électrique aux bornes du serveur et du data center)",
      gwp: "kgCO₂e (Global Warming Potential, 100 ans)",
      wcfWater:
        "L (Water Consumption Footprint, eau directe sur site et eau indirecte amont)",
      adpe: "kgSb-eq (Abiotic Depletion Potential pour les éléments minéraux/métaux)",
      pe: "MJ (Primary Energy consommée)",
    },
    strengths: [
      "Équations physiques déterministes et auditables (alpha/beta/gamma GPU, dimensionnement mémoire/N_GPU en puissance de 2, régression de latence).",
      "Distinction rigoureuse entre phase d'usage (énergie active GPU + part serveur hors GPU) et phase de fabrication (serveur + GPU amortis sur 3 ans).",
      "Approche multicritères (carbone, eau directe/indirecte, ressources abiotiques, énergie primaire).",
      "Validation numérique exacte contre les vecteurs officiels spec/vectors/estimator.json.",
    ],
    limitationsForCleanMyMap: [
      "L'équation officielle est paramétrée uniquement sur les tokens générés (output_token_count) ; elle ne modélise pas un volume totalTokens non ventilé ni une requête composée uniquement de prompt (outputTokens = 0, inputTokens > 0).",
      "Les paramètres de déploiement par défaut (batch_size = 64, quantization = 16 bits, GPU 80 Go, serveur 8 GPU de 1,2 kW) constituent des hypothèses de référence cloud et ne peuvent jamais être extrapolés à une machine personnelle (local_device).",
      "Inapplicable aux modalités image, audio et vidéo faute de méthode physique sourcée dans EcoLogits.",
    ],
    technicalCostAssessment: `L'adaptateur appelle le DAG officiel EcoLogits.js ${ECOLOGITS_METADATA.version} et projette ses sorties scalaires vers le contrat historique CleanMyMap. La mesure de build documentée concerne la réception antérieure et ne vaut pas mesure de cette version.`,
  };
}
