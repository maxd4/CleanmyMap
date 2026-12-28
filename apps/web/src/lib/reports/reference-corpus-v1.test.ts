import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Corpus = {
  schema: string;
  corpusId: string;
  version: number;
  status: string;
  dataClass: string;
  observations: { status: string };
  dataStateRules: { notApplicable: string };
  records: Array<{
    id: string;
    fictional: boolean;
    participantsDeclared: number;
    wasteKgObserved: number | null;
    cigaretteButtsCounted: number | null;
  }>;
  scenarios: Array<{
    id: string;
    scope: string;
    recordIds?: string[];
    recordGenerator?: { count: number };
    period: { id: string };
    reportTheme: string;
    presentation: {
      mode: string;
      style: string;
      locale: string;
    };
    modules: Record<string, boolean>;
    selection?: { chapterIds: string[] };
    expected: {
      packageKind: string;
      requiredParts?: string[];
      selectedParts?: string[];
      metrics?: Array<{
        id: string;
        value: number | null;
        unit: string;
        status: string;
        coverage?: { known: number; total: number };
      }>;
      resourceExpectations?: Record<string, string>;
    };
  }>;
  scoring: { criticalErrorsBlockPass: boolean; weightsPercent: Record<string, number> };
};

async function loadCorpus(): Promise<Corpus> {
  const path = fileURLToPath(new URL("../../../../../documentation/features/reports/reference-corpus-v1.json", import.meta.url));
  return JSON.parse(await readFile(path, "utf8")) as Corpus;
}

describe("REP-016 reference corpus v1", () => {
  it("keeps fictional data, expected totals and manual-result status explicit", async () => {
    const corpus = await loadCorpus();
    expect(corpus.schema).toBe("cleanmymap.manual-report-benchmark-corpus");
    expect(corpus.version).toBe(1);
    expect(corpus.status).toBe("READY_FOR_MANUAL_EXPERIMENT");
    expect(corpus.dataClass).toBe("FICTIONAL_ONLY");
    expect(corpus.observations.status).toBe("NOT_AVAILABLE");
    expect(corpus.dataStateRules.notApplicable).toContain("ne pas en inventer");
    expect(corpus.records.every((record) => record.fictional)).toBe(true);
    expect(new Set(corpus.records.map((record) => record.id)).size).toBe(corpus.records.length);

    const annual = corpus.scenarios.find((scenario) => scenario.id === "S05-annual-2026-proxy-and-extreme");
    const annualRecords = corpus.records.filter((record) => annual?.recordIds?.includes(record.id));
    expect(annualRecords.reduce((sum, record) => sum + record.participantsDeclared, 0)).toBe(544);
    expect(annualRecords.reduce((sum, record) => sum + (record.wasteKgObserved ?? 0), 0)).toBe(100114.5);
    expect(annualRecords.filter((record) => record.wasteKgObserved !== null)).toHaveLength(5);
    expect(annualRecords.reduce((sum, record) => sum + (record.cigaretteButtsCounted ?? 0), 0)).toBe(5040);
    expect(annualRecords.filter((record) => record.cigaretteButtsCounted !== null)).toHaveLength(4);
    expect(annual?.expected.metrics?.find((metric) => metric.id === "impact.co2_avoided")?.value).toBe(120137.4);
    expect(annual?.expected.metrics?.find((metric) => metric.id === "impact.water_protected")?.value).toBe(2520000);
  });

  it("covers the requested dimensions without claiming unavailable export capabilities", async () => {
    const corpus = await loadCorpus();
    const scenarios = corpus.scenarios;
    const periods = new Set(scenarios.map((scenario) => scenario.period.id));
    const themes = new Set(scenarios.map((scenario) => scenario.reportTheme));
    const languages = new Set(scenarios.map((scenario) => scenario.presentation.locale));
    const styles = new Set(scenarios.map((scenario) => scenario.presentation.style));
    const kinds = new Set(scenarios.map((scenario) => scenario.expected.packageKind));
    for (const period of ["calendar_week_v2", "calendar_month_v2", "first_half_year_v2", "calendar_year_v2"]) {
      expect(periods.has(period)).toBe(true);
    }
    expect(themes).toEqual(new Set(["impact", "scientific"]));
    expect(languages).toEqual(new Set(["fr", "en"]));
    expect(styles).toEqual(new Set(["monochrome", "colorful"]));
    expect(kinds).toEqual(new Set(["markdown", "zip"]));
    expect(scenarios.some((scenario) => scenario.presentation.mode === "one_page")).toBe(true);
    expect(scenarios.some((scenario) => scenario.scope === "single_action")).toBe(true);
    expect(scenarios.some((scenario) => scenario.scope === "multi_action")).toBe(true);
    expect(scenarios.some((scenario) => scenario.recordGenerator?.count === 100)).toBe(true);
    expect(scenarios.some((scenario) => Object.values(scenario.modules).every((enabled) => !enabled) && scenario.selection?.chapterIds.length === 0)).toBe(true);
    expect(scenarios.find((scenario) => scenario.id === "S08-media-and-map-omission-control")?.expected.resourceExpectations).toEqual({
      map: "omitted:geometry-or-basemap-rights-unverified",
      photos: "omitted:reuse-rights-and-source-provenance-unverified",
    });
    expect(corpus.scoring.criticalErrorsBlockPass).toBe(true);
    expect(Object.values(corpus.scoring.weightsPercent).reduce((sum, weight) => sum + weight, 0)).toBe(100);
  });
});
