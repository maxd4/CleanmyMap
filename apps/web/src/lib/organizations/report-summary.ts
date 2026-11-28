export type ReportMetric = { value: number | null; known: number; total: number; coverage: number | null };
export type OrganizationReportSummaryRow = {
  date: string; massKg: number | null; impactMassKg: number | null; massCalculatedKg?: number | null; massSource: string | null;
  butts: number | null; participations: number | null; durationMinutes: number | null;
  collectorsCount?: number | null; collectorsCountProvenance?: string | null;
  wasteCategories?: readonly string[] | null; wasteBreakdown?: object | null;
  placeType?: string | null; individualHours?: number | null;
};

export function sumKnown(values: readonly (number | null | undefined)[]): ReportMetric {
  const known = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
  return { value: known.length ? known.reduce((a,b) => a+b,0) : null, known: known.length, total: values.length, coverage: values.length ? known.length / values.length : null };
}

function groupKnown<T extends string>(values: readonly (T | null | undefined)[]) {
  const counts: Record<string, number> = {};
  for (const value of values) if (value) counts[value] = (counts[value] ?? 0) + 1;
  return { counts, known: values.filter(Boolean).length, total: values.length, coverage: values.length ? values.filter(Boolean).length / values.length : null };
}

export function summarizeOrganizationReport(rows: readonly OrganizationReportSummaryRow[]) {
  const byYear = new Map<string, OrganizationReportSummaryRow[]>();
  for (const row of rows) {
    const year = row.date.slice(0, 4);
    byYear.set(year, [...(byYear.get(year) ?? []), row]);
  }
  const categoryCounts: Record<string, number> = {};
  const categorizedRows = rows.filter(row => (row.wasteCategories?.length ?? 0) > 0);
  for (const row of categorizedRows) for (const category of row.wasteCategories ?? []) categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
  const wasteCategoryKeys = new Set(rows.flatMap(row => Object.entries(row.wasteBreakdown ?? {}).filter(([, value]) => typeof value === "number").map(([key]) => key)));
  const massDeclared = sumKnown(rows.map(row => row.massKg));
  const massCalculated = sumKnown(rows.map(row => row.massCalculatedKg));
  const collectors = rows.map(row => row.collectorsCountProvenance && row.collectorsCountProvenance !== "historical_unknown" ? row.collectorsCount : null);
  const buttsMetric = sumKnown(rows.map(row => row.butts));
  const participationMetric = sumKnown(rows.map(row => row.participations));
  const durationMetric = sumKnown(rows.map(row => row.durationMinutes));
  const summarizePeriod = (periodRows: readonly OrganizationReportSummaryRow[]) => ({
    actions: periodRows.length,
    massDeclaredKg: sumKnown(periodRows.map(row => row.massKg)),
    massCalculatedKg: sumKnown(periodRows.map(row => row.massCalculatedKg)),
    butts: sumKnown(periodRows.map(row => row.butts)),
    participationsCumulative: sumKnown(periodRows.map(row => row.participations)),
    collectors: sumKnown(periodRows.map(row => row.collectorsCountProvenance && row.collectorsCountProvenance !== "historical_unknown" ? row.collectorsCount : null)),
    actionDurationMinutes: sumKnown(periodRows.map(row => row.durationMinutes)),
  });
  return {
    actions: rows.length,
    massDeclaredKg: massDeclared,
    massCalculatedKg: massCalculated,
    massKg: massDeclared,
    butts: sumKnown(rows.map(row => row.butts)),
    participationsCumulative: sumKnown(rows.map(row => row.participations)),
    participations: participationMetric,
    uniquePeople: { value: null, known: 0, total: rows.length, coverage: null as number | null },
    collectors: sumKnown(collectors),
    individualHoursDemonstrated: sumKnown(rows.map(row => row.individualHours)),
    actionDurationMinutes: sumKnown(rows.map(row => row.durationMinutes)),
    durationMinutes: durationMetric,
    wasteCategories: { counts: categoryCounts, known: categorizedRows.length, total: rows.length, coverage: rows.length ? categorizedRows.length / rows.length : null },
    wasteBreakdownKg: Object.fromEntries([...wasteCategoryKeys].map(category => [category, sumKnown(rows.map(row => {
      const value = Object.entries(row.wasteBreakdown ?? {}).find(([key]) => key === category)?.[1];
      return typeof value === "number" ? value : null;
    }))])),
    placeTypes: groupKnown(rows.map(row => row.placeType)),
    annual: Object.fromEntries([...byYear].sort(([a], [b]) => a.localeCompare(b)).map(([year, annualRows]) => [year, summarizePeriod(annualRows)])),
    dataCoverage: {
      massDeclaredKg: massDeclared.coverage,
      massCalculatedKg: massCalculated.coverage,
      butts: buttsMetric.coverage,
      participationsCumulative: participationMetric.coverage,
      collectors: sumKnown(collectors).coverage,
      actionDurationMinutes: durationMetric.coverage,
    },
    provenance: {
      massDeclaredKg: groupKnown(rows.map(row => row.massSource ?? null)),
      massCalculatedKg: groupKnown(rows.map(row => row.massCalculatedKg === null || row.massCalculatedKg === undefined ? null : "no_independent_calculation_method")),
      collectors: groupKnown(rows.map(row => row.collectorsCountProvenance ?? null)),
      butts: groupKnown(rows.map(row => row.butts === null || row.butts === undefined ? null : "canonical_impact_projection")),
      participationsCumulative: groupKnown(rows.map(row => row.participations === null || row.participations === undefined ? null : "persisted_participation_total")),
      actionDurationMinutes: groupKnown(rows.map(row => row.durationMinutes === null || row.durationMinutes === undefined ? null : "action_duration")),
    },
  };
}
