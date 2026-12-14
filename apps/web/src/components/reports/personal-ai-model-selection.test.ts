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
        expect(canonical).toBeDefined();
        expect(["open_weights", "open_source"]).toContain(canonical?.weightsAvailability);
      }
    }
  });
});
