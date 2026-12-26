import { describe, expect, it } from "vitest";
import type { ActionDataContract } from "@/lib/actions/data-contract";
import {
  filterReportGenerationContracts,
  getReportGenerationPeriodDateBounds,
  getReportGenerationPeriodBounds,
  filterReportCommunityEventsByPeriod,
  isReportGenerationDateInPeriod,
  isValidReportGenerationPeriodSelection,
} from "./generation-period";

function contractAt(
  observedAt: string,
  id: string,
  status: "approved" | "pending" = "approved",
): ActionDataContract {
  return { id, status, dates: { observedAt } } as ActionDataContract;
}

describe("report generation period", () => {
  const now = new Date("2026-08-31T12:00:00.000Z");

  it("uses six rolling UTC calendar months through now and excludes rows outside it", () => {
    const contracts = [
      contractAt("2026-02-27T23:59:59.999Z", "before-period"),
      contractAt("2026-02-28T00:00:00.000Z", "at-floor"),
      contractAt("2026-06-30T23:59:59.999Z", "inside-period"),
      contractAt("2026-08-31T12:00:00.000Z", "at-ceiling"),
      contractAt("2026-08-31T12:00:00.001Z", "after-period"),
      contractAt("not-a-date", "invalid"),
      contractAt("2026-06-01T00:00:00.000Z", "pending", "pending"),
    ];

    expect(
      filterReportGenerationContracts(contracts, "six_months", now).map((contract) => contract.id),
    ).toEqual(["at-floor", "inside-period", "at-ceiling"]);
  });

  it("resolves legacy six-month bounds as rolling UTC dates with end-of-month clamping", () => {
    expect(getReportGenerationPeriodDateBounds({ id: "six_months" }, new Date("2026-03-01T12:00:00.000Z"))).toEqual({
      from: "2025-09-01",
      to: "2026-03-01",
    });
    expect(getReportGenerationPeriodDateBounds({ id: "six_months" }, new Date("2026-12-31T12:00:00.000Z"))).toEqual({
      from: "2026-06-30",
      to: "2026-12-31",
    });
  });

  it("starts the current-year period at 1 January UTC across a year boundary", () => {
    const contracts = [
      contractAt("2025-12-31T23:59:59.999Z", "last-year"),
      contractAt("2026-01-01T00:00:00.000Z", "new-year"),
      contractAt("2026-08-31T12:00:00.000Z", "today"),
    ];

    expect(
      filterReportGenerationContracts(contracts, "current_year", now).map((contract) => contract.id),
    ).toEqual(["new-year", "today"]);
  });

  it("keeps every valid approved date up to now for full history", () => {
    const contracts = [
      contractAt("2020-01-01T00:00:00.000Z", "old"),
      contractAt("2026-08-31T12:00:00.000Z", "today"),
      contractAt("2026-09-01T00:00:00.000Z", "future"),
      contractAt("invalid", "invalid"),
    ];

    expect(
      filterReportGenerationContracts(contracts, "full_history", now).map((contract) => contract.id),
    ).toEqual(["old", "today"]);
  });

  it("exposes rolling six-month bounds without lexical date comparisons", () => {
    expect(getReportGenerationPeriodBounds("six_months", now)).toEqual({
      lowerBound: Date.parse("2026-02-28T00:00:00.000Z"),
      upperBound: now.getTime(),
    });
    expect(getReportGenerationPeriodBounds("current_year", now).lowerBound).toBe(
      Date.parse("2026-01-01T00:00:00.000Z"),
    );
    expect(getReportGenerationPeriodBounds("full_history", now).lowerBound).toBeNull();
  });

  it("supports the added rolling windows", () => {
    const contracts = [
      contractAt("2026-05-30T12:00:00.000Z", "outside-three-months"),
      contractAt("2026-05-31T00:00:00.000Z", "at-three-month-floor"),
      contractAt("2026-08-31T12:00:00.000Z", "today"),
    ];

    expect(
      filterReportGenerationContracts(contracts, "three_months", now).map((contract) => contract.id),
    ).toEqual(["at-three-month-floor", "today"]);
    expect(getReportGenerationPeriodBounds("twelve_months", now).lowerBound).toBe(
      Date.parse("2025-08-31T00:00:00.000Z"),
    );
  });

  it("treats custom bounds as inclusive UTC civil dates and rejects reversed dates", () => {
    const selection = { id: "custom_range" as const, from: "2026-08-01", to: "2026-08-31" };
    const contracts = [
      contractAt("2026-07-31T23:59:59.999Z", "outside"),
      contractAt("2026-08-01T00:00:00.000Z", "from"),
      contractAt("2026-08-31T23:59:59.999Z", "to"),
      contractAt("2026-09-01T00:00:00.000Z", "future"),
    ];

    expect(filterReportGenerationContracts(contracts, selection, now).map((contract) => contract.id)).toEqual([
      "from",
      "to",
    ]);
    expect(() => getReportGenerationPeriodDateBounds(selection, now)).not.toThrow();
    expect(() => getReportGenerationPeriodDateBounds(
      { id: "custom_range", from: "2026-09-01", to: "2026-08-01" },
      now,
    )).toThrow(RangeError);
  });

  it("clamps rolling month subtraction to the last valid UTC day across a leap year", () => {
    const leapYearNow = new Date("2024-08-31T12:00:00.000Z");
    expect(getReportGenerationPeriodBounds("six_months", leapYearNow)).toEqual({
      lowerBound: Date.parse("2024-02-29T00:00:00.000Z"),
      upperBound: leapYearNow.getTime(),
    });
  });

  it("keeps first_half_year_v2 civil and inclusive in Europe/Paris before, during, and after the period", () => {
    const contracts = [
      contractAt("2025-12-31T22:59:59.999Z", "before-local-year"),
      contractAt("2025-12-31T23:00:00.000Z", "local-january-first"),
      contractAt("2026-06-30T21:59:59.999Z", "local-june-thirtieth"),
      contractAt("2026-06-30T22:00:00.000Z", "after-local-period"),
    ];

    expect(getReportGenerationPeriodDateBounds(
      { id: "first_half_year_v2" },
      new Date("2026-08-31T12:00:00.000Z"),
    )).toEqual({ from: "2026-01-01", to: "2026-06-30" });
    expect(filterReportGenerationContracts(
      contracts,
      "first_half_year_v2",
      new Date("2026-08-31T12:00:00.000Z"),
    ).map((contract) => contract.id)).toEqual(["local-january-first", "local-june-thirtieth"]);
    expect(getReportGenerationPeriodDateBounds(
      { id: "first_half_year_v2" },
      new Date("2026-03-01T00:30:00.000Z"),
    )).toEqual({ from: "2026-01-01", to: "2026-06-30" });
    expect(getReportGenerationPeriodDateBounds(
      { id: "first_half_year_v2" },
      new Date("2026-12-31T23:30:00.000Z"),
    )).toEqual({ from: "2027-01-01", to: "2027-06-30" });
  });

  it("validates civil dates instead of accepting normalized calendar overflows", () => {
    expect(isValidReportGenerationPeriodSelection({
      id: "custom_range",
      from: "2024-02-29",
      to: "2024-02-29",
    })).toBe(true);
    expect(isValidReportGenerationPeriodSelection({
      id: "custom_range",
      from: "2023-02-29",
      to: "2023-03-01",
    })).toBe(false);
    expect(isValidReportGenerationPeriodSelection({
      id: "custom_range",
      from: "2024-02-30",
      to: "2024-03-01",
    })).toBe(false);
    expect(isValidReportGenerationPeriodSelection({
      id: "custom_range",
      from: "2024-03-01T00:00:00.000Z",
      to: "2024-03-02",
    })).toBe(false);
    expect(() => getReportGenerationPeriodBounds("six_months", new Date("invalid"))).toThrow(RangeError);
  });

  it("keeps custom bounds explicit and rejects an invalid clock for date projections", () => {
    expect(() => getReportGenerationPeriodBounds("custom_range" as never, now)).toThrow(
      "explicit selection",
    );
    expect(getReportGenerationPeriodDateBounds({ id: "full_history" }, now)).toEqual({
      from: null,
      to: "2026-08-31",
    });
    expect(() => getReportGenerationPeriodDateBounds({ id: "full_history" }, new Date("invalid"))).toThrow(
      "valid date",
    );
  });

  it("uses UTC civil dates for custom ranges even when offsets cross a calendar boundary", () => {
    const selection = { id: "custom_range" as const, from: "2026-08-01", to: "2026-08-31" };

    expect(isReportGenerationDateInPeriod("2026-08-01T02:30:00+02:00", selection, now)).toBe(true);
    expect(isReportGenerationDateInPeriod("2026-08-31T23:30:00-02:00", selection, now)).toBe(false);
    expect(isReportGenerationDateInPeriod("not-a-date", selection, now)).toBe(false);
  });

  it("resolves versioned civil periods in Europe/Paris across a year change", () => {
    const now = new Date("2026-12-31T23:30:00.000Z");
    expect(getReportGenerationPeriodDateBounds({ id: "calendar_week_v2" }, now)).toEqual({
      from: "2026-12-28",
      to: "2027-01-03",
    });
    expect(getReportGenerationPeriodDateBounds({ id: "calendar_month_v2" }, now)).toEqual({
      from: "2027-01-01",
      to: "2027-01-31",
    });
    expect(getReportGenerationPeriodDateBounds({ id: "first_half_year_v2" }, now)).toEqual({
      from: "2027-01-01",
      to: "2027-06-30",
    });
    expect(getReportGenerationPeriodDateBounds({ id: "calendar_year_v2" }, now)).toEqual({
      from: "2027-01-01",
      to: "2027-12-31",
    });
    expect(getReportGenerationPeriodDateBounds({ id: "all_time_v2" }, now)).toEqual({
      from: null,
      to: "2027-01-01",
    });
    const weekContracts = [
      contractAt("2026-12-27", "before-week"),
      contractAt("2026-12-28", "monday"),
      contractAt("2027-01-03", "sunday"),
      contractAt("2027-01-04", "after-week"),
    ];
    expect(filterReportGenerationContracts(weekContracts, "calendar_week_v2", now).map((item) => item.id)).toEqual([
      "monday",
      "sunday",
    ]);
  });

  it("uses action civil dates and inclusive Paris dates for versioned custom ranges", () => {
    const selection = { id: "custom_range_v2" as const, from: "2026-09-01", to: "2026-09-01" };
    expect(isReportGenerationDateInPeriod("2026-08-31T22:30:00.000Z", selection, now)).toBe(true);
    expect(isReportGenerationDateInPeriod("2026-09-01", selection, now)).toBe(true);
    expect(isReportGenerationDateInPeriod("2026-09-01T22:30:00.000Z", selection, now)).toBe(false);
  });

  it("rejects invalid relative dates and applies the same inclusive window to community events", () => {
    expect(isReportGenerationDateInPeriod("not-a-date", { id: "thirty_days" }, now)).toBe(false);
    const events = [
      { id: "at-floor", eventDate: "2026-08-01T00:00:00.000Z" },
      { id: "at-now", eventDate: now.toISOString() },
      { id: "future", eventDate: "2026-09-01T00:00:00.000Z" },
    ] as never;
    expect(filterReportCommunityEventsByPeriod(events, { id: "full_history" }, now).map((event: { id: string }) => event.id)).toEqual([
      "at-floor",
      "at-now",
    ]);
  });
});
