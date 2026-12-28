const REPORT_PRODUCTION_OBSERVATION_SCHEMA = "cleanmymap.report-production-observation";
const REPORT_PRODUCTION_OBSERVATION_SCHEMA_VERSION = 2;
const REPORT_PRODUCTION_OBSERVATION_DATASET_VERSION = "2026-12-28-v2";

export type ReportProductionComponent =
  | "data_preparation"
  | "markdown_generation"
  | "map_generation"
  | "image_generation"
  | "csv_generation"
  | "zip_archive"
  | "storage"
  | "transfer"
  | "external_inference"
  | "external_tools"
  | "pdf_compilation";

export type ReportProductionEvidenceClass =
  | "INSTRUMENTED_MEASUREMENT"
  | "PROVIDER_DECLARATION"
  | "CALCULATED_ESTIMATE"
  | "CONVENTIONAL_ESTIMATE"
  | "AI_PRODUCED_ESTIMATE"
  | "UNKNOWN";

export type ReportProductionObservationMetric = {
  id: "energy" | "greenhouse_gas" | "water_direct" | "water_indirect" | "water_total";
  component: ReportProductionComponent;
  evidenceClass: ReportProductionEvidenceClass;
  value: number | null;
  unit: "Wh" | "kWh" | "gCO₂e" | "mL" | "L";
  boundary: string;
  method: string;
  assumptions: readonly string[];
  sources: readonly string[];
  version: string;
};

export type ReportProductionObservation = {
  id: string;
  schema: typeof REPORT_PRODUCTION_OBSERVATION_SCHEMA;
  schemaVersion: typeof REPORT_PRODUCTION_OBSERVATION_SCHEMA_VERSION;
  recordedAt: string;
  quality: "QUALIFIED" | "UNQUALIFIED";
  qualityNotes: readonly string[];
  /** Exact, manually assigned key for one configuration and evidence boundary. */
  comparisonKey: string;
  configuration: {
    reportMode: string;
    selectedSections: readonly string[];
    visualStyle: string;
    language: string;
    provider: string | null;
    model: string | null;
    reasoningMode: string | null;
    inputTokens: number | null;
    outputTokens: number | null;
    cachedTokens: number | null;
    reasoningTokens: number | null;
    tools: readonly string[];
    packageSha256: string | null;
    resourceVersions: readonly string[];
  };
  metrics: readonly ReportProductionObservationMetric[];
};

/** Empty until a source-backed, comparable report-production measurement is qualified. */
export const REPORT_PRODUCTION_OBSERVATION_REFERENCE = {
  schema: REPORT_PRODUCTION_OBSERVATION_SCHEMA,
  schemaVersion: REPORT_PRODUCTION_OBSERVATION_SCHEMA_VERSION,
  datasetVersion: REPORT_PRODUCTION_OBSERVATION_DATASET_VERSION,
  status: "INSUFFICIENT_DATA" as const,
  observations: [] as readonly ReportProductionObservation[],
};

export type ReportProductionObservationStatistics = {
  status: "AVAILABLE" | "INSUFFICIENT_DATA";
  comparisonKey: string;
  component: ReportProductionComponent;
  metricId: ReportProductionObservationMetric["id"];
  unit: ReportProductionObservationMetric["unit"] | null;
  evidenceClass: ReportProductionEvidenceClass | null;
  sampleSize: number;
  mean: number | null;
  median: number | null;
  minimum: number | null;
  maximum: number | null;
  p10: number | null;
  p90: number | null;
  dateRange: { from: string; to: string } | null;
  percentileMethod: "nearest-rank" | null;
};

const QUANTILE_MINIMUM_SAMPLE_SIZE = 10;
const NON_STATISTICAL_EVIDENCE = new Set<ReportProductionEvidenceClass>([
  "AI_PRODUCED_ESTIMATE",
  "UNKNOWN",
]);

function nearestRank(sorted: readonly number[], percentile: number): number {
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)];
}

function median(sorted: readonly number[]): number {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

const FORBIDDEN_PRIVATE_KEYS = new Set([
  "actionid",
  "content",
  "email",
  "participantnames",
  "reporttext",
  "userid",
]);

export function reportProductionObservationContainsPrivateContent(value: unknown): boolean {
  if (typeof value === "string") return /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/.test(value);
  if (Array.isArray(value)) return value.some(reportProductionObservationContainsPrivateContent);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, child]) =>
    FORBIDDEN_PRIVATE_KEYS.has(key.toLowerCase()) || reportProductionObservationContainsPrivateContent(child),
  );
}

function validObservationDate(value: string): string | null {
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(value))) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return parsed.toISOString().slice(0, 10) === date ? date : null;
}

