import { selectPersonalAiReferenceEstimate } from "./personal-ai-reference-selection";
import { describe, expect, it } from "vitest";
import { estimatePersonalAiFootprint } from "./personal-ai-estimator";
import { normalizePersonalAiDeclaration, toPersonalAiEstimatorInput, type PersonalAiDeclarationDraft } from "./personal-ai-usage-normalization";
import { calculatePersonalAiDeclaration, calculatePersonalAiDeclarationFromMatrix, parsePersonalAiDeclaration, parsePersonalAiNormalizedDeclaration, personalAiDeclarationSchema } from "./personal-ai-declaration-http";
import { resolveAiCollectionProjection } from "./ai-collection-projection";
import { getScientificFactor } from "./scientific-registry";
import { estimatePersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";
import { AI_MODEL_REASONING_CONTROLS, listAiModelSelections } from "./model-catalog";
import { DEFAULT_API_PRICING } from "./ai-api-equivalent";

function declaration(overrides: Partial<PersonalAiDeclarationDraft> = {}): PersonalAiDeclarationDraft {
  return {
    provider: "MANUAL", source: "MANUAL", sourceVersion: null, provenance: "USER_DECLARED", granularity: "UNKNOWN",
    periodStartUtc: "2026-01-01T00:00:00.000Z", periodEndUtc: "2026-02-01T00:00:00.000Z",
    modelRaw: null, modelCanonical: null, operator: null, execution: "CLOUD", inferenceRegion: null, access: "API", requestCount: null,
    tokens: { inputTotal: null, inputUncached: null, cacheRead: null, cacheWrite: null, outputVisible: null, outputReasoning: null, outputTotal: null, reasoningRelation: "UNKNOWN" },
    modality: { images: null, audioMinutes: null, videoSeconds: null },
    energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
    ...overrides,
  };
}

describe("personal AI declaration normalization", () => {
  const quickScenario = {
    version: "personal-ai-chat-usage-v1" as const,
    sourceKind: "SELF_REPORTED_CHAT_USAGE" as const,
    chatbot: "CHATGPT" as const,
    chatbotLabel: null,
    accessMode: "FREE" as const,
    frequency: "WEEKLY" as const,
    exchanges: 0,
    questionCharacters: null,
    answerCharacters: 120,
    imageUse: true,
    audioUse: null,
  };

  it("accepts a separately typed chatbot scenario without turning activity into measured tokens", () => {
    const normalized = parsePersonalAiDeclaration(declaration({ provider: "OPENAI", access: "UNKNOWN", quickScenario }));
    expect(normalized.quickScenario?.sourceKind).toBe("SELF_REPORTED_CHAT_USAGE");
    expect(normalized.tokens.logicalTotal).toBeNull();
    expect(normalized.requestCount).toBeNull();
    expect(normalized.energy.kwh).toBeNull();
    const snapshot = calculatePersonalAiDeclaration(normalized).snapshot;
    expect(snapshot.physicalTotals.facilityEnergyKwh).toBeNull();
    expect(snapshot.physicalTotals.operationalKgCo2e).toBeNull();
  });

  it("preserves historical declarations without optional model metadata and validates documented reasoning metadata", () => {
    const historical = parsePersonalAiDeclaration(declaration());
    expect(historical).not.toHaveProperty("applicationName");
    expect(historical).not.toHaveProperty("professionalProfile");
    const selected = parsePersonalAiDeclaration(declaration({
      provider: "OPENAI", modelCanonical: "openai/gpt-6-luna", applicationName: "ChatGPT", professionalProfile: "CODE", modelReasoningLevel: "high",
    }));
    expect(selected).toMatchObject({ applicationName: "ChatGPT", professionalProfile: "CODE", modelReasoningLevel: "high" });
    expect(() => parsePersonalAiDeclaration(declaration({
      provider: "OPENAI", modelCanonical: "openai/gpt-6-luna", modelReasoningLevel: "unsupported",
    }))).toThrow();
  });

  it.each(listAiModelSelections().map(({ id }) => [id]))("round-trips model %s across declaration, EcoLogits and hybrid scenario paths", (modelCanonical) => {
    const reasoning = AI_MODEL_REASONING_CONTROLS.find((control) => control.modelId === modelCanonical);
    const level = reasoning?.levels[0] ?? null;
    const declared = parsePersonalAiDeclaration(declaration({
      provider: "OTHER", modelCanonical, granularity: "AGGREGATE", requestCount: 1,
      tokens: { ...declaration().tokens, inputTotal: 1_000, outputTotal: 200 },
      scenarioSelection: {
        version: "personal-ai-scenario-selection-v1", usageProfileId: "U2", usageProfileQualification: "ASSUMPTION",
        pue: 1.15, pueQualification: "ASSUMPTION", nativeReasoningLevel: level,
        nativeReasoningQualification: level ? "DOCUMENTED" : null,
      },
    }));
    const restored = parsePersonalAiNormalizedDeclaration(declared);
    expect(restored.modelCanonical).toBe(modelCanonical);
    expect(restored.scenarioSelection?.usageProfileQualification).toBe("ASSUMPTION");
    const input = toPersonalAiEstimatorInput(restored);
    const ecoLogitsPath = calculatePersonalAiDeclaration(restored).snapshot;
    const hybridPath = estimatePersonalAiScenarioMatrix({
      input,
      requestProfiles: [{ count: 1, inputTokens: 1_000, outputTokens: 200, qualification: "ASSUMPTION" }],
      hostingScenarios: [{ id: "declared-test-host", region: "UNKNOWN", pue: 1.15, qualification: "ASSUMPTION" }],
      ...(level && reasoning ? { nativeReasoningSetting: {
        value: level, provider: "Other", modelId: modelCanonical, source: reasoning.source, qualification: "DOCUMENTED" as const,
      } } : {}),
    });
    expect(ecoLogitsPath.scientificTrace.model.id).toBe(modelCanonical);
    expect(hybridPath.modelId).toBe(modelCanonical);
    expect(hybridPath.cases[0]?.usageProfile.qualification).toBe("ASSUMPTION");
  });

  it("keeps quick app and model creator distinct while rejecting measured counters and unsafe chatbot labels", () => {
    expect(() => normalizePersonalAiDeclaration(declaration({ provider: "OPENAI", tokens: { ...declaration().tokens, inputTotal: 1 }, quickScenario }))).toThrow(/ne peut pas contenir/);
    expect(normalizePersonalAiDeclaration(declaration({ provider: "GOOGLE", quickScenario })).provider).toBe("GOOGLE");
    expect(() => normalizePersonalAiDeclaration(declaration({ provider: "GOOGLE", modelCanonical: "openai/gpt-6-luna", quickScenario }))).toThrow(/ne peut pas contenir/);
    expect(() => normalizePersonalAiDeclaration(declaration({ provider: "OTHER", quickScenario: { ...quickScenario, chatbot: "OTHER", chatbotLabel: "account-identifier-12345678" } }))).toThrow(/libellé court/);
    expect(() => normalizePersonalAiDeclaration(declaration({ provider: "OTHER", quickScenario: { ...quickScenario, chatbot: "OTHER", chatbotLabel: null } }))).toThrow(/requis uniquement/);
  });

  it.each([null, "UNKNOWN", "FR", "DE"] as const)("accepts inference region %s", (inferenceRegion) => {
    expect(normalizePersonalAiDeclaration(declaration({ inferenceRegion })).inferenceRegion).toBe(inferenceRegion);
  });

  it.each(["ZZ", "fr", "FRA", "Europe"])("rejects invalid ISO inference region %s", (inferenceRegion) => {
    expect(() => normalizePersonalAiDeclaration(declaration({ inferenceRegion }))).toThrow(/ISO 3166-1 alpha-2/);
  });

  it("persists actual factor IDs and versions separately from methodology version", () => {
    const payload = normalizePersonalAiDeclaration(declaration({
      inferenceRegion: "FR",
      tokens: { ...declaration().tokens, inputTotal: 42_000, outputTotal: 5_000 },
    }));
    const calculation = calculatePersonalAiDeclaration(payload);
    const factorTrace = JSON.parse(calculation.factorVersion) as { applied: string[]; unavailable: string[] };
    const expectedFactors = [
      "ai-inference-energy-scenario-central-v1",
      "electricity-fr-rte-2024",
      "ai-partial-lca-overhead-v1",
    ].map((id) => {
      const factor = getScientificFactor(id);
      return `${factor.id}@${factor.version}`;
    });

    expect(factorTrace.applied).toEqual(expect.arrayContaining(expectedFactors));
    expect(calculation.methodologyVersion).toBe(calculation.snapshot.version);
    expect(calculation.factorVersion).not.toBe(calculation.methodologyVersion);
    expect(calculation.factorVersion).not.toContain(calculation.methodologyVersion);
  });

  it("preserves a raw unknown model identity through normalization, estimation and snapshot", () => {
    const rawModelId = "vendor/private-model-x2";
    const declared = declaration({
      modelRaw: rawModelId,
      tokens: { ...declaration().tokens, inputTotal: 1_000, outputTotal: 200 },
    });
    const normalized = normalizePersonalAiDeclaration(declared);
    expect(normalized.modelRaw).toBe(rawModelId);
    expect(normalized.modelCanonical).toBeNull();
    expect(toPersonalAiEstimatorInput(normalized).modelId).toBe(rawModelId);

    const estimate = estimatePersonalAiFootprint(toPersonalAiEstimatorInput(normalized));
    const snapshot = calculatePersonalAiDeclaration(parsePersonalAiDeclaration(declared)).snapshot;
    expect(estimate.scientificTrace.model.id).toBe(rawModelId);
    expect(snapshot.scientificTrace.model.id).toBe(rawModelId);
    expect(snapshot.scientificTrace.method).toBe("GENERIC_FALLBACK");
  });

  it("preserves a total-only token declaration without inventing input or output counts", () => {
    const declared = declaration({
      modelCanonical: "openai/gpt-6-luna", provider: "OPENAI", granularity: "AGGREGATE", requestCount: 1_000,
      tokens: { ...declaration().tokens, aggregateTotal: 15_000_000_000 },
    });
    const normalized = normalizePersonalAiDeclaration(declared);
    expect(normalized.tokens).toMatchObject({ inputTotal: null, outputTotal: null, logicalTotal: 15_000_000_000 });
    expect(normalized.tokens).not.toHaveProperty("aggregateTotal");
    expect(toPersonalAiEstimatorInput(normalized).textUsage).toMatchObject({ totalTokens: 15_000_000_000, inputTokens: null, outputTokens: null });
    const saved = parsePersonalAiDeclaration(declared);
    const roundTrip = parsePersonalAiNormalizedDeclaration(saved);
    expect(roundTrip.tokens).toMatchObject({ inputTotal: null, outputTotal: null, logicalTotal: 15_000_000_000 });
    expect(() => normalizePersonalAiDeclaration(declaration({ tokens: { ...declaration().tokens, aggregateTotal: 10, inputTotal: 9 } }))).toThrow(/total agrégé non ventilé/);
  });

  it("recalculates the selected GPT-6 Luna 15-billion-token profile on the server", () => {
    const declared = parsePersonalAiDeclaration(declaration({
      provider: "OPENAI", modelCanonical: "openai/gpt-6-luna", granularity: "AGGREGATE", requestCount: 1_000,
      tokens: { ...declaration().tokens, aggregateTotal: 15_000_000_000 },
      scenarioSelection: { version: "personal-ai-scenario-selection-v1", usageProfileId: "U3", usageProfileQualification: "ASSUMPTION", pue: 1.18, pueQualification: "DECLARED", nativeReasoningLevel: "high", nativeReasoningQualification: "DOCUMENTED" },
    }));
    const input = { ...toPersonalAiEstimatorInput(declared), pue: 1.18 };
    const control = AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === "openai/gpt-6-luna")!;
    const matrix = estimatePersonalAiScenarioMatrix({
      input,
      hostingScenarios: [{ id: "DECLARATION_SELECTED_HOSTING", region: input.region, pue: 1.18, qualification: "DECLARED", source: "PUE déclaré par l'utilisateur" }],
      nativeReasoningSetting: {
        value: "high", provider: "OpenAI", modelId: "openai/gpt-6-luna",
        source: control.source, qualification: "DOCUMENTED",
      },
    });
    const expected = selectPersonalAiReferenceEstimate(matrix.cases.find((item) => item.usageProfile.id === "U3")!.results);
    const calculated = calculatePersonalAiDeclaration(declared).snapshot;
    expect(calculated.physicalTotals).toEqual(expected.physicalTotals);
    expect(calculated.methodologyTrace).toEqual(expected.methodologyTrace);
    expect(declared.scenarioSelection).toMatchObject({ usageProfileId: "U3", usageProfileQualification: "ASSUMPTION", pue: 1.18, pueQualification: "DECLARED", nativeReasoningLevel: "high", nativeReasoningQualification: "DOCUMENTED" });
  });

  it("keeps exploratory hypotheses out of persisted snapshots and uses fallback for unresolved DeepSeek history", () => {
    const selection = { version: "personal-ai-scenario-selection-v1" as const, usageProfileId: "U2" as const, usageProfileQualification: "ASSUMPTION" as const, pue: 1.15, pueQualification: "ASSUMPTION" as const, nativeReasoningLevel: null, nativeReasoningQualification: null };
    const terra = parsePersonalAiDeclaration(declaration({
      modelCanonical: "openai/gpt-6.1-terra", provider: "OPENAI", requestCount: 1, granularity: "PER_REQUEST",
      tokens: { ...declaration().tokens, inputTotal: 1_000, outputTotal: 1_000 }, scenarioSelection: selection,
    }));
    const terraSnapshot = calculatePersonalAiDeclaration(terra).snapshot;
    expect(terraSnapshot.scientificTrace.method).toBe("ECOLOGITS_GEOMETRIC_SENSITIVITY");
    expect(terraSnapshot.scientificTrace.architecture.activeParametersBillion).toBeNull();
    expect(terra.modelCanonical).toBe("openai/gpt-6.1-terra");

    for (const modelCanonical of ["deepseek/deepseek-v4-pro", "deepseek/deepseek-v4-flash"]) {
      const historical = parsePersonalAiDeclaration(declaration({ modelCanonical, provider: "OTHER", requestCount: 1, granularity: "PER_REQUEST", tokens: { ...declaration().tokens, inputTotal: 1_000, outputTotal: 1_000 }, scenarioSelection: selection }));
      const snapshot = calculatePersonalAiDeclaration(historical).snapshot;
      expect(snapshot.scientificTrace.method).toBe("GENERIC_FALLBACK");
      expect(snapshot.scientificTrace.model.id).toBe(modelCanonical);
      expect(snapshot.scientificTrace.architecture.activeParametersBillion).toBeNull();
    }
  });

  it("rejects out-of-range scenario PUE and unsupported native reasoning levels", () => {
    const base = declaration({ modelCanonical: "openai/gpt-6-luna", provider: "OPENAI" });
    const selection = { version: "personal-ai-scenario-selection-v1" as const, usageProfileId: "U2" as const, usageProfileQualification: "ASSUMPTION" as const, pueQualification: "ASSUMPTION" as const, nativeReasoningLevel: null, nativeReasoningQualification: null };
    expect(() => parsePersonalAiDeclaration({ ...base, scenarioSelection: { ...selection, pue: 8 } })).toThrow();
    expect(() => calculatePersonalAiDeclaration(parsePersonalAiDeclaration({ ...base, scenarioSelection: { ...selection, pue: 1.15, nativeReasoningLevel: "unsupported", nativeReasoningQualification: "DOCUMENTED" } }))).toThrow();
    const active = { ...base, tokens: { ...base.tokens, aggregateTotal: 15_000 }, requestCount: 1 };
    expect(() => calculatePersonalAiDeclaration(parsePersonalAiDeclaration({ ...active, scenarioSelection: { ...selection, pue: 1.15, usageProfileQualification: "OBSERVED" } }))).toThrow();
    expect(personalAiDeclarationSchema.safeParse({ ...base, impacts: { operationalKgCo2e: 999 } }).success).toBe(false);
  });

  it("records the physical country and its versioned electricity factor", () => {
    const payload = normalizePersonalAiDeclaration(declaration({
      inferenceRegion: "DE",
      tokens: { ...declaration().tokens, inputTotal: 1_000, outputTotal: 100 },
    }));
    const calculation = calculatePersonalAiDeclaration(payload);
    const factorTrace = JSON.parse(calculation.factorVersion) as { applied: string[]; unavailable: string[] };

    expect(factorTrace.applied).toContain(`${getScientificFactor("ai-inference-energy-scenario-central-v1").id}@${getScientificFactor("ai-inference-energy-scenario-central-v1").version}`);
    expect(factorTrace.applied).toContain("ecologits-electricity-deu-gwp@core-0.12.0");
    expect(factorTrace.applied).toContain("ecologits-electricity-deu-wue@core-0.12.0");
  });

  it("does not report the token scenario factor for an explicitly zero-token calculation", () => {
    const payload = normalizePersonalAiDeclaration(declaration({
      inferenceRegion: "FR",
      tokens: { ...declaration().tokens, inputTotal: 0, outputTotal: 0 },
    }));
    const calculation = calculatePersonalAiDeclaration(payload);
    const factorTrace = JSON.parse(calculation.factorVersion) as { applied: string[] };

    expect(factorTrace.applied.some((factor) => factor.startsWith("ai-inference-energy-scenario-"))).toBe(false);
  });

  it("preserves unknown values separately from explicit zeros", () => {
    const unknown = normalizePersonalAiDeclaration(declaration());
    const zero = normalizePersonalAiDeclaration(declaration({ tokens: { ...declaration().tokens, inputTotal: 0, outputTotal: 0 } }));
    expect(unknown.tokens.inputTotal).toBeNull();
    expect(unknown.tokens.logicalTotal).toBeNull();
    expect(zero.tokens.inputTotal).toBe(0);
    expect(zero.tokens.logicalTotal).toBe(0);
  });

  it("keeps an absent import period unknown and rejects a one-sided period", () => {
    const imported = normalizePersonalAiDeclaration(declaration({ periodStartUtc: null, periodEndUtc: null, access: "UNKNOWN" }));
    expect(imported.periodStartUtc).toBeNull();
    expect(imported.periodEndUtc).toBeNull();
    expect(() => normalizePersonalAiDeclaration(declaration({ periodStartUtc: null }))).toThrow(/présentes ensemble/);
  });

  it.each([
    ["invalid UTC date", { periodStartUtc: "2026-02-30T00:00:00.000Z" }],
    ["reversed period", { periodStartUtc: "2026-02-01T00:00:00.000Z", periodEndUtc: "2026-01-01T00:00:00.000Z" }],
    ["date without explicit UTC zone", { periodStartUtc: "2026-01-01T00:00:00+01:00" }],
  ] as const)("rejects %s", (_label, overrides) => {
    expect(() => normalizePersonalAiDeclaration(declaration(overrides))).toThrow();
  });

  it("derives input total only from a complete disjoint cache and uncached split", () => {
    const result = normalizePersonalAiDeclaration(declaration({
      tokens: { inputTotal: null, inputUncached: 80, cacheRead: 15, cacheWrite: 5, outputVisible: null, outputReasoning: null, outputTotal: null, reasoningRelation: "UNKNOWN" },
    }));
    expect(result.tokens.inputTotal).toBe(100);
    expect(result.tokens.logicalTotal).toBeNull();
  });

  it("rejects inconsistent input/cache and output reasoning units", () => {
    expect(() => normalizePersonalAiDeclaration(declaration({
      tokens: { inputTotal: 10, inputUncached: 7, cacheRead: 2, cacheWrite: 2, outputVisible: null, outputReasoning: null, outputTotal: null, reasoningRelation: "UNKNOWN" },
    }))).toThrow(/ventilation entrée/);
    expect(() => normalizePersonalAiDeclaration(declaration({
      tokens: { inputTotal: null, inputUncached: null, cacheRead: null, cacheWrite: null, outputVisible: 5, outputReasoning: 4, outputTotal: 8, reasoningRelation: "ADDITIONAL" },
    }))).toThrow(/ventilation de sortie/);
  });

  it("rejects unsafe counts, negative measurements, and partial energy boundaries", () => {
    expect(() => normalizePersonalAiDeclaration(declaration({ requestCount: Number.MAX_SAFE_INTEGER + 1 }))).toThrow(/entier sûr/);
    expect(() => normalizePersonalAiDeclaration(declaration({ energy: { ...declaration().energy, kwh: -0.1 } }))).toThrow(/kwh/);
    expect(() => normalizePersonalAiDeclaration(declaration({ energy: { ...declaration().energy, boundary: "FACILITY" } }))).toThrow(/frontière et preuve/);
  });

  it("rejects free-form strings and account-like identifiers in model and operator labels", () => {
    expect(() => normalizePersonalAiDeclaration(declaration({ modelRaw: "https://provider.example/account" }))).toThrow(/libellé court/);
    expect(() => normalizePersonalAiDeclaration(declaration({ operator: "bad:operator" }))).toThrow(/libellé court/);
    expect(() => normalizePersonalAiDeclaration(declaration({ operator: "sk-proj-1234567890abcdef" }))).toThrow(/libellé court/);
    expect(() => normalizePersonalAiDeclaration(declaration({ modelRaw: "1234567890123456" }))).toThrow(/libellé court/);
  });

  it("enforces local wall and cloud facility boundaries without conflating them", () => {
    expect(() => normalizePersonalAiDeclaration(declaration({ execution: "LOCAL", access: "LOCAL_OWNED", energy: { ...declaration().energy, kwh: 0.4, boundary: "FACILITY", evidence: "MEASURED" } }))).toThrow(/LOCAL_WALL/);
    const local = normalizePersonalAiDeclaration(declaration({
      execution: "LOCAL", access: "LOCAL_OWNED", energy: { ...declaration().energy, averageWatts: 60, durationSeconds: 3600 },
    }));
    expect(toPersonalAiEstimatorInput(local).executionEnvironment).toBe("local_device");
    expect(toPersonalAiEstimatorInput(local).localPower).toEqual({ watts: 60, durationSeconds: 3600 });
    const cloud = normalizePersonalAiDeclaration(declaration({ energy: { ...declaration().energy, kwh: 0.4, boundary: "FACILITY", evidence: "MEASURED" } }));
    expect(toPersonalAiEstimatorInput(cloud).energyMeasurement).toEqual({ kwh: 0.4, boundary: "FACILITY", evidence: "MEASURED" });
  });

  it("rejects local execution for proprietary or weight-availability-unknown catalog identities", () => {
    expect(() => normalizePersonalAiDeclaration(declaration({ modelCanonical: "openai/gpt-6.3-astra", execution: "LOCAL", access: "LOCAL_OWNED" })))
      .toThrow(/poids ouverts sont explicitement établis/);
    expect(() => normalizePersonalAiDeclaration(declaration({ modelCanonical: "xai/grok-4.7", execution: "LOCAL", access: "LOCAL_OWNED" })))
      .toThrow(/poids ouverts sont explicitement établis/);
    expect(normalizePersonalAiDeclaration(declaration({ modelCanonical: "meta/muse-spark-open", execution: "LOCAL", access: "LOCAL_OWNED" })).modelCanonical)
      .toBe("meta/muse-spark-open");
  });

  it("preserves a declared physical country with a compatible upstream factor", () => {
    const normalized = normalizePersonalAiDeclaration(declaration({ inferenceRegion: "DE", tokens: { ...declaration().tokens, inputTotal: 1000, outputTotal: 100 } }));
    const estimate = estimatePersonalAiFootprint(toPersonalAiEstimatorInput(normalized));
    expect(estimate.region).toBe("DE");
    expect(estimate.physicalTotals.operationalKgCo2e).toBeGreaterThan(0);
  });

  it("keeps measured energy and its physical boundary explicit with an unknown region", () => {
    const energy = { ...declaration().energy, kwh: 0.4, boundary: "FACILITY" as const, evidence: "MEASURED" as const };
    const normalized = normalizePersonalAiDeclaration(declaration({ inferenceRegion: "UNKNOWN", modelRaw: "unlisted-model", energy }));
    const input = toPersonalAiEstimatorInput(normalized);
    expect(input.energyMeasurement).toEqual({ kwh: 0.4, boundary: "FACILITY", evidence: "MEASURED" });
    expect(input.modelId).toBe("unlisted-model");
    expect(estimatePersonalAiFootprint(input).physicalTotals.operationalKgCo2e).toBeNull();
    expect(() => normalizePersonalAiDeclaration(declaration({ energy: { ...energy, evidence: null } }))).toThrow(/frontière et preuve/);
    expect(() => normalizePersonalAiDeclaration(declaration({ energy: { ...declaration().energy, averageWatts: 60 } }))).toThrow(/durée/);
    expect(() => normalizePersonalAiDeclaration(declaration({ energy: { ...declaration().energy, idleWatts: 5 } }))).toThrow(/puissance moyenne/);
    expect(() => normalizePersonalAiDeclaration(declaration({ energy: { ...energy, averageWatts: 60, durationSeconds: 10 } }))).toThrow(/seule méthode/);
  });

  it("keeps multi-request provider totals as proxy data instead of EcoLogits per-request compliance", () => {
    const normalized = normalizePersonalAiDeclaration(declaration({
      provider: "OTHER", source: "PROVIDER_EXPORT", provenance: "PROVIDER_REPORTED", granularity: "AGGREGATE",
      modelCanonical: "meta-llama/llama-3.1-70b-instruct", operator: "aws_bedrock", inferenceRegion: "US", requestCount: 12,
      tokens: { inputTotal: 50_000, inputUncached: null, cacheRead: null, cacheWrite: null, outputVisible: 10_000, outputReasoning: null, outputTotal: 10_000, reasoningRelation: "UNKNOWN" },
    }));
    const estimate = estimatePersonalAiFootprint(toPersonalAiEstimatorInput(normalized));
    expect(estimate.dataQuality).toBe("PROXY_SCENARIO");
    expect(estimate.methodologyNotes.join(" ")).toContain("EcoLogits par requête non appliqué");
  });

  it("qualifies explicit single-request data for the existing EcoLogits owner", () => {
    const normalized = normalizePersonalAiDeclaration(declaration({
      granularity: "PER_REQUEST", modelCanonical: "meta-llama/llama-3.1-70b-instruct", operator: "aws_bedrock", inferenceRegion: "US", requestCount: 1,
      tokens: { inputTotal: 50_000, inputUncached: null, cacheRead: 20_000, cacheWrite: 0, outputVisible: 10_000, outputReasoning: null, outputTotal: 10_000, reasoningRelation: "UNKNOWN" },
    }));
    const estimate = estimatePersonalAiFootprint(toPersonalAiEstimatorInput(normalized));
    expect(estimate.dataQuality).toBe("DOCUMENTED_MODEL");
    expect(estimate.physicalTotals.itEnergyKwh).toBeGreaterThan(0);
  });
});

