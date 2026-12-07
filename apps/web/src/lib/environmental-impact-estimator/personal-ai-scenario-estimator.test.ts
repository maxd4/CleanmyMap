import { describe, expect, it } from "vitest";
import { estimatePersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";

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
      expect(architectures.high?.activeParametersBillion).toBeGreaterThan(architectures.low!.activeParametersBillion);
      expect(results.low.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
      expect(results.central.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
      expect(results.high.physicalTotals.facilityEnergyKwh).toBeGreaterThan(0);
      if (hosting.region === "UNKNOWN") {
        expect(results.low.physicalTotals.operationalKgCo2e).toBeNull();
        expect(results.low.physicalTotals.indirectWaterLiters).toBeNull();
      }
    }
    expect(result.cases[0]?.results.central.methodologyNotes.join(" ")).toContain("scénario générique historique");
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
    expect(scenario.results.central.physicalTotals.operationalKgCo2e).toBeNull();
  });

  it("uses an exact EcoLogits scalar and keeps reasoning labels out of the physical equation", () => {
    const input = {
      modelId: "gpt-oss-120b",
      textUsage: { inputTokens: 1_000, outputTokens: 1_000, totalTokens: 2_000, granularity: "PER_REQUEST" as const },
      requestCount: 1,
      region: "UNKNOWN" as const,
    };
    const exact = estimatePersonalAiScenarioMatrix({ input });
    expect(exact.cases[0]!.architectures.central).toMatchObject({ evidence: "ECOLOGITS_EXACT", activeParametersBillion: 5.1, totalParametersBillion: 117 });
    expect(exact.cases[0]!.results.low.physicalTotals.facilityEnergyKwh).toBe(exact.cases[0]!.results.high.physicalTotals.facilityEnergyKwh);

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

  it("keeps conflicted architectures on the generic fallback", () => {
    const result = estimatePersonalAiScenarioMatrix({
      input: { modelId: "mistralai/glm-5.3", textUsage: { totalTokens: 1_000_000 }, region: "UNKNOWN" },
    });
    expect(result.cases[0]!.architectures.central).toBeNull();
    expect(result.cases[0]!.results.central.physicalTotals.facilityEnergyKwh).toBeCloseTo(0.345, 3);
    expect(result.limits.join(" ")).toContain("aucun chiffre n'est activé");
  });
});
