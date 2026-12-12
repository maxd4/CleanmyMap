import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiClimateContributionsPanel } from "./ai-climate-contributions-panel";

const estimate = { executionEnvironment: "cloud_api", physicalTotals: { facilityEnergyKwh: 345, operationalKgCo2e: 120.75, partialLcaKgCo2e: 156.975 } };
describe("AiClimateContributionsPanel", () => {
  it("renders priced contributions, the same-workload France reference and qualified provider links", () => {
    const html = renderToStaticMarkup(<AiClimateContributionsPanel estimate={estimate} />);
    expect(html).toContain("France (simulation)");
    expect(html).toContain("ACV partielle estimée");
    expect(html).toContain("Scaleway");
    expect(html).toContain("Infomaniak");
    expect(html).toContain("BlixAI");
    expect(html).toContain("pays exact non établi");
    expect(html).toContain("GoodPlanet");
    expect(html).toContain("Sur devis");
    expect(html).toContain("Réduire son empreinte et contribuer au climat");
  });
  it("localizes English and renders unknown current emissions without assuming the US", () => {
    const html = renderToStaticMarkup(<AiClimateContributionsPanel isFrench={false} estimate={{ ...estimate, physicalTotals: { facilityEnergyKwh: 345, operationalKgCo2e: null } }} />);
    expect(html).toContain("Reduce your footprint and contribute to climate action");
    expect(html).toContain("6.9 kg CO₂e");
    expect(html).toContain("NA");
    expect(html).not.toContain("Estimated partial LCA");
    expect(html).toContain("Quote required");
  });
  it("does not render a cloud panel for local or mixed execution", () => {
    expect(renderToStaticMarkup(<AiClimateContributionsPanel estimate={{ ...estimate, executionEnvironment: "local_device" }} />)).toBe("");
    expect(renderToStaticMarkup(<AiClimateContributionsPanel estimate={{ ...estimate, scientificTrace: { infrastructure: { executionEnvironment: "MIXED" } } }} />)).toBe("");
  });
  it("preserves zero and missing site energy", () => {
    const empty = renderToStaticMarkup(<AiClimateContributionsPanel estimate={{ ...estimate, physicalTotals: { facilityEnergyKwh: null, operationalKgCo2e: null } }} />);
    const zero = renderToStaticMarkup(<AiClimateContributionsPanel estimate={{ ...estimate, physicalTotals: { facilityEnergyKwh: 0, operationalKgCo2e: 0 } }} />);
    expect(empty).toContain("NA");
    expect(zero).toContain("0 kg CO₂e");
    expect(empty).not.toContain("94,29");
  });
});
