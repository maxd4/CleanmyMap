import type { AiModelRecord } from "./model-catalog";
import {
  BATCH_SIZE,
  ECOLOGITS_GIT_SHA,
  ECOLOGITS_SYNCED_AT,
  ECOLOGITS_VERSION,
  GPU_MEMORY,
  MODEL_QUANTIZATION_BITS,
  computeLlmImpactsDag,
  type ComputeLlmImpactsDagParams,
  type ValueOrRange,
} from "@ecologits/ecologits.js";
import ecologitsPackage from "@ecologits/ecologits.js/package.json" with { type: "json" };
import {
  resolveElectricityFactorForRegion,
  resolveIndirectWaterFactorForRegion,
  type EnvironmentalDataQualityDiagnostic,
  type ScientificFactorRegion,
} from "./scientific-registry";
import { roundPhysicalOutput } from "./physical-rounding";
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

function finitePhysicalScalar(value: ValueOrRange | undefined, key: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(
      `Physical integrity violation in EcoLogits DAG (${key}=${String(value)}): a finite non-negative scalar is required.`,
    );
  }
  return value;
}

function finiteDagScalar(result: Record<string, ValueOrRange>, key: string): number {
  return finitePhysicalScalar(result[key], key);
}

function computeEcoLogitsDag(params: ComputeLlmImpactsDagParams) {
  const dag = computeLlmImpactsDag(params);
  const gpuEnergyPerGpuKwh = finiteDagScalar(dag, "gpu_energy");
  const generationLatencySeconds = finiteDagScalar(dag, "generation_latency");
  const modelRequiredMemoryGb = finiteDagScalar(dag, "model_required_memory");
  const gpuRequiredCount = finiteDagScalar(dag, "gpu_required_count");
  if (!Number.isInteger(gpuRequiredCount) || gpuRequiredCount < 1) {
    throw new Error("Physical integrity violation in EcoLogits DAG (gpu_required_count).");
  }

  const serverEnergyKwh = finiteDagScalar(dag, "server_energy");
  const requestItEnergyKwh = finiteDagScalar(dag, "request_it_energy");
  const requestEnergyKwh = finiteDagScalar(dag, "request_energy");
  const usageGwpKgCo2e = finiteDagScalar(dag, "request_usage_gwp");
  const usageAdpeKgSbEq = finiteDagScalar(dag, "request_usage_adpe");
  const usagePeMj = finiteDagScalar(dag, "request_usage_pe");
  const usageWcfLiters = finiteDagScalar(dag, "request_usage_wcf");
  const directWaterLiters =
    finiteDagScalar(dag, "request_it_energy") * finitePhysicalScalar(params.datacenterWue, "datacenterWue");
  const indirectWaterLiters =
    requestEnergyKwh * finitePhysicalScalar(params.ifElectricityMixWue, "ifElectricityMixWue");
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
      energy: "kWh (énergie finale électrique aux bornes du serveur et du data center)",
      gwp: "kgCO₂e (Global Warming Potential, 100 ans)",
      wcfWater: "L (Water Consumption Footprint, eau directe sur site et eau indirecte amont)",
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
    technicalCostAssessment:
      `L'adaptateur appelle le DAG officiel EcoLogits.js ${ECOLOGITS_METADATA.version} et projette ses sorties scalaires vers le contrat historique CleanMyMap. La mesure de build documentée concerne la réception antérieure et ne vaut pas mesure de cette version.`,
  };
}

function assertFinitePhysicalValue(val: number, label: string): void {
  if (!Number.isFinite(val) || val < 0) {
    throw new Error(`Résultat physique invalide (${label}) : un nombre fini >= 0 est attendu.`);
  }
}

function round12(val: number): number {
  assertFinitePhysicalValue(val, "output");
  if (val === 0) return 0;
  if (Math.abs(val) >= 1e-9 && Math.abs(val) < Number.MAX_SAFE_INTEGER / 1_000_000_000_000) {
    return Math.round(val * 1_000_000_000_000) / 1_000_000_000_000;
  }
  return Number(val.toPrecision(6));
}

