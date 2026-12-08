import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HISTORICAL_CLEANMYMAP_USAGE } from "@/lib/environmental-impact-estimator/personal-ai-usage-coverage";
import { PersonalAiUsageCoveragePanel } from "./personal-ai-usage-coverage-panel";

describe("PersonalAiUsageCoveragePanel annual reference comparisons", () => {
  it("shows annual per-person comparisons for low, central, and high in the isolated 20B-token CleanMyMap illustration", () => {
    const markup = renderToStaticMarkup(<PersonalAiUsageCoveragePanel documented={HISTORICAL_CLEANMYMAP_USAGE} />);

    expect(markup).toContain("20 000 000 000");
    expect(markup).toContain("Repères annuels par habitant en France");
    expect(markup).toContain("Bas");
    expect(markup).toContain("Central");
    expect(markup).toContain("Haut");
    expect(markup).toContain("Eau domestique annuelle");
  });
});
