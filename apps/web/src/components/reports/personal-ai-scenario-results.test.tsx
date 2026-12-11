import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { estimatePersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { PersonalAiScenarioResults } from "./personal-ai-scenario-results";

describe("PersonalAiScenarioResults localization", () => {
  it("renders result indicators and methods in the active English locale", () => {
    const matrix = estimatePersonalAiScenarioMatrix({ input: { modelId: "anthropic/claude-fable-5.2", textUsage: { totalTokens: 10_000 }, region: "UNKNOWN" } });
    const markup = renderToStaticMarkup(<PersonalAiScenarioResults matrix={matrix} selectedProfileId="U2" onProfileChange={() => undefined} isFrench={false} />);

    expect(markup).toContain("Environmental footprint of your AI use");
    expect(markup).toContain("Operational emissions");
    expect(markup).toContain("Unavailable (NA)");
    expect(markup).toContain("Low and high: EcoLogits estimate; central value: independent CleanMyMap generic reference");
    expect(markup).toContain("Sensitivity scenarios are not a statistical confidence interval");
    expect(markup).toContain("French annual per-person references");
    expect(markup).toContain("Annual domestic water");
  });
});
