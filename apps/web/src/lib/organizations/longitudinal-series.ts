import { sumKnown, summarizeOrganizationReport } from "./report-summary";
import type { OrganizationReportSummaryRow, ReportMetric } from "./report-summary";
import { assessEnvironmentalComparison, type EnvironmentalComparisonReasonCode } from "@/lib/reports/environmental-comparability";

export type LongitudinalStatus = "measured" | "estimated" | "missing" | "non_comparable";
export type LongitudinalMeasure = {
  value: number | null;
  status: Exclude<LongitudinalStatus, "non_comparable">;
  provenance: string | null;
};
export type LongitudinalMetric = {
  value: number | null;
  status: LongitudinalStatus;
  provenance: string | null;
};

export type CollectionComparability = {
  scopeKey: string | null;
  plannedRouteKey: string | null;
  completedRouteKey: string | null;
  categorySchemeKey: string | null;
  massUnit: string | null;
  countUnit: string | null;
  protocolKey: string | null;
  durationDefinitionKey: string | null;
  participantDefinitionKey: string | null;
  effortDefinitionKey: string | null;
};

export type LongitudinalCollection = {
  id: string;
  seriesKey: string | null;
  date: string;
  comparability: CollectionComparability;
  massKg: LongitudinalMeasure;
  wasteCount: LongitudinalMeasure;
  distanceKm: LongitudinalMeasure;
  durationMinutes: LongitudinalMeasure;
  volunteerHours: LongitudinalMeasure;
  categoryMassKg: Readonly<Record<string, LongitudinalMeasure>> | null;
};

export type ComparabilityBreak = {
  dimension: keyof CollectionComparability | "route_execution" | "indicator" | "unit" | "method" | "measurement_status" | "period" | "category" | "aggregation";
  kind: "missing" | "changed" | "planned_route_not_completed";
};
export type ComparabilityResult = { status: "comparable" | "non_comparable"; breaks: ComparabilityBreak[] };

export type CollectionAnalysis = {
  id: string;
  date: string;
  measures: {
    massKg: LongitudinalMetric;
    wasteCount: LongitudinalMetric;
    massPerKm: LongitudinalMetric;
    wasteCountPerKm: LongitudinalMetric;
    massPerVolunteerHour: LongitudinalMetric;
    wasteCountPerVolunteerHour: LongitudinalMetric;
    categoryShares: Readonly<Record<string, LongitudinalMetric>>;
  };
  comparisonToPrevious: (ComparabilityResult & {
    previousId: string;
    intervalDays: LongitudinalMetric;
    massChangeKg: LongitudinalMetric;
    massChangePercent: LongitudinalMetric;
    wasteCountChange: LongitudinalMetric;
  }) | null;
};

export type PeriodAggregate = {
  periodKey: string;
  collectionCount: number;
  report: ReturnType<typeof summarizeOrganizationReport>;
  massKg: LongitudinalMetric;
  wasteCount: LongitudinalMetric;
  volunteerHours: LongitudinalMetric;
  massPerKm: LongitudinalMetric;
  wasteCountPerKm: LongitudinalMetric;
  massPerVolunteerHour: LongitudinalMetric;
  wasteCountPerVolunteerHour: LongitudinalMetric;
  categoryShares: Readonly<Record<string, LongitudinalMetric>>;
};

export type LongitudinalSeries = {
  seriesKey: string | null;
  unkeyedCollectionId: string | null;
  collections: CollectionAnalysis[];
  breaks: Array<{
    previousId: string;
    collectionId: string;
    reasons: ComparabilityBreak[];
  }>;
  periods: {
    monthly: PeriodAggregate[];
    quarterly: PeriodAggregate[];
    annual: PeriodAggregate[];
  };
  interpretationLimits: readonly string[];
};

export const LONGITUDINAL_INTERPRETATION_LIMITS = [
  "La masse collectée décrit les prises en charge observées; elle ne mesure pas le stock total de pollution.",
  "Une baisse des collectes ne prouve pas une baisse de la pollution présente.",
  "L'intervalle entre collectes décrit un calendrier d'observation; il ne mesure pas un flux de déchets.",
] as const;

