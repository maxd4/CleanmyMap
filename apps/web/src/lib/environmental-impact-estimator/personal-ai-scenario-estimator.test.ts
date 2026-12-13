import { describe, expect, it } from "vitest";
import { estimatePersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";
import { estimatePersonalAiFootprint } from "./personal-ai-estimator";

describe("personal-ai-scenario-estimator", () => {
  it("reconstructs 15 billion GPT-6 Luna tokens across qualified profiles and explicit hosting scenarios", () => {
    const base = {
      modelId: "openai/gpt-6-luna",
      textUsage: { totalTokens: 15_000_000_000 },
      executionEnvironment: "cloud_api" as const,
      nativeReasoningSetting: undefined,
    };
    const hostingScenarios = [
      { id: "unknown-host", region: "UNKNOWN" as const, pue: 1.15, qualification: "ASSUMPTION" as const, source: "scénario test inconnu" },
      { id: "fr-host", region: "FR" as const, pue: 1.15, datacenterWue: 0.4, qualification: "ASSUMPTION" as const, source: "scénario test France" },
      { id: "us-host", region: "US" as const, pue: 1.2, datacenterWue: 0.7, qualification: "ASSUMPTION" as const, source: "scénario test US explicite" },
    ];
    const result = estimatePersonalAiScenarioMatrix({
      input: base,
      hostingScenarios,
      includeArchitectureHypotheses: true,
      nativeReasoningSetting: {
        value: "high",
        provider: "OpenAI",
        modelId: "openai/gpt-6-luna",
        source: "https://developers.openai.com/api/docs/models/gpt-6-luna",
        qualification: "DOCUMENTED",
      },
    });

    expect(result.cases).toHaveLength(9);
    expect(result.interpretation).toBe("SENSITIVITY_NOT_CONFIDENCE_INTERVAL");
    expect(result.nativeReasoningSetting?.physicalMultiplierApplied).toBe(false);
    for (const scenario of result.cases) {
      const { usageProfile, results, architectures, hosting } = scenario;
      expect(usageProfile.qualification).toBe("ASSUMPTION");
      expect(usageProfile.profiles.reduce((sum, item) => sum + item.count * (item.inputTokens + item.outputTokens), 0)).toBe(15_000_000_000);
      expect(architectures.low?.evidence).toBe("ECOLOGITS_ESTIMATE");
      expect(architectures.low?.sourceUrls?.length).toBeGreaterThan(0);
      expect(architectures.low?.reviewedOn).toBe("2026-12-11");
      expect(architectures.central?.evidence).toBe("CMM_HYPOTHESIS");
      expect(architectures.central?.sourceUrls?.length).toBeGreaterThan(0);
      expect(architectures.high?.activeParametersBillion).toBeGreaterThan(architectures.low!.activeParametersBillion);
      expect(scenario.centralIsIndependentReference).toBe(false);
      const centralEnergy = results.central.physicalTotals.facilityEnergyKwh!;
      const lowEnergy = results.low.physicalTotals.facilityEnergyKwh!;
      const highEnergy = results.high.physicalTotals.facilityEnergyKwh!;
      expect(centralEnergy).toBeGreaterThan(lowEnergy);
      expect(centralEnergy).toBeLessThan(highEnergy);
      expect(results.low.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
      expect(results.central.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
      expect(results.high.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
      expect(results.low.scientificTrace.chain).toBe("AI_ENVIRONMENTAL_FOOTPRINT");
      expect(results.low.scientificTrace.usage.aggregation?.totalTokens).toBe(15_000_000_000);
      expect(results.low.scientificTrace.usage.aggregation?.requestProfiles).toEqual(usageProfile.profiles);
      expect(results.central.scientificTrace.architecture.source).toBe(architectures.central?.source ?? null);
      expect(results.central.scientificTrace.scenario.id).toBe("central");
      if (hosting.region === "UNKNOWN") {
        expect(results.low.physicalTotals.operationalKgCo2e).toBeNull();
        expect(results.low.physicalTotals.indirectWaterLiters).toBeNull();
      }
    }
    expect(result.cases[0]?.architectures.central?.notes.join(" ")).toContain("Centre arithmétique choisi explicitement");
    expect(result.scientificTrace).toMatchObject({ schemaVersion: "ai-footprint-scenario-matrix-trace-v1", chain: "AI_ENVIRONMENTAL_FOOTPRINT", comparableModelWeighting: "NONE_UNLESS_DOCUMENTED" });
  });

  it("uses documented external architecture ahead of the generic fallback", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: {
        modelId: "mistralai/mistral-large-4",
        textUsage: { inputTokens: 10_000, outputTokens: 1_000, totalTokens: 11_000, granularity: "PER_REQUEST" },
        requestCount: 1,
        region: "UNKNOWN",
      },
    });
    const scenario = result.cases[0]!;
    expect(scenario.architectures.central).toMatchObject({
      activeParametersBillion: 52,
      totalParametersBillion: 1050,
      evidence: "EXTERNAL_DOCUMENTED",
    });
    expect(scenario.results.central.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
    expect(scenario.results.central.scientificTrace.method).toBe("ECOLOGITS_DOCUMENTED_ARCHITECTURE");
    expect(scenario.results.central.scientificTrace.physicalEngine.id).toBe("ecologits-official-dag");
    expect(scenario.results.central.scientificTrace.factors).toHaveLength(0);
    expect(scenario.results.central.scientificTrace.infrastructure.gpuMemoryGb).not.toBeNull();
    expect(scenario.results.central.physicalTotals.operationalKgCo2e).toBeNull();
  });

  it("keeps EcoLogits range bounds while defaulting the center to an independent generic reference", () => {
    const input = { modelId: "openai/gpt-6-luna", textUsage: { inputTokens: 1_000, outputTokens: 1_000, totalTokens: 2_000, granularity: "PER_REQUEST" as const }, requestCount: 1, region: "FR" as const };
    const defaultCase = estimatePersonalAiScenarioMatrix({ input }).cases[0]!;
    expect(defaultCase.architectures.low).toMatchObject({ activeParametersBillion: 3.8, evidence: "ECOLOGITS_ESTIMATE" });
    expect(defaultCase.architectures.high).toMatchObject({ activeParametersBillion: 11, evidence: "ECOLOGITS_ESTIMATE" });
    expect(defaultCase.architectures.central).toBeNull();
    expect(defaultCase.centralIsIndependentReference).toBe(true);
    expect(defaultCase.results.central.scientificTrace.method).toBe("GENERIC_FALLBACK");

    const explicit = estimatePersonalAiScenarioMatrix({ input, includeArchitectureHypotheses: true }).cases[0]!;
    expect(explicit.architectures.central).toMatchObject({ evidence: "CMM_HYPOTHESIS", activeParametersBillion: 7.4 });
    expect(explicit.architectures.central?.notes.join(" ")).toMatch(/ni une médiane statistique/i);
    expect(explicit.centralIsIndependentReference).toBe(false);
    expect(explicit.results.central.scientificTrace.method).toBe("ECOLOGITS_ESTIMATED_ARCHITECTURE");
  });

  it("runs explicit low, central, and high architecture simulations for current unresolved models", () => {
    const cases = [
      { id: "openai/gpt-6.2-astra", evidence: "ECOLOGITS_ESTIMATE", low: [120, 1200], central: [260, 1200], high: [400, 1200] },
      { id: "openai/gpt-6.2-sol", evidence: "ECOLOGITS_ESTIMATE", low: [38, 375], central: [75, 375], high: [112, 375] },
      { id: "anthropic/claude-fable-5.2", evidence: "ECOLOGITS_ESTIMATE", low: [107.2, 1072], central: [213.6, 1072], high: [320, 1072] },
      { id: "anthropic/claude-haiku-5.5", evidence: "ECOLOGITS_ESTIMATE", low: [10, 10], central: [22.5, 22.5], high: [35, 35] },
      { id: "google/gemini-3.1-pro", evidence: "CMM_HYPOTHESIS", low: [120, 1200], central: [240, 1200], high: [360, 1200] },
    ] as const;
    for (const candidate of cases) {
      const result = estimatePersonalAiScenarioMatrix({
        input: { modelId: candidate.id, textUsage: { inputTokens: 1_000, outputTokens: 1_000, totalTokens: 2_000, granularity: "PER_REQUEST" }, requestCount: 1, region: "FR" },
        includeArchitectureHypotheses: true,
      });
      const scenario = result.cases[0]!;
      for (const level of ["low", "central", "high"] as const) {
        expect(scenario.architectures[level]).toMatchObject({
          activeParametersBillion: candidate[level][0],
          totalParametersBillion: candidate[level][1],
          evidence: level === "central" ? "CMM_HYPOTHESIS" : candidate.evidence,
          confidence: "LOW",
        });
      }
      expect(scenario.centralIsIndependentReference).toBe(false);
      expect(scenario.architectures.central?.notes.join(" ")).toMatch(/simulation|hypothèse|plage/i);
      expect(scenario.results.low.physicalTotals.itEnergyKwh).toBeLessThan(scenario.results.central.physicalTotals.itEnergyKwh!);
      expect(scenario.results.central.physicalTotals.itEnergyKwh).toBeLessThan(scenario.results.high.physicalTotals.itEnergyKwh!);
    }
  });

  it("uses DeepSeek V4 Flash's published output-active count for generated tokens", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: { modelId: "deepseek/deepseek-flash", textUsage: { inputTokens: 1_000, outputTokens: 500, totalTokens: 1_500, granularity: "PER_REQUEST" }, requestCount: 1, region: "FR" },
    });
    for (const level of ["low", "central", "high"] as const) {
      expect(result.cases[0]!.architectures[level]).toMatchObject({
        activeParametersBillion: 16,
        totalParametersBillion: 552,
        evidence: "EXTERNAL_DOCUMENTED",
      });
    }
    expect(result.cases[0]!.architectures.central?.notes.join(" ")).toContain("8 B actifs sur les tokens d'entrée");
  });

  it("keeps estimation available for an unknown proprietary model with an explicit generic scenario", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: {
        modelId: "anthropic/claude-unknown-proprietary",
        textUsage: { totalTokens: 2_000_000, inputTokens: 1_200_000, outputTokens: 800_000 },
        executionEnvironment: "cloud_api",
        region: "UNKNOWN",
      },
    });
    const scenario = result.cases[0]!;
    expect(scenario.architectures).toMatchObject({ low: null, central: null, high: null });
    expect(scenario.results.low.scientificTrace.method).toBe("GENERIC_FALLBACK");
    expect(scenario.results.central.scientificTrace.method).toBe("GENERIC_FALLBACK");
    expect(scenario.results.high.scientificTrace.method).toBe("GENERIC_FALLBACK");
    expect(scenario.results.low.physicalTotals.itEnergyKwh).toBeGreaterThan(0);
    expect(scenario.results.high.physicalTotals.itEnergyKwh).toBeGreaterThan(scenario.results.low.physicalTotals.itEnergyKwh!);
    expect(scenario.results.central.scientificTrace.model.id).toBe("anthropic/claude-unknown-proprietary");
    expect(scenario.results.central.scientificTrace.architecture).toMatchObject({ evidence: null });
    expect(scenario.results.central.scientificTrace.limits.join(" ")).toMatch(/générique|architecture/i);
  });

  it("uses an exact EcoLogits scalar and keeps reasoning labels out of the physical equation", () => {
    const input = {
      modelId: "gpt-oss-120b",
      textUsage: { inputTokens: 1_000, outputTokens: 1_000, totalTokens: 2_000, granularity: "PER_REQUEST" as const },
      requestCount: 1,
      region: "UNKNOWN" as const,
    };
    const exact = estimatePersonalAiScenarioMatrix({ input });
    expect(exact.cases[0]!.architectures.central).toMatchObject({ evidence: "EXTERNAL_DOCUMENTED", activeParametersBillion: 5.1, totalParametersBillion: 116.8 });
    expect(exact.cases[0]!.results.low.physicalTotals.facilityEnergyKwh).toBe(exact.cases[0]!.results.high.physicalTotals.facilityEnergyKwh);
    expect(exact.cases[0]!.results.central.scientificTrace.method).toBe("ECOLOGITS_DOCUMENTED_ARCHITECTURE");
    expect(exact.cases[0]!.results.central.scientificTrace.physicalEngine).toMatchObject({ id: "ecologits-official-dag", packageVersion: "3.1.0" });
    expect(exact.cases[0]!.results.central.scientificTrace.infrastructure).toMatchObject({ batchSize: 64, quantizationBits: 16, gpuMemoryGb: 80 });
    expect(exact.cases[0]!.results.central.scientificTrace.factors.some((factor) => factor.role === "usage_adpe_zero_by_adapter_contract")).toBe(false);

    const highEffort = estimatePersonalAiScenarioMatrix({
      input: { ...input, modelId: "openai/gpt-6-luna" },
      nativeReasoningSetting: { value: "high", provider: "OpenAI", modelId: "openai/gpt-6-luna", source: "https://developers.openai.com/api/docs/models/gpt-6-luna", qualification: "DOCUMENTED" },
    });
    const unsupported = estimatePersonalAiScenarioMatrix({
      input: { ...input, modelId: "openai/gpt-6-luna" },
      nativeReasoningSetting: { value: "ultra", provider: "OpenAI", modelId: "openai/gpt-6-luna", source: "caller observation", qualification: "UNVERIFIED" },
    });
    expect(highEffort.nativeReasoningSetting?.physicalMultiplierApplied).toBe(false);
    expect(unsupported.nativeReasoningSetting?.qualification).toBe("UNVERIFIED");
    expect(highEffort.cases[0]!.results.low.physicalTotals.facilityEnergyKwh).toBe(unsupported.cases[0]!.results.low.physicalTotals.facilityEnergyKwh);
  });

  it("does not recover a catalogue architecture when the generic fallback is explicitly selected", () => {
    const result = estimatePersonalAiFootprint({
      modelId: "gpt-oss-120b",
      textUsage: { totalTokens: 2_000, inputTokens: 1_000, outputTokens: 1_000, granularity: "AGGREGATE" },
      architectureResolutionMode: "GENERIC_FALLBACK",
      region: "UNKNOWN",
    });
    expect(result.scientificTrace.method).toBe("GENERIC_FALLBACK");
    expect(result.scientificTrace.architecture).toMatchObject({ evidence: null, activeParametersBillion: null, totalParametersBillion: null });
    expect(result.scientificTrace.availableArchitecture).toBeNull();
  });

  it("gives a qualified energy measurement precedence over architecture scenarios", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: {
        modelId: "openai/gpt-6-luna",
        textUsage: { totalTokens: 15_000_000_000 },
        energyMeasurement: { kwh: 2, boundary: "FACILITY", evidence: "MEASURED" },
        region: "UNKNOWN",
      },
    });
    const scenarios = result.cases[0]!.results;
    expect(scenarios.low.physicalTotals.facilityEnergyKwh).toBe(2);
    expect(scenarios.central.physicalTotals.facilityEnergyKwh).toBe(2);
    expect(scenarios.high.physicalTotals.facilityEnergyKwh).toBe(2);
    expect(scenarios.low.dataQuality).toBe("MEASURED");
  });

  it("rebuilds partial aggregate counts while keeping cache and reasoning as subsets", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: {
        modelId: "mistralai/mixtral-8x22b-instruct",
        textUsage: { totalTokens: 3_000, inputTokens: 1_000, cachedTokens: 200, reasoningTokensIncluded: 500, granularity: "AGGREGATE" },
        requestCount: 2,
        region: "FR",
      },
    });
    const profile = result.cases[0]!.usageProfile.profiles;
    expect(profile.reduce((sum, item) => sum + item.count, 0)).toBe(2);
    expect(profile.reduce((sum, item) => sum + item.count * item.inputTokens, 0)).toBe(1_000);
    expect(profile.reduce((sum, item) => sum + item.count * item.outputTokens, 0)).toBe(2_000);
    expect(profile.reduce((sum, item) => sum + item.count * (item.cachedTokens ?? 0), 0)).toBe(200);
    expect(profile.reduce((sum, item) => sum + item.count * (item.reasoningTokensIncluded ?? 0), 0)).toBe(500);
    expect(result.cases[0]!.results.central.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
  });

  it("preserves declared counters and keeps synthetic ventilation in its qualified profile trace", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: { modelId: "openai/gpt-6-luna", textUsage: { totalTokens: 15_000_000_000 }, region: "UNKNOWN" },
    });
    for (const scenario of result.cases) {
      const { usage } = scenario.results.central.scientificTrace;
      expect(usage.totalTokens).toBe(15_000_000_000);
      expect(usage.inputTokens).toBeNull();
      expect(usage.outputTokens).toBeNull();
      expect(usage.requestCount).toBeNull();
      expect(usage.aggregation?.qualification).toBe("ASSUMPTION");
      expect(usage.aggregation?.requestProfiles.reduce((sum, profile) => sum + profile.count * (profile.inputTokens + profile.outputTokens), 0)).toBe(15_000_000_000);
    }
  });

  it("keeps unknown per-request input unknown while qualifying a reconstructed profile as hypothetical", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: {
        modelId: "mistralai/mixtral-8x22b-instruct",
        textUsage: { outputTokens: 1_000, granularity: "PER_REQUEST" },
        requestCount: 1,
        region: "FR",
      },
    });

    expect(result.cases).toHaveLength(3);
    for (const scenario of result.cases) {
      expect(scenario.usageProfile.qualification).toBe("ASSUMPTION");
      expect(scenario.usageProfile.profiles).toHaveLength(1);
      expect(scenario.usageProfile.profiles[0]).toMatchObject({ count: 1, outputTokens: 1_000 });
      expect(scenario.usageProfile.profiles[0]!.inputTokens).toBeGreaterThan(0);
      expect(scenario.results.central.scientificTrace.usage).toMatchObject({
        totalTokens: null,
        inputTokens: null,
        outputTokens: 1_000,
        aggregation: { qualification: "ASSUMPTION", outputTokens: 1_000 },
      });
      expect(scenario.results.central.scientificTrace.usage.aggregation?.inputTokens).toBeGreaterThan(0);
    }
  });

  it("does not infer an absent counter as zero from an observed zero in the other counter", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: { modelId: "openai/gpt-6-luna", textUsage: { inputTokens: 0 }, region: "UNKNOWN" },
    });
    const usage = result.cases[0]!.results.central.scientificTrace.usage;
    expect(usage.inputTokens).toBe(0);
    expect(usage.outputTokens).toBeNull();
    expect(usage.totalTokens).toBeNull();
    expect(result.cases[0]!.usageProfile.profiles).toEqual([]);
  });

  it("recomputes market-based disclosure from aggregate site energy and preserves multimodal coverage", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: {
        modelId: "gpt-oss-120b",
        textUsage: { inputTokens: 2_000, outputTokens: 2_000, totalTokens: 4_000, granularity: "AGGREGATE" },
        requestCount: 2,
        imageUsage: { imageCount: 1 },
        marketBasedDeclaration: { claimedKgCo2ePerKwh: 0.1, providerCertificateNote: "Déclaration test" },
        region: "FR",
      },
    });
    const resultCase = result.cases[0]!.results.central;
    expect(resultCase.modalityCoverage).toMatchObject({ status: "PARTIAL_MULTIMODAL", nonCalculableDeclaredModalities: ["image"], coversAllDeclaredActivity: false });
    expect(resultCase.dataQuality).toBe("NOT_CALCULABLE");
    expect(resultCase.marketBasedDisclosure?.claimedKgCo2e).toBeCloseTo(resultCase.physicalTotals.facilityEnergyKwh! * 0.1);
    expect(resultCase.marketBasedDisclosure?.note).toBe("Déclaration test");
  });

  it("keeps an unqualified local measurement boundary unavailable and its declared token counts intact", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: {
        modelId: "openai/gpt-6-luna",
        textUsage: { totalTokens: 15_000_000_000 },
        measuredEnergyKwh: 3,
        executionEnvironment: "local_device",
        region: "UNKNOWN",
      },
    });
    const estimate = result.cases[0]!.results.central;
    expect(estimate.scientificTrace.usage.totalTokens).toBe(15_000_000_000);
    expect(estimate.scientificTrace.usage.inputTokens).toBeNull();
    expect(estimate.physicalTotals.itEnergyKwh).toBeNull();
    expect(estimate.physicalTotals.localWallEnergyKwh).toBeNull();
  });

  it("keeps conflicted architectures on the generic fallback", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: { modelId: "mistralai/glm-5.3", textUsage: { totalTokens: 1_000_000 }, region: "UNKNOWN" },
    });
    expect(result.cases[0]!.architectures.central).toBeNull();
    expect(result.cases[0]!.results.central.physicalTotals.facilityEnergyKwh).toBeCloseTo(0.345, 3);
    expect(result.limits.join(" ")).toContain("aucun chiffre n'est activé");
  });

  it("keeps per-request aggregation inputs and changes both the impact and trace when a profile changes", () => {
    const input = { modelId: "gpt-oss-120b", executionEnvironment: "cloud_api" as const, region: "UNKNOWN" as const };
    const hostingScenarios = [{ id: "unknown-host", region: "UNKNOWN" as const, pue: 1.15, qualification: "ASSUMPTION" as const, source: "fixture hosting" }];
    const lowOutput = estimatePersonalAiScenarioMatrix({ input, hostingScenarios, requestProfiles: [{ count: 1, inputTokens: 1_000, outputTokens: 100, cachedTokens: 250, reasoningTokensIncluded: 20, qualification: "OBSERVED" }] });
    const highOutput = estimatePersonalAiScenarioMatrix({ input, hostingScenarios, requestProfiles: [{ count: 1, inputTokens: 1_000, outputTokens: 200, cachedTokens: 250, reasoningTokensIncluded: 20, qualification: "OBSERVED" }] });
    const lowCase = lowOutput.cases[0]!;
    const highCase = highOutput.cases[0]!;
    expect(highCase.results.central.physicalTotals.facilityEnergyKwh).toBeGreaterThan(lowCase.results.central.physicalTotals.facilityEnergyKwh!);
    expect(lowCase.results.central.scientificTrace.usage.aggregation?.requestProfiles[0]).toMatchObject({ count: 1, inputTokens: 1_000, outputTokens: 100, cachedTokens: 250, reasoningTokensIncluded: 20 });
    expect(highCase.results.central.scientificTrace.usage.outputTokens).toBe(200);
    expect(lowCase.results.central.scientificTrace.architecture.activeParametersBillion).toBe(5.1);
    expect(lowCase.results.central.scientificTrace.scenario.id).toBe("central");
  });

  it("retains each profile method and applied factors in a mixed aggregate trace", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: { modelId: "gpt-oss-120b", region: "US" },
      hostingScenarios: [{ id: "known-us", region: "US", pue: 1.15, qualification: "ASSUMPTION", source: "fixture" }],
      requestProfiles: [
        { count: 1, inputTokens: 1_000, outputTokens: 0, qualification: "OBSERVED" },
        { count: 1, inputTokens: 1_000, outputTokens: 100, qualification: "OBSERVED" },
      ],
    });
    const trace = result.cases[0]!.results.central.scientificTrace;
    expect(trace.method).toBe("AGGREGATED_MIXED");
    expect(trace.profileCalculations?.map((profile) => profile.method)).toContain("GENERIC_FALLBACK");
    expect(trace.profileCalculations?.map((profile) => profile.method)).toContain("ECOLOGITS_DOCUMENTED_ARCHITECTURE");
    expect(trace.profileCalculations?.[0]?.factors.some((factor) => factor.id === "electricity-us-egrid-2024")).toBe(true);
    expect(trace.profileCalculations?.[1]?.indicators.operationalKgCo2e?.factorIds).toContain("electricity-us-egrid-2024");
  });
});
