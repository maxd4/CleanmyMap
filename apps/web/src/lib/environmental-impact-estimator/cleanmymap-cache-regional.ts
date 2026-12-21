import { getScientificFactor, resolveElectricityFactorForRegion, resolveIndirectWaterFactorForRegion, type ScientificFactorRegion } from "./scientific-registry";
import { projectCacheEnergy } from "./cleanmymap-cache-energy";
import { tokenCount } from "./cleanmymap-token-split";
export type CacheRegion = ScientificFactorRegion;
export type CacheInfrastructure = { region: CacheRegion; pue: number | null; wue: number | null };
export function projectRegionalCacheEnergy(gpuJ: number, serverJ: number, infra: CacheInfrastructure) {
  const e = projectCacheEnergy(gpuJ, serverJ, infra.pue);
  return { ...e, ...regionalImpacts(e.itEnergyKwh, e.facilityEnergyKwh, infra) };
}
function regionalImpacts(it: number | null, facility: number | null, infra: CacheInfrastructure) {
  if (infra.wue !== null && (!Number.isFinite(infra.wue) || infra.wue < 0)) throw new Error("INVALID_WUE");
  const fr = getScientificFactor("electricity-fr-rte-consumption-2025", "2025.1");
  const us = getScientificFactor("electricity-us-egrid-2024", "2024.1");
  const grid = resolveElectricityFactorForRegion(infra.region);
  const water = resolveIndirectWaterFactorForRegion(infra.region);
  const product = (a: number | null, b: number | null) => {
    if (a === null || b === null) return null;
    const value = a * b;
    if (!Number.isFinite(value) || value < 0) throw new Error("INVALID_PHYSICAL_RESULT");
    return value;
  };
  const franceKgCo2e = product(facility, fr.value);
  const usaKgCo2e = product(facility, us.value);
  return { franceKgCo2e, usaKgCo2e,
    operationalKgCo2e: product(facility, grid?.value ?? null),
    directWaterLiters: product(it, infra.wue), indirectWaterLiters: product(facility, water?.value ?? null),
    factors: [...new Map([fr, us, grid, water].filter(f => f !== null).map(f => [f.id, { id: f.id, version: f.version }])).values()] };
}
/** Historical uniform reference, not a result of the cache model. */
export function estimateUnsplitTokens(total: number, level: "low" | "central" | "high", infra: CacheInfrastructure) {
  tokenCount(total);
  const factor = getScientificFactor(`ai-inference-energy-scenario-${level}-v1`, "2026.05-v1");
  if (infra.pue !== null && (!Number.isFinite(infra.pue) || infra.pue < 1 || infra.pue > 5)) throw new Error("INVALID_PUE");
  const itEnergyKwh = factor.value === null ? null : total / 1e6 * factor.value;
  const facilityEnergyKwh = itEnergyKwh === null || infra.pue === null ? null : itEnergyKwh * infra.pue;
  return { gpuKwh: null, itEnergyKwh, facilityEnergyKwh, ...regionalImpacts(itEnergyKwh, facilityEnergyKwh, infra), energyFactor: { id: factor.id, version: factor.version } };
}
