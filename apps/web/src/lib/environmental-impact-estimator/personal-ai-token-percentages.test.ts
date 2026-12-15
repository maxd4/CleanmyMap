import { describe, expect, it } from "vitest";
import { resolvePersonalAiTokenPercentages } from "./personal-ai-token-percentages";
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
