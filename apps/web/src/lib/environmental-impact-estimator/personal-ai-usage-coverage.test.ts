import { describe, expect, it } from "vitest";
import { calculatePersonalAiUsageCoverage, historicalCleanMyMapCoverage, MAX_COVERAGE_TRACE_SEGMENTS, type PersonalAiUsageSegment } from "./personal-ai-usage-coverage";

function segment(overrides: Partial<PersonalAiUsageSegment> & Pick<PersonalAiUsageSegment, "id" | "status" | "volume">): PersonalAiUsageSegment {
  return {
    id: overrides.id, status: overrides.status, volume: overrides.volume,
    platform: overrides.platform ?? "OpenAI API", productIdentity: overrides.productIdentity === undefined ? "openai:api" : overrides.productIdentity,
    model: overrides.model ?? null, profile: "ALL_SCENARIOS",
    periodStartUtc: overrides.periodStartUtc === undefined ? "2026-01-01T00:00:00.000Z" : overrides.periodStartUtc,
    periodEndUtc: overrides.periodEndUtc === undefined ? "2026-01-02T00:00:00.000Z" : overrides.periodEndUtc,
    provenance: overrides.provenance ?? "fixture", uncertainty: overrides.uncertainty ?? "fixture",
    ...(overrides.estimatorInput ? { estimatorInput: overrides.estimatorInput } : {}),
    ...(overrides.sourceRegion === undefined ? {} : { sourceRegion: overrides.sourceRegion }),
  };
}

