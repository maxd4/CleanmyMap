import type {
  EcologitsComputationParams,
  EcologitsImpactsResult,
} from "./ecologits-types";
import { ECOLOGITS_METADATA } from "./ecologits-methodology";
import { isEcologitsRequestGranularityQualified } from "./ecologits-types";
export function buildNotCalculableResult(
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
export { validateAdapterParams } from "./ecologits-parameter-validation";

function readArchitectureValues(params: EcologitsComputationParams) {
  return {
    activeBillion: params.customActiveParametersBillion
      ?? params.model?.architecture.activeParametersBillion
      ?? null,
    totalBillion: params.customTotalParametersBillion
      ?? params.model?.architecture.totalParametersBillion
      ?? null,
  };
}

function resolveValidatedArchitecture(
  params: EcologitsComputationParams,
  warnings: string[],
): { activeBillion: number; totalBillion: number } | null {
  const { activeBillion, totalBillion } = readArchitectureValues(params);
  if (typeof activeBillion !== "number" || !Number.isFinite(activeBillion) || activeBillion <= 0
    || typeof totalBillion !== "number" || !Number.isFinite(totalBillion) || totalBillion <= 0) {
    warnings.push(
      `Architecture non publiée ou incomplète${params.model ? ` pour ${params.model.name}` : ""} : EcoLogits ${ECOLOGITS_METADATA.version} exige les paramètres actifs et totaux pour dimensionner les GPU et l'énergie active. Aucun paramètre hypothétique n'est substitué.`,
    );
    return null;
  }
  if (activeBillion > totalBillion) {
    throw new Error("Architecture incohérente : les paramètres actifs ne peuvent pas dépasser les paramètres totaux.");
  }
  return { activeBillion, totalBillion };
}

export function resolveCalculableRequest(
  params: EcologitsComputationParams,
  warnings: string[],
) {
  if ((params.executionEnvironment ?? "cloud_api") === "local_device") {
    warnings.push(
      `Exécution locale (local_device) : les équations serveur cloud H100 (8× GPU 80 Go, 1,2 kW) d'EcoLogits ${ECOLOGITS_METADATA.version} ne sont pas applicables à un équipement personnel. Impacts physiques et ACV retournés à NA (null).`,
    );
    return null;
  }
  const architecture = resolveValidatedArchitecture(params, warnings);
  if (!architecture) return null;
  if (params.outputTokens === null || params.outputTokens === undefined) {
    warnings.push(
      `Volume de génération (outputTokens) absent : EcoLogits ${ECOLOGITS_METADATA.version} est paramétré sur les tokens générés (output_token_count) et refuse de traiter des tokens d'entrée ou un total non ventilé comme des tokens de sortie.`,
    );
    return null;
  }
  const inputTokens = params.inputTokens ?? 0;
  if (params.outputTokens === 0 && inputTokens > 0) {
    warnings.push(
      `Requête sans génération (outputTokens = 0 avec inputTokens > 0) : l'équation officielle EcoLogits ${ECOLOGITS_METADATA.version} ne modélise pas l'énergie de préfill isolée sans génération.`,
    );
    return null;
  }
  if (!isEcologitsRequestGranularityQualified(params)) {
    warnings.push(
      `EcoLogits ${ECOLOGITS_METADATA.version} exige des tokens explicitement qualifiés PER_REQUEST pour une seule requête. Les agrégats non ventilés ne sont pas assimilés à une requête conforme.`,
    );
    return null;
  }
  return { ...architecture, inputTokens, outputTokens: params.outputTokens };
}

export function appendRequestMethodologyNotes(
  params: EcologitsComputationParams,
  activeBillion: number,
  totalBillion: number,
  inputTokens: number,
  outputTokens: number,
  cachedTokens: number | null,
  notes: string[],
) {
  if (totalBillion !== activeBillion)
    notes.push(
      `Architecture MoE : ${activeBillion} Md paramètres actifs sur ${totalBillion} Md paramètres totaux.`,
    );
  if (params.architectureQualification)
    notes.push(
      `Architecture utilisée sous la qualification ${params.architectureQualification}; les résultats restent des scénarios EcoLogits, pas des mesures du fournisseur.`,
    );
  if (
    typeof params.reasoningTokensIncluded === "number" &&
    params.reasoningTokensIncluded > 0
  ) {
    notes.push(
      `${params.reasoningTokensIncluded} tokens de raisonnement inclus dans les ${outputTokens} tokens de sortie (aucun surcoût multiplicateur arbitraire appliqué).`,
    );
  }
  if (inputTokens > 0) {
    const cacheNote =
      cachedTokens === null
        ? "la ventilation du cache KV est inconnue"
        : `dont ${cachedTokens} servis depuis le KV-cache et ${inputTokens - cachedTokens} non cachés`;
    notes.push(
      `Tokens d'entrée déclarés : ${inputTokens} (${cacheNote}). Conformément à EcoLogits ${ECOLOGITS_METADATA.version}, seuls les ${outputTokens} tokens générés (outputTokens) pilotent l'équation d'énergie active GPU.`,
    );
  }
}