export type EcologitsComputationParams = {
  deploymentReference?: { id: string; version: string; source: string; tps: number | null; ttft: number | null };
  /** Modèle du catalogue ou null */
  model?: AiModelRecord | null;
  /** Source-qualified architecture scenario. The official EcoLogits DAG remains the only physical engine. */
  architectureQualification?: "EXTERNAL_DOCUMENTED" | "ECOLOGITS_ESTIMATE" | "CMM_HYPOTHESIS" | "VALIDATED_EQUIVALENCE";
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
  return params.usageGranularity === "PER_REQUEST" && (params.requestCount ?? 1) === 1;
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
    readonly architecture: { readonly activeParametersBillion: number; readonly totalParametersBillion: number; readonly qualification: EcologitsComputationParams["architectureQualification"] | "ECOLOGITS_EXACT"; readonly source: string | null };
    readonly usage: { readonly inputTokens: number; readonly outputTokens: number; readonly cachedTokens: number | null; readonly reasoningTokensIncluded: number | null; readonly usageGranularity: EcologitsUsageGranularity | null; readonly requestCount: number | null };
    readonly deployment: { readonly pue: number; readonly batchSize: number; readonly quantizationBits: number; readonly gpuMemoryGb: number; readonly datacenterWue: number | null; readonly region: ScientificFactorRegion | string | null; readonly durationSeconds: number | null; readonly tokensPerSecond: number | null; readonly timeToFirstTokenSeconds: number | null; readonly gpuCount: number; readonly modelRequiredMemoryGb: number; readonly generationLatencySeconds: number; readonly serverEnergyKwh: number };
    readonly factors: readonly { readonly id: string; readonly version: string; readonly value: number | null; readonly unit: string; readonly source: string; readonly role: string }[];
    readonly dagOutputs: { readonly itEnergyKwh: number; readonly facilityEnergyKwh: number; readonly operationalGwpKgCo2e: number | null; readonly embodiedGwpKgCo2e: number; readonly directWaterLiters: number | null; readonly indirectWaterLiters: number | null; readonly embodiedAdpeKgSbEq: number; readonly embodiedPeMj: number };
  };
};

function buildNotCalculableResult(
  notes: string[],
  warnings: string[],
): EcologitsImpactsResult {
  return {
    isEcologitsCompliant: false,
    gpuRequiredCount: null,
    generationLatencySeconds: null,
    itEnergyKwh: null,
    facilityEnergyKwh: null,
    operationalGwpKgCo2e: null,
    embodiedGwpKgCo2e: null,
    totalGwpKgCo2e: null,
    directWaterLiters: null,
    indirectWaterLiters: null,
    totalWaterLiters: null,
    embodiedAdpeKgSbEq: null,
    embodiedPeMj: null,
    diagnostic: "NOT_CALCULABLE",
    notes,
    warnings,
  };
}

