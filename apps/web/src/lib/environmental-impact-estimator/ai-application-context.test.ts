import { describe, expect, it } from "vitest";
import { AI_APPLICATION_CONTEXT_POLICIES, AI_CONTEXT_FILL_SENSITIVITIES, calculateContextFillTokens, resolveApplicationContextLimits } from "./ai-application-context";
import { findAiModelContextLimits } from "./ai-model-context-limits";

describe("model and application context constraints", () => {
  it("keeps official model windows and request input/output limits independently versioned", () => {
    expect(findAiModelContextLimits("GPT-6.3 Astra")).toMatchObject({
      modelVersion: "GPT-6.3 Astra", contextWindowTokens: 1_050_000, maxInputTokens: 922_000, maxOutputTokens: 128_000,
      scope: "MODEL_API", sourceVersion: "gpt-6.3-astra API model page", reviewedOn: "2026-12-14",
    });
    expect(findAiModelContextLimits("GPT-5.6 Sol")).toMatchObject({ contextWindowTokens: 1_050_000, maxInputTokens: null, maxOutputTokens: 128_000 });
    expect(findAiModelContextLimits("Llama 3.1 8B Instruct")).toMatchObject({ contextWindowTokens: 131_072,
      sourceVersion: "Meta-Llama-3.1-8B-Instruct", reviewedOn: "2026-12-13", scope: "MODEL_CARD" });
    expect(findAiModelContextLimits("NVIDIA Nemotron 3 Ultra 550B-A55B")).toBeNull();
  });

  it("does not transfer provider deployment limits to a different application", () => {
    const sonnet = findAiModelContextLimits("Claude Sonnet 5");
    expect(sonnet?.scope).toBe("PROVIDER_DEPLOYMENT");
    expect(resolveApplicationContextLimits("anthropic/claude-sonnet-5", "api").override).toBeNull();
    expect(resolveApplicationContextLimits("openai/gpt-6.1-sol", "codex").override).toMatchObject({ modelVersion: "GPT-6.1 Sol", contextWindowTokens: 500_000 });
    expect(resolveApplicationContextLimits("openai/gpt-6.3-astra", "codex").override).toBeNull();
  });

  it("offers modifiable 25%, 50%, and 90% hypotheses without treating them as observations", () => {
    expect(AI_CONTEXT_FILL_SENSITIVITIES).toEqual([0.25, 0.5, 0.9]);
    expect([0.25, 0.5, 0.9].map(fill => calculateContextFillTokens(1_000_000, fill))).toEqual([250_000, 500_000, 900_000]);
    expect(() => calculateContextFillTokens(1000, 0)).toThrow("INVALID_CONTEXT_FILL_RATIO");
    expect(AI_APPLICATION_CONTEXT_POLICIES.map(policy => policy.id)).toEqual(["api", "codex", "claude-code", "antigravity"]);
  });
});
