import { roundPhysicalOutput } from "./physical-rounding";
import {
  resolveElectricityFactorForRegion,
  resolveIndirectWaterFactorForRegion,
  type EnvironmentalDataQualityDiagnostic,
} from "./scientific-registry";
import { ECOLOGITS_METADATA, computeEcoLogitsDag } from "./ecologits-methodology";
import type { EcologitsComputationParams, EcologitsImpactsResult } from "./ecologits-types";

type ResolvedFactors = {
  electricityFactor: ReturnType<typeof resolveElectricityFactorForRegion>;
  waterFactor: ReturnType<typeof resolveIndirectWaterFactorForRegion>;
  hasElectricityFactor: boolean;
  hasIndirectWaterFactor: boolean;
  directWue: number;
  hasDirectWue: boolean;
};

type CalculatedImpacts = ReturnType<typeof computeEcoLogitsDag>;
type ValidatedRequest = {
  activeBillion: number;
  totalBillion: number;
  inputTokens: number;
  outputTokens: number;
};

export function resolveEcologitsFactors(params: EcologitsComputationParams): ResolvedFactors {
  const electricityFactor = resolveElectricityFactorForRegion(params.region, params.electricityFactorId);
  const waterFactor = resolveIndirectWaterFactorForRegion(params.region);
  return {
    electricityFactor,
    waterFactor,
    hasElectricityFactor: electricityFactor !== null
      && typeof electricityFactor.value === "number"
      && Number.isFinite(electricityFactor.value)
      && electricityFactor.value >= 0,
    hasIndirectWaterFactor: waterFactor !== null
      && typeof waterFactor.value === "number"
      && Number.isFinite(waterFactor.value)
      && waterFactor.value >= 0,
    directWue: params.datacenterWue ?? 0,
    hasDirectWue: params.datacenterWue !== undefined && params.datacenterWue !== null,
  };
}

export function computeEcologitsDagForRequest(
  params: EcologitsComputationParams,
  request: ValidatedRequest,
  factors: ResolvedFactors,
) {
  return computeEcoLogitsDag({
    modelActiveParameterCount: request.activeBillion,
    modelTotalParameterCount: request.totalBillion,
    outputTokenCount: request.outputTokens,
    requestLatency: params.durationSeconds ?? Number.POSITIVE_INFINITY,
    tps: params.tps ?? null,
    ttft: params.ttft ?? null,
    datacenterPue: params.pue ?? 1.15,
    datacenterWue: factors.directWue,
    ifElectricityMixAdpe: 0,
    ifElectricityMixPe: 0,
    ifElectricityMixGwp: factors.hasElectricityFactor ? factors.electricityFactor?.value ?? 0 : 0,
    ifElectricityMixWue: factors.hasIndirectWaterFactor ? factors.waterFactor?.value ?? 0 : 0,
    batchSize: params.batchSize ?? BATCH_SIZE,
    modelQuantizationBits: params.modelQuantizationBits ?? MODEL_QUANTIZATION_BITS,
    gpuMemory: params.gpuMemoryGb ?? GPU_MEMORY,
  });
}

