import { describe, expect, it } from "vitest";
import {
  assessCollectionComparability,
  buildLongitudinalSeries,
  buildOrganizationLongitudinalSeries,
  type CollectionComparability,
  type LongitudinalCollection,
  type LongitudinalMeasure,
} from "./index";

const basis: CollectionComparability = {
  scopeKey: "park-north",
  plannedRouteKey: "route-a",
  completedRouteKey: "route-a",
  categorySchemeKey: "waste-v1",
  massUnit: "kg",
  countUnit: "item",
  protocolKey: "field-v1",
  durationDefinitionKey: "elapsed-minutes-v1",
  participantDefinitionKey: "present-people-v1",
  effortDefinitionKey: "individual-hours-v1",
};

const measure = (value: number | null, provenance = "field-log", status: "measured" | "estimated" | "missing" = value === null ? "missing" : "measured"): LongitudinalMeasure => ({
  value,
  status,
  provenance: value === null ? null : provenance,
});

function collection(id: string, date: string, changes: Partial<LongitudinalCollection> = {}): LongitudinalCollection {
  return {
    id,
    seriesKey: "series-a",
    date,
    comparability: basis,
    massKg: measure(10),
    wasteCount: measure(5, "count-log"),
    distanceKm: measure(2, "route-gps"),
    durationMinutes: measure(60, "timer"),
    volunteerHours: measure(4, "attendance-log"),
    categoryMassKg: { plastic: measure(6), glass: measure(4) },
    ...changes,
  };
}

