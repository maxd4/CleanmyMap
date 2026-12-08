import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_KG_CO2E_2025,
  FRENCH_PERSON_ANNUAL_RESIDENTIAL_ELECTRICITY_KWH_2025,
  FRENCH_PERSON_ANNUAL_WATER_LITERS,
} from "@/lib/impact/impact-terrain-2026";
import { FrenchAnnualImpactComparison } from "./french-annual-impact-comparison";

describe("French annual impact references", () => {
  it("renders monthly or yearly equivalents from shared references and keeps unavailable impacts as NA", () => {
    const markup = renderToStaticMarkup(<FrenchAnnualImpactComparison isFrench={false} series={[
      {
        label: { fr: "Central", en: "Central" },
        amounts: {
          residentialElectricityKwh: FRENCH_PERSON_ANNUAL_RESIDENTIAL_ELECTRICITY_KWH_2025,
          consumptionCarbonKgCo2e: FRENCH_PERSON_ANNUAL_CONSUMPTION_CARBON_KG_CO2E_2025 / 2,
          waterLiters: FRENCH_PERSON_ANNUAL_WATER_LITERS,
        },
      },
      { label: { fr: "Haut", en: "High" }, amounts: { residentialElectricityKwh: null, consumptionCarbonKgCo2e: null, waterLiters: null } },
    ]} />);

    expect(markup).toContain("French annual per-person references");
    expect(markup).toContain("Average residential electricity");
    expect(markup).toContain("Annual consumption carbon footprint");
    expect(markup).toContain("Annual domestic water");
    expect(markup).toContain("1 year");
    expect(markup).toContain("6 months");
    expect(markup).toContain(">NA<");
    expect(markup).toContain("territorial emissions");
    expect(markup).toContain("not a full LCA");
  });

  it("labels direct or indirect water comparisons as partial and never presents them as pollution-water proxies", () => {
    const markup = renderToStaticMarkup(<FrenchAnnualImpactComparison series={[
      { label: { fr: "Direct", en: "Direct" }, amounts: { waterDirectLiters: 2_000 } },
      { label: { fr: "Indirect", en: "Indirect" }, amounts: { waterIndirectLiters: 1_000 } },
    ]} />);

    expect(markup).toContain("Partielle — eau directe seulement");
    expect(markup).toContain("Partielle — eau indirecte seulement");
    expect(markup).toContain("proxy historique CleanMyMap");
    expect(markup).not.toContain("500 L par mégot");
  });
});
