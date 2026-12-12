import { describe, expect, it } from "vitest";
import { projectLitterMonitoring, type LitterMonitoringInput } from "./collection-ecosystem-monitoring";
const base: LitterMonitoringInput = { sameProtocol: true, beforeCount: 120, afterCount: 30, areaM2: 60, lengthM: 200 };
describe("paired local pollution observations", () => {
  it("calculates densities and signed changes on the same perimeter", () => {
    expect(projectLitterMonitoring(base)).toMatchObject({ difference: 90, relativeReductionPercent: 75, beforePerM2: 2, afterPerM2: .5, beforePer100M: 60, afterPer100M: 15, restoredServicesEur: null, biodiversityRecovery: null, avoidedCarbonKgCo2e: null });
  });
  it("requires paired whole counts and explicit comparability", () => {
    expect(projectLitterMonitoring({ ...base, sameProtocol: false })).toBeNull();
    for (const beforeCount of [null, -1, .5, Infinity, NaN]) expect(projectLitterMonitoring({ ...base, beforeCount })).toBeNull();
    expect(projectLitterMonitoring({ ...base, afterCount: null })).toBeNull();
  });
  it("retains zero baseline and deterioration without false percentages", () => {
    expect(projectLitterMonitoring({ ...base, beforeCount: 0, afterCount: 10 })).toMatchObject({ difference: -10, relativeReductionPercent: null });
    expect(projectLitterMonitoring({ ...base, beforeCount: 10, afterCount: 20 })).toMatchObject({ difference: -10, relativeReductionPercent: -100 });
    expect(projectLitterMonitoring({ ...base, beforeCount: 0, afterCount: 0 })).toMatchObject({ difference: 0, relativeReductionPercent: null });
  });
  it("never estimates density from missing or invalid extents", () => {
    for (const areaM2 of [null, 0, -1, Infinity, NaN]) expect(projectLitterMonitoring({ ...base, areaM2 })?.beforePerM2).toBeNull();
    expect(projectLitterMonitoring({ ...base, lengthM: null })?.beforePer100M).toBeNull();
    expect(projectLitterMonitoring({ ...base, areaM2: Number.MIN_VALUE })?.beforePerM2).toBeNull();
  });
});
