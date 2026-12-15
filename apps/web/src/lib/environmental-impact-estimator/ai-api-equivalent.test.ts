import { describe, expect, it } from "vitest";
import { AI_API_TARIFFS } from "./ai-api-pricing-catalog";
import { calculateApiEquivalent, calculateApiEquivalentBatch, calculateWeeklyApiScenario, DEFAULT_API_PRICING, type ApiPricingInput } from "./ai-api-equivalent";
import { findAiModelSelection } from "./model-catalog";
import { calculatePersonalAiDeclaration, parsePersonalAiDeclaration } from "./personal-ai-declaration-http";
import type { PersonalAiDeclarationDraft } from "./personal-ai-usage-normalization";
import { parseCcusageDaily } from "./cleanmymap-ccusage";
import { calculateCcusageApiEquivalents } from "./ai-api-import-pricing";

const tokens: PersonalAiDeclarationDraft["tokens"] = { inputTotal: 1_000_000_000, inputUncached: 20_000_000,
  cacheRead: 980_000_000, cacheWrite: 0, outputVisible: null, outputReasoning: null, outputTotal: 0, reasoningRelation: "INCLUDED" };
const draft = (patch: Partial<PersonalAiDeclarationDraft> = {}): PersonalAiDeclarationDraft => ({
  provider: "OPENAI", source: "MANUAL", sourceVersion: null, provenance: "USER_DECLARED", granularity: "AGGREGATE",
  periodStartUtc: null, periodEndUtc: null, modelRaw: null, modelCanonical: "openai/gpt-4o", operator: null,
  execution: "CLOUD", inferenceRegion: null, access: "API", requestCount: null, tokens,
  modality: { images: null, audioMinutes: null, videoSeconds: null },
  energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null }, ...patch,
});
const price = (patch: Partial<ApiPricingInput> = {}): ApiPricingInput => ({ ...DEFAULT_API_PRICING, operator: "openai", ...patch });

