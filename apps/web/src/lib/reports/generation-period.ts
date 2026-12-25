import type { ActionDataContract } from "@/lib/actions/data-contract";
import type { CommunityEventItem } from "@/lib/community/http";

export const REPORT_GENERATION_TIME_ZONE = "Europe/Paris" as const;
export const REPORT_GENERATION_FILTERS_VERSION = "reports-filters-v1" as const;
export type ReportGenerationPeriodTimeZone = "UTC" | typeof REPORT_GENERATION_TIME_ZONE;

export function getReportGenerationPeriodTimeZone(period: ReportGenerationPeriodId): ReportGenerationPeriodTimeZone {
  return isVersionedCivilPeriod(period) ? REPORT_GENERATION_TIME_ZONE : "UTC";
}

export type ReportGenerationPeriodId =
  | "thirty_days"
  | "three_months"
  | "six_months"
  | "twelve_months"
  | "current_year"
  | "full_history"
  | "calendar_week_v2"
  | "calendar_month_v2"
  | "first_half_year_v2"
  | "calendar_year_v2"
  | "all_time_v2"
  | "custom_range"
  | "custom_range_v2";

export type ReportGenerationPeriodSelection =
  | { id: Exclude<ReportGenerationPeriodId, "custom_range" | "custom_range_v2"> }
  | { id: "custom_range" | "custom_range_v2"; from: string; to: string };

type GenerationPeriodBounds = {
  lowerBound: number | null;
  upperBound: number;
};

type GenerationPeriodDateBounds = {
  from: string | null;
  to: string;
};

function subtractUtcCalendarMonths(now: Date, months: number): Date {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() - months;
  const day = now.getUTCDate();
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();

  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay)));
}

function subtractUtcCalendarDays(now: Date, days: number): Date {
  return new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - days,
  ));
}

function formatUtcCivilDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseCivilDateParts(value: string): { year: number; month: number; day: number } | null {
  const parsed = parseCivilDate(value);
  return parsed
    ? { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth(), day: parsed.getUTCDate() }
    : null;
}

function projectCivilDate(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORT_GENERATION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addCivilDays(value: string, days: number): string {
  const parts = parseCivilDateParts(value);
  if (!parts) throw new RangeError("A valid civil date is required.");
  return formatUtcCivilDate(new Date(Date.UTC(parts.year, parts.month, parts.day + days)));
}

function isVersionedCivilPeriod(period: ReportGenerationPeriodId): boolean {
  return period.endsWith("_v2");
}

function parseCivilDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return formatUtcCivilDate(date) === value ? date : null;
}