const COMPARISON_REASON_DIMENSION: Record<EnvironmentalComparisonReasonCode, ComparabilityBreak["dimension"]> = {
  indicator_mismatch: "indicator", indicator_unknown: "indicator", unit_mismatch: "unit", unit_unknown: "unit",
  method_mismatch: "protocolKey", method_unknown: "protocolKey",
  measurement_status_unknown: "measurement_status", measurement_status_mismatch: "measurement_status",
  period_mismatch: "period", period_unknown: "period", scope_unknown: "scopeKey", scope_mismatch: "scopeKey",
  category_unknown: "categorySchemeKey", category_mismatch: "categorySchemeKey",
  aggregation_unknown: "effortDefinitionKey", aggregation_mismatch: "effortDefinitionKey",
  denominator_unknown: "effortDefinitionKey", denominator_zero: "effortDefinitionKey",
  coverage_insufficient: "effortDefinitionKey", value_unavailable: "effortDefinitionKey",
  provenance_unknown: "effortDefinitionKey", dataset_incomplete: "effortDefinitionKey",
};

function normalizedMeasure(measure: LongitudinalMeasure): LongitudinalMetric {
  if (measure.status === "missing" || typeof measure.value !== "number" || !Number.isFinite(measure.value) || measure.value < 0) {
    return { value: null, status: "missing", provenance: measure.provenance };
  }
  return { value: measure.value, status: measure.status, provenance: measure.provenance };
}

function statusFromMeasures(measures: readonly LongitudinalMetric[]): Exclude<LongitudinalStatus, "non_comparable"> {
  if (measures.some((measure) => measure.value === null || measure.status === "missing")) return "missing";
  return measures.every((measure) => measure.status === "measured") ? "measured" : "estimated";
}

function rate(numerator: LongitudinalMeasure, denominator: LongitudinalMeasure, nonComparable = false): LongitudinalMetric {
  if (nonComparable) return { value: null, status: "non_comparable", provenance: null };
  const top = normalizedMeasure(numerator);
  const bottom = normalizedMeasure(denominator);
  if (top.value === null || bottom.value === null || bottom.value <= 0) {
    return { value: null, status: "missing", provenance: top.provenance };
  }
  const value = top.value / bottom.value;
  return Number.isFinite(value)
    ? { value, status: statusFromMeasures([top, bottom]), provenance: top.provenance }
    : { value: null, status: "missing", provenance: top.provenance };
}

function metricFromSum(metric: ReportMetric, measures: readonly LongitudinalMeasure[]): LongitudinalMetric {
  if (metric.value === null) return { value: null, status: "missing", provenance: null };
  const complete = metric.known === metric.total;
  const status = complete && measures.length > 0 && measures.every((measure) => measure.status === "measured")
    ? "measured"
    : "estimated";
  return { value: metric.value, status, provenance: null };
}

function validDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function assessCollectionComparability(left: LongitudinalCollection, right: LongitudinalCollection): ComparabilityResult {
  const assessment = assessEnvironmentalComparison({
    indicatorId: "collection.environmental-bundle",
    unit: left.comparability.massUnit && left.comparability.countUnit ? `${left.comparability.massUnit}/${left.comparability.countUnit}` : null,
    methodVersion: left.comparability.protocolKey,
    measurementStatus: `${left.massKg.status}/${left.wasteCount.status}`,
    periodGranularity: "collection-event",
    periodDurationDays: 1,
    scopeKey: left.comparability.scopeKey,
    categoryKey: left.comparability.categorySchemeKey,
    aggregation: "single-collection",
  }, {
    indicatorId: "collection.environmental-bundle",
    unit: right.comparability.massUnit && right.comparability.countUnit ? `${right.comparability.massUnit}/${right.comparability.countUnit}` : null,
    methodVersion: right.comparability.protocolKey,
    measurementStatus: `${right.massKg.status}/${right.wasteCount.status}`,
    periodGranularity: "collection-event",
    periodDurationDays: 1,
    scopeKey: right.comparability.scopeKey,
    categoryKey: right.comparability.categorySchemeKey,
    aggregation: "single-collection",
  });
  const breaks: ComparabilityBreak[] = assessment.reasons.map((reason) => ({
    dimension: COMPARISON_REASON_DIMENSION[reason],
    kind: reason.endsWith("_mismatch") ? "changed" : "missing",
  }));
  for (const dimension of ["plannedRouteKey", "completedRouteKey", "durationDefinitionKey", "participantDefinitionKey", "effortDefinitionKey"] as const) {
    const leftValue = left.comparability[dimension];
    const rightValue = right.comparability[dimension];
    if (!leftValue || !rightValue) breaks.push({ dimension, kind: "missing" });
    else if (leftValue !== rightValue) breaks.push({ dimension, kind: "changed" });
  }
  for (const collection of [left, right]) {
    const planned = collection.comparability.plannedRouteKey;
    const completed = collection.comparability.completedRouteKey;
    if (planned && completed && planned !== completed) {
      breaks.push({ dimension: "route_execution", kind: "planned_route_not_completed" });
    }
  }
  return { status: breaks.length ? "non_comparable" : "comparable", breaks };
}