describe("personal AI usage coverage", () => {
  it("keeps provider-recorded, declared and estimated volumes distinct and unknown physical gaps explicit", () => {
    const result = calculatePersonalAiUsageCoverage([
      segment({ id: "record", status: "DOCUMENTED", volume: 100, productIdentity: "openai:api", periodStartUtc: "2026-01-01T00:00:00Z", periodEndUtc: "2026-01-02T00:00:00Z" }),
      segment({ id: "decl", status: "DECLARED", volume: 20, productIdentity: "anthropic:api" }),
      segment({ id: "est", status: "ESTIMATED", volume: 10, productIdentity: "google:api" }),
    ]);
    expect(result.documentedTokens).toBe(100);
    expect(result.declaredTokens).toBe(20);
    expect(result.estimatedTokens).toBe(10);
    expect(result.consolidatedTokens).toBe(130);
    expect(result.potentiallyMissing).toBe("UNKNOWN");
    expect(result.correctionPercent).toBeCloseTo(8.3333);
  });

  it("preserves unknown volumes in each aggregate instead of replacing them with zero", () => {
    const result = calculatePersonalAiUsageCoverage([
      segment({ id: "decl-known", status: "DECLARED", volume: 20, productIdentity: "anthropic:api" }),
      segment({ id: "decl-unknown", status: "DECLARED", volume: null, productIdentity: "google:api" }),
      segment({ id: "est-unknown", status: "ESTIMATED", volume: null, productIdentity: "mistral:api" }),
    ]);
    expect(result.declaredTokens).toBeNull();
    expect(result.estimatedTokens).toBeNull();
    expect(result.consolidatedTokens).toBeNull();
  });

  it("retains an unknown imported product identity without relabeling it as an API", () => {
    const result = calculatePersonalAiUsageCoverage([
      segment({ id: "unknown-provider-product", status: "DOCUMENTED", volume: 25, productIdentity: null, platform: "Fournisseur non identifié" }),
      segment({ id: "openai-api", status: "DOCUMENTED", volume: 40, productIdentity: "openai:api" }),
    ]);
    expect(result.segments[0]?.segment.productIdentity).toBeNull();
    expect(result.consolidatedTokens).toBe(65);
  });

  it("revalidates persisted supplements against selected imports using stable product identity and UTC bounds", () => {
    const result = calculatePersonalAiUsageCoverage([
      segment({ id: "import", status: "DOCUMENTED", volume: 100, periodStartUtc: "2026-01-01T00:00:00Z", periodEndUtc: "2026-01-02T00:00:00Z" }),
      segment({ id: "alias", platform: "ChatGPT", productIdentity: "openai:api", status: "DECLARED", volume: 20, periodStartUtc: "2026-01-01T12:00:00Z", periodEndUtc: "2026-01-03T00:00:00Z" }),
    ]);
    expect(result.segments[1]?.compatibilityIssue).toContain("Chevauchement possible");
    expect(result.declaredTokens).toBeNull();
    expect(result.consolidatedTokens).toBe(100);
    expect(result.aggregates[0]?.physicalTotals.itEnergyKwh).not.toBeNull();

    const disjoint = calculatePersonalAiUsageCoverage([
      segment({ id: "import", status: "DOCUMENTED", volume: 100 }),
      segment({ id: "later", status: "DECLARED", volume: 20, periodStartUtc: "2026-01-02T00:00:00Z", periodEndUtc: "2026-01-03T00:00:00Z" }),
    ]);
    expect(disjoint.segments[1]?.compatibilityIssue).toBeNull();
    expect(disjoint.consolidatedTokens).toBe(120);
  });

  it("treats a missing time bound as possible overlap", () => {
    const result = calculatePersonalAiUsageCoverage([
      segment({ id: "import", status: "DOCUMENTED", volume: 100 }),
      segment({ id: "unknown-window", status: "DECLARED", volume: 20, periodStartUtc: null, periodEndUtc: null }),
    ]);
    expect(result.segments[1]?.compatibilityIssue).toContain("Chevauchement possible");
    expect(result.consolidatedTokens).toBe(100);
  });

  it("retains qualified counters and region from imported estimator inputs", () => {
    const input = {
      modelId: "openai/gpt-4.1", region: "FR" as const, requestCount: 7,
      textUsage: { totalTokens: 140, inputTokens: 100, outputTokens: 40, cachedTokens: 20, granularity: "AGGREGATE" as const },
    };
    const result = calculatePersonalAiUsageCoverage([segment({ id: "qualified", status: "DOCUMENTED", volume: 140, estimatorInput: input, sourceRegion: "FR" })]);
    const traceInput = result.segments[0]?.scenarios?.scientificTrace.input;
    expect(traceInput).toMatchObject({ modelId: input.modelId, region: "FR", requestCount: 7, textUsage: input.textUsage });
    expect(result.segments[0]?.segment.sourceRegion).toBe("FR");
  });

  it("skips scenario traces above the browser safety budget while retaining exact token counts", () => {
    const largeSelection = Array.from({ length: MAX_COVERAGE_TRACE_SEGMENTS + 1 }, (_, index) =>
      segment({ id: `row-${index}`, status: "DOCUMENTED", volume: index + 1, productIdentity: "openai:api", periodStartUtc: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`, periodEndUtc: `2026-01-${String(index + 2).padStart(2, "0")}T00:00:00Z` }));
    const result = calculatePersonalAiUsageCoverage(largeSelection);
    expect(result.performanceLimitReached).toBe(true);
    expect(result.segments.every(({ scenarios }) => scenarios === null)).toBe(true);
    expect(result.aggregates).toEqual([]);
    expect(result.documentedTokens).toBe(5_151);
  });

  it("retains the historical CleanMyMap illustration without merging it into selected import data", () => {
    const result = historicalCleanMyMapCoverage();
    expect(result.declaredTokens).toBe(15_000_000_000);
    expect(result.estimatedTokens).toBe(5_000_000_000);
    expect(result.consolidatedTokens).toBe(20_000_000_000);
    expect(result.correctionPercent).toBeCloseTo(33.3333);
    expect(result.segments.every(({ segment }) => segment.model === null)).toBe(true);
    expect(result.segments.every(({ scenarios }) => scenarios?.cases.length)).toBe(true);
  });
});
