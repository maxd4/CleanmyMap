import { describe, expect, it } from "vitest";
import { CACHE_ENERGY_REFERENCE, CONTEXT_SENSITIVITIES, estimateCacheGpuEnergy } from "./cleanmymap-cache-energy";
import { estimateCleanMyMapHybridScenario, geometricMeanEnergyBounds, listHybridScenarioModelOptions, requiresProprietaryReferenceShape } from "./cleanmymap-hybrid-scenario";
import { resolveEcologitsReferenceIdentity } from "./ecologits-model-reference";
import { findAiModelArchitectureReference } from "./model-catalog";
import { findAiModelContextLimits, resolveEffectiveAiModelContextLimits } from "./ai-model-context-limits";

const billionTokenWorkload = { split: { processed: 17_000_000, read: 980_000_000, output: 3_000_000 }, requests: null, model: "meta-llama/llama-3.1-70b-instruct" } as const;
const infrastructure = { region: "US" as const, pue: 1.2, wue: null };

function estimate(model: string, contextTokens: number, allowProprietaryReferenceShape = false, batchSize = 4) {
  return estimateCleanMyMapHybridScenario({ groups: [{ ...billionTokenWorkload, model }], contextTokens, batchSize,
    kvPrecisionBits: 16, infrastructure, allowAgenticContextHypothesis: true, allowProprietaryReferenceShape });
}

