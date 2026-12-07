import type { AiModelArchitectureScenario } from "./model-catalog";
import type { EcologitsImpactsResult } from "./ecologits-adapter";
import { getScientificFactor, resolveElectricityFactorForRegion, type EnvironmentalDataQualityDiagnostic } from "./scientific-registry";
import type { AccountingRegion, AiFootprintScientificTrace, EnergyScenario, PersonalAiFootprintEstimate, PersonalAiFootprintInput } from "./personal-ai-estimator.types";

export const TRACE_FACTOR_INDICATORS: Readonly<Record<string, readonly string[]>> = {
  generic_fallback_it_energy_kwh_per_million_tokens: ["itEnergyKwh", "facilityEnergyKwh"],
  partial_lca_overhead_fraction: ["partialLcaKgCo2e"],
  operational_grid_gwp_kgco2e_per_kwh: ["operationalKgCo2e", "partialLcaKgCo2e"],
  operational_grid_gwp: ["operationalKgCo2e", "partialLcaKgCo2e"],
  indirect_grid_water_l_per_kwh: ["indirectWaterLiters", "totalWaterLiters"],
  indirect_grid_water: ["indirectWaterLiters", "totalWaterLiters"],
  direct_site_water_l_per_kwh_it: ["directWaterLiters", "totalWaterLiters"],
  direct_site_water: ["directWaterLiters", "totalWaterLiters"],
  embodied_gwp: ["embodiedKgCo2e", "partialLcaKgCo2e"],
  embodied_primary_energy: ["primaryEnergyMj"],
  embodied_abiotic_depletion: ["abioticDepletionKgSbEq"],
};

export function qualifyAppliedFactors(
  factors: readonly AiFootprintScientificTrace["factors"][number][],
  totals: PersonalAiFootprintEstimate["physicalTotals"],
): AiFootprintScientificTrace["factors"] {
  return factors.flatMap((factor) => {
    const appliedToIndicators = (TRACE_FACTOR_INDICATORS[factor.role] ?? [])
      .filter((indicator) => totals[indicator as keyof typeof totals] != null);
    return appliedToIndicators.length ? [{ ...factor, appliedToIndicators }] : [];
  });
}

function findTraceFactorRecord(id: string) {
  try { return getScientificFactor(id); } catch { return null; }
}

export function resolveTraceMethod(params: {
  textDiagnostic: EnvironmentalDataQualityDiagnostic;
  usedOfficialEcologitsFormula: boolean;
  architectureScenario?: AiModelArchitectureScenario;
  totals: PersonalAiFootprintEstimate["physicalTotals"];
}): AiFootprintScientificTrace["method"] {
  const { textDiagnostic, usedOfficialEcologitsFormula, architectureScenario, totals } = params;
  if (textDiagnostic === "MEASURED" || textDiagnostic === "DECLARED") return "MEASURED";
  if (usedOfficialEcologitsFormula) {
    if (architectureScenario?.evidence === "VALIDATED_EQUIVALENCE") return "CLEANMYMAP_EQUIVALENCE";
    if (architectureScenario?.evidence === "ECOLOGITS_ESTIMATE" || architectureScenario?.evidence === "CMM_HYPOTHESIS") return "ECOLOGITS_ESTIMATED_ARCHITECTURE";
    return "ECOLOGITS_DOCUMENTED_ARCHITECTURE";
  }
  return totals.itEnergyKwh !== null || totals.localWallEnergyKwh != null ? "GENERIC_FALLBACK" : "UNAVAILABLE";
}

export function resolveTraceQualification(value: EnvironmentalDataQualityDiagnostic): AiFootprintScientificTrace["qualification"] {
  if (value === "MEASURED") return "OBSERVED";
  if (value === "DECLARED") return "DECLARED";
  if (value === "DOCUMENTED_MODEL") return "DERIVED";
  return value === "PROXY_SCENARIO" ? "PROXY" : "NA";
}

export function buildTraceFactors(params: {
  input: PersonalAiFootprintInput;
  scenario: EnergyScenario;
  region: AccountingRegion;
  method: AiFootprintScientificTrace["method"];
  activityCount: number | null;
  totals: PersonalAiFootprintEstimate["physicalTotals"];
  ecologitsCalculationTrace?: EcologitsImpactsResult["calculationTrace"];
}): AiFootprintScientificTrace["factors"] {
  const { input, scenario, region, method, activityCount, totals, ecologitsCalculationTrace } = params;
  const factors: AiFootprintScientificTrace["factors"][number][] = [];
  const addFactor = (id: string, role: string, fallbackValue?: number) => {
    const record = getScientificFactor(id);
    factors.push({ id: record.id, version: record.version, value: record.value ?? fallbackValue ?? null, unit: record.unit, source: record.source, sourceUrls: record.sourceUrls, proofStatus: record.value === null && fallbackValue !== undefined ? "ASSUMPTION" : record.proofStatus, role, appliedToIndicators: [] });
  };
  if (ecologitsCalculationTrace) {
    for (const factor of ecologitsCalculationTrace.factors) {
      const sourceFactor = findTraceFactorRecord(factor.id);
      factors.push({ ...factor, sourceUrls: sourceFactor?.sourceUrls.length ? sourceFactor.sourceUrls : [factor.source], proofStatus: factor.id === "declared-datacenter-wue" ? "DECLARED" : sourceFactor?.proofStatus ?? (factor.value === null ? "NA" : "DERIVED"), appliedToIndicators: [] });
    }
  } else {
    if (method === "GENERIC_FALLBACK" && activityCount !== null) {
      const genericFactorId = scenario === "low" ? "ai-inference-energy-scenario-low-v1" : scenario === "high" ? "ai-inference-energy-scenario-high-v1" : "ai-inference-energy-scenario-central-v1";
      addFactor(genericFactorId, "generic_fallback_it_energy_kwh_per_million_tokens", 0.30);
      addFactor("ai-partial-lca-overhead-v1", "partial_lca_overhead_fraction", 0.30);
    }
    const gridFactor = resolveElectricityFactorForRegion(region, input.electricityFactorId);
    if (gridFactor) addFactor(gridFactor.id, "operational_grid_gwp_kgco2e_per_kwh");
    if (region === "US") addFactor("water-indirect-datacenter-us-2024", "indirect_grid_water_l_per_kwh");
    if (typeof input.datacenterWue === "number") factors.push({ id: "declared-datacenter-wue", version: "input-v1", value: input.datacenterWue, unit: "L/kWh_IT", source: "Entrée de simulation", sourceUrls: [], proofStatus: "DECLARED", role: "direct_site_water_l_per_kwh_it", appliedToIndicators: [] });
  }
  return qualifyAppliedFactors(factors, totals);
}