export function buildEcologitsImpactProjection(
  params: EcologitsComputationParams,
  raw: CalculatedImpacts,
  factors: ResolvedFactors,
  request: ValidatedRequest,
  notes: string[],
  warnings: string[],
): EcologitsImpactsResult {
  const operationalGwpKgCo2e = factors.hasElectricityFactor ? roundPhysicalOutput(raw.usageGwpKgCo2e) : null;
  if (!factors.hasElectricityFactor) {
    warnings.push(`Facteur carbone électrique non disponible pour la région '${params.region ?? "UNKNOWN"}'. Émissions opérationnelles classées non calculables (NA) conformément au principe d'intégrité.`);
  }
  const embodiedGwpKgCo2e = roundPhysicalOutput(raw.embodiedGwpKgCo2e);
  const totalGwpKgCo2e = factors.hasElectricityFactor ? roundPhysicalOutput(raw.totalGwpKgCo2e) : null;
  const directWaterLiters = factors.hasDirectWue ? roundPhysicalOutput(raw.directWaterLiters) : null;
  const indirectWaterLiters = factors.hasIndirectWaterFactor ? roundPhysicalOutput(raw.indirectWaterLiters) : null;
  if (!factors.hasIndirectWaterFactor && params.region && params.region !== "UNKNOWN") {
    notes.push(`Eau indirecte non calculée pour la région '${params.region}' : aucun facteur hydrique régional compatible.`);
  }
  const totalWaterLiters = directWaterLiters !== null && indirectWaterLiters !== null
    ? roundPhysicalOutput(raw.usageWcfLiters)
    : null;
  const diagnostic = resolveDiagnostic(params, factors.hasElectricityFactor);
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
    calculationTrace: buildCalculationTrace(params, raw, factors, request, {
      operationalGwpKgCo2e,
      embodiedGwpKgCo2e,
      directWaterLiters,
      indirectWaterLiters,
    }),
  };
}

function resolveDiagnostic(params: EcologitsComputationParams, hasElectricityFactor: boolean): EnvironmentalDataQualityDiagnostic {
  if (!hasElectricityFactor) return "NOT_CALCULABLE";
  return params.architectureQualification && params.architectureQualification !== "EXTERNAL_DOCUMENTED"
    ? "PROXY_SCENARIO"
    : "DOCUMENTED_MODEL";
}

function buildCalculationTrace(
  params: EcologitsComputationParams,
  raw: CalculatedImpacts,
  factors: ResolvedFactors,
  request: ValidatedRequest,
  projection: {
    operationalGwpKgCo2e: number | null;
    embodiedGwpKgCo2e: number;
    directWaterLiters: number | null;
    indirectWaterLiters: number | null;
  },
): NonNullable<EcologitsImpactsResult["calculationTrace"]> {
  return {
    engine: ECOLOGITS_METADATA,
    architecture: buildArchitectureTrace(params, request),
    usage: buildUsageTrace(params, request),
    deployment: buildDeploymentTrace(params, raw, factors),
    factors: [
      ...buildFactorTrace(factors),
      ...(params.deploymentReference ? [{
        id: params.deploymentReference.id,
        version: params.deploymentReference.version,
        value: null,
        unit: "deployment",
        source: params.deploymentReference.source,
        role: "deployment_latency_assumption",
      }] : []),
    ],
    dagOutputs: buildDagOutputTrace(raw, projection),
  };
}

function buildArchitectureTrace(
  params: EcologitsComputationParams,
  request: ValidatedRequest,
): NonNullable<EcologitsImpactsResult["calculationTrace"]>["architecture"] {
  return {
    activeParametersBillion: request.activeBillion,
    totalParametersBillion: request.totalBillion,
    qualification: params.architectureQualification
      ?? (params.model?.ecologitsReference ? "ECOLOGITS_EXACT" : "EXTERNAL_DOCUMENTED"),
    source: params.model?.verifiableSources[0] ?? params.model?.ecologitsReference?.name ?? null,
  };
}

function buildUsageTrace(params: EcologitsComputationParams, request: ValidatedRequest) {
  return {
    inputTokens: request.inputTokens,
    outputTokens: request.outputTokens,
    cachedTokens: params.cachedTokens ?? null,
    reasoningTokensIncluded: params.reasoningTokensIncluded ?? null,
    usageGranularity: params.usageGranularity ?? null,
    requestCount: params.requestCount ?? null,
  };
}

