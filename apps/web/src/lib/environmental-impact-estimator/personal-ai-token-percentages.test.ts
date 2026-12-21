import { describe, expect, it } from "vitest";
import { resolvePersonalAiTokenAllocation, resolvePersonalAiTokenPercentages, type PersonalAiTokenAllocation } from "./personal-ai-token-percentages";
import { parsePersonalAiDeclaration, parsePersonalAiNormalizedDeclaration } from "./personal-ai-declaration-http";
import type { PersonalAiDeclarationDraft } from "./personal-ai-usage-normalization";

const tokens: PersonalAiDeclarationDraft["tokens"] = {
  inputTotal: 3, inputUncached: null, cacheRead: null, cacheWrite: null,
  outputTotal: 2, outputVisible: null, outputReasoning: null, reasoningRelation: "INCLUDED",
};
const draft = (overrides: Partial<PersonalAiDeclarationDraft> = {}): PersonalAiDeclarationDraft => ({
  provider: "MANUAL", source: "MANUAL", sourceVersion: null, provenance: "USER_DECLARED", granularity: "UNKNOWN",
  periodStartUtc: "2026-12-01T00:00:00.000Z", periodEndUtc: "2026-12-02T00:00:00.000Z",
  modelRaw: null, modelCanonical: null, operator: null, execution: "CLOUD", inferenceRegion: null,
  access: "API", requestCount: 1, tokens, modality: { images: null, audioMinutes: null, videoSeconds: null },
  energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null }, ...overrides,
});

describe("canonical token percentages", () => {
  it("allocates integer rounding once and preserves the total with mixed counts and percentages", () => {
    expect(resolvePersonalAiTokenPercentages(tokens, { cacheRead: 50, cacheWrite: 50 })).toMatchObject({ cacheRead: 2, cacheWrite: 1, inputUncached: 0 });
    expect(resolvePersonalAiTokenPercentages({ ...tokens, cacheWrite: 1 }, { cacheRead: 50 })).toMatchObject({ cacheRead: 2, cacheWrite: 1, inputUncached: 0 });
    expect(resolvePersonalAiTokenPercentages({ ...tokens, inputTotal: 5, cacheWrite: 1 }, { cacheRead: 50 })).toMatchObject({ cacheRead: 3, cacheWrite: 1, inputUncached: 1 });
  });

  it("invalidates a percentage without its denominator and keeps zero distinct from unknown", () => {
    expect(resolvePersonalAiTokenPercentages({ ...tokens, inputTotal: null, cacheRead: 2 }, { cacheRead: 50 })).toMatchObject({ cacheRead: null, inputUncached: null });
    expect(resolvePersonalAiTokenPercentages({ ...tokens, inputTotal: 0 }, { cacheRead: 50 })).toMatchObject({ cacheRead: 0, inputUncached: null });
    expect(() => resolvePersonalAiTokenPercentages(tokens, { cacheRead: 70, cacheWrite: 40 })).toThrow();
  });

  it("round-trips hypothetical allocations through the HTTP and stored declaration contracts", () => {
    const tokenPercentages = { cacheRead: 50, cacheWrite: 50 };
    const resolved = resolvePersonalAiTokenPercentages(tokens, tokenPercentages);
    const saved = parsePersonalAiDeclaration(draft({ tokens: resolved, tokenPercentages }));
    expect(saved.tokenPercentages).toEqual(tokenPercentages);
    expect(parsePersonalAiNormalizedDeclaration(saved).tokens).toEqual(saved.tokens);
    expect(parsePersonalAiNormalizedDeclaration(saved).tokenPercentages).toEqual(tokenPercentages);
    expect(() => parsePersonalAiDeclaration(draft({ tokens: { ...resolved, cacheWrite: 2 }, tokenPercentages }))).toThrow();
    expect(() => parsePersonalAiDeclaration(draft({ tokens: resolved, tokenPercentages, source: "PROVIDER_EXPORT", provenance: "PROVIDER_REPORTED" }))).toThrow();
    const mixed = resolvePersonalAiTokenPercentages({ ...tokens, cacheWrite: 1 }, { cacheRead: 50 });
    const restored = parsePersonalAiDeclaration(draft({ tokens: mixed, tokenPercentages: { cacheRead: 50 }, derivedTokenFields: ["inputUncached"], hypotheticalTokenFields: ["inputUncached"] }));
    expect(parsePersonalAiNormalizedDeclaration(restored)).toMatchObject({ derivedTokenFields: ["inputUncached"], hypotheticalTokenFields: ["inputUncached"] });
    expect(() => parsePersonalAiDeclaration(draft({ tokens: { ...mixed, inputUncached: 9 }, derivedTokenFields: ["inputUncached"] }))).toThrow();
  });
});

describe("exclusive token allocation", () => {
  const allocation = (overrides: Partial<PersonalAiTokenAllocation> = {}): PersonalAiTokenAllocation => ({
    version: "exclusive-v1", mode: "PERCENT", qualification: "ASSUMPTION", total: 1_000_000_000,
    processed: 1.5, read: 98, output: 0.5, ...overrides,
  });

  it.each([1_000_000_000, 80_000_000_000])("conserves %i tokens with GPT cache shares", total => {
    const { split } = resolvePersonalAiTokenAllocation(allocation({ total }));
    expect(split).toEqual({ processed: total * 0.015, read: total * 0.98, output: total * 0.005 });
    expect(split!.processed + split!.read + split!.output).toBe(total);
  });

  it("derives only the missing category, preserves zero and conserves integer rounding", () => {
    expect(resolvePersonalAiTokenAllocation(allocation({ output: null }))).toEqual({
      total: 1_000_000_000, split: { processed: 15_000_000, read: 980_000_000, output: 5_000_000 },
    });
    const result = resolvePersonalAiTokenAllocation(allocation({ total: 3, processed: 50, read: 50, output: null }));
    expect(result.split).toEqual({ processed: 2, read: 1, output: 0 });
    expect(resolvePersonalAiTokenAllocation(allocation({ total: 3, processed: null, read: 50, output: 50 })).split)
      .toEqual({ processed: 0, read: 2, output: 1 });
    expect(resolvePersonalAiTokenAllocation(allocation({ total: 0, processed: 0, read: 100, output: 0 })).split)
      .toEqual({ processed: 0, read: 0, output: 0 });
    expect(resolvePersonalAiTokenAllocation(allocation({ read: null, output: null })).split).toBeNull();
    expect(resolvePersonalAiTokenAllocation(allocation({ total: null })).split).toBeNull();
  });

  it("derives an absolute total and rejects contradictory or unsafe counts", () => {
    const absolute = allocation({ mode: "TOKENS", qualification: "DECLARED", total: null, processed: 7, read: 10, output: 3 });
    expect(resolvePersonalAiTokenAllocation(absolute)).toEqual({ total: 20, split: { processed: 7, read: 10, output: 3 } });
    expect(resolvePersonalAiTokenAllocation({ ...absolute, total: 20, read: null }).split).toEqual({ processed: 7, read: 10, output: 3 });
    expect(() => resolvePersonalAiTokenAllocation({ ...absolute, total: 19 })).toThrow();
    expect(() => resolvePersonalAiTokenAllocation({ ...absolute, processed: 0.5 })).toThrow();
    expect(() => resolvePersonalAiTokenAllocation(allocation({ read: 99 }))).toThrow();
    expect(() => resolvePersonalAiTokenAllocation(allocation({ output: -1 }))).toThrow();
    expect(() => resolvePersonalAiTokenAllocation({ ...absolute, processed: Number.MAX_SAFE_INTEGER })).toThrow();
  });
});