function validateAdapterParams(params: EcologitsComputationParams): void {
  const checkFiniteNonNegative = (val: number | null | undefined, name: string) => {
    if (val === undefined || val === null) return;
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
      throw new Error(`Paramètre invalide '${name}' : un nombre fini >= 0 est attendu.`);
    }
  };
  const checkIntegerNonNegative = (val: number | null | undefined, name: string) => {
    checkFiniteNonNegative(val, name);
    if (val !== undefined && val !== null && !Number.isInteger(val)) {
      throw new Error(`Paramètre invalide '${name}' : un entier >= 0 est attendu.`);
    }
  };

  checkIntegerNonNegative(params.inputTokens, "inputTokens");
  checkIntegerNonNegative(params.outputTokens, "outputTokens");
  checkIntegerNonNegative(params.cachedTokens, "cachedTokens");
  checkIntegerNonNegative(params.reasoningTokensIncluded, "reasoningTokensIncluded");
  checkIntegerNonNegative(params.requestCount, "requestCount");
  checkFiniteNonNegative(params.durationSeconds, "durationSeconds");
  checkFiniteNonNegative(params.datacenterWue, "datacenterWue");
  checkFiniteNonNegative(params.ttft, "ttft");

  if (params.tps !== undefined && params.tps !== null) {
    if (typeof params.tps !== "number" || !Number.isFinite(params.tps) || params.tps <= 0) {
      throw new Error("Paramètre invalide 'tps' : un nombre fini > 0 est attendu.");
    }
  }
  if (params.customActiveParametersBillion !== undefined && params.customActiveParametersBillion !== null) {
    if (
      typeof params.customActiveParametersBillion !== "number" ||
      !Number.isFinite(params.customActiveParametersBillion) ||
      params.customActiveParametersBillion <= 0
    ) {
      throw new Error("Paramètre invalide 'customActiveParametersBillion' : un nombre fini > 0 est attendu.");
    }
  }
  if (params.customTotalParametersBillion !== undefined && params.customTotalParametersBillion !== null) {
    if (
      typeof params.customTotalParametersBillion !== "number" ||
      !Number.isFinite(params.customTotalParametersBillion) ||
      params.customTotalParametersBillion <= 0
    ) {
      throw new Error("Paramètre invalide 'customTotalParametersBillion' : un nombre fini > 0 est attendu.");
    }
  }
  if (
    typeof params.customActiveParametersBillion === "number" &&
    typeof params.customTotalParametersBillion === "number" &&
    params.customActiveParametersBillion > params.customTotalParametersBillion
  ) {
    throw new Error(
      "Architecture personnalisée incohérente : 'customActiveParametersBillion' ne peut pas dépasser 'customTotalParametersBillion'.",
    );
  }
  if (params.modelQuantizationBits !== undefined && params.modelQuantizationBits !== null) {
    if (
      typeof params.modelQuantizationBits !== "number" ||
      !Number.isFinite(params.modelQuantizationBits) ||
      params.modelQuantizationBits <= 0
    ) {
      throw new Error("Paramètre invalide 'modelQuantizationBits' : un nombre fini > 0 est attendu.");
    }
  }
  if (params.gpuMemoryGb !== undefined && params.gpuMemoryGb !== null) {
    if (
      typeof params.gpuMemoryGb !== "number" ||
      !Number.isFinite(params.gpuMemoryGb) ||
      params.gpuMemoryGb <= 0
    ) {
      throw new Error("Paramètre invalide 'gpuMemoryGb' : un nombre fini > 0 est attendu.");
    }
  }
  if (params.batchSize !== undefined && params.batchSize !== null) {
    if (
      typeof params.batchSize !== "number" ||
      !Number.isFinite(params.batchSize) ||
      !Number.isInteger(params.batchSize) ||
      params.batchSize < 1
    ) {
      throw new Error("Paramètre invalide 'batchSize' : un entier >= 1 est attendu.");
    }
  }
  if (params.pue !== undefined && params.pue !== null) {
    if (typeof params.pue !== "number" || !Number.isFinite(params.pue) || params.pue < 1.0 || params.pue > 5.0) {
      throw new Error("Paramètre invalide 'pue' : un nombre fini dans [1.0, 5.0] est attendu.");
    }
  }
  if (
    typeof params.cachedTokens === "number" &&
    params.cachedTokens > 0 &&
    (typeof params.inputTokens !== "number" || params.cachedTokens > params.inputTokens)
  ) {
    throw new Error(
      "Déclaration incohérente : 'cachedTokens' est un sous-ensemble de 'inputTokens' (inputTokens requis et cachedTokens <= inputTokens).",
    );
  }
  if (
    typeof params.reasoningTokensIncluded === "number" &&
    params.reasoningTokensIncluded > 0 &&
    (typeof params.outputTokens !== "number" || params.reasoningTokensIncluded > params.outputTokens)
  ) {
    throw new Error(
      "Déclaration incohérente : 'reasoningTokensIncluded' est un sous-ensemble de 'outputTokens' (outputTokens requis et reasoningTokensIncluded <= outputTokens).",
    );
  }
  if (
    params.requestCount === 0 &&
    ((params.outputTokens ?? 0) > 0 || (params.inputTokens ?? 0) > 0)
  ) {
    throw new Error(
      "Déclaration incohérente : 'requestCount' ne peut pas être 0 lorsqu'une activité de tokens est déclarée.",
    );
  }
}

