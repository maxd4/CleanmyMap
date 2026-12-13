import { describe, expect, it } from "vitest";
import { projectOpenAiLowEnergyDirectWaterReference, projectOpenAiWaterQueryReference } from "./openai-water-reference";
import { getScientificFactor } from "./scientific-registry";

const low = {
  scenario: "low" as const,
  executionEnvironment: "cloud_api" as const,
  physicalTotals: { itEnergyKwh: 0.06, directWaterLiters: null },
};

describe("OpenAI 2026 water references", () => {
  it("preserves source statistics and units for a million complete interactions", () => {
    const reference = projectOpenAiWaterQueryReference(1_000_000, "US");
    expect(reference.qualification).toBe("PROXY_SCENARIO");
    expect(reference.statistics.map(({ statistic }) => statistic)).toEqual(["median", "mean", "p90"]);
    expect(reference.statistics.map(({ totalEnergy }) => totalEnergy.kWhPerQuery * 1000)).toEqual([0.33, 2.9, 2.7]);
    expect(reference.statistics.map(({ totalEnergy }) => totalEnergy.kWh)).toEqual([330, 2900, 2700]);
    const columns = ["direct", "indirect", "indirectNoHydro"] as const;
    const expected = [[2, 970, 1000], [910, 11000, 11000], [550, 5700, 4900]];
    columns.forEach((column, i) => reference.statistics.forEach((row, j) => {
      expect(row[column].liters).toBeCloseTo(expected[i]![j]!);
      expect(getScientificFactor(row[column].factorId, row[column].factorVersion).unit).toBe("L/query");
    }));
    expect(reference).not.toHaveProperty("totalWaterLiters");
  });

  it.each(["UNKNOWN", "FR"] as const)("keeps US references NA in %s", (region) => {
    const rows = projectOpenAiWaterQueryReference(1000, region).statistics;
    expect(rows[0]!.direct.liters).toBeCloseTo(0.002);
    for (const row of rows) {
      expect(row.indirect.liters).toBeNull();
      expect(row.indirect.litersPerQuery).toBeNull();
      expect(row.indirectNoHydro.liters).toBeNull();
    }
  });

  it("distinguishes missing count from declared zero", () => {
    const missing = projectOpenAiWaterQueryReference(null, "US").statistics[0]!;
    expect(missing.totalEnergy.kWh).toBeNull();
    expect(missing.totalEnergy.kWhPerQuery).toBeCloseTo(0.00033);
    expect(missing.direct.liters).toBeNull();
    expect(missing.direct.litersPerQuery).toBeCloseTo(0.000002);
    const zero = projectOpenAiWaterQueryReference(0, "US").statistics[0]!;
    expect(zero.totalEnergy.kWh).toBe(0);
    expect(zero.direct.liters).toBe(0);
    expect(zero.indirect.liters).toBe(0);
  });

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("rejects invalid counts: %s", (count) => {
    expect(() => projectOpenAiWaterQueryReference(count, "US")).toThrow();
  });

  it("derives a fleet mean water intensity and applies it to the low IT energy, not site energy", () => {
    const reference = projectOpenAiLowEnergyDirectWaterReference(low)!;
    expect(reference.litersPerKwhIt).toBeCloseTo(0.388, 12);
    expect(reference.liters).toBeCloseTo(0.02328, 12);
    expect(reference.factors.map(({ id }) => id)).toEqual(["openai-inference-water-direct-mean-2026", "openai-inference-it-energy-mean-2026"]);
    expect(low.physicalTotals.directWaterLiters).toBeNull();
  });

  it.each([0, 1])("never replaces known direct water: %s", (directWaterLiters) => {
    expect(projectOpenAiLowEnergyDirectWaterReference({ ...low, physicalTotals: { ...low.physicalTotals, directWaterLiters } })).toBeNull();
  });

  it.each([null, -1, NaN, Infinity])("does not infer missing or invalid IT energy: %s", (itEnergyKwh) => {
    expect(projectOpenAiLowEnergyDirectWaterReference({ ...low, physicalTotals: { itEnergyKwh, directWaterLiters: null } })).toBeNull();
  });

  it("preserves a zero IT scenario, refuses local or non-low cases", () => {
    expect(projectOpenAiLowEnergyDirectWaterReference({ ...low, physicalTotals: { itEnergyKwh: 0, directWaterLiters: null } })?.liters).toBe(0);
    expect(projectOpenAiLowEnergyDirectWaterReference({ ...low, executionEnvironment: "local_device" })).toBeNull();
    expect(projectOpenAiLowEnergyDirectWaterReference({ ...low, scenario: "central" })).toBeNull();
    expect(projectOpenAiLowEnergyDirectWaterReference({ ...low, scientificTrace: { infrastructure: { executionEnvironment: "MIXED" } } })).toBeNull();
  });
});
