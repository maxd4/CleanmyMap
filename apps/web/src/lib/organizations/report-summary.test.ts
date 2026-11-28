import { describe, expect, it } from "vitest";
import { sumKnown, summarizeOrganizationReport } from "./report-summary";
describe("organization report coverage", () => {
  it("distinguishes unknown from zero", () => {
    expect(sumKnown([null, undefined])).toEqual({value:null,known:0,total:2,coverage:0});
    expect(sumKnown([0,null])).toEqual({value:0,known:1,total:2,coverage:0.5});
  });
  it("sums only valid available observations", () => {
    expect(sumKnown([2,3,null,NaN,-1])).toEqual({value:5,known:2,total:5,coverage:0.4});
  });
  it("does not invent metrics for an empty perimeter", () => {
    expect(sumKnown([])).toEqual({value:null,known:0,total:0,coverage:null});
  });
  it("keeps collective metrics distinct and consolidates by year without inventing people or hours", () => {
    const summary = summarizeOrganizationReport([
      { date: "2025-12-31", massKg: 0, impactMassKg: 0, massCalculatedKg: null, massSource: "declared", butts: 4, participations: 3, durationMinutes: 60, collectorsCount: 2, collectorsCountProvenance: "user_confirmed", wasteCategories: ["plastic"], wasteBreakdown: { plastic: 1.5 }, placeType: "park" },
      { date: "2026-01-01", massKg: null, impactMassKg: null, massCalculatedKg: null, massSource: null, butts: null, participations: null, durationMinutes: null },
    ]);
    expect(summary.massDeclaredKg).toMatchObject({ value: 0, known: 1, total: 2, coverage: 0.5 });
    expect(summary.massCalculatedKg).toMatchObject({ value: null, known: 0, total: 2, coverage: 0 });
    expect(summary.participationsCumulative.value).toBe(3);
    expect(summary.uniquePeople.value).toBeNull();
    expect(summary.individualHoursDemonstrated.value).toBeNull();
    expect(summary.actionDurationMinutes.value).toBe(60);
    expect(summary.annual["2025"]?.actions).toBe(1);
    expect(summary.wasteCategories.counts).toEqual({ plastic: 1 });
    expect(summary.wasteBreakdownKg.plastic).toMatchObject({ value: 1.5, known: 1, total: 2, coverage: 0.5 });
  });
});