function resolveValidatedArchitecture(
  params: EcologitsComputationParams,
  warnings: string[],
): { activeBillion: number; totalBillion: number } | null {
  let activeBillion: number | null = null;
  let totalBillion: number | null = null;

  const hasCustomActive =
    params.customActiveParametersBillion !== undefined &&
    params.customActiveParametersBillion !== null;
  const hasCustomTotal =
    params.customTotalParametersBillion !== undefined &&
    params.customTotalParametersBillion !== null;

  if (hasCustomActive || hasCustomTotal) {
    activeBillion = hasCustomActive
      ? (params.customActiveParametersBillion as number)
      : (params.model?.architecture.activeParametersBillion ?? null);
    totalBillion = hasCustomTotal
      ? (params.customTotalParametersBillion as number)
      : (params.model?.architecture.totalParametersBillion ?? null);
  } else if (params.model) {
    activeBillion = params.model.architecture.activeParametersBillion;
    totalBillion = params.model.architecture.totalParametersBillion;
  }

  if (
    activeBillion === null ||
    totalBillion === null ||
    !Number.isFinite(activeBillion) ||
    !Number.isFinite(totalBillion) ||
    activeBillion <= 0 ||
    totalBillion <= 0
  ) {
    warnings.push(
      `Architecture non publiée ou incomplète${params.model ? ` pour ${params.model.name}` : ""} : EcoLogits ${ECOLOGITS_METADATA.version} exige les paramètres actifs et totaux pour dimensionner les GPU et l'énergie active. Aucun paramètre hypothétique n'est substitué.`,
    );
    return null;
  }
  if (activeBillion > totalBillion) {
    throw new Error(
      "Architecture incohérente : les paramètres actifs ne peuvent pas dépasser les paramètres totaux.",
    );
  }
  return { activeBillion, totalBillion };
}

function resolveCalculableRequest(params: EcologitsComputationParams, warnings: string[]) {
  if ((params.executionEnvironment ?? "cloud_api") === "local_device") {
    warnings.push(`Exécution locale (local_device) : les équations serveur cloud H100 (8× GPU 80 Go, 1,2 kW) d'EcoLogits ${ECOLOGITS_METADATA.version} ne sont pas applicables à un équipement personnel. Impacts physiques et ACV retournés à NA (null).`);
    return null;
  }
  const architecture = resolveValidatedArchitecture(params, warnings);
  if (!architecture) return null;
  if (params.outputTokens === null || params.outputTokens === undefined) {
    warnings.push(`Volume de génération (outputTokens) absent : EcoLogits ${ECOLOGITS_METADATA.version} est paramétré sur les tokens générés (output_token_count) et refuse de traiter des tokens d'entrée ou un total non ventilé comme des tokens de sortie.`);
    return null;
  }
  const inputTokens = params.inputTokens ?? 0;
  if (params.outputTokens === 0 && inputTokens > 0) {
    warnings.push(`Requête sans génération (outputTokens = 0 avec inputTokens > 0) : l'équation officielle EcoLogits ${ECOLOGITS_METADATA.version} ne modélise pas l'énergie de préfill isolée sans génération.`);
    return null;
  }
  if (!isEcologitsRequestGranularityQualified(params)) {
    warnings.push(`EcoLogits ${ECOLOGITS_METADATA.version} exige des tokens explicitement qualifiés PER_REQUEST pour une seule requête. Les agrégats non ventilés ne sont pas assimilés à une requête conforme.`);
    return null;
  }
  return { ...architecture, inputTokens, outputTokens: params.outputTokens };
}