function buildDeploymentTrace(
  params: EcologitsComputationParams,
  raw: CalculatedImpacts,
  factors: ResolvedFactors,
) {
  return {
    pue: params.pue ?? 1.15,
    batchSize: params.batchSize ?? BATCH_SIZE,
    quantizationBits: params.modelQuantizationBits ?? MODEL_QUANTIZATION_BITS,
    gpuMemoryGb: params.gpuMemoryGb ?? GPU_MEMORY,
    datacenterWue: factors.hasDirectWue ? params.datacenterWue ?? null : null,
    region: params.region ?? null,
    durationSeconds: params.durationSeconds ?? null,
    tokensPerSecond: params.tps ?? null,
    timeToFirstTokenSeconds: params.ttft ?? null,
    gpuCount: raw.gpuRequiredCount,
    modelRequiredMemoryGb: roundPhysicalOutput(raw.modelRequiredMemoryGb),
    generationLatencySeconds: roundPhysicalOutput(raw.generationLatencySeconds),
    serverEnergyKwh: roundPhysicalOutput(raw.serverEnergyKwh),
  };
}

function buildDagOutputTrace(
  raw: CalculatedImpacts,
  projection: {
    operationalGwpKgCo2e: number | null;
    embodiedGwpKgCo2e: number;
    directWaterLiters: number | null;
    indirectWaterLiters: number | null;
  },
) {
  return {
    itEnergyKwh: roundPhysicalOutput(raw.requestItEnergyKwh),
    facilityEnergyKwh: roundPhysicalOutput(raw.requestEnergyKwh),
    operationalGwpKgCo2e: projection.operationalGwpKgCo2e,
    embodiedGwpKgCo2e: projection.embodiedGwpKgCo2e,
    directWaterLiters: projection.directWaterLiters,
    indirectWaterLiters: projection.indirectWaterLiters,
    embodiedAdpeKgSbEq: round12(raw.embodiedAdpeKgSbEq),
    embodiedPeMj: roundPhysicalOutput(raw.embodiedPeMj),
  };
}

function buildFactorTrace(factors: ResolvedFactors): NonNullable<EcologitsImpactsResult["calculationTrace"]>["factors"] {
  type TraceFactor = NonNullable<EcologitsImpactsResult["calculationTrace"]>["factors"][number];
  const trace: TraceFactor[] = [
    ...(factors.electricityFactor ? [{
      id: factors.electricityFactor.id,
      version: factors.electricityFactor.version,
      value: factors.electricityFactor.value,
      unit: factors.electricityFactor.unit,
      source: factors.electricityFactor.source,
      role: "operational_grid_gwp",
    }] : []),
    ...(factors.waterFactor ? [{
      id: factors.waterFactor.id,
      version: factors.waterFactor.version,
      value: factors.waterFactor.value,
      unit: factors.waterFactor.unit,
      source: factors.waterFactor.source,
      role: "indirect_grid_water",
    }] : []),
    ...(factors.hasDirectWue ? [{
    id: "declared-datacenter-wue",
    version: "input-v1",
      value: factors.directWue,
    unit: "L/kWh_IT",
    source: "Entrée de simulation",
    role: "direct_site_water",
    }] : []),
    { id: "ecologits-usage-adpe-disabled", version: ECOLOGITS_METADATA.version, value: 0, unit: "kgSb-eq/kWh", source: ECOLOGITS_METADATA.referenceSourceUrl, role: "usage_adpe_zero_by_adapter_contract" },
    { id: "ecologits-usage-primary-energy-disabled", version: ECOLOGITS_METADATA.version, value: 0, unit: "MJ/kWh", source: ECOLOGITS_METADATA.referenceSourceUrl, role: "usage_primary_energy_zero_by_adapter_contract" },
  ];
  return trace;
}

function round12(value: number): number {
  assertFinitePhysicalValue(value, "output");
  if (value === 0) return 0;
  if (Math.abs(value) >= 1e-9 && Math.abs(value) < Number.MAX_SAFE_INTEGER / 1_000_000_000_000) {
    return Math.round(value * 1_000_000_000_000) / 1_000_000_000_000;
  }
  return Number(value.toPrecision(6));
}
import { BATCH_SIZE, GPU_MEMORY, MODEL_QUANTIZATION_BITS } from "@ecologits/ecologits.js";

function assertFinitePhysicalValue(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Résultat physique invalide (${label}) : un nombre fini >= 0 est attendu.`);
  }
}