describe("CleanMyMap cache-aware scenario integration", () => {
  it("keeps Vartziotis batch and KV precision defaults reproducible while exposing bounded alternatives", () => {
    expect(CONTEXT_SENSITIVITIES).toEqual([32_000, 128_000, 256_000]);
    const model = { activeParameters: 8e9, totalParameters: 8e9 };
    const architecture = { layers: 32, modelDimension: 4096, kvDimension: 1024, queryHeads: 32, kvHeads: 8, attentionMechanism: "GQA" as const, qualification: "DOCUMENTED_ARCHITECTURE" as const };
    const baseline = estimateCacheGpuEnergy({ split: { processed: 100, read: 50, output: 20 }, requests: 1, assumedContext: 32_000, model, architecture });
    expect(baseline.batchSize).toBe(CACHE_ENERGY_REFERENCE.batchSize);
    expect(baseline.kvPrecisionBits).toBe(CACHE_ENERGY_REFERENCE.kvBits);
    expect(baseline.memoryCapacity.scenarioBatchFits).toBeNull();
    expect(baseline.memoryCapacity.qualification).toBe("MEAN_SEQUENCE_ESTIMATE");
    const batch4 = estimateCacheGpuEnergy({ split: { processed: 100, read: 50, output: 20 }, requests: 1, assumedContext: 32_000, model, architecture, batchSize: 4 });
    const kv8 = estimateCacheGpuEnergy({ split: { processed: 100, read: 50, output: 20 }, requests: 1, assumedContext: 32_000, model, architecture, kvPrecisionBits: 8 });
    expect(batch4.serverJ).not.toBe(baseline.serverJ);
    expect(batch4.memoryCapacity.kvCacheBytesAtScenarioBatch).toBe(baseline.memoryCapacity.kvCacheBytesAtScenarioBatch / 4);
    expect(kv8.kvReadsJ).toBeCloseTo(baseline.kvReadsJ / 2);
    expect(kv8.kvWritesJ).toBeCloseTo(baseline.kvWritesJ / 2);
  });

  it("tests the synthetic billion-token workload against documented GQA architectures at 32k, 128k and 256k", () => {
    const compatible = ["meta-llama/llama-3.1-70b-instruct", "meta-llama/llama-3.1-8b-instruct", "mistralai/mixtral-8x7b-instruct-v0.1"];
    for (const model of compatible) {
      for (const context of [32_000, 128_000, 256_000]) {
        const scenario = estimate(model, context);
        if (context <= 32_768) expect(scenario.status, `${model} @ ${context}: ${scenario.reasons.join(",")}`).toBe("COMPLETE");
        if (context === 128_000) expect(scenario.status, `${model} @ ${context}: ${scenario.reasons.join(",")}`).toBe("NA");
        if (context === 256_000) expect(scenario.status).toBe("NA");
      }
    }
    const overCapacity = estimate("meta-llama/llama-3.1-70b-instruct", 32_000, false, 16);
    expect(overCapacity.status).toBe("NA");
    expect(overCapacity.reasons).toContain("MEMORY_CAPACITY_EXCEEDED");
    expect(overCapacity.memory).toMatchObject({ fitsAtScenarioBatch: 0, checked: 1, batchSize: 16 });
  });

  it("requires explicit consent before simulating warning-qualified EcoLogits ranges", () => {
    const options = listHybridScenarioModelOptions();
    for (const id of ["openai/gpt-6.2-sol", "openai/gpt-6.2-astra", "openai/gpt-5.4", "anthropic/claude-fable-5.2", "anthropic/claude-haiku-5.5"]) {
      expect(options.find(option => option.id === id)?.requiresReferenceShape).toBe(true);
    }
    expect(requiresProprietaryReferenceShape("openai/gpt-5.4")).toBe(true);
    expect(options.find(option => option.id === "openai/gpt-5.4")).toMatchObject({
      requiresReferenceShape: true, warningCodes: ["model-arch-not-released", "model-arch-multimodal"],
    });
    const refused = estimate("openai/gpt-5.4", 32_000);
    expect(refused.status).toBe("NA");
    expect(refused.reasons).toContain("MODEL_OR_ARCHITECTURE_UNAVAILABLE");
    const enabled = estimate("openai/gpt-5.4", 32_000, true, 1);
    expect(enabled.status).toBe("COMPLETE");
    expect(enabled.usesReferenceShape).toBe(true);
    expect(enabled.proprietaryReferenceTextOnly).toBe(true);
    expect(enabled.proprietaryReferenceWarnings).toEqual([
      { modelId: "openai/gpt-5.4", code: "model-arch-not-released" },
      { modelId: "openai/gpt-5.4", code: "model-arch-multimodal" },
    ]);
    expect(enabled.low.rows[0]?.parameters.activeParameters / 1e9).toBe(45);
    expect(enabled.high.rows[0]?.parameters.activeParameters / 1e9).toBe(150);
    expect(enabled.low.rows[0]?.parameters.totalParameters / 1e9).toBe(450);
    expect(enabled.high.rows[0]?.parameters.totalParameters / 1e9).toBe(450);
    expect(enabled.memory.checked).toBe(1);
    expect(enabled.memory.fitsAtScenarioBatch).toBe(0);
    expect(enabled.memory.indeterminate).toBe(1);
    expect(enabled.low.rows[0]?.memoryCapacity.scenarioBatchSize).toBe(1);
    expect(enabled.low.rows[0]?.meanContext).toBeGreaterThan(0);
    expect(enabled.low.rows[0]?.meanContext).toBeLessThanOrEqual(32_000);
    expect(enabled.reasons).not.toContain("CONTEXT_EXCEEDS_MODEL_LIMIT");

    const identity = findAiModelArchitectureReference("openai/gpt-5.4");
    expect(identity?.evidence).toBe("ECOLOGITS_REFERENCE");
    const upstream = resolveEcologitsReferenceIdentity(identity?.evidence === "ECOLOGITS_REFERENCE" ? identity.ecologitsReference : undefined);
    expect(upstream.status).toBe("RANGE_OR_WARNING");
    if (upstream.status === "RANGE_OR_WARNING") {
      expect(upstream.architecture.activeParametersBillion).toEqual({ min: 45, max: 150 });
      expect(upstream.architecture.totalParametersBillion).toBe(450);
      expect(upstream.architecture.confidence).toBe("LOW");
      expect(upstream.provenance.domain).toBe("upstream_architectural_estimate_not_vendor_disclosure");
    }
    const historical = ["openai/gpt-6.2-sol", "openai/gpt-6.2-astra", "anthropic/claude-fable-5.2", "anthropic/claude-haiku-5.5"]
      .map(id => findAiModelArchitectureReference(id))
      .map(reference => reference?.evidence === "ECOLOGITS_REFERENCE" ? reference.supersededHypothesis?.scenarios.central : undefined);
    expect(historical).toEqual([{ active: 75, total: 375 }, { active: 325, total: 1500 }, { active: 267, total: 1340 }, { active: 22.5, total: 22.5 }]);
    expect(requiresProprietaryReferenceShape("unlisted/model")).toBe(false);
    expect(geometricMeanEnergyBounds(4, 9)).toBe(6);
    expect(geometricMeanEnergyBounds(null, 9)).toBeNull();
  });

  it("keeps partial counters, declines cache-only energy, and distinguishes unknown aggregate context", () => {
    const partial = estimateCleanMyMapHybridScenario({ groups: [billionTokenWorkload,
      { split: { processed: 20, read: 10, output: 2 }, requests: 1, model: "unlisted/model" }], contextTokens: 32_000,
      batchSize: 4, kvPrecisionBits: 16, infrastructure, allowAgenticContextHypothesis: true, allowProprietaryReferenceShape: false });
    expect(partial.status).toBe("PARTIAL");
    expect(partial.calculableCount).toBe(1);
    expect(partial.skippedCount).toBe(1);
    expect(partial.low.rows[0]?.parameters.activeParameters).toBeGreaterThan(0);

    const cacheOnly = estimateCleanMyMapHybridScenario({ groups: [{ split: { processed: 0, read: 1_000, output: 0 }, requests: 1, model: "meta-llama/llama-3.1-70b-instruct" }],
      contextTokens: 32_000, batchSize: 16, kvPrecisionBits: 16, infrastructure, allowAgenticContextHypothesis: false, allowProprietaryReferenceShape: false });
    expect(cacheOnly.status).toBe("NA");
    expect(cacheOnly.reasons).toContain("CACHE_ONLY_WITHOUT_GENERATION");

    const unknownContext = estimateCleanMyMapHybridScenario({ groups: [billionTokenWorkload], contextTokens: 32_000, batchSize: 16,
      kvPrecisionBits: 16, infrastructure, allowAgenticContextHypothesis: false, allowProprietaryReferenceShape: false });
    expect(unknownContext.status).toBe("NA");
    expect(unknownContext.reasons).toContain("CONTEXT_DISTRIBUTION_NOT_DECLARED");
  });

  it("uses measured mean context before a model-specific window-fill hypothesis and checks model limits", () => {
    const observed = estimateCleanMyMapHybridScenario({ groups: [{
      split: { processed: 100, read: 100, output: 20 }, requests: 2, model: "meta-llama/llama-3.1-8b-instruct",
    }], contextTokens: 32_000, contextFillRatio: 0.9, batchSize: 1, kvPrecisionBits: 16,
      infrastructure, allowAgenticContextHypothesis: false, allowProprietaryReferenceShape: false });
    expect(observed.status, observed.reasons.join(", ")).toBe("COMPLETE");
    expect(observed.low.rows[0]).toMatchObject({ meanContext: 100, requests: 2, contextQualification: "UNIFORM_AGGREGATE_PROXY" });
    expect(observed.contextFillRatio).toBeNull();
    expect(observed.assumedContextTokens).toBeNull();

    const hypothesized = estimateCleanMyMapHybridScenario({ groups: [{
      split: { processed: 100_000, read: 0, output: 1_000 }, requests: null, model: "meta-llama/llama-3.1-8b-instruct",
    }], contextTokens: 32_000, contextFillRatio: 0.25, batchSize: 1, kvPrecisionBits: 16,
      infrastructure, allowAgenticContextHypothesis: true, allowProprietaryReferenceShape: false });
    expect(hypothesized.status).toBe("COMPLETE");
    expect(hypothesized.low.rows[0]?.contextQualification).toBe("HYPOTHETICAL_REQUEST_COUNT");
    expect(hypothesized.contextLimitSources[0]).toMatchObject({ contextWindowTokens: 131_072 });
    expect(hypothesized.assumedContextTokens).toBeNull();

    const appWithoutEffectiveLimit = estimateCleanMyMapHybridScenario({ groups: [{
      split: { processed: 100, read: 0, output: 10 }, requests: null, model: "meta-llama/llama-3.1-8b-instruct", application: "claude-code",
    }], contextTokens: 32_000, contextFillRatio: 0.5, batchSize: 1, kvPrecisionBits: 16,
      infrastructure, allowAgenticContextHypothesis: true, allowProprietaryReferenceShape: false });
    expect(appWithoutEffectiveLimit.status).toBe("NA");
    expect(appWithoutEffectiveLimit.reasons).toContain("CONTEXT_WINDOW_UNAVAILABLE");

    const overInputLimit = estimateCleanMyMapHybridScenario({ groups: [{
      split: { processed: 140_000, read: 0, output: 1_000 }, requests: 1, model: "meta-llama/llama-3.1-8b-instruct",
    }], contextTokens: 32_000, batchSize: 1, kvPrecisionBits: 16,
      infrastructure, allowAgenticContextHypothesis: false, allowProprietaryReferenceShape: false });
    expect(overInputLimit.status).toBe("NA");
    expect(overInputLimit.reasons).toContain("CONTEXT_EXCEEDS_MODEL_LIMIT");
  });

  it("preserves source-backed Phi-4 context limits through the shared application resolver", () => {
    expect(findAiModelContextLimits("Phi-4")).toMatchObject({ modelVersion: "phi-4", contextWindowTokens: 16_384, scope: "MODEL_CARD" });
    expect(resolveEffectiveAiModelContextLimits("microsoft/phi-4", "api")).toMatchObject({ contextWindowTokens: 16_384, applied: true });
    const overWindow = estimateCleanMyMapHybridScenario({ groups: [{
      split: { processed: 17_000, read: 0, output: 1 }, requests: 1, model: "microsoft/phi-4",
    }], contextTokens: 32_000, batchSize: 1, kvPrecisionBits: 16,
      infrastructure, allowAgenticContextHypothesis: false, allowProprietaryReferenceShape: false });
    expect(overWindow.status).toBe("NA");
    expect(overWindow.reasons).toContain("CONTEXT_EXCEEDS_MODEL_LIMIT");
  });

  it("does not require a context-window hypothesis when request counters already reconstruct context", () => {
    const scenario = estimateCleanMyMapHybridScenario({ groups: [{
      split: { processed: 100, read: 0, output: 10 }, requests: 1, model: "meta-llama/llama-3.1-8b-instruct", application: "claude-code",
    }], contextTokens: 32_000, contextFillRatio: 0.5, batchSize: 1, kvPrecisionBits: 16,
      infrastructure, allowAgenticContextHypothesis: true, allowProprietaryReferenceShape: false });
    expect(scenario.status).toBe("COMPLETE");
    expect(scenario.reasons).not.toContain("CONTEXT_WINDOW_UNAVAILABLE");
    expect(scenario.low.rows[0]?.contextQualification).toBe("UNIFORM_AGGREGATE_PROXY");
    expect(scenario.contextFillRatio).toBeNull();
  });

  it("keeps a provider-deployment context source visible without applying it to the Anthropic API", () => {
    const scenario = estimateCleanMyMapHybridScenario({ groups: [{
      split: { processed: 100, read: 0, output: 10 }, requests: 1, model: "anthropic/claude-sonnet-5",
    }], contextTokens: 32_000, batchSize: 1, kvPrecisionBits: 16,
      infrastructure, allowAgenticContextHypothesis: false, allowProprietaryReferenceShape: false });
    expect(scenario.contextLimitSources[0]).toMatchObject({
      modelVersion: "Claude Sonnet 5 on Amazon Bedrock", application: "api", scope: "PROVIDER_DEPLOYMENT",
      applied: false, contextWindowTokens: null, documentedContextWindowTokens: 1_000_000,
    });
  });
});