function appendRequestMethodologyNotes(params: EcologitsComputationParams, activeBillion: number, totalBillion: number, inputTokens: number, outputTokens: number, cachedTokens: number | null, notes: string[]) {
  if (totalBillion !== activeBillion) notes.push(`Architecture MoE : ${activeBillion} Md paramètres actifs sur ${totalBillion} Md paramètres totaux.`);
  if (params.architectureQualification) notes.push(`Architecture utilisée sous la qualification ${params.architectureQualification}; les résultats restent des scénarios EcoLogits, pas des mesures du fournisseur.`);
  if (typeof params.reasoningTokensIncluded === "number" && params.reasoningTokensIncluded > 0) {
    notes.push(`${params.reasoningTokensIncluded} tokens de raisonnement inclus dans les ${outputTokens} tokens de sortie (aucun surcoût multiplicateur arbitraire appliqué).`);
  }
  if (inputTokens > 0) {
    const cacheNote = cachedTokens === null
      ? "la ventilation du cache KV est inconnue"
      : `dont ${cachedTokens} servis depuis le KV-cache et ${inputTokens - cachedTokens} non cachés`;
    notes.push(`Tokens d'entrée déclarés : ${inputTokens} (${cacheNote}). Conformément à EcoLogits ${ECOLOGITS_METADATA.version}, seuls les ${outputTokens} tokens générés (outputTokens) pilotent l'équation d'énergie active GPU.`);
  }
}

function buildEcologitsFactorTrace(params: {
  electricityFactor: ReturnType<typeof resolveElectricityFactorForRegion>;
  usWaterFactor: ReturnType<typeof resolveIndirectWaterFactorForRegion>;
  hasDirectWue: boolean;
  datacenterWue: number | null | undefined;
}): NonNullable<EcologitsImpactsResult["calculationTrace"]>["factors"] {
  const { electricityFactor, usWaterFactor, hasDirectWue, datacenterWue } = params;
  return [
    electricityFactor ? { id: electricityFactor.id, version: electricityFactor.version, value: electricityFactor.value, unit: electricityFactor.unit, source: electricityFactor.source, role: "operational_grid_gwp" } : null,
    usWaterFactor ? { id: usWaterFactor.id, version: usWaterFactor.version, value: usWaterFactor.value, unit: usWaterFactor.unit, source: usWaterFactor.source, role: "indirect_grid_water" } : null,
    hasDirectWue ? { id: "declared-datacenter-wue", version: "input-v1", value: datacenterWue!, unit: "L/kWh_IT", source: "Entrée de simulation", role: "direct_site_water" } : null,
    { id: "ecologits-usage-adpe-disabled", version: ECOLOGITS_METADATA.version, value: 0, unit: "kgSb-eq/kWh", source: ECOLOGITS_METADATA.referenceSourceUrl, role: "usage_adpe_zero_by_adapter_contract" },
    { id: "ecologits-usage-primary-energy-disabled", version: ECOLOGITS_METADATA.version, value: 0, unit: "MJ/kWh", source: ECOLOGITS_METADATA.referenceSourceUrl, role: "usage_primary_energy_zero_by_adapter_contract" },
  ].filter((factor): factor is NonNullable<typeof factor> => factor !== null);
}

/**
 * Adaptateur de calcul d'impacts fidèle à la version EcoLogits reçue pour CleanMyMap.
 *
 * - Exige une architecture documentée (paramètres actifs et totaux > 0) et un volume `outputTokens` explicite.
 * - Refuse toute extrapolation H100 sur `local_device` (retourne `null` / `NOT_CALCULABLE`).
 * - Ne substitue jamais `inputTokens` à `outputTokens` et n'invente jamais une durée d'une seconde pour une activité nulle.
 * - Ne retourne `totalWaterLiters` que lorsque l'eau directe ET l'eau indirecte sont toutes deux calculables.
 */
