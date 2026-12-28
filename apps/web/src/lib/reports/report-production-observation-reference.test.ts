import { describe, expect, it } from "vitest";
import {
  REPORT_PRODUCTION_OBSERVATION_REFERENCE,
  buildReportProductionObservationSummary,
  reportProductionObservationContainsPrivateContent,
  summarizeReportProductionObservations,
  type ReportProductionObservation,
  type ReportProductionObservationMetric,
} from "./report-production-observation-reference";

const COMPARISON_KEY = "provider:model:reasoning:report-config:tool-set:inference:v1";

function metric(
  value: number | null,
  overrides: Partial<ReportProductionObservationMetric> = {},
): ReportProductionObservationMetric {
  return {
    id: "energy",
    component: "external_inference",
    evidenceClass: "INSTRUMENTED_MEASUREMENT",
    value,
    unit: "Wh",
    boundary: "inférence seule",
    method: "compteur d’énergie instrumenté",
    assumptions: [],
    sources: ["https://example.test/meter-record"],
    version: "meter-v1",
    ...overrides,
  };
}

function observation(
  id: string,
  value: number | null,
  overrides: Partial<ReportProductionObservation> = {},
): ReportProductionObservation {
  return {
    id,
    schema: "cleanmymap.report-production-observation",
    schemaVersion: 2,
    recordedAt: `2026-01-${String(Number(id.replace(/\D/g, "")) || 1).padStart(2, "0")}T12:00:00.000Z`,
    quality: "QUALIFIED",
    qualityNotes: ["Configuration, tokens, frontière et source concordent."],
    comparisonKey: COMPARISON_KEY,
    configuration: {
      reportMode: "default",
      selectedSections: ["results"],
      visualStyle: "plain",
      language: "fr",
      provider: "provider-x",
      model: "model-y",
      reasoningMode: "standard",
      inputTokens: 1000,
      outputTokens: 500,
      cachedTokens: null,
      reasoningTokens: null,
      tools: [],
      packageSha256: "a".repeat(64),
      resourceVersions: ["template-v1", "brief-v6"],
    },
    metrics: [metric(value)],
    ...overrides,
  };
}

function summarize(
  observations: readonly ReportProductionObservation[],
  evidenceClass: ReportProductionObservationMetric["evidenceClass"] = "INSTRUMENTED_MEASUREMENT",
) {
  return summarizeReportProductionObservations(
    observations,
    COMPARISON_KEY,
    "external_inference",
    "energy",
    evidenceClass,
  );
}

describe("report production observation reference", () => {
  it("keeps the manually maintained dataset empty until qualified evidence is available", () => {
    expect(REPORT_PRODUCTION_OBSERVATION_REFERENCE).toMatchObject({
      schemaVersion: 2,
      datasetVersion: "2026-12-28-v2",
      status: "INSUFFICIENT_DATA",
      observations: [],
    });
    expect(buildReportProductionObservationSummary()).toMatchObject({
      status: "INSUFFICIENT_DATA",
      observationCount: 0,
      statistics: [],
    });
  });

  it("excludes unqualified, AI-produced, unknown, null, non-finite, negative, and incomparable values", () => {
    const observations = [
      observation("1", 4),
      observation("2", 99, { quality: "UNQUALIFIED" }),
      observation("3", 88, { metrics: [metric(88, { evidenceClass: "AI_PRODUCED_ESTIMATE" })] }),
      observation("4", null),
      observation("5", Number.NaN),
      observation("6", -1),
      observation("7", 77, { comparisonKey: "another-model" }),
      observation("8", 66, { recordedAt: "2026-02-31T12:00:00.000Z" }),
    ];

    expect(summarize(observations)).toMatchObject({
      status: "AVAILABLE",
      sampleSize: 1,
      mean: 4,
      median: 4,
      minimum: 4,
      maximum: 4,
      p10: null,
      p90: null,
      dateRange: { from: "2026-01-01", to: "2026-01-01" },
    });
  });

  it("keeps evidence classes and production components in separate series", () => {
    const measured = observation("1", 1);
    const declared = observation("2", 2, {
      metrics: [metric(2, { evidenceClass: "PROVIDER_DECLARATION" })],
    });
    const csv = observation("3", 3, {
      metrics: [metric(3, { component: "csv_generation" })],
    });
    expect(summarize([measured, declared]).sampleSize).toBe(1);
    expect(summarize([measured], "PROVIDER_DECLARATION").status).toBe("INSUFFICIENT_DATA");
    const conventional = observation("4", 6, {
      metrics: [metric(6, { evidenceClass: "CONVENTIONAL_ESTIMATE" })],
    });
    expect(summarize([conventional], "CONVENTIONAL_ESTIMATE")).toMatchObject({
      status: "AVAILABLE",
      evidenceClass: "CONVENTIONAL_ESTIMATE",
      sampleSize: 1,
      mean: 6,
    });
    const unknown = observation("5", null, {
      metrics: [metric(null, { evidenceClass: "UNKNOWN" })],
    });
    expect(summarize([unknown], "UNKNOWN").status).toBe("INSUFFICIENT_DATA");
    expect(summarizeReportProductionObservations(
      [measured, csv], COMPARISON_KEY, "csv_generation", "energy", "INSTRUMENTED_MEASUREMENT",
    )).toMatchObject({ status: "AVAILABLE", sampleSize: 1, mean: 3 });
  });

  it("computes descriptive statistics and nearest-rank P10/P90 only at the documented threshold", () => {
    const sample = Array.from({ length: 10 }, (_, index) => observation(String(index + 1), index + 1));
    expect(summarize(sample)).toMatchObject({
      status: "AVAILABLE",
      evidenceClass: "INSTRUMENTED_MEASUREMENT",
      unit: "Wh",
      sampleSize: 10,
      mean: 5.5,
      median: 5.5,
      minimum: 1,
      maximum: 10,
      p10: 1,
      p90: 9,
      percentileMethod: "nearest-rank",
    });
  });

  it("rejects mixed units and private report content from empirical summaries", () => {
    const first = observation("1", 1);
    const differentUnit = observation("2", 2, {
      metrics: [metric(2, { unit: "kWh" })],
    });
    expect(summarize([first, differentUnit]).status).toBe("INSUFFICIENT_DATA");
    expect(reportProductionObservationContainsPrivateContent(first)).toBe(false);
    expect(reportProductionObservationContainsPrivateContent({ ...first, reportText: "private report" })).toBe(true);
    expect(reportProductionObservationContainsPrivateContent({ ...first, qualityNotes: ["person@example.test"] })).toBe(true);
  });
});
