import { describe, expect, it } from "vitest";
import { calculatePersonalAiUsageCoverage, historicalCleanMyMapCoverage } from "./personal-ai-usage-coverage";

describe("personal AI usage coverage", () => {
  it("keeps provider-recorded, declared and estimated volumes distinct and unknown physical gaps explicit", () => {
    const result = calculatePersonalAiUsageCoverage([
      { id: "record", platform: "OpenAI API", model: null, profile: "ALL_SCENARIOS", period: "2026-01", volume: 100, status: "DOCUMENTED", provenance: "export", uncertainty: "scope partiel" },
      { id: "decl", platform: "Codex", model: null, profile: "ALL_SCENARIOS", period: "2026-01", volume: 20, status: "DECLARED", provenance: "user", uncertainty: "non mesuré" },
      { id: "est", platform: "ChatGPT", model: null, profile: "ALL_SCENARIOS", period: "2026-01", volume: 10, status: "ESTIMATED", provenance: "hypothesis", uncertainty: "high" },
    ]);
    expect(result.documentedTokens).toBe(100);
    expect(result.declaredTokens).toBe(20);
    expect(result.estimatedTokens).toBe(10);
    expect(result.consolidatedTokens).toBe(130);
    expect(result.potentiallyMissing).toBe("UNKNOWN");
    expect(result.correctionPercent).toBeCloseTo(8.3333);
  });

  it("retains the historical CleanMyMap illustration without assigning a single historical model", () => {
    const result = historicalCleanMyMapCoverage();
    expect(result.declaredTokens).toBe(15_000_000_000);
    expect(result.estimatedTokens).toBe(5_000_000_000);
    expect(result.consolidatedTokens).toBe(20_000_000_000);
    expect(result.correctionPercent).toBeCloseTo(33.3333);
    expect(result.segments.every(({ segment }) => segment.model === null)).toBe(true);
    expect(result.segments.every(({ scenarios }) => scenarios?.cases.length)).toBe(true);
  });
});