describe("longitudinal collection series", () => {
  it("projects private report rows without identifiers and keeps unknown comparability dimensions explicit", () => {
    const [series] = buildOrganizationLongitudinalSeries([
      { date: "2026-01-01", massKg: 8, impactMassKg: null, massSource: "declared", butts: 3,
        participations: 2, durationMinutes: 45, individualHours: null, wasteBreakdown: null },
      { date: "2026-02-01", massKg: null, impactMassKg: null, massSource: null, butts: null,
        participations: null, durationMinutes: null, individualHours: null, wasteBreakdown: null },
    ]);
    expect(series?.collections[0]?.id).toBe("collection-1");
    expect(series?.collections[0]?.measures.massKg).toMatchObject({ value: 8, status: "estimated", provenance: "declared" });
    expect(series?.collections[1]?.measures.massKg).toMatchObject({ value: null, status: "missing" });
    expect(series?.collections[1]?.comparisonToPrevious?.status).toBe("non_comparable");
    expect(series?.breaks[0]?.reasons.some((reason) => reason.kind === "missing")).toBe(true);
  });
  it("groups by series, sorts dates, aggregates periods and preserves report provenance", () => {
    const [series] = buildLongitudinalSeries([
      collection("b", "2026-02-01", { massKg: measure(12, "weighed") }),
      collection("a", "2026-01-01"),
    ]);

    expect(series?.collections.map((item) => item.id)).toEqual(["a", "b"]);
    expect(series?.periods.monthly.map((period) => period.periodKey)).toEqual(["2026-01", "2026-02"]);
    expect(series?.periods.quarterly).toHaveLength(1);
    expect(series?.periods.annual[0]?.report.massDeclaredKg.value).toBe(22);
    expect(series?.periods.annual[0]?.massKg).toMatchObject({ value: 22, status: "measured" });
    expect(series?.periods.annual[0]?.report.provenance.massDeclaredKg.counts).toEqual({ "field-log": 1, weighed: 1 });
    expect(series?.collections[1]?.comparisonToPrevious?.massChangeKg).toMatchObject({ value: 2, status: "measured" });
    expect(series?.collections[1]?.comparisonToPrevious?.intervalDays.value).toBe(31);
  });

  it("keeps null-key collections in separate unkeyed groups and returns an empty result for no rows", () => {
    const unkeyed = buildLongitudinalSeries([
      collection("one", "2026-01-01", { seriesKey: null }),
      collection("two", "2026-01-02", { seriesKey: null }),
    ]);

    expect(unkeyed.map((series) => series.unkeyedCollectionId)).toEqual(["one", "two"]);
    expect(unkeyed.every((series) => series.collections[0]?.comparisonToPrevious === null)).toBe(true);
    expect(buildLongitudinalSeries([])).toEqual([]);
  });

  it.each([null, 0])("does not calculate normalized rates with a missing or zero distance denominator (%s)", (distance) => {
    const [series] = buildLongitudinalSeries([collection("a", "2026-01-01", { distanceKm: measure(distance) })]);

    expect(series?.collections[0]?.measures.massPerKm).toEqual({ value: null, status: "missing", provenance: "field-log" });
    expect(series?.collections[0]?.measures.wasteCountPerKm.value).toBeNull();
    expect(series?.collections[0]?.measures.massPerKm.value).toBeNull();
  });

  it.each([null, 0])("does not calculate normalized rates with a missing or zero volunteer-hour denominator (%s)", (hours) => {
    const [series] = buildLongitudinalSeries([collection("a", "2026-01-01", { volunteerHours: measure(hours) })]);

    expect(series?.collections[0]?.measures.massPerVolunteerHour.status).toBe("missing");
    expect(series?.collections[0]?.measures.massPerVolunteerHour.value).toBeNull();
    expect(series?.collections[0]?.measures.wasteCountPerVolunteerHour.value).toBeNull();
  });

  it("keeps an explicit measured zero distinct from a missing value", () => {
    const [series] = buildLongitudinalSeries([collection("a", "2026-01-01", {
      massKg: measure(0), distanceKm: measure(2),
    })]);

    expect(series?.collections[0]?.measures.massKg).toMatchObject({ value: 0, status: "measured" });
    expect(series?.collections[0]?.measures.massPerKm).toMatchObject({ value: 0, status: "measured" });
  });

  it("marks partial period sums as estimated and retains coverage from report-summary", () => {
    const [series] = buildLongitudinalSeries([
      collection("a", "2026-01-01", { massKg: measure(10, "field-log", "estimated") }),
      collection("b", "2026-01-02", { massKg: measure(null) }),
    ]);

    expect(series?.periods.annual[0]?.report.massDeclaredKg).toMatchObject({ value: 10, known: 1, total: 2, coverage: 0.5 });
    expect(series?.periods.annual[0]?.massKg).toMatchObject({ value: 10, status: "estimated" });
    expect(series?.periods.annual[0]?.report.provenance.massDeclaredKg.coverage).toBe(0.5);
    expect(series?.periods.annual[0]?.massPerKm.status).toBe("non_comparable");
  });

  it("reports category shares only when every category denominator is present and positive", () => {
    const [complete] = buildLongitudinalSeries([collection("a", "2026-01-01")]);
    const [incomplete] = buildLongitudinalSeries([collection("b", "2026-01-01", {
      categoryMassKg: { plastic: measure(6), glass: measure(null) },
    })]);
    const [zero] = buildLongitudinalSeries([collection("c", "2026-01-01", {
      categoryMassKg: { plastic: measure(0), glass: measure(0) },
    })]);

    expect(complete?.collections[0]?.measures.categoryShares.plastic).toMatchObject({ value: 0.6, status: "measured" });
    expect(incomplete?.collections[0]?.measures.categoryShares.plastic).toMatchObject({ value: null, status: "missing" });
    expect(zero?.collections[0]?.measures.categoryShares.glass).toMatchObject({ value: null, status: "missing" });
  });

  it.each([
    ["completedRouteKey", "route-b"],
    ["protocolKey", "field-v2"],
    ["scopeKey", "park-south"],
    ["categorySchemeKey", "waste-v2"],
    ["massUnit", "g"],
    ["countUnit", "bag"],
    ["durationDefinitionKey", "active-minutes-v2"],
    ["participantDefinitionKey", "collectors-only-v1"],
    ["effortDefinitionKey", "weighted-units-v2"],
  ] as const)("detects a changed %s and blocks temporal comparisons", (dimension, value) => {
    const first = collection("a", "2026-01-01");
    const second = collection("b", "2026-02-01", {
      comparability: { ...basis, [dimension]: value },
    });

    expect(assessCollectionComparability(first, second).status).toBe("non_comparable");
    const [series] = buildLongitudinalSeries([first, second]);
    expect(series?.breaks).toHaveLength(1);
    expect(series?.collections[1]?.comparisonToPrevious?.massChangeKg).toMatchObject({ value: null, status: "non_comparable" });
    expect(series?.collections[1]?.comparisonToPrevious?.intervalDays.value).toBe(31);
  });

  it("detects a planned route not completed and missing comparison dimensions", () => {
    const first = collection("a", "2026-01-01");
    const second = collection("b", "2026-02-01", {
      comparability: { ...basis, plannedRouteKey: "route-planned", completedRouteKey: "route-done" },
    });
    const third = collection("c", "2026-03-01", {
      comparability: { ...basis, protocolKey: null },
    });

    expect(assessCollectionComparability(first, second).breaks).toContainEqual({
      dimension: "route_execution", kind: "planned_route_not_completed",
    });
    expect(assessCollectionComparability(second, third).breaks.some((item) => item.kind === "missing")).toBe(true);
  });

  it("uses missing status when the previous mass makes percentage change undefined", () => {
    const [series] = buildLongitudinalSeries([
      collection("zero", "2026-01-01", { massKg: measure(0) }),
      collection("next", "2026-01-02", { massKg: measure(Number.MAX_VALUE) }),
    ]);

    expect(series?.collections[1]?.comparisonToPrevious?.massChangePercent).toMatchObject({ value: null, status: "missing" });
    expect(series?.collections[1]?.comparisonToPrevious?.massChangeKg.value).toBe(Number.MAX_VALUE);
  });

  it("rejects malformed dates instead of fabricating period keys", () => {
    expect(() => buildLongitudinalSeries([collection("bad", "2026-02-30")])).toThrow("Invalid collection date: bad");
  });
});