describe("API equivalents", () => {
  it("references canonical model identities and sources", () => {
    for (const row of AI_API_TARIFFS) {
      expect(findAiModelSelection(row.modelId), row.modelId).toBeDefined();
      expect(row.source).toMatch(/^https:\/\//);
      expect(row.verifiedOn).toBeTruthy();
    }
  });
  it("prices a billion tokens with 98% cache read without double counting", () => {
    const result = calculateApiEquivalent(draft(), price());
    expect(result).toMatchObject({ status: "CALCULATED", amount: "1275", currency: "USD", withoutCache: "2500", netCacheSaving: "1225" });
    expect(result.components).toMatchObject({ input: "50", cacheRead: "1225", cacheWrite: "0", output: "0" });
  });
  it("prices distinct cache write lifetimes and storage, including net cost", () => {
    const usage = draft({ modelCanonical: "anthropic/claude-sonnet-4.6", tokens: { ...tokens, inputTotal: 1_000_000,
      inputUncached: 0, cacheRead: 0, cacheWrite: 1_000_000, outputTotal: 100_000 } });
    const result = calculateApiEquivalent(usage, price({ operator: "anthropic", cacheTtl: "5m", cacheWrite1h: 500_000 }));
    expect(result).toMatchObject({ amount: "6.375", withoutCache: "4.5", netCacheSaving: "-1.875" });
    const google = calculateApiEquivalent(draft({ modelCanonical: "google/gemini-3.1-flash-lite", tokens: {
      ...tokens, inputTotal: 1_000_000, inputUncached: 0, cacheRead: 1_000_000, cacheWrite: 0 } }),
    price({ operator: "google", cacheKind: "EXPLICIT", cacheTokenHours: "500000" }));
    expect(google).toMatchObject({ amount: "0.525", netCacheSaving: "-0.275" });
  });
  it("applies long context only when the per-request tier is established", () => {
    const usage = draft({ modelCanonical: "openai/gpt-6-luna", tokens: { ...tokens, inputTotal: 300_000,
      inputUncached: 300_000, cacheRead: 0, cacheWrite: 0, outputTotal: 100_000 } });
    expect(calculateApiEquivalent(usage, price()).assumptions).toContain("PER_REQUEST_TIER_UNKNOWN");
    expect(calculateApiEquivalent({ ...usage, requestCount: 1 }, price()).amount).toBe("0.135");
    expect(calculateApiEquivalent({ ...usage, requestCount: 2 }, price({ uniformRequestInputTokens: 150_000 })).amount).toBe("0.08");
    expect(calculateApiEquivalent({ ...usage, requestCount: 2 }, price({ uniformRequestInputTokens: 100_000 })).status).toBe("UNAVAILABLE");
  });
  it("uses documented modes and refuses unavailable operators, regions and historical periods", () => {
    const usage = draft({ modelCanonical: "openai/gpt-6-luna", tokens: { ...tokens, inputTotal: 1_000_000, inputUncached: 1_000_000, cacheRead: 0 } });
    expect(calculateApiEquivalent({ ...usage, requestCount: 10 }, price({ mode: "BATCH", uniformRequestInputTokens: 100_000 })).amount).toBe("0.05");
    expect(calculateApiEquivalent({ ...usage, requestCount: 10 }, price({ mode: "FAST", uniformRequestInputTokens: 100_000 })).amount).toBe("0.2");
    expect(calculateApiEquivalent(usage, price({ mode: "PRIORITY" })).status).toBe("UNAVAILABLE");
    expect(calculateApiEquivalent(usage, price({ operator: "azure" })).amount).toBeNull();
    expect(calculateApiEquivalent(usage, price({ region: "EU" })).amount).toBeNull();
    expect(calculateApiEquivalent({ ...usage, periodStartUtc: "2026-01-01T00:00:00Z", periodEndUtc: "2026-02-01T00:00:00Z" }, price({ basis: "USAGE_PERIOD" })).assumptions).toContain("HISTORICAL_RATE_UNAVAILABLE");
  });
  it("versions temporary promotions and refuses a period crossing a price change", () => {
    const usage = draft({ modelCanonical: "openai/gpt-6.2-sol", requestCount: 1,
      tokens: { ...tokens, inputTotal: 1000, inputUncached: 1000, cacheRead: 0 } });
    expect(calculateApiEquivalent(usage, price({ mode: "ULTRAFAST", priceAsOf: "2027-02-28" })).amount).toBe("0.006");
    expect(calculateApiEquivalent(usage, price({ mode: "ULTRAFAST", priceAsOf: "2027-03-01" })).amount).toBe("0.012");
    const crossing = { ...usage, periodStartUtc: "2027-02-28T00:00:00Z", periodEndUtc: "2027-03-02T00:00:00Z" };
    expect(calculateApiEquivalent(crossing, price({ mode: "ULTRAFAST", basis: "USAGE_PERIOD" })).assumptions).toContain("RATE_CHANGE_REQUIRES_SPLIT");
  });
  it("retains conditional splits, unknowns, zero and multimodal gaps", () => {
    const unknown = { ...tokens, inputTotal: null, inputUncached: null, cacheRead: null, cacheWrite: null, outputTotal: null, aggregateTotal: 1_000_000 };
    const usage = draft({ tokens: unknown, modelCanonical: "openai/gpt-6-luna" });
    expect(calculateApiEquivalent(usage, price())).toMatchObject({ status: "ESTIMATED", amount: "0.18" });
    const normalized = parsePersonalAiDeclaration(usage);
    expect(calculateApiEquivalent(normalized, price()).amount).toBe("0.18");
    expect(calculateApiEquivalent(draft({ tokens: { ...unknown, aggregateTotal: null } }), price()).amount).toBeNull();
    expect(calculateApiEquivalent(draft({ tokens: { ...tokens, inputTotal: 0, inputUncached: 0, cacheRead: 0, cacheWrite: 0, outputTotal: 0 } }), price()).amount).toBe("0");
    expect(calculateApiEquivalent(draft({ modality: { images: 2, audioMinutes: null, videoSeconds: null } }), price()).status).toBe("PARTIAL");
  });
  it("charges reasoning once under both supplier conventions and retains price provenance", () => {
    const usage = draft({ tokens: { ...tokens, inputTotal: 0, inputUncached: 0, cacheRead: 0, cacheWrite: 0,
      outputTotal: null, outputVisible: 800, outputReasoning: 200, reasoningRelation: "ADDITIONAL" } });
    const additional = calculateApiEquivalent(usage, price());
    const included = calculateApiEquivalent({ ...usage, tokens: { ...usage.tokens, outputTotal: 1000, reasoningRelation: "INCLUDED" } }, price());
    expect(additional.amount).toBe("0.01");
    expect(included.amount).toBe(additional.amount);
    expect(included).toMatchObject({ priceDate: "2026-12-15", rates: { input: 2.5, output: 10, read: 1.25 } });
    expect(calculateApiEquivalent({ ...usage, hypotheticalTokenFields: ["inputUncached"] }, price()).status).toBe("ESTIMATED");
  });
  it("keeps currencies and reported costs separate, and never compares different currencies", () => {
    const qwen = draft({ modelCanonical: "qwen/qwen3-30b-a3b" });
    const result = calculateApiEquivalentBatch([{ declaration: draft(), pricing: price(), reportedCost: { kind: "BILLED", money: { amount: "2", currency: "EUR", tax: "TTC" }, source: "invoice" } },
      { declaration: qwen, pricing: price({ operator: "alibaba", thinkingMode: "THINKING", subscription: { amount: "10", currency: "USD", tax: "UNKNOWN" } }) }]);
    expect(Object.keys(result.totals).sort()).toEqual(["CNY", "USD"]);
    expect(result.results[0].reportedCost?.kind).toBe("BILLED");
    expect(result.results[1].equivalent.subscriptionRatio).toBeNull();
    expect(calculateApiEquivalent(qwen, price({ operator: "alibaba" })).assumptions).toContain("THINKING_MODE_REQUIRED");
  });
  it("keeps separately sourced tool charges in the tariff currency only", () => {
    const extra = { kind: "TOOL_CALLS" as const, quantity: 3, unitPrice: "0.01", currency: "USD" as const, source: "https://example.com/tool-pricing" };
    const result = calculateApiEquivalent(draft(), price({ extraUsage: [extra] }));
    expect(result.amount).toBe("1275.03");
    const mismatch = calculateApiEquivalent(draft(), price({ extraUsage: [{ ...extra, currency: "EUR" }] }));
    expect(mismatch).toMatchObject({ status: "PARTIAL", amount: "1275" });
    expect(mismatch.assumptions).toContain("MISSING_extra:TOOL_CALLS");
  });
  it("prepares a visible-text weekly scenario with a qualified monthly projection", () => {
    const result = calculateWeeklyApiScenario(draft(), price(), { exchangesPerWeek: 10, questionCharacters: 400,
      answerCharacters: 800, charactersPerToken: 4, source: "Declared approximation: 4 chars/token" });
    expect(result.weekly.status).toBe("PARTIAL");
    expect(result.weekly.assumptions).toContain("WEEKLY_VISIBLE_TEXT_ONLY");
    expect(result.monthly).toMatchObject({ denominator: "12", currency: "USD" });
  });
  it("persists the same financial snapshot without changing environmental results", () => {
    const raw = draft();
    const old = calculatePersonalAiDeclaration(parsePersonalAiDeclaration(raw)).snapshot;
    const saved = calculatePersonalAiDeclaration(parsePersonalAiDeclaration({ ...raw, apiPricing: price() })).snapshot;
    const { apiEquivalent, ...environment } = saved;
    expect(apiEquivalent).toEqual(calculateApiEquivalent(parsePersonalAiDeclaration(raw), price()));
    expect(environment.physicalTotals).toEqual(old.physicalTotals);
    expect(environment.scientificTrace).toEqual(old.scientificTrace);
  });
  it("retains ccusage costs and cache TTL without calling them invoices", () => {
    const counters = { inputTokens: 10, cacheCreationTokens: 20, cacheCreation1hTokens: 12, cacheReadTokens: 30, outputTokens: 5, totalTokens: 65, cost: 0.3, storedCost: 0.1 };
    const parsed = parseCcusageDaily(JSON.stringify({ daily: [{ date: "2026-12-01", ...counters, modelBreakdowns: [{ modelName: "claude", ...counters }] }] }), "claude");
    expect(parsed.rows[0].pricingUsage).toMatchObject({ cacheWrite1h: 12, toolReportedUsd: 0.3, storedCostUsd: 0.1 });
    const priced = calculateCcusageApiEquivalents(parsed.rows);
    expect(priced.sourceRows[0].reportedCost).toMatchObject({ total: 0.3, storedLogPortion: 0.1 });
    expect(priced.results[0].equivalent.status).toBe("UNAVAILABLE");
    expect(() => parseCcusageDaily(JSON.stringify({ daily: [{ date: "2026-12-01", ...counters, cacheCreation1hTokens: 21 }] }), "claude")).toThrow();
  });
});
