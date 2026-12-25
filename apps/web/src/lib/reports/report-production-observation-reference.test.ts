import { describe, expect, it } from "vitest";
import {
  REPORT_PRODUCTION_OBSERVATION_REFERENCE,
  buildReportProductionObservationSummary,
  reportProductionObservationContainsPrivateContent,
  summarizeReportProductionObservations,
  type ReportProductionObservation,
} from "./report-production-observation-reference";

function observation(
  id: string,
  value: number | null,
  overrides: Partial<ReportProductionObservation> = {},
): ReportProductionObservation {
  return {
    id,
    schema: "cleanmymap.report-production-observation",
    schemaVersion: 1,
    recordedAt: `2026-01-${String(Number(id.replace(/\D/g, "")) || 1).padStart(2, "0")}T12:00:00.000Z`,
    evidenceClass: "INSTRUMENTED_MEASUREMENT",
    quality: "QUALIFIED",
    qualityNotes: ["Configuration, tokens, frontière et source concordent."],
    comparisonKey: "provider:model:reasoning:report-config:tool-set:energy-boundary:v1",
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
    },
    metrics: [{
      id: "energy",
      value,
      unit: "Wh",
      boundary: "inférence seule",
      method: "compteur d’énergie instrumenté",
      assumptions: [],
      sources: ["https://example.test/meter-record"],
      version: "meter-v1",
    }],
    ...overrides,
  };
}

describe("report production observation reference", () => {
  it("keeps the initial manually maintained dataset empty and reports insufficient data", () => {
    expect(REPORT_PRODUCTION_OBSERVATION_REFERENCE).toMatchObject({
      schemaVersion: 1,
      datasetVersion: "2026-12-25-v1",
      status: "INSUFFICIENT_DATA",
      observations: [],
    });
    expect(buildReportProductionObservationSummary()).toMatchObject({
      status: "INSUFFICIENT_DATA",
      observationCount: 0,
      statistics: [],
    });
  });

  it("excludes unqualified, AI-produced, unknown, non-finite, negative, and incomparable values", () => {
    const observations = [
      observation("1", 4),
      observation("2", 99, { quality: "UNQUALIFIED" }),
      observation("3", 88, { evidenceClass: "AI_PRODUCED_ESTIMATE" }),
      observation("4", null),
      observation("5", Number.NaN),
      observation("6", -1),
      observation("7", 77, { comparisonKey: "another-model" }),
      observation("8", 66, { recordedAt: "2026-02-31T12:00:00.000Z" }),
    ];

    expect(summarizeReportProductionObservations(observations, observations[0].comparisonKey, "energy")).toMatchObject({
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

  it("does not pool evidence classes or units under one comparison key", () => {
    const instrumented = observation("1", 1);
    const declared = observation("2", 2, { evidenceClass: "PROVIDER_DECLARATION" });
    expect(summarizeReportProductionObservations([instrumented, declared], instrumented.comparisonKey, "energy").status)
      .toBe("INSUFFICIENT_DATA");

    const differentUnit = observation("2", 2, {
      metrics: [{ ...instrumented.metrics[0], unit: "kWh" }],
    });
    expect(summarizeReportProductionObservations([instrumented, differentUnit], instrumented.comparisonKey, "energy").status)
      .toBe("INSUFFICIENT_DATA");
  });

  it("computes descriptive statistics and nearest-rank P10/P90 only at the documented sample threshold", () => {
    const sample = Array.from({ length: 10 }, (_, index) => observation(String(index + 1), index + 1));
    expect(summarizeReportProductionObservations(sample, sample[0].comparisonKey, "energy")).toMatchObject({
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

  it("stores only configuration and measurement metadata, never report content or personal identifiers", () => {
    const serialized = JSON.stringify(REPORT_PRODUCTION_OBSERVATION_REFERENCE);
    expect(serialized).not.toMatch(/reportText|content|email|userId|actionId/i);
    expect(serialized).not.toContain("example.test");
    expect(reportProductionObservationContainsPrivateContent(observation("1", 1))).toBe(false);
    expect(reportProductionObservationContainsPrivateContent({ ...observation("1", 1), reportText: "private report" })).toBe(true);
    expect(reportProductionObservationContainsPrivateContent({ ...observation("1", 1), qualityNotes: ["person@example.test"] })).toBe(true);
  });
});
