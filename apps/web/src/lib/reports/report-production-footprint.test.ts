import { describe, expect, it } from "vitest";
import { buildReportProductionFootprintReference } from "./report-production-footprint";

describe("report production footprint reference", () => {
  it("keeps Markdown server production unavailable without instrumentation", () => {
    const reference = buildReportProductionFootprintReference();

    expect(reference.markdownExport).toMatchObject({
      status: "UNAVAILABLE",
      aiModelCalledByCleanMyMap: false,
      greenhouseGas: { value: null, unit: "gCO₂e" },
      water: {
        direct: { value: null, unit: "mL" },
        indirect: { value: null, unit: "mL" },
        total: { value: null, unit: "mL" },
      },
    });
    expect(reference.markdownExport.missing.length).toBeGreaterThan(0);
  });

  it("exposes the canonical versioned energy sensitivity scenarios without treating them as a confidence interval", () => {
    const reference = buildReportProductionFootprintReference();

    expect(reference.externalPdf.referenceVolume).toEqual({ value: 1_000_000, unit: "tokens textuels" });
    expect(reference.externalPdf.inferenceEnergy.scenarios.map(({ value, unit, status, version, date }) => ({ value, unit, status, version, date }))).toEqual([
      { value: 0.06, unit: "kWh/million_tokens", status: "ASSUMPTION", version: "2026.05-v1", date: "2026-05" },
      { value: 0.3, unit: "kWh/million_tokens", status: "ASSUMPTION", version: "2026.05-v1", date: "2026-05" },
      { value: 0.6, unit: "kWh/million_tokens", status: "ASSUMPTION", version: "2026.05-v1", date: "2026-05" },
    ]);
    expect(reference.externalPdf.inferenceEnergy.interpretation).toContain("pas une moyenne mesurée");
  });

  it("keeps carbon, water, tools, and total partial when workload and infrastructure evidence are absent", () => {
    const reference = buildReportProductionFootprintReference();

    expect(reference.externalPdf).toMatchObject({
      status: "PARTIAL",
      actualProvider: null,
      actualModel: null,
      actualInputTokens: null,
      actualOutputTokens: null,
      greenhouseGas: { status: "UNAVAILABLE", value: null, unit: "gCO₂e" },
      water: {
        status: "UNAVAILABLE",
        direct: { value: null, unit: "mL" },
        indirect: { value: null, unit: "mL" },
        total: { value: null, unit: "mL" },
      },
      total: { status: "PARTIAL", value: null },
    });
    expect(reference.externalPdf.toolsAndCompilation.missing.length).toBeGreaterThan(0);
    expect(reference.accountingRules.some((rule) => rule.includes("déjà inclus"))).toBe(true);
  });

  it("keeps a published provider benchmark explicitly non-transferable", () => {
    const reference = buildReportProductionFootprintReference();

    expect(reference.publishedComparator).toMatchObject({
      provider: "Google",
      service: "Gemini Apps",
      energy: { value: 0.24, unit: "Wh" },
      greenhouseGas: { value: 0.03, unit: "gCO₂e" },
      water: { value: 0.26, unit: "mL" },
    });
    expect(reference.publishedComparator.limitation).toContain("ne décrit pas");
  });

  it("keeps the production stages separate, unknown, and in canonical output units", () => {
    const reference = buildReportProductionFootprintReference();
    expect(reference.productionStages.map(({ id }) => id)).toEqual([
      "data_preparation", "markdown_generation", "map_generation", "image_generation",
      "csv_generation", "zip_archive", "storage", "transfer", "external_inference",
      "external_tools", "pdf_compilation",
    ]);
    expect(reference.productionStages.every((stage) =>
      stage.greenhouseGas.unit === "gCO₂e"
        && stage.waterDirect.unit === "mL"
        && stage.waterIndirect.unit === "mL"
        && stage.energy.value === null
        && stage.greenhouseGas.value === null
        && stage.waterDirect.value === null
        && stage.waterIndirect.value === null,
    )).toBe(true);
    expect(reference.productionStages.find(({ id }) => id === "map_generation")?.status)
      .toBe("NOT_PRODUCED_BY_CLEANYMAP_V1");
    expect(reference.conversions.carbon.formula).toContain("× 1000");
    expect(reference.conversions.energy.multiplier).toBe(1000);
    expect(reference.conversions.waterIndirect.outputUnit).toBe("mL");
    expect(reference.conversions.waterVolume.multiplier).toBe(1000);
    expect(reference.total).toMatchObject({ status: "PARTIAL", greenhouseGas: { value: null } });
  });
});