function getObservedCivilDate(value: string): string | null {
  if (parseCivilDate(value)) return value;
  const timestamp = new Date(value);
  if (!Number.isFinite(timestamp.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORT_GENERATION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(timestamp);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function getObservedUtcCivilDate(value: string): string | null {
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) ? formatUtcCivilDate(timestamp) : null;
}

export function isValidReportGenerationPeriodSelection(
  selection: ReportGenerationPeriodSelection,
): boolean {
  if (selection.id !== "custom_range" && selection.id !== "custom_range_v2") {
    return true;
  }
  const from = parseCivilDate(selection.from);
  const to = parseCivilDate(selection.to);
  return Boolean(from && to && from.getTime() <= to.getTime());
}

export function getReportGenerationPeriodBounds(
  period: ReportGenerationPeriodId,
  now: Date,
): GenerationPeriodBounds {
  const upperBound = now.getTime();
  if (!Number.isFinite(upperBound)) {
    throw new RangeError("Generation period now must be a valid date.");
  }

  switch (period) {
    case "calendar_week_v2":
    case "calendar_month_v2":
    case "first_half_year_v2":
    case "calendar_year_v2":
    case "all_time_v2": {
      const today = projectCivilDate(now);
      const todayParts = parseCivilDateParts(today);
      if (!todayParts) throw new RangeError("Generation period now must be a valid date.");
      const utcToday = new Date(Date.UTC(todayParts.year, todayParts.month, todayParts.day));
      const start = period === "calendar_week_v2"
        ? addCivilDays(today, -((utcToday.getUTCDay() + 6) % 7))
        : period === "calendar_month_v2"
          ? `${today.slice(0, 7)}-01`
          : period === "first_half_year_v2" || period === "calendar_year_v2"
            ? `${todayParts.year}-01-01`
            : null;
      const end = period === "calendar_week_v2"
        ? addCivilDays(start!, 6)
        : period === "calendar_month_v2"
          ? formatUtcCivilDate(new Date(Date.UTC(todayParts.year, todayParts.month + 1, 0)))
          : period === "first_half_year_v2"
            ? `${todayParts.year}-06-30`
            : period === "calendar_year_v2"
              ? `${todayParts.year}-12-31`
              : today;
      return {
        lowerBound: start === null ? null : Date.parse(`${start}T00:00:00.000Z`),
        upperBound: Date.parse(`${end}T23:59:59.999Z`),
      };
    }
    case "thirty_days":
      return { lowerBound: subtractUtcCalendarDays(now, 30).getTime(), upperBound };
    case "three_months":
      return { lowerBound: subtractUtcCalendarMonths(now, 3).getTime(), upperBound };
    case "six_months": {
      const year = now.getUTCFullYear();
      return {
        lowerBound: Date.UTC(year, 0, 1),
        upperBound: Date.UTC(year, 5, 30, 23, 59, 59, 999),
      };
    }
    case "twelve_months":
      return { lowerBound: subtractUtcCalendarMonths(now, 12).getTime(), upperBound };
    case "current_year":
      return {
        lowerBound: Date.UTC(now.getUTCFullYear(), 0, 1),
        upperBound,
      };
    case "full_history":
      return { lowerBound: null, upperBound };
    case "custom_range":
    case "custom_range_v2":
      throw new RangeError("Custom report generation dates require an explicit selection.");
  }
}

export function getReportGenerationPeriodDateBounds(
  selection: ReportGenerationPeriodSelection,
  now: Date,
): GenerationPeriodDateBounds {
  if (!Number.isFinite(now.getTime())) {
    throw new RangeError("Generation period now must be a valid date.");
  }
  if (!isValidReportGenerationPeriodSelection(selection)) {
    throw new RangeError("Custom report generation dates must be valid and ordered.");
  }
  if (selection.id === "custom_range" || selection.id === "custom_range_v2") {
    return { from: selection.from, to: selection.to };
  }

  if (isVersionedCivilPeriod(selection.id)) {
    const bounds = getReportGenerationPeriodBounds(selection.id, now);
    return {
      from: bounds.lowerBound === null ? null : formatUtcCivilDate(new Date(bounds.lowerBound)),
      to: formatUtcCivilDate(new Date(bounds.upperBound)),
    };
  }

  const bounds = getReportGenerationPeriodBounds(selection.id, now);
  return {
    from: bounds.lowerBound === null ? null : formatUtcCivilDate(new Date(bounds.lowerBound)),
    to: formatUtcCivilDate(new Date(bounds.upperBound)),
  };
}

export function isReportGenerationDateInPeriod(
  value: string,
  selection: ReportGenerationPeriodSelection,
  now: Date,
): boolean {
  if (selection.id === "custom_range_v2" || isVersionedCivilPeriod(selection.id)) {
    const observedDate = getObservedCivilDate(value);
    if (!observedDate) return false;
    const bounds = getReportGenerationPeriodDateBounds(selection, now);
    return (bounds.from === null || observedDate >= bounds.from) && observedDate <= bounds.to;
  }
  if (selection.id === "custom_range") {
    const observedDate = getObservedUtcCivilDate(value);
    if (!observedDate) return false;
    const bounds = getReportGenerationPeriodDateBounds(selection, now);
    return (bounds.from === null || observedDate >= bounds.from) && observedDate <= bounds.to;
  }
  if (selection.id !== "custom_range") {
    const observedMs = new Date(value).getTime();
    if (!Number.isFinite(observedMs)) {
      return false;
    }
    const bounds = getReportGenerationPeriodBounds(selection.id, now);
    return observedMs <= bounds.upperBound &&
      (bounds.lowerBound === null || observedMs >= bounds.lowerBound);
  }
  const observedDate = getObservedCivilDate(value);
  if (!observedDate) {
    return false;
  }
  const bounds = getReportGenerationPeriodDateBounds(selection, now);
  return (
    (bounds.from === null || observedDate >= bounds.from) &&
    observedDate <= bounds.to
  );
}

export function filterReportGenerationContracts(
  contracts: ActionDataContract[],
  period: ReportGenerationPeriodId | ReportGenerationPeriodSelection,
  now: Date,
): ActionDataContract[] {
  if (typeof period === "string" && isVersionedCivilPeriod(period)) {
    const bounds = getReportGenerationPeriodDateBounds({ id: period }, now);
    return contracts.filter((contract) => {
      if (contract.status !== "approved") return false;
      const observedDate = getObservedCivilDate(contract.dates.observedAt);
      return Boolean(observedDate && (bounds.from === null || observedDate >= bounds.from) && observedDate <= bounds.to);
    });
  }
  if (typeof period !== "string") {
    return contracts.filter((contract) =>
      contract.status === "approved" &&
      isReportGenerationDateInPeriod(contract.dates.observedAt, period, now),
    );
  }
  const { lowerBound, upperBound } = getReportGenerationPeriodBounds(period, now);

  return contracts.filter((contract) => {
    if (contract.status !== "approved") {
      return false;
    }

    const observedAt = new Date(contract.dates.observedAt).getTime();
    if (!Number.isFinite(observedAt) || observedAt > upperBound) {
      return false;
    }

    return lowerBound === null || observedAt >= lowerBound;
  });
}

export function filterReportCommunityEventsByPeriod(
  events: CommunityEventItem[],
  selection: ReportGenerationPeriodSelection,
  now: Date,
): CommunityEventItem[] {
  return events.filter((event) =>
    isReportGenerationDateInPeriod(event.eventDate, selection, now),
  );
}