export function computeEcologitsCompatibleImpacts(
  params: EcologitsComputationParams,
): EcologitsImpactsResult {
  validateAdapterParams(params);

  const warnings: string[] = [];
  const notes: string[] = [];
  const calculableRequest = resolveCalculableRequest(params, warnings);
  if (!calculableRequest) return buildNotCalculableResult(notes, warnings);
  const { activeBillion, totalBillion, inputTokens, outputTokens } = calculableRequest;
  const pue = params.pue ?? 1.15;
  const batchSize = params.batchSize ?? BATCH_SIZE;
  const quantizationBits =
    params.modelQuantizationBits ?? MODEL_QUANTIZATION_BITS;
  const gpuMemoryGb = params.gpuMemoryGb ?? GPU_MEMORY;

  appendRequestMethodologyNotes(params, activeBillion, totalBillion, inputTokens, outputTokens, params.cachedTokens ?? null, notes);

  // 4. Facteurs régionaux d'électricité et d'eau
  const electricityFactor = resolveElectricityFactorForRegion(params.region, params.electricityFactorId);
  const hasElectricityFactor =
    electricityFactor !== null &&
    typeof electricityFactor.value === "number" &&
    Number.isFinite(electricityFactor.value) &&
    electricityFactor.value >= 0;
  const usWaterFactor = resolveIndirectWaterFactorForRegion(params.region);
  const hasIndirectWaterFactor =
    usWaterFactor !== null &&
    typeof usWaterFactor.value === "number" &&
    Number.isFinite(usWaterFactor.value) &&
    usWaterFactor.value >= 0;
  const directWue = params.datacenterWue ?? 0;
  const hasDirectWue = params.datacenterWue !== undefined && params.datacenterWue !== null;

  // 5. Exécution du noyau mathématique officiel de la version EcoLogits reçue
  const raw = computeEcoLogitsDag({
    modelActiveParameterCount: activeBillion,
    modelTotalParameterCount: totalBillion,
    outputTokenCount: outputTokens,
    requestLatency: params.durationSeconds ?? Number.POSITIVE_INFINITY,
    tps: params.tps ?? null,
    ttft: params.ttft ?? null,
    datacenterPue: pue,
    datacenterWue: directWue,
    ifElectricityMixAdpe: 0,
    ifElectricityMixPe: 0,
    ifElectricityMixGwp: hasElectricityFactor ? electricityFactor.value : 0,
    ifElectricityMixWue: hasIndirectWaterFactor ? usWaterFactor.value : 0,
    batchSize,
    modelQuantizationBits: quantizationBits,
    gpuMemory: gpuMemoryGb,
  });

  notes.push(
    `Hypothèses de déploiement EcoLogits ${ECOLOGITS_METADATA.version} : N_GPU = ${raw.gpuRequiredCount} (mémoire requise ${roundPhysicalOutput(raw.modelRequiredMemoryGb)} Go en ${quantizationBits} bits sur GPU ${gpuMemoryGb} Go), batch_size = ${batchSize}, latence active = ${roundPhysicalOutput(raw.generationLatencySeconds)} s.`,
  );

  if (outputTokens === 0) {
    notes.push(
      "Activité texte déclarée à zéro (0 token généré, sans mesure électrique directe aux bornes) : le zéro résulte d'une déclaration utilisateur.",
    );
  }

  const operationalGwpKgCo2e = hasElectricityFactor
    ? roundPhysicalOutput(raw.usageGwpKgCo2e)
    : null;
  if (!hasElectricityFactor) {
    warnings.push(
      `Facteur carbone électrique non disponible pour la région '${params.region ?? "UNKNOWN"}'. Émissions opérationnelles classées non calculables (NA) conformément au principe d'intégrité.`,
    );
  }

  const embodiedGwpKgCo2e = roundPhysicalOutput(raw.embodiedGwpKgCo2e);
  const totalGwpKgCo2e =
    hasElectricityFactor ? roundPhysicalOutput(raw.totalGwpKgCo2e) : null;

  const directWaterLiters = hasDirectWue
    ? roundPhysicalOutput(raw.directWaterLiters)
    : null;
  const indirectWaterLiters = hasIndirectWaterFactor
    ? roundPhysicalOutput(raw.indirectWaterLiters)
    : null;

  if (!hasIndirectWaterFactor && params.region && params.region !== "UNKNOWN") {
    notes.push(
      `Eau indirecte non calculée pour la région '${params.region}' : aucun facteur hydrique régional compatible.`,
    );
  }

  // L'eau totale n'est retournée QUE si les deux composantes (directe sur site et indirecte amont) sont calculables
  const totalWaterLiters =
    directWaterLiters !== null && indirectWaterLiters !== null
      ? roundPhysicalOutput(raw.usageWcfLiters)
      : null;

  const diagnostic: EnvironmentalDataQualityDiagnostic = !hasElectricityFactor ? "NOT_CALCULABLE"
    : params.architectureQualification && params.architectureQualification !== "EXTERNAL_DOCUMENTED" ? "PROXY_SCENARIO" : "DOCUMENTED_MODEL";
  const factorTrace = [...buildEcologitsFactorTrace({ electricityFactor, usWaterFactor, hasDirectWue, datacenterWue: params.datacenterWue }),
    ...(params.deploymentReference ? [{ id: params.deploymentReference.id, version: params.deploymentReference.version,
      value: null, unit: "deployment", source: params.deploymentReference.source, role: "deployment_latency_assumption" }] : [])];

  return {
    isEcologitsCompliant: true,
    gpuRequiredCount: raw.gpuRequiredCount,
    generationLatencySeconds: roundPhysicalOutput(raw.generationLatencySeconds),
    itEnergyKwh: roundPhysicalOutput(raw.requestItEnergyKwh),
    facilityEnergyKwh: roundPhysicalOutput(raw.requestEnergyKwh),
    operationalGwpKgCo2e,
    embodiedGwpKgCo2e,
    totalGwpKgCo2e,
    directWaterLiters,
    indirectWaterLiters,
    totalWaterLiters,
    embodiedAdpeKgSbEq: round12(raw.embodiedAdpeKgSbEq),
    embodiedPeMj: roundPhysicalOutput(raw.embodiedPeMj),
    diagnostic,
    notes,
    warnings,
    calculationTrace: {
      engine: ECOLOGITS_METADATA,
      architecture: {
        activeParametersBillion: activeBillion,
        totalParametersBillion: totalBillion,
        qualification: params.architectureQualification ?? (params.model?.ecologitsReference ? "ECOLOGITS_EXACT" : "EXTERNAL_DOCUMENTED"),
        source: params.model?.verifiableSources[0] ?? params.model?.ecologitsReference?.name ?? null,
      },
      usage: {
        inputTokens,
        outputTokens,
        cachedTokens: params.cachedTokens ?? null,
        reasoningTokensIncluded: params.reasoningTokensIncluded ?? null,
        usageGranularity: params.usageGranularity ?? null,
        requestCount: params.requestCount ?? null,
      },
      deployment: {
        pue, batchSize, quantizationBits, gpuMemoryGb,
        datacenterWue: hasDirectWue ? params.datacenterWue! : null,
        region: params.region ?? null,
        durationSeconds: params.durationSeconds ?? null,
        tokensPerSecond: params.tps ?? null,
        timeToFirstTokenSeconds: params.ttft ?? null,
        gpuCount: raw.gpuRequiredCount,
        modelRequiredMemoryGb: roundPhysicalOutput(raw.modelRequiredMemoryGb),
        generationLatencySeconds: roundPhysicalOutput(raw.generationLatencySeconds),
        serverEnergyKwh: roundPhysicalOutput(raw.serverEnergyKwh),
      },
      factors: factorTrace,
      dagOutputs: {
        itEnergyKwh: roundPhysicalOutput(raw.requestItEnergyKwh),
        facilityEnergyKwh: roundPhysicalOutput(raw.requestEnergyKwh),
        operationalGwpKgCo2e,
        embodiedGwpKgCo2e,
        directWaterLiters,
        indirectWaterLiters,
        embodiedAdpeKgSbEq: round12(raw.embodiedAdpeKgSbEq),
        embodiedPeMj: roundPhysicalOutput(raw.embodiedPeMj),
      },
    },
  };
}