export function summarizeReportProductionObservations(
  observations: readonly ReportProductionObservation[],
  comparisonKey: string,
  component: ReportProductionComponent,
  metricId: ReportProductionObservationMetric["id"],
  evidenceClass: ReportProductionEvidenceClass,
): ReportProductionObservationStatistics {
  const eligible = collectEligibleObservationValues(observations, comparisonKey, component, metricId, evidenceClass);
  const base = emptyObservationStatistics(comparisonKey, component, metricId, evidenceClass);
  if (eligible.length === 0) return base;

  const units = new Set(eligible.map(({ unit }) => unit));
  if (units.size !== 1) return base;
  return buildAvailableObservationStatistics(base, eligible);
}

function collectEligibleObservationValues(
  observations: readonly ReportProductionObservation[],
  comparisonKey: string,
  component: ReportProductionComponent,
  metricId: ReportProductionObservationMetric["id"],
  evidenceClass: ReportProductionEvidenceClass,
) {
  return observations.flatMap((observation) => {
    if (reportProductionObservationContainsPrivateContent(observation)) return [];
    if (observation.quality !== "QUALIFIED" || observation.comparisonKey !== comparisonKey) return [];
    const date = validObservationDate(observation.recordedAt);
    if (!date) return [];
    return observation.metrics.flatMap((metric) =>
      metric.component === component
        && metric.id === metricId
        && metric.evidenceClass === evidenceClass
        && !NON_STATISTICAL_EVIDENCE.has(metric.evidenceClass)
        && metric.value !== null
        && Number.isFinite(metric.value)
        && metric.value >= 0
        ? [{ date, value: metric.value, unit: metric.unit }]
        : [],
    );
  });
}

function emptyObservationStatistics(
  comparisonKey: string,
  component: ReportProductionComponent,
  metricId: ReportProductionObservationMetric["id"],
  evidenceClass: ReportProductionEvidenceClass,
): ReportProductionObservationStatistics {
  return {
    comparisonKey,
    component,
    metricId,
    evidenceClass,
    status: "INSUFFICIENT_DATA" as const,
    unit: null,
    sampleSize: 0,
    mean: null,
    median: null,
    minimum: null,
    maximum: null,
    p10: null,
    p90: null,
    dateRange: null,
    percentileMethod: null,
  };
}

function buildAvailableObservationStatistics(
  base: ReportProductionObservationStatistics,
  eligible: ReturnType<typeof collectEligibleObservationValues>,
): ReportProductionObservationStatistics {
  const values = eligible.map(({ value }) => value).sort((left, right) => left - right);
  const dates = eligible.map(({ date }) => date).sort();
  const hasQuantiles = values.length >= QUANTILE_MINIMUM_SAMPLE_SIZE;
  return {
    ...base,
    status: "AVAILABLE" as const,
    unit: eligible[0].unit,
    sampleSize: values.length,
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    median: median(values),
    minimum: values[0],
    maximum: values[values.length - 1],
    p10: hasQuantiles ? nearestRank(values, 0.1) : null,
    p90: hasQuantiles ? nearestRank(values, 0.9) : null,
    dateRange: { from: dates[0], to: dates[dates.length - 1] },
    percentileMethod: hasQuantiles ? "nearest-rank" as const : null,
  };
}

type ReportProductionObservationGroup = {
  comparisonKey: string;
  component: ReportProductionComponent;
  metricId: ReportProductionObservationMetric["id"];
  evidenceClass: ReportProductionEvidenceClass;
};

function collectReportProductionObservationGroups(
  observations: readonly ReportProductionObservation[],
): Map<string, ReportProductionObservationGroup> {
  const groups = new Map<string, ReportProductionObservationGroup>();
  for (const observation of observations) {
    for (const metric of observation.metrics) {
      if (NON_STATISTICAL_EVIDENCE.has(metric.evidenceClass)) continue;
      const key = [observation.comparisonKey, metric.component, metric.id, metric.evidenceClass].join("\u0000");
      groups.set(key, {
        comparisonKey: observation.comparisonKey,
        component: metric.component,
        metricId: metric.id,
        evidenceClass: metric.evidenceClass,
      });
    }
  }
  return groups;
}

export function buildReportProductionObservationSummary() {
  const observations = REPORT_PRODUCTION_OBSERVATION_REFERENCE.observations;
  const statistics = [...collectReportProductionObservationGroups(observations).values()].map(({ comparisonKey, component, metricId, evidenceClass }) =>
    summarizeReportProductionObservations(observations, comparisonKey, component, metricId, evidenceClass),
  );
  return {
    schema: REPORT_PRODUCTION_OBSERVATION_REFERENCE.schema,
    schemaVersion: REPORT_PRODUCTION_OBSERVATION_REFERENCE.schemaVersion,
    datasetVersion: REPORT_PRODUCTION_OBSERVATION_REFERENCE.datasetVersion,
    status: statistics.some(({ status }) => status === "AVAILABLE") ? "AVAILABLE" as const : "INSUFFICIENT_DATA" as const,
    observationCount: observations.length,
    statistics,
  };
}
