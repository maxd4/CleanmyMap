import { describe, expect, it } from "vitest";
import { assessEnvironmentalComparison, environmentalComparisonReasonLabel, type EnvironmentalComparisonDescriptor } from "./environmental-comparability";

const descriptor: EnvironmentalComparisonDescriptor = {
  indicatorId: "waste.mass", unit: "kg", methodVersion: "waste-declaration-v1", measurementStatus: "declared",
  periodGranularity: "rolling-days", periodDurationDays: 30, scopeKey: "organization-a:site-1",
  categoryKey: "all-waste", aggregation: "sum", value: 10, known: 2, total: 2, provenance: ["action.wasteKg"], datasetStatus: "complete",
};

describe("strict environmental comparison", () => {
  it("allows matching indicators, units, methods, measurement states and full coverage", () => {
    expect(assessEnvironmentalComparison(descriptor, { ...descriptor, value: 12 })).toEqual({ status: "comparable", reasons: [] });
  });

  it.each([
    ["unit", { unit: "g" }, "unit_mismatch"],
    ["indicator", { indicatorId: "cigarette_butts.count" }, "indicator_mismatch"],
    ["method", { methodVersion: "waste-declaration-v2" }, "method_mismatch"],
    ["measurement status", { measurementStatus: "measured" }, "measurement_status_mismatch"],
    ["period duration", { periodDurationDays: 31 }, "period_mismatch"],
    ["scope", { scopeKey: "organization-a:site-2" }, "scope_mismatch"],
    ["category", { categoryKey: "plastic" }, "category_mismatch"],
    ["aggregation", { aggregation: "mean" }, "aggregation_mismatch"],
  ] as const)("refuses incompatible %s", (_label, change, reason) => {
    expect(assessEnvironmentalComparison(descriptor, { ...descriptor, ...change }).reasons).toContain(reason);
  });

  it("distinguishes unknown and zero denominators from explicit measured zero", () => {
    expect(assessEnvironmentalComparison(descriptor, { ...descriptor, known: null }).reasons).toContain("denominator_unknown");
    expect(assessEnvironmentalComparison(descriptor, { ...descriptor, known: 0, total: 0 }).reasons).toContain("denominator_zero");
    expect(assessEnvironmentalComparison({ ...descriptor, value: 0 }, { ...descriptor, value: 0 }).status).toBe("comparable");
  });

  it("refuses partial coverage, missing values and missing provenance", () => {
    const result = assessEnvironmentalComparison(descriptor, { ...descriptor, known: 1, total: 2, value: null, provenance: [] });
    expect(result.reasons).toEqual(expect.arrayContaining(["coverage_insufficient", "value_unavailable", "provenance_unknown"]));
  });

  it("reports unknown method, period, scope, category and aggregation separately", () => {
    const result = assessEnvironmentalComparison(descriptor, {
      ...descriptor, methodVersion: null, periodDurationDays: null, scopeKey: null, categoryKey: null, aggregation: null,
    });
    expect(result.reasons).toEqual(expect.arrayContaining([
      "method_unknown", "period_unknown", "scope_unknown", "category_unknown", "aggregation_unknown",
    ]));
  });

  it("provides localized exact reasons", () => {
    expect(environmentalComparisonReasonLabel("method_mismatch", "fr")).toBe("méthodes ou versions différentes");
    expect(environmentalComparisonReasonLabel("method_mismatch", "en")).toBe("methods or versions differ");
  });
});
