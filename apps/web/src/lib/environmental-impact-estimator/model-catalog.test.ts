import { describe, expect, it } from "vitest";
import {
  AI_MODEL_CATALOG,
  AI_MODEL_ARCHITECTURE_REFERENCES,
  AI_MODEL_REASONING_CONTROLS,
  findAiModel,
  findAiModelArchitectureReference,
  findAiModelSelection,
  listAiModelSelections,
  listAiModels,
  requireAiModel,
  resolveHosterForModel,
  STANDARD_HOSTERS,
  type AiModelRecord,
} from "./model-catalog";
import { resolveEcologitsModelReference, resolveEcologitsReferenceIdentity } from "./ecologits-model-reference";
import { estimatePersonalAiFootprint } from "./personal-ai-estimator";
import { TRAINING_IMPACT_EVIDENCE } from "./training-impact";

const referenceAliases = AI_MODEL_ARCHITECTURE_REFERENCES.flatMap((reference) => reference.aliases.map((alias) => [reference.id, alias] as const));

describe("model-catalog", () => {
  it("keeps qualified training evidence on the canonical exact model record", () => {
    const llama = AI_MODEL_CATALOG.find((model) => model.id === "meta-llama/llama-3.1-8b-instruct");
    const trainingRecordId = "meta-llama/llama-3.1-8b-instruct:pretraining";
    expect(llama?.notes).toContain(trainingRecordId);
    expect(TRAINING_IMPACT_EVIDENCE.find((proof) => proof.recordId === trainingRecordId)?.modelId).toBe(llama?.id);
  });
  it.each(referenceAliases)("resolves alias %s to canonical identity for %s", (id, alias) => {
    expect(findAiModelSelection(alias)?.id).toBe(id);
  });
  it("keeps native reasoning controls source-backed and model-specific", () => {
    const modelIds = new Set<string>();
    const selectableModelIds = new Set(listAiModelSelections().map(({ id }) => id));
    for (const control of AI_MODEL_REASONING_CONTROLS) {
      expect(modelIds.has(control.modelId)).toBe(false);
      modelIds.add(control.modelId);
      expect(control.source).toMatch(/^https:\/\//);
      expect(control.levels.length).toBeGreaterThan(0);
      expect(new Set(control.levels).size).toBe(control.levels.length);
      expect(selectableModelIds.has(control.modelId), `${control.modelId} must be selectable`).toBe(true);
    }
    expect(AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === "anthropic/claude-opus-5.5")?.levels).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === "openai/gpt-6-astra")?.levels).not.toContain("none");
    expect(AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === "zai/glm-5.3-flash")?.levels).toEqual(["high", "max"]);
    expect(AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === "deepseek/deepseek-v4-pro-0813")?.levels).toEqual(["low", "high", "max"]);
    expect(AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === "deepseek/deepseek-flash")?.levels).toEqual(["low", "high", "max"]);
  });

  it("keeps reasoning-only selectable identities on the generic fallback without asserting an architecture", () => {
    const ids = ["deepseek/deepseek-v4-pro"];
    for (const id of ids) {
      const reference = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === id);
      expect(reference?.evidence).toBe("SELECTION_ONLY");
      expect(reference).not.toHaveProperty("ecologitsReference");
      expect(reference).not.toHaveProperty("architecture");
      const result = estimatePersonalAiFootprint({ modelId: id, textUsage: { totalTokens: 1_000 }, region: "UNKNOWN" });
      expect(result.scientificTrace.method).toBe("GENERIC_FALLBACK");
      expect(result.scientificTrace.model.id).toBe(id);
      expect(result.scientificTrace.architecture.activeParametersBillion).toBeNull();
    }
  });

  it("keeps exact EcoLogits identities separate from remaining model-family hypotheses", () => {
    const supersededIds = [
      "openai/gpt-6.2-astra", "openai/gpt-6.2-sol",
      "anthropic/claude-fable-5.2", "anthropic/claude-haiku-5.5",
    ];
    for (const id of supersededIds) {
      const reference = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === id);
      expect(reference?.evidence).toBe("ECOLOGITS_REFERENCE");
      if (reference?.evidence !== "ECOLOGITS_REFERENCE") continue;
      expect(reference.ecologitsReference.exactVersion).toBe(true);
      expect(reference.supersededHypothesis?.limitations.length).toBeGreaterThan(0);
      const resolution = resolveEcologitsReferenceIdentity(reference.ecologitsReference);
      expect(resolution.status).toBe("RANGE_OR_WARNING");
      if (resolution.status === "RANGE_OR_WARNING") {
        expect(resolution.architecture.confidence).toBe("LOW");
        expect(resolution.provenance.domain).toBe("upstream_architectural_estimate_not_vendor_disclosure");
        expect(resolution.provenance.limitations.join(" ")).toMatch(/pas des paramètres confirmés/i);
      }
    }
    const ids = ["google/gemini-3.1-pro"];
    for (const id of ids) {
      const reference = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === id);
      expect(reference?.evidence).toBe("CMM_HYPOTHESIS");
      if (reference?.evidence !== "CMM_HYPOTHESIS") continue;
      expect(reference.reviewedOn).toBe("2026-12-11");
      expect(reference.confidence).toBe("LOW");
      expect(reference.sourceUrls.length).toBeGreaterThanOrEqual(2);
      expect(reference.comparability).toBeTruthy();
      expect(reference.criteria.length).toBeGreaterThan(0);
      expect(reference.limitations.length).toBeGreaterThan(0);
      expect(reference.scenarios.low.active).toBeLessThanOrEqual(reference.scenarios.central.active);
      expect(reference.scenarios.central.active).toBeLessThanOrEqual(reference.scenarios.high.active);
      expect(reference.scenarios.low.total).toBeLessThanOrEqual(reference.scenarios.central.total);
      expect(reference.scenarios.central.total).toBeLessThanOrEqual(reference.scenarios.high.total);
      expect(reference.scenarios.high.total).toBeGreaterThanOrEqual(reference.scenarios.high.active);
      const selection = listAiModelSelections().find((item) => item.id === id);
      expect(selection?.publisher).toBe(reference.publisher);
    }
    expect(AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "openai/gpt-6.1-terra")?.evidence).toBe("ECOLOGITS_REFERENCE");
    for (const id of ids) {
      const declaration = estimatePersonalAiFootprint({ modelId: id, textUsage: { totalTokens: 1_000 }, region: "UNKNOWN" });
      expect(declaration.scientificTrace.method).toBe("GENERIC_FALLBACK");
      expect(declaration.scientificTrace.architecture.activeParametersBillion).toBeNull();
    }
    const referenceIds = AI_MODEL_ARCHITECTURE_REFERENCES.map((item) => item.id);
    expect(new Set(referenceIds).size).toBe(referenceIds.length);
  });

  it("covers current provider generations with the right evidence owner", () => {
    const expectedEvidence = new Map([
      ["openai/gpt-6.2-astra", "ECOLOGITS_REFERENCE"],
      ["anthropic/claude-opus-5.5", "ECOLOGITS_REFERENCE"],
      ["google/gemini-3.8-flash", "ECOLOGITS_REFERENCE"],
      ["mistralai/mistral-large-4", "EXTERNAL_DOCUMENTED"],
      ["deepseek/deepseek-v4-pro-0813", "EXTERNAL_DOCUMENTED"],
      ["qwen/qwen3.8-27b", "EXTERNAL_DOCUMENTED"],
    ] as const);
    for (const [id, evidence] of expectedEvidence) {
      const reference = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === id);
      expect(reference?.evidence, id).toBe(evidence);
      expect(reference?.publisher).toBeTruthy();
    }
    const gptRange = resolveEcologitsReferenceIdentity({ provider: "openai", name: "gpt-6-luna", exactVersion: true });
    expect(gptRange.status).toBe("RANGE_OR_WARNING");
    if (gptRange.status === "RANGE_OR_WARNING") {
      expect(gptRange.architecture.confidence).toBe("LOW");
      expect(gptRange.architecture.activeParametersBillion).toEqual({ min: 3.8, max: 11 });
      expect(gptRange.details.join(" ")).toContain("model-arch-not-released");
    }
    const gemini = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "google/gemini-3.8-flash");
    expect(gemini?.evidence).toBe("ECOLOGITS_REFERENCE");
    if (gemini?.evidence === "ECOLOGITS_REFERENCE") {
      const resolution = resolveEcologitsReferenceIdentity(gemini.ecologitsReference);
      expect(resolution.status).toBe("RANGE_OR_WARNING");
      if (resolution.status === "RANGE_OR_WARNING") {
        expect(resolution.architecture.activeParametersBillion).toEqual({ min: 75, max: 200 });
        expect(resolution.architecture.totalParametersBillion).toBe(750);
      }
    }
    const mistral = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "mistralai/mistral-large-4");
    const qwen = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "qwen/qwen3.8-27b");
    expect(mistral).toMatchObject({ evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "moe", active: 52, total: 1050 } });
    expect(qwen).toMatchObject({ evidence: "EXTERNAL_DOCUMENTED", architecture: { type: "dense", active: 27, total: 27 } });
  });

  it.each([
    ["openai/gpt-6.3-astra", "GPT-6.3 Astra", "OpenAI", "SELECTION_ONLY"],
    ["openai/gpt-5.6-sol", "GPT-5.6 Sol", "OpenAI", "ECOLOGITS_REFERENCE"],
    ["anthropic/claude-sonnet-5", "Claude Sonnet 5", "Anthropic", "ECOLOGITS_REFERENCE"],
    ["google/gemini-4-neon", "Gemini 4 Neon", "Google", "ECOLOGITS_REFERENCE"],
    ["google/gemini-4-hydrogen", "Gemini 4 Hydrogen", "Google", "ECOLOGITS_REFERENCE"],
    ["google/gemini-4-carbon", "Gemini 4 Carbon", "Google", "ECOLOGITS_REFERENCE"],
    ["google/gemini-3.7-flash", "Gemini 3.7 Flash", "Google", "ECOLOGITS_REFERENCE"],
    ["mistralai/mistral-large-3", "Mistral Large 3", "Mistral AI", "EXTERNAL_DOCUMENTED"],
    ["xai/grok-4.7", "Grok 4.7", "xAI", "SELECTION_ONLY"],
    ["xai/grok-4.6", "Grok 4.6", "xAI", "SELECTION_ONLY"],
    ["meta/muse-spark-open", "Muse Spark Open", "Meta", "EXTERNAL_DOCUMENTED"],
    ["tencent/hy4-flash", "Hy4 Flash", "Tencent", "EXTERNAL_DOCUMENTED"],
    ["minimax/minimax-m3.1-flash", "MiniMax M3.1 Flash", "MiniMax AI", "EXTERNAL_DOCUMENTED"],
    ["nvidia/nemotron-3-ultra-550b-a55b", "NVIDIA Nemotron 3 Ultra 550B-A55B", "NVIDIA", "EXTERNAL_DOCUMENTED"],
  ] as const)("resolves priority model %s and alias %s without inventing evidence", (id, alias, creator, evidence) => {
    const selection = findAiModelSelection(id);
    expect(selection).toMatchObject({ id, name: alias, publisher: creator });
    expect(findAiModelSelection(alias)?.id).toBe(id);
    const reference = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === id);
    expect(reference?.evidence).toBe(evidence);
    if (reference?.evidence === "ECOLOGITS_REFERENCE") {
      expect(resolveEcologitsReferenceIdentity(reference.ecologitsReference).status).not.toBe("UNAVAILABLE");
    }
    if (evidence === "SELECTION_ONLY") {
      const estimate = estimatePersonalAiFootprint({ modelId: id, textUsage: { totalTokens: 1_000 }, region: "UNKNOWN" });
      expect(estimate.scientificTrace.method).toBe("GENERIC_FALLBACK");
      expect(estimate.scientificTrace.architecture.activeParametersBillion).toBeNull();
    }
  });

  it("keeps Meta, Tencent, MiniMax and NVIDIA architecture limits and local weights eligibility explicit", () => {
    expect(AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "meta/muse-spark-open")).toMatchObject({
      architecture: { type: "moe", active: 42, total: 816 }, selectionDetails: { availability: "OPEN_WEIGHTS_LOCAL_OR_CLOUD", license: "Muse Model License" },
    });
    const hy4 = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "tencent/hy4-flash");
    const nemotron = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "nvidia/nemotron-3-ultra-550b-a55b");
    expect(hy4 && "limitations" in hy4 ? hy4.limitations.join(" ") : "").toContain("no global GQA conversion");
    expect(nemotron && "limitations" in nemotron ? nemotron.limitations.join(" ") : "").toContain("No global GQA geometry");
    expect(AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "minimax/minimax-m3.1-flash")).toMatchObject({
      architecture: { type: "moe", active: 23, total: 428 }, selectionDetails: { availability: "OPEN_WEIGHTS_LOCAL_OR_CLOUD", reasoningLevels: ["low", "medium", "high", "xhigh", "max"] },
    });
    const glm = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "mistralai/glm-5.3");
    expect(glm).toMatchObject({ publisher: "Z.ai", aliases: expect.arrayContaining(["zai/glm-5.3"]) });
  });

  it("keeps the requested proprietary EcoLogits 0.12.0 estimates versioned and non-vendor-confirmed", () => {
    const expected = new Map([
      ["openai/gpt-6-luna", [3.8, 11, 38]], ["openai/gpt-5.4", [45, 150, 450]],
      ["openai/gpt-6-sol", [38, 112, 375]], ["openai/gpt-6.1-sol", [38, 112, 375]],
      ["openai/gpt-6.2-sol", [38, 112, 375]], ["openai/gpt-6-astra", [150, 500, 1500]],
      ["openai/gpt-6.2-astra", [120, 400, 1200]], ["anthropic/claude-haiku-4.5", [10, 35, { min: 10, max: 35 }]],
      ["anthropic/claude-haiku-5.5", [10, 35, 35]], ["anthropic/claude-sonnet-4.6", [44, 132, 440]],
      ["anthropic/claude-sonnet-5.5", [29, 88, 293]], ["anthropic/claude-opus-4.8", [67, 200, 670]],
      ["anthropic/claude-opus-5", [67, 200, 670]], ["anthropic/claude-opus-5.5", [70, 200, 670]],
      ["anthropic/claude-fable-5.2", [107.2, 320, 1072]], ["google/gemini-3.1-flash-lite", [30, 105, 105]],
      ["google/gemini-3.5-flash-lite", [30, 105, 105]], ["google/gemini-3.8-flash", [75, 200, 750]],
      ["google/gemini-3.1-pro-preview", [120, 360, 1200]], ["google/gemini-2.5-pro", [200, 600, 2000]],
    ] as const);
    for (const [id, [min, max, total]] of expected) {
      const reference = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === id);
      expect(reference?.evidence, id).toBe("ECOLOGITS_REFERENCE");
      if (reference?.evidence !== "ECOLOGITS_REFERENCE") continue;
      const resolution = resolveEcologitsReferenceIdentity(reference.ecologitsReference);
      expect(resolution.status, id).toBe("RANGE_OR_WARNING");
      if (resolution.status !== "RANGE_OR_WARNING") continue;
      expect(resolution.architecture.activeParametersBillion, id).toEqual({ min, max });
      expect(resolution.architecture.totalParametersBillion, id).toEqual(/haiku|flash-lite/.test(id) ? { min, max } : total);
      expect(resolution.provenance).toMatchObject({ referenceVersion: "0.12.0", unit: "billion_parameters", confidence: "LOW", domain: "upstream_architectural_estimate_not_vendor_disclosure" });
    }
    const terra = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "openai/gpt-6.1-terra");
    expect(terra?.evidence).toBe("ECOLOGITS_REFERENCE");
    if (terra?.evidence === "ECOLOGITS_REFERENCE") {
      expect(resolveEcologitsReferenceIdentity(terra.ecologitsReference).status).toBe("RANGE_OR_WARNING");
    }
  });

  it("keeps public architecture types explicit and only exposes complete global head geometries", () => {
    const gptOss = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "openai/gpt-oss-20b");
    expect(gptOss).toMatchObject({ evidence: "EXTERNAL_DOCUMENTED", configuration: { attention: "LOCAL_GLOBAL_HYBRID", layers: 24, queryHeads: 64, kvHeads: 8, contextLengthTokens: 131072 } });
    const deepseek = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "deepseek/deepseek-v4-pro-0813");
    expect(deepseek).toMatchObject({ evidence: "EXTERNAL_DOCUMENTED", configuration: { attention: "COMPRESSED", layers: null, kvHeads: null } });
    const flash = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "deepseek/deepseek-flash");
    expect(flash).toMatchObject({ evidence: "EXTERNAL_DOCUMENTED_ASYMMETRIC", architecture: { inputActive: 8, outputActive: 16 }, configuration: { attention: "COMPRESSED" } });
    expect(AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "moonshotai/kimi-k3")?.publisher).toBe("Moonshot AI");
    expect(AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "zai/glm-5.3-flash")?.publisher).toBe("Z.ai");
  });

  it("separates DeepSeek historical identities, mutable API aliases and their currently served versions", () => {
    const pro = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "deepseek/deepseek-v4-pro-0813");
    expect(pro).toMatchObject({
      evidence: "EXTERNAL_DOCUMENTED",
      version: "DeepSeek-V4-Pro-0813",
      architecture: { type: "moe", active: 49, total: 1600 },
    });
    expect(findAiModelArchitectureReference("deepseek-v4-pro")?.id).toBe("deepseek/deepseek-v4-pro-0813");
    expect(estimatePersonalAiFootprint({ modelId: "deepseek-v4-pro", textUsage: { totalTokens: 1_000 }, region: "UNKNOWN" }).scientificTrace.model.version).toBe("DeepSeek-V4-Pro-0813");
    expect(estimatePersonalAiFootprint({ modelId: "deepseek/deepseek-v4-pro", textUsage: { totalTokens: 1_000 }, region: "UNKNOWN" }).scientificTrace.method).toBe("GENERIC_FALLBACK");

    const legacy = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "deepseek/deepseek-v4-flash");
    expect(legacy?.evidence).toBe("SELECTION_ONLY");
    expect(estimatePersonalAiFootprint({ modelId: "deepseek/deepseek-v4-flash", textUsage: { totalTokens: 1_000 }, region: "UNKNOWN" }).scientificTrace.method).toBe("GENERIC_FALLBACK");
    for (const alias of ["deepseek-v4-flash", "deepseek-v4-flash-vision-exp", "deepseek-flash"]) {
      expect(findAiModelArchitectureReference(alias)?.id).toBe("deepseek/deepseek-flash");
      const selected = findAiModelSelection(alias);
      expect(selected?.id).toBe("deepseek/deepseek-flash");
      expect(selected?.version).toBe("DeepSeek-V4.1-Flash-1017");
      expect(estimatePersonalAiFootprint({ modelId: alias, textUsage: { totalTokens: 1_000 }, region: "UNKNOWN" }).scientificTrace.model.version).toBe("DeepSeek-V4.1-Flash-1017");
    }
  });

  it("keeps DeepSeek V4.1 Flash published asymmetric input and output sizes distinct", () => {
    const reference = AI_MODEL_ARCHITECTURE_REFERENCES.find((item) => item.id === "deepseek/deepseek-flash");
    expect(reference?.evidence).toBe("EXTERNAL_DOCUMENTED_ASYMMETRIC");
    if (reference?.evidence !== "EXTERNAL_DOCUMENTED_ASYMMETRIC") return;
    expect(reference.publisher).toBe("DeepSeek");
    expect(reference.architecture).toEqual({ type: "asymmetric", inputActive: 8, outputActive: 16, total: 552 });
    expect(reference.limitations.join(" ")).toContain("tokens générés");
    const estimate = estimatePersonalAiFootprint({
      modelId: "deepseek/deepseek-flash",
      textUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, granularity: "PER_REQUEST" },
      requestCount: 1,
      region: "FR",
    });
    expect(estimate.scientificTrace.architecture).toMatchObject({
      activeParametersBillion: 16,
      totalParametersBillion: 552,
      evidence: "EXTERNAL_DOCUMENTED",
      confidence: "HIGH",
      reviewedOn: "2026-12-11",
      sourceUrls: expect.arrayContaining(["https://api-docs.deepseek.com/updates/", "https://api-docs.deepseek.com/quick_start/pricing/"]),
    });
  });

  it("contient un catalogue de modèles variés avec identifiants uniques", () => {
    expect(AI_MODEL_CATALOG.length).toBeGreaterThanOrEqual(15);
    expect(STANDARD_HOSTERS.OPENAI_DIRECT.id).toBe("openai");

    const ids = new Set<string>();
    for (const model of AI_MODEL_CATALOG) {
      expect(ids.has(model.id)).toBe(false);
      ids.add(model.id);

      expect(model.id).toBeTruthy();
      expect(model.name).toBeTruthy();
      expect(model.version).toBeTruthy();
      expect(model.publisher).toBeTruthy();
      expect(model.supportedModalities.length).toBeGreaterThan(0);
      expect(["open_source", "open_weights", "proprietary"]).toContain(
        model.weightsAvailability,
      );
      expect(model.license).toBeTruthy();
      expect(["dense", "moe", "unreleased_proprietary"]).toContain(
        model.architecture.type,
      );
      expect(model.possibleHosters.length).toBeGreaterThan(0);
      expect(model.verifiableSources.length).toBeGreaterThan(0);
    }
  });

  it("sépare rigoureusement l'éditeur et l'hébergeur (Invariant 1)", () => {
    const llama70b = requireAiModel("meta-llama/llama-3.1-70b-instruct");
    expect(llama70b.publisher).toBe("Meta");

    // Meta n'est PAS un hébergeur d'API directe pour ce modèle
    const hosterIds = llama70b.possibleHosters.map((h) => h.id);
    expect(hosterIds).not.toContain("meta");
    expect(hosterIds).toContain("aws_bedrock");
    expect(hosterIds).toContain("together_ai");
    expect(hosterIds).toContain("local_self_hosted");

    // Si aucun hébergeur n'est déclaré, l'opérateur effectif reste unknown_operator
    const resolvedHoster = resolveHosterForModel(llama70b, null);
    expect(resolvedHoster.id).toBe("unknown_operator");
    expect(resolvedHoster.name).toContain("non déclaré");

    // Ne déduit JAMAIS l'hébergeur de l'éditeur
    expect(resolvedHoster.id).not.toBe("meta");
  });

  it("résout les hébergeurs déclarés du modèle ou les hébergeurs standards", () => {
    const claude = requireAiModel("anthropic/claude-3-5-sonnet-20241022");
    expect(claude.publisher).toBe("Anthropic");

    const bedrockHoster = resolveHosterForModel(claude, "aws_bedrock");
    expect(bedrockHoster.id).toBe("aws_bedrock");
    expect(bedrockHoster.name).toBe("AWS Bedrock");

    const anthropicHoster = resolveHosterForModel(claude, "anthropic");
    expect(anthropicHoster.id).toBe("anthropic");

    const customHoster = resolveHosterForModel(claude, "Mon Datacenter Privé");
    expect(customHoster.id).toBe("mon datacenter privé");
  });

  it("distingue les modèles de raisonnement (reasoning models)", () => {
    const o1 = requireAiModel("openai/o1");
    expect(o1.architecture.isReasoningModel).toBe(true);

    const o3Mini = requireAiModel("openai/o3-mini");
    expect(o3Mini.architecture.isReasoningModel).toBe(true);

    const deepseekR1 = requireAiModel("deepseek-ai/deepseek-r1");
    expect(deepseekR1.architecture.isReasoningModel).toBe(true);
    expect(deepseekR1.weightsAvailability).toBe("open_weights");
    expect(deepseekR1.license).toBe("MIT");

    const gpt4o = requireAiModel("openai/gpt-4o");
    expect(gpt4o.architecture.isReasoningModel).toBe(false);
  });

  it("préserve les identités OpenAI retirées du référentiel EcoLogits et laisse le repli CMM explicite", () => {
    for (const id of ["openai/o1", "openai/o3-mini"]) {
      const historical = requireAiModel(id);
      expect(historical.id).toBe(id);
      expect(historical.architecture.isReasoningModel).toBe(true);
      expect(resolveEcologitsModelReference(historical).status).toBe("UNAVAILABLE");
    }
    for (const id of ["openai/o1-2024-12-17", "openai/o3-mini-2025-01-31"]) {
      expect(findAiModelArchitectureReference(id)?.id).toBe(id);
      expect(resolveEcologitsReferenceIdentity({ provider: "openai", name: id.split("/").at(-1)!, exactVersion: true }).status).toBe("UNAVAILABLE");
    }
  });

  it("conserve les avertissements architecturaux amont et ne les transforme pas en correspondance exacte", () => {
    const vision = resolveEcologitsReferenceIdentity({ provider: "cohere", name: "c4ai-aya-vision-32b", exactVersion: true });
    expect(vision.status).toBe("RANGE_OR_WARNING");
    if (vision.status === "RANGE_OR_WARNING") expect(vision.architecture.warningCodes).toContain("model-arch-multimodal");
  });

  it("documente l'architecture des modèles ouverts (dense et MoE)", () => {
    const mistralLarge = requireAiModel("mistralai/mistral-large-2407");
    expect(mistralLarge.architecture.type).toBe("dense");
    expect(mistralLarge.architecture.activeParametersBillion).toBe(122.61);
    expect(mistralLarge.architecture.totalParametersBillion).toBe(122.61);

    const mixtral = requireAiModel("mistralai/mixtral-8x22b-instruct");
    expect(mixtral.architecture.type).toBe("moe");
    expect(mixtral.architecture.totalParametersBillion).toBe(140.6);
    expect(mixtral.architecture.activeParametersBillion).toBe(39.1);

    const deepseekV3 = requireAiModel("deepseek-ai/deepseek-v3");
    expect(deepseekV3.architecture.type).toBe("moe");
    expect(deepseekV3.architecture.totalParametersBillion).toBe(671);
    expect(deepseekV3.architecture.activeParametersBillion).toBe(37);
  });

  it("utilise les scalaires EcoLogits exacts sans perdre les identités CMM et conserve les plages comme estimations", () => {
    const equivalents = [
      ["mistralai/mistral-large-2407", 122.61, 122.61],
      ["mistralai/mixtral-8x22b-instruct", 39.1, 140.6],
      ["meta-llama/llama-3.1-8b-instruct", 8.03, 8.03],
      ["meta-llama/llama-3.1-70b-instruct", 70.55, 70.55],
      ["meta-llama/llama-3.1-405b-instruct", 405.85, 405.85],
    ] as const;
    for (const [id, active, total] of equivalents) {
      const record = requireAiModel(id);
      const resolution = resolveEcologitsModelReference(record);
      expect(record.id).toBe(id);
      expect(resolution.status).toBe("EXACT_SCALAR");
      if (resolution.status === "EXACT_SCALAR") {
        expect(resolution.architecture.activeParametersBillion).toBe(active);
        expect(resolution.architecture.totalParametersBillion).toBe(total);
      }
    }

    const proprietary = resolveEcologitsModelReference(requireAiModel("openai/gpt-4o"));
    expect(proprietary.status).toBe("RANGE_OR_WARNING");
    if (proprietary.status === "RANGE_OR_WARNING") {
      expect(proprietary.details.join(" ")).toContain("intervalle EcoLogits");
      expect(proprietary.details.join(" ")).toContain("model-arch-not-released");
      expect(proprietary.details.join(" ")).toContain("Correspondance de famille seulement");
    }

    expect(resolveEcologitsModelReference(requireAiModel("google/gemini-1.5-pro")).status).toBe("UNAVAILABLE");
  });

  it("préserve les intervalles et avertissements EcoLogits sans les convertir en architecture scalaire", () => {
    const template = requireAiModel("openai/gpt-4o");
    const candidate: AiModelRecord = {
      ...template,
      id: "openai/gpt-6-luna-reference-test",
      name: "GPT-6 Luna (référence candidate)",
      version: "candidate",
      ecologitsReference: { provider: "openai", name: "gpt-6-luna", exactVersion: true },
    };

    const resolution = resolveEcologitsModelReference(candidate);
    expect(resolution.status).toBe("RANGE_OR_WARNING");
    if (resolution.status !== "RANGE_OR_WARNING") return;

    expect(resolution.source).toContain("EcoLogits 0.12.0 via @ecologits/ecologits.js");
    expect(resolution.architecture).toMatchObject({
      type: "moe",
      activeParametersBillion: { min: 3.8, max: 11 },
      totalParametersBillion: 38,
      qualification: "UPSTREAM_ESTIMATE",
      confidence: "LOW",
      warningCodes: ["model-arch-not-released", "model-arch-multimodal"],
      unit: "billion_parameters",
      domain: "upstream_architectural_estimate_not_vendor_disclosure",
      reviewedOn: "2026-12-07",
      referenceVersion: "0.12.0",
    });
    expect(resolution.provenance).toMatchObject({ packageVersion: "3.1.0", referenceVersion: "0.12.0", releasedOn: "2026-12-07", confidence: "LOW" });
    expect(resolution.details.join(" ")).toContain("intervalle EcoLogits");
  });

  it("gère les recherches flexibles via findAiModel et les erreurs via requireAiModel", () => {
    expect(findAiModel("gpt-4o")?.id).toBe("openai/gpt-4o");
    expect(findAiModel("GPT-4o")?.id).toBe("openai/gpt-4o");
    expect(findAiModel("deepseek-r1")?.id).toBe("deepseek-ai/deepseek-r1");
    expect(findAiModel("modele-imaginaire")).toBeUndefined();
    expect(findAiModel(null)).toBeUndefined();

    expect(() => requireAiModel("modele-inconnu")).toThrow(
      /Modèle d'IA introuvable dans le catalogue canonique/,
    );
  });

  it("filtre les modèles selon des critères précis via listAiModels", () => {
    const mistralModels = listAiModels({ publisher: "Mistral AI" });
    expect(mistralModels.length).toBeGreaterThanOrEqual(3);
    expect(mistralModels.every((m: AiModelRecord) => m.publisher === "Mistral AI")).toBe(true);

    const openModels = listAiModels({ weightsAvailability: "open_weights" });
    expect(openModels.length).toBeGreaterThanOrEqual(8);
    expect(openModels.every((m: AiModelRecord) => m.weightsAvailability === "open_weights")).toBe(
      true,
    );

    const reasoningModels = listAiModels({ isReasoningModel: true });
    expect(reasoningModels.length).toBeGreaterThanOrEqual(3);
    expect(reasoningModels.every((m: AiModelRecord) => m.architecture.isReasoningModel)).toBe(
      true,
    );
  });
});