describe("exclusive allocation across scientific and pricing boundaries", () => {
  const tokens = declaration().tokens;
  const allocation = { version: "exclusive-v1", mode: "PERCENT", qualification: "ASSUMPTION",
    total: 80_000_000_000, processed: 1.5, read: 98, output: 0.5 } as const;

  it("uses the same exclusive counters for the estimator, snapshot and pricing", () => {
    const parsed = parsePersonalAiDeclaration(declaration({ provider: "OPENAI", modelCanonical: "openai/gpt-4o",
      tokens, tokenAllocation: allocation, apiPricing: { ...DEFAULT_API_PRICING, operator: "openai" } }));
    expect(parsed.tokens).toMatchObject({ inputTotal: 79_600_000_000, cacheRead: 78_400_000_000,
      outputTotal: 400_000_000, logicalTotal: 80_000_000_000, cacheWrite: null });
    expect(toPersonalAiEstimatorInput(parsed).textUsage).toMatchObject({ inputTokens: 79_600_000_000,
      cachedTokens: 78_400_000_000, outputTokens: 400_000_000, totalTokens: 80_000_000_000 });
    expect(parsePersonalAiNormalizedDeclaration(parsed)).toEqual(parsed);
    const matrix = estimatePersonalAiScenarioMatrix({ input: { ...toPersonalAiEstimatorInput(parsed), pue: 1.15 } });
    const selected = matrix.cases.find(item => item.usageProfile.id === "U2")!;
    const saved = parsePersonalAiNormalizedDeclaration({ ...parsed, scenarioSelection: {
      version: "personal-ai-scenario-selection-v1", usageProfileId: selected.usageProfile.id,
      usageProfileQualification: selected.usageProfile.qualification, pue: 1.15, pueQualification: "ASSUMPTION",
      nativeReasoningLevel: null, nativeReasoningQualification: null,
    } });
    const snapshot = calculatePersonalAiDeclaration(saved).snapshot;
    const preview = calculatePersonalAiDeclarationFromMatrix(saved, matrix).snapshot;
    expect(preview.physicalTotals).toEqual(snapshot.physicalTotals);
    expect(preview.apiEquivalent).toEqual(snapshot.apiEquivalent);
    expect(resolveAiCollectionProjection(preview.physicalTotals.operationalKgCo2e))
      .toEqual(resolveAiCollectionProjection(snapshot.physicalTotals.operationalKgCo2e));
    expect(snapshot.scientificTrace.tokenAllocation).toEqual({ input: allocation, derived: [] });
    expect(snapshot.scientificTrace.usage?.aggregation).toMatchObject({ inputTokens: 79_600_000_000,
      outputTokens: 400_000_000, cachedInputTokens: 78_400_000_000 });
    expect(snapshot.apiEquivalent).toMatchObject({ status: "ESTIMATED", currency: "USD" });
    expect(snapshot.apiEquivalent?.assumptions).toContain("HYPOTHETICAL_TOKEN_SPLIT");
    expect(snapshot.apiEquivalent?.assumptions).toContain("NO_CACHE_WRITE_ASSUMED");
  });

  it("keeps writes in processed input and reasoning within output, rejecting conflicting details", () => {
    const tokenAllocation = { version: "exclusive-v1", mode: "TOKENS", qualification: "DECLARED",
      total: null, processed: 30, read: 60, output: 10 } as const;
    const value = declaration({ tokenAllocation, tokens: { ...tokens, inputUncached: 20, cacheWrite: 10,
      outputVisible: 4, outputReasoning: 6, reasoningRelation: "INCLUDED" } });
    const parsed = parsePersonalAiDeclaration(value);
    expect(parsed.tokens).toMatchObject({ inputTotal: 90, cacheRead: 60, cacheWrite: 10, outputTotal: 10, logicalTotal: 100 });
    expect(toPersonalAiEstimatorInput(parsed).textUsage).toMatchObject({ cachedTokens: 60, reasoningTokensIncluded: 6 });
    expect(parsePersonalAiNormalizedDeclaration(parsed)).toEqual(parsed);
    expect(() => parsePersonalAiDeclaration({ ...value, tokens: { ...value.tokens, cacheWrite: 11 } })).toThrow();
    expect(() => parsePersonalAiDeclaration({ ...value, tokens: { ...value.tokens, outputReasoning: 7 } })).toThrow();
    expect(() => parsePersonalAiDeclaration({ ...value, tokenPercentages: { cacheRead: 50 } })).toThrow();
    expect(() => parsePersonalAiDeclaration({ ...value, tokenAllocation: { ...tokenAllocation, total: 99 } })).toThrow();
  });

  it("uses one selected hypothetical profile for total-only energy and API pricing", () => {
    const parsed = parsePersonalAiDeclaration(declaration({ provider: "OPENAI", modelCanonical: "openai/gpt-4o",
      tokens: { ...tokens, aggregateTotal: 1_000_000_000 }, apiPricing: { ...DEFAULT_API_PRICING, operator: "openai" },
      scenarioSelection: { version: "personal-ai-scenario-selection-v1", usageProfileId: "U2",
        usageProfileQualification: "ASSUMPTION", pue: 1.15, pueQualification: "ASSUMPTION",
        nativeReasoningLevel: null, nativeReasoningQualification: null } }));
    const snapshot = calculatePersonalAiDeclaration(parsed).snapshot;
    const usage = snapshot.scientificTrace.usage?.aggregation;
    expect(usage?.totalTokens).toBe(1_000_000_000);
    expect(usage?.qualification).toBe("ASSUMPTION");
    expect(snapshot.apiEquivalent?.assumptions).toContain("SCENARIO_TOKEN_SPLIT_ASSUMED");
    expect(snapshot.apiEquivalent?.amount).not.toBeNull();
    expect(parsed.tokens.inputTotal).toBeNull();
    expect(parsed.tokens.cacheRead).toBeNull();
  });
});