function dateMetric(value: number | null, status: LongitudinalStatus): LongitudinalMetric {
  return { value, status, provenance: value === null ? null : "collection_date" };
}

function difference(current: LongitudinalMeasure, previous: LongitudinalMeasure, previousId: string, nonComparable: boolean, percent: boolean): LongitudinalMetric {
  if (nonComparable) return { value: null, status: "non_comparable", provenance: null };
  const currentValue = normalizedMeasure(current);
  const previousValue = normalizedMeasure(previous);
  if (currentValue.value === null || previousValue.value === null || (percent && previousValue.value <= 0)) {
    return { value: null, status: "missing", provenance: currentValue.provenance };
  }
  const value = percent
    ? ((currentValue.value - previousValue.value) / previousValue.value) * 100
    : currentValue.value - previousValue.value;
  return Number.isFinite(value)
    ? { value, status: statusFromMeasures([currentValue, previousValue]), provenance: `${previousId};${currentValue.provenance ?? "unknown"}` }
    : { value: null, status: "missing", provenance: currentValue.provenance };
}

function categoryShares(categoryMasses: Readonly<Record<string, LongitudinalMeasure>> | null, nonComparable: boolean): Readonly<Record<string, LongitudinalMetric>> {
  if (!categoryMasses) return {};
  const entries = Object.entries(categoryMasses);
  const output: Record<string, LongitudinalMetric> = {};
  const values = entries.map(([, measure]) => normalizedMeasure(measure));
  const total = sumKnown(values.map((measure) => measure.value));
  for (const [category, measure] of entries) {
    const normalized = normalizedMeasure(measure);
    if (nonComparable) output[category] = { value: null, status: "non_comparable", provenance: null };
    else if (normalized.value === null || values.some((value) => value.value === null) || total.value === null || total.value <= 0) {
      output[category] = { value: null, status: "missing", provenance: normalized.provenance };
    } else {
      const value = normalized.value / total.value;
      output[category] = Number.isFinite(value)
        ? { value, status: statusFromMeasures(values), provenance: normalized.provenance }
        : { value: null, status: "missing", provenance: normalized.provenance };
    }
  }
  return output;
}

function rowForSummary(collection: LongitudinalCollection): OrganizationReportSummaryRow {
  const categoryMass = collection.categoryMassKg
    ? Object.fromEntries(Object.entries(collection.categoryMassKg).map(([key, measure]) => [key, normalizedMeasure(measure).value]))
    : null;
  return {
    date: collection.date,
    massKg: normalizedMeasure(collection.massKg).value,
    impactMassKg: normalizedMeasure(collection.massKg).value,
    massSource: collection.massKg.provenance,
    butts: normalizedMeasure(collection.wasteCount).value,
    participations: null,
    durationMinutes: normalizedMeasure(collection.durationMinutes).value,
    individualHours: normalizedMeasure(collection.volunteerHours).value,
    wasteBreakdown: categoryMass,
  };
}

function periodKey(date: string, period: "monthly" | "quarterly" | "annual"): string {
  const month = Number(date.slice(5, 7));
  if (period === "annual") return date.slice(0, 4);
  if (period === "quarterly") return `${date.slice(0, 4)}-Q${Math.ceil(month / 3)}`;
  return date.slice(0, 7);
}

function comparableWithin(collections: readonly LongitudinalCollection[]): boolean {
  for (let index = 1; index < collections.length; index += 1) {
    const previous = collections[index - 1];
    const current = collections[index];
    if (!previous || !current || assessCollectionComparability(previous, current).status !== "comparable") return false;
  }
  return true;
}

