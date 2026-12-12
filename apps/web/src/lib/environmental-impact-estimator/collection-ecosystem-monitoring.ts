/** Optional paired observation; not a proxy for ecosystem services restored. */
export type LitterMonitoringInput = {
  sameProtocol: boolean; beforeCount: number | null; afterCount: number | null;
  areaM2: number | null; lengthM: number | null;
};
function count(value: number | null): value is number { return value !== null && Number.isSafeInteger(value) && value >= 0; }
function extent(value: number | null): value is number { return value !== null && Number.isFinite(value) && value > 0; }
export function projectLitterMonitoring(input: LitterMonitoringInput) {
  const { sameProtocol, beforeCount, afterCount, areaM2, lengthM } = input;
  if (!sameProtocol || !count(beforeCount) || !count(afterCount)) return null;
  const difference = beforeCount - afterCount;
  const finite = (n: number) => Number.isFinite(n) ? n : null;
  return {
    beforeCount, afterCount, difference,
    relativeReductionPercent: beforeCount === 0 ? null : finite(100 * difference / beforeCount),
    beforePerM2: extent(areaM2) ? finite(beforeCount / areaM2) : null,
    afterPerM2: extent(areaM2) ? finite(afterCount / areaM2) : null,
    beforePer100M: extent(lengthM) ? finite(100 * beforeCount / lengthM) : null,
    afterPer100M: extent(lengthM) ? finite(100 * afterCount / lengthM) : null,
    restoredServicesEur: null, biodiversityRecovery: null, avoidedCarbonKgCo2e: null,
  };
}