export function buildTraceEquations(
  method: AiFootprintScientificTrace["method"],
  indicatorIds: readonly string[],
): AiFootprintScientificTrace["equations"] {
  if (["ECOLOGITS_DOCUMENTED_ARCHITECTURE", "ECOLOGITS_ESTIMATED_ARCHITECTURE", "CLEANMYMAP_EQUIVALENCE"].includes(method)) {
    return [{ id: "ecologits-official-dag-v3", expression: "EcoLogits computeLlmImpactsDag(parameters architecture, outputTokenCount, latency/TPS, PUE, WUE, grid factors, batch, quantization, GPU memory); modelled GPU + server energy; embodied server/GPU impacts amortized by the installed DAG.", indicators: indicatorIds }];
  }
  if (method === "GENERIC_FALLBACK") return [{ id: "cmm-generic-token-energy-v1", expression: "E_IT = total tokens / 1,000,000 × selected kWh/million-token factor; E_site = E_IT × PUE; operational GWP = E_site × regional grid factor; partial LCA = operational GWP × (1 + overhead).", indicators: ["itEnergyKwh", "facilityEnergyKwh", "operationalKgCo2e", "partialLcaKgCo2e"] }];
  if (method === "MEASURED") return [{ id: "qualified-energy-measurement-v1", expression: "Measured energy is retained at its declared boundary; cloud IT energy × PUE gives site energy only when boundary is IT; regional impacts use the applicable registry factor.", indicators: indicatorIds }];
  return [];
}

export function buildTraceIndicators(
  totals: PersonalAiFootprintEstimate["physicalTotals"],
  method: AiFootprintScientificTrace["method"],
  qualification: AiFootprintScientificTrace["qualification"],
  factors: AiFootprintScientificTrace["factors"],
): AiFootprintScientificTrace["indicators"] {
  const rows = {
    itEnergyKwh: [totals.itEnergyKwh, "kWh", "electricity_energy"],
    facilityEnergyKwh: [totals.facilityEnergyKwh, "kWh", "electricity_energy"],
    localWallEnergyKwh: [totals.localWallEnergyKwh ?? null, "kWh", "electricity_energy"],
    localIncrementalEnergyKwh: [totals.localIncrementalEnergyKwh ?? null, "kWh", "electricity_energy"],
    operationalKgCo2e: [totals.operationalKgCo2e, "kgCO₂e", "operational_grid_gwp_kgco2e_per_kwh"],
    embodiedKgCo2e: [totals.embodiedKgCo2e, "kgCO₂e", "embodied_gwp"],
    partialLcaKgCo2e: [totals.partialLcaKgCo2e, "kgCO₂e", ["partial_lca_overhead_fraction", "operational_grid_gwp_kgco2e_per_kwh"]],
    directWaterLiters: [totals.directWaterLiters, "L", "direct_site_water_l_per_kwh_it"],
    indirectWaterLiters: [totals.indirectWaterLiters, "L", "indirect_grid_water_l_per_kwh"],
    totalWaterLiters: [totals.totalWaterLiters, "L", ["direct_site_water_l_per_kwh_it", "indirect_grid_water_l_per_kwh"]],
    primaryEnergyMj: [totals.primaryEnergyMj ?? null, "MJ", "embodied_primary_energy"],
    abioticDepletionKgSbEq: [totals.abioticDepletionKgSbEq ?? null, "kgSb-eq", "embodied_abiotic_depletion"],
  } as const;
  const aliases: Record<string, readonly string[]> = {
    operational_grid_gwp_kgco2e_per_kwh: ["operational_grid_gwp"],
    direct_site_water_l_per_kwh_it: ["direct_site_water"],
    indirect_grid_water_l_per_kwh: ["indirect_grid_water"],
  };
  return Object.fromEntries(Object.entries(rows).map(([id, [value, unit, roles]]) => {
    const expected = new Set([...(typeof roles === "string" ? [roles] : roles), ...(typeof roles === "string" ? aliases[roles] ?? [] : [])]);
    return [id, {
      value,
      unit,
      method: value == null ? "UNAVAILABLE" : method,
      attemptedMethod: method,
      qualification: value == null ? "NA" : qualification,
      factorIds: factors.filter((factor) => expected.has(factor.role) && factor.appliedToIndicators.includes(id)).map((factor) => factor.id),
    }];
  })) as AiFootprintScientificTrace["indicators"];
}