function aggregatePeriod(period: string, collections: readonly LongitudinalCollection[]): PeriodAggregate {
  const report = summarizeOrganizationReport(collections.map(rowForSummary));
  const comparable = comparableWithin(collections);
  const mass = sumKnown(collections.map((collection) => normalizedMeasure(collection.massKg).value));
  const wasteCount = sumKnown(collections.map((collection) => normalizedMeasure(collection.wasteCount).value));
  const distance = sumKnown(collections.map((collection) => normalizedMeasure(collection.distanceKm).value));
  const volunteerHours = sumKnown(collections.map((collection) => normalizedMeasure(collection.volunteerHours).value));
  const measureForRate = (numerator: ReportMetric, numeratorInput: readonly LongitudinalMeasure[], denominator: ReportMetric, denominatorInput: readonly LongitudinalMeasure[]) =>
    rate(
      { value: numerator.value, status: metricFromSum(numerator, numeratorInput).status as "measured" | "estimated" | "missing", provenance: null },
      { value: denominator.value, status: metricFromSum(denominator, denominatorInput).status as "measured" | "estimated" | "missing", provenance: null },
      !comparable,
    );
  const massPerKm = measureForRate(mass, collections.map((item) => item.massKg), distance, collections.map((item) => item.distanceKm));
  const wasteCountPerKm = measureForRate(wasteCount, collections.map((item) => item.wasteCount), distance, collections.map((item) => item.distanceKm));
  const massPerVolunteerHour = measureForRate(mass, collections.map((item) => item.massKg), volunteerHours, collections.map((item) => item.volunteerHours));
  const wasteCountPerVolunteerHour = measureForRate(wasteCount, collections.map((item) => item.wasteCount), volunteerHours, collections.map((item) => item.volunteerHours));
  const categoryKeys = new Set(collections.flatMap((collection) => Object.keys(collection.categoryMassKg ?? {})));
  const aggregateCategories: Record<string, LongitudinalMeasure> = {};
  for (const category of categoryKeys) {
    const categoryValues = collections.map((collection) => collection.categoryMassKg?.[category] ?? null);
    const categorySum = sumKnown(categoryValues.map((measure) => measure ? normalizedMeasure(measure).value : null));
    aggregateCategories[category] = {
      value: categorySum.known === categorySum.total ? categorySum.value : null,
      status: categorySum.known === categorySum.total
        ? metricFromSum(
          categorySum,
          categoryValues.map((measure) => measure ?? { value: null, status: "missing", provenance: null }),
        ).status === "measured"
          ? "measured"
          : "estimated"
        : "missing",
      provenance: null,
    };
  }
  return {
    periodKey: period,
    collectionCount: collections.length,
    report,
    massKg: metricFromSum(mass, collections.map((item) => item.massKg)),
    wasteCount: metricFromSum(wasteCount, collections.map((item) => item.wasteCount)),
    volunteerHours: metricFromSum(volunteerHours, collections.map((item) => item.volunteerHours)),
    massPerKm,
    wasteCountPerKm,
    massPerVolunteerHour,
    wasteCountPerVolunteerHour,
    categoryShares: categoryShares(Object.keys(aggregateCategories).length ? aggregateCategories : null, !comparable),
  };
}

function aggregatePeriods(collections: readonly LongitudinalCollection[], period: "monthly" | "quarterly" | "annual"): PeriodAggregate[] {
  const grouped = new Map<string, LongitudinalCollection[]>();
  for (const collection of collections) {
    const key = periodKey(collection.date, period);
    grouped.set(key, [...(grouped.get(key) ?? []), collection]);
  }
  return [...grouped].sort(([left], [right]) => left.localeCompare(right)).map(([key, rows]) => aggregatePeriod(key, rows));
}

function analyzeCollection(collection: LongitudinalCollection, previous: LongitudinalCollection | null): CollectionAnalysis {
  const compared = previous ? assessCollectionComparability(previous, collection) : null;
  const nonComparable = compared?.status === "non_comparable";
  const deltaDays = previous ? (Date.parse(`${collection.date}T00:00:00Z`) - Date.parse(`${previous.date}T00:00:00Z`)) / 86_400_000 : null;
  return {
    id: collection.id,
    date: collection.date,
    measures: {
      massKg: normalizedMeasure(collection.massKg),
      wasteCount: normalizedMeasure(collection.wasteCount),
      massPerKm: rate(collection.massKg, collection.distanceKm),
      wasteCountPerKm: rate(collection.wasteCount, collection.distanceKm),
      massPerVolunteerHour: rate(collection.massKg, collection.volunteerHours),
      wasteCountPerVolunteerHour: rate(collection.wasteCount, collection.volunteerHours),
      categoryShares: categoryShares(collection.categoryMassKg, false),
    },
    comparisonToPrevious: previous && compared ? {
      ...compared,
      previousId: previous.id,
      intervalDays: dateMetric(
        typeof deltaDays === "number" && Number.isFinite(deltaDays) && deltaDays >= 0 ? deltaDays : null,
        typeof deltaDays === "number" && Number.isFinite(deltaDays) && deltaDays >= 0 ? "measured" : "missing",
      ),
      massChangeKg: difference(collection.massKg, previous.massKg, previous.id, nonComparable, false),
      massChangePercent: difference(collection.massKg, previous.massKg, previous.id, nonComparable, true),
      wasteCountChange: difference(collection.wasteCount, previous.wasteCount, previous.id, nonComparable, false),
    } : null,
  };
}

