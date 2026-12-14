import { describe, expect, it } from "vitest";
import { ENVIRONMENTAL_CONTRIBUTION_CATALOG_VERSION, ENVIRONMENTAL_CONTRIBUTIONS, ENVIRONMENTAL_CONTRIBUTION_SOURCES, listEnvironmentalContributionsForActor, validateEnvironmentalContributionCatalog } from "./environmental-contribution-catalog";

describe("canonical environmental contribution catalog", () => {
  it("is versioned, stable, sourced, and internally consistent", () => {
    expect(ENVIRONMENTAL_CONTRIBUTION_CATALOG_VERSION).toMatch(/^\d{4}\.\d{2}-v\d+$/);
    expect(ENVIRONMENTAL_CONTRIBUTIONS.length).toBeGreaterThanOrEqual(15);
    expect(validateEnvironmentalContributionCatalog()).toEqual([]);
    expect(Object.keys(ENVIRONMENTAL_CONTRIBUTION_SOURCES)).toContain("ai-climate-contributions");
  });

  it("covers each requested action family without inventing benefit quantities", () => {
    const categories = new Set(ENVIRONMENTAL_CONTRIBUTIONS.map((item) => item.category));
    for (const category of ["ai-reduction", "digital-sobriety", "waste-prevention", "repair-reuse", "mobility", "energy", "climate-finance", "ecological-restoration", "awareness"] as const) {
      expect(categories.has(category)).toBe(true);
    }
    expect(ENVIRONMENTAL_CONTRIBUTIONS.every((item) => Object.values(item.benefits).every((benefit) => benefit?.status === "NA" && benefit.value === null))).toBe(true);
  });

  it("keeps finance, sequestration, and non-carbon ecological actions distinct", () => {
    expect(ENVIRONMENTAL_CONTRIBUTIONS.find((item) => item.id === "climate.finance-labelled-project")?.impactClass).toBe("PROJECT_FINANCE");
    expect(ENVIRONMENTAL_CONTRIBUTIONS.find((item) => item.id === "climate.offer-goodplanet")?.impactClass).toBe("PROJECT_FINANCE");
    expect(ENVIRONMENTAL_CONTRIBUTIONS.find((item) => item.id === "climate.offer-biochar")?.impactClass).toBe("SEQUESTRATION");
    expect(ENVIRONMENTAL_CONTRIBUTIONS.find((item) => item.id === "ecology.restore-habitat")?.impactClass).toBe("ECOLOGICAL_NON_CARBON");
    expect(ENVIRONMENTAL_CONTRIBUTIONS.find((item) => item.id === "climate.finance-labelled-project")?.benefits["operational-carbon"]?.value).toBeNull();
  });

  it("provides localized content and deterministic actor filtering for engine consumers", () => {
    expect(ENVIRONMENTAL_CONTRIBUTIONS.every((item) => item.localized.fr.title && item.localized.en.title && item.localized.fr.steps.length && item.localized.en.steps.length)).toBe(true);
    for (const actor of ["individual", "company", "association", "school"] as const) {
      expect(listEnvironmentalContributionsForActor(actor).every((item) => item.actors.includes(actor))).toBe(true);
    }
    expect(listEnvironmentalContributionsForActor("individual")).toEqual(ENVIRONMENTAL_CONTRIBUTIONS.filter((item) => item.actors.includes("individual")));
  });

  it("rejects duplicate IDs, malformed benefits, and false numeric NA values", () => {
    const base = ENVIRONMENTAL_CONTRIBUTIONS[0]!;
    expect(validateEnvironmentalContributionCatalog([base, base])).toContain(`${base.id}: duplicate identifier`);
    expect(validateEnvironmentalContributionCatalog([{ ...base, benefits: { energy: { ...base.benefits.energy!, value: 5 } } }])).toContain(`${base.id}.energy: NA benefit must not contain a numeric value`);
    expect(validateEnvironmentalContributionCatalog([{ ...base, cost: { ...base.cost, sourceId: "missing-source" } }])).toContain(`${base.id}.cost: unknown source missing-source`);
  });
});
