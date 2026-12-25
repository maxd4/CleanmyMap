export const REPORT_PRODUCTION_OBSERVATION_SCHEMA = "cleanmymap.report-production-observation";
export const REPORT_PRODUCTION_OBSERVATION_SCHEMA_VERSION = 1;
export const REPORT_PRODUCTION_OBSERVATION_DATASET_VERSION = "2026-12-25-v1";

export type ReportProductionEvidenceClass =
  | "INSTRUMENTED_MEASUREMENT"
  | "PROVIDER_DECLARATION"
  | "CALCULATED_ESTIMATE"
  | "AI_PRODUCED_ESTIMATE";

export type ReportProductionObservationMetric = {
  id: "energy" | "greenhouse_gas" | "water";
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
  evidenceClass: ReportProductionEvidenceClass;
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
  };
  metrics: readonly ReportProductionObservationMetric[];
};

/**
 * Manually maintained reference only. No observation has met the qualification
 * and comparability requirements yet; keep the conventional scenario active.
 */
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
  metricId: ReportProductionObservationMetric["id"],
): ReportProductionObservationStatistics {
  const eligible = observations.flatMap((observation) => {
    if (reportProductionObservationContainsPrivateContent(observation)) return [];
    if (observation.quality !== "QUALIFIED" || observation.comparisonKey !== comparisonKey) return [];
    const date = validObservationDate(observation.recordedAt);
    if (!date) return [];
    if (observation.evidenceClass === "AI_PRODUCED_ESTIMATE") return [];
    return observation.metrics.flatMap((metric) =>
      metric.id === metricId && metric.value !== null && Number.isFinite(metric.value) && metric.value >= 0
        ? [{ date, value: metric.value, unit: metric.unit, evidenceClass: observation.evidenceClass }]
        : [],
    );
  });
  const base = {
    comparisonKey,
    metricId,
    status: "INSUFFICIENT_DATA" as const,
    unit: null,
    evidenceClass: null,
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
  if (eligible.length === 0) return base;

  const units = new Set(eligible.map(({ unit }) => unit));
  const evidenceClasses = new Set(eligible.map(({ evidenceClass }) => evidenceClass));
  if (units.size !== 1 || evidenceClasses.size !== 1) return base;

  const values = eligible.map(({ value }) => value).sort((left, right) => left - right);
  const dates = eligible.map(({ date }) => date).sort();
  const hasQuantiles = values.length >= QUANTILE_MINIMUM_SAMPLE_SIZE;
  return {
    comparisonKey,
    metricId,
    status: "AVAILABLE",
    unit: eligible[0].unit,
    evidenceClass: eligible[0].evidenceClass,
    sampleSize: values.length,
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    median: median(values),
    minimum: values[0],
    maximum: values[values.length - 1],
    p10: hasQuantiles ? nearestRank(values, 0.1) : null,
    p90: hasQuantiles ? nearestRank(values, 0.9) : null,
    dateRange: { from: dates[0], to: dates[dates.length - 1] },
    percentileMethod: hasQuantiles ? "nearest-rank" : null,
  };
}

export function buildReportProductionObservationSummary() {
  const observations = REPORT_PRODUCTION_OBSERVATION_REFERENCE.observations;
  const groups = new Map<string, { comparisonKey: string; metricId: ReportProductionObservationMetric["id"] }>();
  for (const observation of observations) {
    for (const metric of observation.metrics) {
      const key = `${observation.comparisonKey}\u0000${metric.id}`;
      groups.set(key, { comparisonKey: observation.comparisonKey, metricId: metric.id });
    }
  }
  const statistics = [...groups.values()].map(({ comparisonKey, metricId }) =>
    summarizeReportProductionObservations(observations, comparisonKey, metricId),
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