function buildSeries(seriesKey: string | null, unkeyedCollectionId: string | null, collections: readonly LongitudinalCollection[]): LongitudinalSeries {
  const ordered = [...collections].sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
  const analysis = ordered.map((collection, index) => analyzeCollection(collection, index > 0 ? ordered[index - 1] ?? null : null));
  const breaks = analysis.flatMap((collection) => collection.comparisonToPrevious?.status === "non_comparable"
    ? [{ previousId: collection.comparisonToPrevious.previousId, collectionId: collection.id, reasons: collection.comparisonToPrevious.breaks }]
    : []);
  return {
    seriesKey,
    unkeyedCollectionId,
    collections: analysis,
    breaks,
    periods: {
      monthly: aggregatePeriods(ordered, "monthly"),
      quarterly: aggregatePeriods(ordered, "quarterly"),
      annual: aggregatePeriods(ordered, "annual"),
    },
    interpretationLimits: LONGITUDINAL_INTERPRETATION_LIMITS,
  };
}

export function buildLongitudinalSeries(collections: readonly LongitudinalCollection[]): LongitudinalSeries[] {
  const keyed = new Map<string, LongitudinalCollection[]>();
  const unkeyed: LongitudinalCollection[] = [];
  for (const collection of collections) {
    if (!validDate(collection.date)) throw new Error(`Invalid collection date: ${collection.id}`);
    if (!collection.seriesKey) {
      unkeyed.push(collection);
      continue;
    }
    keyed.set(collection.seriesKey, [...(keyed.get(collection.seriesKey) ?? []), collection]);
  }
  const groups = [...keyed].sort(([left], [right]) => left.localeCompare(right))
    .map(([seriesKey, rows]) => buildSeries(seriesKey, null, rows));
  return [...groups, ...unkeyed
    .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id))
    .map((collection) => buildSeries(null, collection.id, [collection]))];
}

/** Projects the allowlisted organization report rows into the shared analysis contract. */
export function buildOrganizationLongitudinalSeries(
  rows: readonly OrganizationReportSummaryRow[],
): LongitudinalSeries[] {
  const measure = (value: number | null | undefined, provenance: string | null): LongitudinalMeasure => ({
    value: typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null,
    status: typeof value === "number" && Number.isFinite(value) && value >= 0
      ? "estimated"
      : "missing",
    provenance,
  });
  const collections = rows.map((row, index): LongitudinalCollection => {
    const categoryMassKg = row.wasteBreakdown && typeof row.wasteBreakdown === "object"
      ? Object.fromEntries(Object.entries(row.wasteBreakdown).map(([key, value]) => [
          key,
          measure(typeof value === "number" ? value : null, typeof value === "number" ? "organization_report.wasteBreakdown" : null),
        ]))
      : null;
    return {
      id: `collection-${index + 1}`,
      seriesKey: "organization-report-scope",
      date: row.date,
      // Route, protocol, participation, and effort definitions are not present in this source.
      // Keep them unknown so the canonical analyzer blocks unsupported comparisons.
      comparability: {
        scopeKey: "organization-report-scope",
        plannedRouteKey: null,
        completedRouteKey: null,
        categorySchemeKey: null,
        massUnit: "kg",
        countUnit: "item",
        protocolKey: null,
        durationDefinitionKey: null,
        participantDefinitionKey: null,
        effortDefinitionKey: null,
      },
      massKg: measure(row.massKg, row.massSource),
      wasteCount: measure(row.butts, row.butts == null ? null : "organization_report.butts"),
      distanceKm: measure(null, null),
      durationMinutes: measure(row.durationMinutes, row.durationMinutes == null ? null : "organization_report.durationMinutes"),
      volunteerHours: measure(row.individualHours, row.individualHours == null ? null : "organization_report.individualHours"),
      categoryMassKg,
    };
  });
  return buildLongitudinalSeries(collections);
}
