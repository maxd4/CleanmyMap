import { describe, expect, it } from "vitest";
import { findAiModel } from "@/lib/environmental-impact-estimator/model-catalog";
import { aiProviderForPublisher, eligibleAiAccessModes, eligibleAiModels } from "./personal-ai-model-selection";

describe("shared AI selector access modes", () => {
  it("keeps cloud access modes out of local use and local ownership out of cloud use", () => {
    expect(eligibleAiAccessModes("CLOUD")).toEqual(["API", "SUBSCRIPTION", "UNKNOWN"]);
    expect(eligibleAiAccessModes("LOCAL")).toEqual(["LOCAL_OWNED", "UNKNOWN"]);
  });

  it("keeps exact non-enum creator identity separate from declaration providers", () => {
    for (const [publisher, modelId] of [
      ["Meta", "meta-llama/llama-3.1-8b-instruct"],
      ["Alibaba", "Qwen/Qwen2.5-Math-7B"],
      ["DeepSeek", "deepseek-ai/deepseek-r1-distill-qwen-7b"],
    ]) {
      expect(aiProviderForPublisher(publisher)).toBe("OTHER");
      expect(eligibleAiModels("CLOUD", publisher).map((model) => model.id)).toContain(modelId);
      expect(eligibleAiModels("LOCAL", publisher).map((model) => model.id)).toContain(modelId);
      expect(eligibleAiModels("CLOUD", publisher).every((model) => model.publisher === publisher)).toBe(true);
    }
  });

  it("requires canonical, explicitly open weights for every local model option", () => {
    const cloudOpenAiReferences = eligibleAiModels("CLOUD", "OpenAI").map((model) => model.id);
    const localOpenAiModels = eligibleAiModels("LOCAL", "OpenAI").map((model) => model.id);
    for (const proprietaryReference of ["openai/gpt-6.2-sol", "openai/gpt-6.2-astra"]) {
      expect(cloudOpenAiReferences).toContain(proprietaryReference);
      expect(localOpenAiModels).not.toContain(proprietaryReference);
    }
    expect(eligibleAiModels("CLOUD", "Anthropic").map((model) => model.id)).toContain("anthropic/claude-fable-5.2");
    expect(eligibleAiModels("LOCAL", "Anthropic").map((model) => model.id)).not.toContain("anthropic/claude-fable-5.2");

    for (const publisher of ["Meta", "Alibaba", "DeepSeek"]) {
      for (const model of eligibleAiModels("LOCAL", publisher)) {
        const canonical = findAiModel(model.id);
        if (canonical) expect(["open_weights", "open_source"]).toContain(canonical.weightsAvailability);
        else expect(model.selectionDetails?.availability).toBe("OPEN_WEIGHTS_LOCAL_OR_CLOUD");
      }
    }
  });

  it("uses reference metadata for new open weight and cloud-only identities without guessing local access", () => {
    for (const [publisher, modelId] of [
      ["Meta", "meta/muse-spark-open"],
      ["Tencent", "tencent/hy4-flash"],
      ["MiniMax AI", "minimax/minimax-m3.1-flash"],
      ["NVIDIA", "nvidia/nemotron-3-ultra-550b-a55b"],
      ["Mistral AI", "mistralai/mistral-large-3"],
    ]) {
      expect(eligibleAiModels("CLOUD", publisher).map((model) => model.id)).toContain(modelId);
      expect(eligibleAiModels("LOCAL", publisher).map((model) => model.id)).toContain(modelId);
    }
    for (const [publisher, modelId] of [
      ["OpenAI", "openai/gpt-6.3-astra"],
      ["Anthropic", "anthropic/claude-sonnet-5"],
      ["Google", "google/gemini-4-neon"],
      ["xAI", "xai/grok-4.7"],
    ]) {
      expect(eligibleAiModels("CLOUD", publisher).map((model) => model.id)).toContain(modelId);
      expect(eligibleAiModels("LOCAL", publisher).map((model) => model.id)).not.toContain(modelId);
    }
  });
});
