import {
  BATCH_SIZE,
  GPU_MEMORY,
  MODEL_QUANTIZATION_BITS,
} from "@ecologits/ecologits.js";
import { roundPhysicalOutput } from "./physical-rounding";
import { ECOLOGITS_METADATA } from "./ecologits-methodology";
import {
  appendRequestMethodologyNotes,
  buildNotCalculableResult,
  resolveCalculableRequest,
  validateAdapterParams,
} from "./ecologits-validation";
import {
  buildEcologitsImpactProjection,
  computeEcologitsDagForRequest,
  resolveEcologitsFactors,
} from "./ecologits-projection";
import type {
  EcologitsComputationParams,
  EcologitsImpactsResult,
} from "./ecologits-types";
export {
  ECOLOGITS_METADATA,
  evaluateEcologitsMethodology,
  type EcologitsEvaluationReport,
} from "./ecologits-methodology";
export { isEcologitsRequestGranularityQualified } from "./ecologits-types";
export type {
  EcologitsComputationParams,
  EcologitsImpactsResult,
  EcologitsUsageGranularity,
} from "./ecologits-types";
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
  const batchSize = params.batchSize ?? BATCH_SIZE;
  const quantizationBits =
    params.modelQuantizationBits ?? MODEL_QUANTIZATION_BITS;
  const gpuMemoryGb = params.gpuMemoryGb ?? GPU_MEMORY;
  appendRequestMethodologyNotes(
    params,
    activeBillion,
    totalBillion,
    inputTokens,
    outputTokens,
    params.cachedTokens ?? null,
    notes,
  );
  const factors = resolveEcologitsFactors(params);
  const raw = computeEcologitsDagForRequest(params, calculableRequest, factors);
  notes.push(
    `Hypothèses de déploiement EcoLogits ${ECOLOGITS_METADATA.version} : N_GPU = ${raw.gpuRequiredCount} (mémoire requise ${roundPhysicalOutput(raw.modelRequiredMemoryGb)} Go en ${quantizationBits} bits sur GPU ${gpuMemoryGb} Go), batch_size = ${batchSize}, latence active = ${roundPhysicalOutput(raw.generationLatencySeconds)} s.`,
  );
  if (outputTokens === 0) {
    notes.push(
      "Activité texte déclarée à zéro (0 token généré, sans mesure électrique directe aux bornes) : le zéro résulte d'une déclaration utilisateur.",
    );
  }
  return buildEcologitsImpactProjection(params, raw, factors, calculableRequest, notes, warnings);
}
