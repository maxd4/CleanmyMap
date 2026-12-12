import { describe, expect, it } from "vitest";
import { calculateClimateContributions, type ContributionEstimate } from "./ai-climate-contributions";

const input = (overrides: Partial<ContributionEstimate> = {}): ContributionEstimate => ({
  executionEnvironment: "cloud_api", region: "US",
  physicalTotals: { facilityEnergyKwh: 345, operationalKgCo2e: 120.75, partialLcaKgCo2e: 156.975 },
  ...overrides,
});

describe("cloud climate contributions", () => {
  it("reuses facility energy without a second PUE and calculates regional reference costs", () => {
    const result = calculateClimateContributions(input())!;
    expect(result.targets.current).toBe(120.75);
    expect(result.targets.fr).toBeCloseTo(6.9);
    expect(result.targets.us).toBeCloseTo(120.75);
    expect(result.targets.partial).toBe(156.975);
    expect(result.reduction).toBeCloseTo(94.285714);
    expect(result.costs.find(row => row.id === "goodplanet")!.amounts.current).toBeCloseTo(3.381);
    expect(result.costs.find(row => row.id === "goodplanet")!.amounts.fr).toBeCloseTo(.1932);
    expect(result.costs.find(row => row.id === "biochar")!.amounts.us).toBeCloseTo(23.9085);
    expect(result.costs.find(row => row.id === "climeworks-tech")!.amounts.partial).toBeCloseTo(78.4875);
    expect(result.carKm.fr).toBeCloseTo(6.9 / .142);
  });
  it("scales with the selected estimate rather than the previous token count", () => {
    const result = calculateClimateContributions(input({ physicalTotals: { facilityEnergyKwh: 690, operationalKgCo2e: 241.5 } }))!;
    expect(result.targets.fr).toBeCloseTo(13.8);
    expect(result.costs[0]!.amounts.current).toBeCloseTo(6.762);
    expect(result.targets.partial).toBeNull();
  });
  it("does not assign a US footprint to an unknown location", () => {
    const result = calculateClimateContributions(input({ region: "UNKNOWN", physicalTotals: { facilityEnergyKwh: 345, operationalKgCo2e: null } }))!;
    expect(result.targets.current).toBeNull();
    expect(result.targets.fr).toBeCloseTo(6.9);
    expect(result.costs[0]!.amounts.current).toBeNull();
    expect(result.costs[0]!.amounts.us).toBeCloseTo(3.381);
  });
  it("never reverse-infers energy from carbon", () => {
    const result = calculateClimateContributions(input({ physicalTotals: { facilityEnergyKwh: null, operationalKgCo2e: 8 } }))!;
    expect(result.targets.fr).toBeNull();
    expect(result.targets.us).toBeNull();
    expect(result.targets.current).toBe(8);
    expect(result.reduction).toBeNull();
  });
  it("keeps zero separate from unknown and quote-only prices", () => {
    const result = calculateClimateContributions(input({ physicalTotals: { facilityEnergyKwh: 0, operationalKgCo2e: 0, partialLcaKgCo2e: null } }))!;
    expect(result.targets.fr).toBe(0);
    expect(result.costs[0]!.amounts.fr).toBe(0);
    expect(result.costs.find(row => row.id === "label-bas-carbone")!.amounts.fr).toBeNull();
    expect(result.reduction).toBeNull();
    expect(result.carKm.current).toBe(0);
  });
  it("does not calculate the cloud comparison for local, mixed or unqualified historical data", () => {
    expect(calculateClimateContributions(input({ executionEnvironment: "local_device" }))).toBeNull();
    expect(calculateClimateContributions(input({ scientificTrace: { infrastructure: { executionEnvironment: "MIXED" } } }))).toBeNull();
    expect(calculateClimateContributions(input({ executionEnvironment: undefined }))).toBeNull();
  });
  it("rejects non-finite or negative metrics", () => {
    const result = calculateClimateContributions(input({ physicalTotals: { facilityEnergyKwh: Infinity, operationalKgCo2e: -1, partialLcaKgCo2e: NaN } }))!;
    expect(result.targets).toEqual({ current: null, fr: null, us: null, partial: null });
    expect(result.costs.every(row => Object.values(row.amounts).every(amount => amount === null))).toBe(true);
  });
  it("keeps currencies and project mechanisms distinct", () => {
    const result = calculateClimateContributions(input())!;
    expect(result.costs.find(row => row.id === "goodplanet")).toMatchObject({ currency: "EUR", kind: "AVOIDANCE" });
    expect(result.costs.find(row => row.id === "climeworks-tech")).toMatchObject({ currency: "USD", kind: "REMOVAL" });
    expect(result.costs.find(row => row.id === "label-bas-carbone")).toMatchObject({ perTonne: null, kind: "PROJECT" });
  });
});
