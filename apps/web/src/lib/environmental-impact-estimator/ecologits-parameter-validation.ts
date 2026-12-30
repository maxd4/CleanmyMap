import type { EcologitsComputationParams } from "./ecologits-types";

function finiteNonNegative(value: number | null | undefined, name: string): void {
  if (value === undefined || value === null) return;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Paramètre invalide '${name}' : un nombre fini >= 0 est attendu.`);
  }
}

function integerNonNegative(value: number | null | undefined, name: string): void {
  finiteNonNegative(value, name);
  if (value !== undefined && value !== null && !Number.isInteger(value)) {
    throw new Error(`Paramètre invalide '${name}' : un entier >= 0 est attendu.`);
  }
}

function positiveFinite(value: number | null | undefined, name: string): void {
  if (value !== undefined && value !== null
    && (typeof value !== "number" || !Number.isFinite(value) || value <= 0)) {
    throw new Error(`Paramètre invalide '${name}' : un nombre fini > 0 est attendu.`);
  }
}

function validateUsageInputs(params: EcologitsComputationParams): void {
  integerNonNegative(params.inputTokens, "inputTokens");
  integerNonNegative(params.outputTokens, "outputTokens");
  integerNonNegative(params.cachedTokens, "cachedTokens");
  integerNonNegative(params.reasoningTokensIncluded, "reasoningTokensIncluded");
  integerNonNegative(params.requestCount, "requestCount");
  finiteNonNegative(params.durationSeconds, "durationSeconds");
  finiteNonNegative(params.datacenterWue, "datacenterWue");
  finiteNonNegative(params.ttft, "ttft");
  positiveFinite(params.tps, "tps");
}

function validateArchitectureInputs(params: EcologitsComputationParams): void {
  positiveFinite(params.customActiveParametersBillion, "customActiveParametersBillion");
  positiveFinite(params.customTotalParametersBillion, "customTotalParametersBillion");
  const active = params.customActiveParametersBillion;
  const total = params.customTotalParametersBillion;
  if (typeof active === "number" && typeof total === "number" && active > total) {
    throw new Error("Architecture personnalisée incohérente : 'customActiveParametersBillion' ne peut pas dépasser 'customTotalParametersBillion'.");
  }
}

function validateHardwareInputs(params: EcologitsComputationParams): void {
  positiveFinite(params.modelQuantizationBits, "modelQuantizationBits");
  positiveFinite(params.gpuMemoryGb, "gpuMemoryGb");
  if (params.batchSize !== undefined && params.batchSize !== null
    && (typeof params.batchSize !== "number" || !Number.isFinite(params.batchSize)
      || !Number.isInteger(params.batchSize) || params.batchSize < 1)) {
    throw new Error("Paramètre invalide 'batchSize' : un entier >= 1 est attendu.");
  }
}

function validateFacilityInputs(params: EcologitsComputationParams): void {
  if (params.pue !== undefined && (typeof params.pue !== "number"
    || !Number.isFinite(params.pue) || params.pue < 1 || params.pue > 5)) {
    throw new Error("Paramètre invalide 'pue' : un nombre fini dans [1.0, 5.0] est attendu.");
  }
}

function validateTokenRelationships(params: EcologitsComputationParams): void {
  if (typeof params.cachedTokens === "number" && params.cachedTokens > 0
    && (typeof params.inputTokens !== "number" || params.cachedTokens > params.inputTokens)) {
    throw new Error("Déclaration incohérente : 'cachedTokens' est un sous-ensemble de 'inputTokens' (inputTokens requis et cachedTokens <= inputTokens).");
  }
  if (typeof params.reasoningTokensIncluded === "number" && params.reasoningTokensIncluded > 0
    && (typeof params.outputTokens !== "number" || params.reasoningTokensIncluded > params.outputTokens)) {
    throw new Error("Déclaration incohérente : 'reasoningTokensIncluded' est un sous-ensemble de 'outputTokens' (outputTokens requis et reasoningTokensIncluded <= outputTokens).");
  }
}

function validateRequestCountRelationship(params: EcologitsComputationParams): void {
  const hasTokens = (params.outputTokens ?? 0) > 0 || (params.inputTokens ?? 0) > 0;
  if (params.requestCount === 0 && hasTokens) {
    throw new Error("Déclaration incohérente : 'requestCount' ne peut pas être 0 lorsqu'une activité de tokens est déclarée.");
  }
}

export function validateAdapterParams(params: EcologitsComputationParams): void {
  validateUsageInputs(params);
  validateArchitectureInputs(params);
  validateHardwareInputs(params);
  validateFacilityInputs(params);
  validateTokenRelationships(params);
  validateRequestCountRelationship(params);
}
