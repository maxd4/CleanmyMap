import { z } from "zod";
import { estimatePersonalAiFootprint, type PersonalAiFootprintEstimate } from "./personal-ai-estimator";
import { estimatePersonalAiScenarioMatrix, type PersonalAiScenarioMatrix } from "./personal-ai-scenario-estimator";
import { AI_MODEL_REASONING_CONTROLS, findAiModelSelection } from "./model-catalog";
import {
  PERSONAL_AI_DECLARATION_VERSION,
  normalizePersonalAiDeclaration,
  toPersonalAiEstimatorInput,
  type PersonalAiDeclarationDraft,
} from "./personal-ai-usage-normalization";
import { getScientificFactor, resolveElectricityFactorForRegion, resolveIndirectWaterFactorForRegion } from "./scientific-registry";
import { apiPricingSchema } from "./ai-api-pricing-schema";
import { calculateApiEquivalent, calculateApiEquivalentForProfile } from "./ai-api-equivalent";
import { applyPersonalAiPhysicalRefinement } from "./personal-ai-method-convergence";
import { selectPersonalAiReferenceEstimate } from "./personal-ai-reference-selection";

const nullableCount = z.number().int().safe().nonnegative().nullable();
const nullableMeasure = z.number().finite().nonnegative().nullable();
const nullableLabel = (max: number) => z.string().max(max).nullable();

export const personalAiDeclarationSchema = z.object({
  physicalRefinement: z.object({ version: z.literal("cache-aware-v1"), batchSize: z.number().int().min(1).max(1024),
    kvPrecisionBits: z.union([z.literal(4), z.literal(8), z.literal(16), z.literal(32)]),
    allowReferenceShape: z.boolean(), allowUniformContext: z.boolean(), assumedContextTokens: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    contextDistribution: z.array(z.object({ inputTokens: z.number().int().safe().nonnegative(),
      outputTokens: nullableCount, requests: z.number().int().safe().positive() }).strict()).min(1).max(200).optional() }).strict().optional(),
  apiPricing: apiPricingSchema.optional(),
  provider: z.enum(["MANUAL", "OPENAI", "ANTHROPIC", "GOOGLE", "MISTRAL", "OTHER"]),
  source: z.enum(["MANUAL", "PROVIDER_EXPORT", "PROVIDER_DASHBOARD", "LOCAL_LOG"]),
  sourceVersion: nullableLabel(80),
  provenance: z.enum(["USER_DECLARED", "PROVIDER_REPORTED", "DEVICE_MEASURED"]),
  granularity: z.enum(["PER_REQUEST", "AGGREGATE", "UNKNOWN"]),
  periodStartUtc: z.string().max(30).nullable(),
  periodEndUtc: z.string().max(30).nullable(),
  modelRaw: nullableLabel(120),
  modelCanonical: nullableLabel(80),
  applicationName: nullableLabel(80).optional(),
  professionalProfile: z.enum(["CODE", "ECONOMY", "ART", "BIBLIOGRAPHY"]).nullable().optional(),
  modelReasoningLevel: nullableLabel(40).optional(),
  operator: nullableLabel(120),
  execution: z.enum(["CLOUD", "LOCAL"]),
  inferenceRegion: nullableLabel(7),
  access: z.enum(["API", "SUBSCRIPTION", "LOCAL_OWNED", "UNKNOWN"]),
  requestCount: nullableCount,
  tokenAllocation: z.object({ version: z.literal("exclusive-v1"), mode: z.enum(["PERCENT", "TOKENS"]),
    qualification: z.enum(["DECLARED", "ASSUMPTION"]),
    total: nullableCount, processed: nullableMeasure, read: nullableMeasure, output: nullableMeasure }).strict().optional(),
  tokens: z.object({
    aggregateTotal: nullableCount.optional(),
    inputTotal: nullableCount,
    inputUncached: nullableCount,
    cacheRead: nullableCount,
    cacheWrite: nullableCount,
    outputVisible: nullableCount,
    outputReasoning: nullableCount,
    outputTotal: nullableCount,
    reasoningRelation: z.enum(["INCLUDED", "ADDITIONAL", "UNKNOWN"]),
  }).strict(),
  tokenPercentages: z.object({
    inputUncached: z.number().finite().min(0).max(100).nullable().optional(),
    cacheRead: z.number().finite().min(0).max(100).nullable().optional(),
    cacheWrite: z.number().finite().min(0).max(100).nullable().optional(),
    outputVisible: z.number().finite().min(0).max(100).nullable().optional(),
    outputReasoning: z.number().finite().min(0).max(100).nullable().optional(),
  }).strict().optional(),
  hypotheticalTokenFields: z.array(z.enum(["inputUncached", "cacheRead", "cacheWrite", "outputVisible", "outputReasoning"])).max(5).optional(),
  derivedTokenFields: z.array(z.enum(["inputUncached", "cacheRead", "cacheWrite"])).max(3).optional(),
  modality: z.object({
    images: nullableCount,
    audioMinutes: nullableMeasure,
    videoSeconds: nullableMeasure,
  }).strict(),
  energy: z.object({
    kwh: nullableMeasure,
    boundary: z.enum(["IT_FULL", "FACILITY", "LOCAL_WALL"]).nullable(),
    evidence: z.enum(["MEASURED", "DECLARED", "ASSUMPTION"]).nullable(),
    averageWatts: nullableMeasure,
    durationSeconds: nullableMeasure,
    idleWatts: nullableMeasure,
  }).strict(),
  quickScenario: z.object({
    version: z.literal("personal-ai-chat-usage-v1"),
    sourceKind: z.literal("SELF_REPORTED_CHAT_USAGE"),
    chatbot: z.enum(["CHATGPT", "CLAUDE", "GEMINI", "COPILOT", "MISTRAL", "PERPLEXITY", "OTHER", "UNKNOWN"]),
    chatbotLabel: nullableLabel(80),
    accessMode: z.enum(["FREE", "SUBSCRIPTION", "UNKNOWN"]),
    frequency: z.enum(["OCCASIONAL", "WEEKLY", "SEVERAL_WEEKLY", "DAILY", "MULTIPLE_DAILY", "UNKNOWN"]),
    exchanges: nullableCount,
    questionCharacters: nullableCount,
    answerCharacters: nullableCount,
    imageUse: z.boolean().nullable(),
    audioUse: z.boolean().nullable(),
  }).strict().optional(),
  scenarioSelection: z.object({
    version: z.literal("personal-ai-scenario-selection-v1"),
    usageProfileId: z.enum(["OBSERVED_RECONSTRUCTION", "U1", "U2", "U3"]),
    usageProfileQualification: z.enum(["OBSERVED", "ASSUMPTION"]),
    pue: z.number().finite().min(1).max(5),
    pueQualification: z.enum(["DECLARED", "ASSUMPTION"]),
    nativeReasoningLevel: z.string().max(40).nullable(),
    nativeReasoningQualification: z.enum(["DOCUMENTED", "OBSERVED_NEEDS_API_CHECK", "UNVERIFIED"]).nullable(),
  }).strict().optional(),
}).strict();

export type StoredPersonalAiDeclaration = ReturnType<typeof normalizePersonalAiDeclaration>;

export class PersonalAiDeclarationInputError extends Error {
  constructor() {
    super("Déclaration invalide");
    this.name = "PersonalAiDeclarationInputError";
  }
}

export function parsePersonalAiDeclaration(payload: unknown): StoredPersonalAiDeclaration {
  try {
    return normalizePersonalAiDeclaration(personalAiDeclarationSchema.parse(payload) as PersonalAiDeclarationDraft);
  } catch {
    throw new PersonalAiDeclarationInputError();
  }
}

export function parsePersonalAiNormalizedDeclaration(payload: unknown): StoredPersonalAiDeclaration {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new PersonalAiDeclarationInputError();
  const normalized = payload as Record<string, unknown>;
  if (normalized.normalizationVersion !== PERSONAL_AI_DECLARATION_VERSION
    || !normalized.tokens || typeof normalized.tokens !== "object" || Array.isArray(normalized.tokens)
    || !("logicalTotal" in normalized.tokens)) throw new PersonalAiDeclarationInputError();
  const declaration = { ...normalized };
  delete declaration.normalizationVersion;
  const tokens = { ...(normalized.tokens as Record<string, unknown>) };
  if (tokens.inputTotal === null && tokens.outputTotal === null && typeof tokens.logicalTotal === "number") {
    tokens.aggregateTotal = tokens.logicalTotal;
  }
  delete tokens.logicalTotal;
  declaration.tokens = tokens;
  return parsePersonalAiDeclaration(declaration);
}

function attachTokenAllocation(estimate: PersonalAiFootprintEstimate, payload: StoredPersonalAiDeclaration): PersonalAiFootprintEstimate {
  const input = payload.tokenAllocation;
  if (!input) return estimate;
  const derived = (["total", "processed", "read", "output"] as const).filter(key => input[key] === null);
  return { ...estimate, scientificTrace: { ...estimate.scientificTrace, tokenAllocation: { input, derived } } };
}

export function calculatePersonalAiDeclaration(payload: StoredPersonalAiDeclaration) {
  const input = toPersonalAiEstimatorInput(payload);
  const selection = payload.scenarioSelection;
  let estimate: ReturnType<typeof estimatePersonalAiFootprint>;
  if (selection) {
    const model = findAiModelSelection(payload.modelCanonical);
    const control = model && selection.nativeReasoningLevel
      ? AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === model.id && item.levels.includes(selection.nativeReasoningLevel as never))
      : undefined;
    if (selection.nativeReasoningLevel && (!model || !control)) throw new PersonalAiDeclarationInputError();
    const matrix = estimatePersonalAiScenarioMatrix({
      input: { ...input, pue: selection.pue },
      hostingScenarios: [{
        id: "DECLARATION_SELECTED_HOSTING", region: input.region, pue: selection.pue,
        qualification: selection.pueQualification,
        source: selection.pueQualification === "DECLARED" ? "PUE déclaré par l'utilisateur" : "PUE hypothétique par défaut",
      }],
      ...(control && model && selection.nativeReasoningLevel ? { nativeReasoningSetting: {
        value: selection.nativeReasoningLevel, provider: model.publisher, modelId: model.id,
        source: control.source, qualification: "DOCUMENTED" as const,
      } } : {}),
    });
    return calculatePersonalAiDeclarationFromMatrix(payload, matrix);
  } else {
    estimate = estimatePersonalAiFootprint(input);
  }
  estimate = attachTokenAllocation(applyPersonalAiPhysicalRefinement(estimate, payload), payload);
  const factorVersion = getAppliedFactorVersion(estimate, payload.inferenceRegion);
  return {
    methodologyVersion: estimate.version,
    factorVersion,
    snapshot: payload.apiPricing ? { ...estimate, apiEquivalent: calculateApiEquivalent(payload) } : estimate,
  };
}

/** Assemble a local preview from its already calculated matrix. Server callers must
 * use calculatePersonalAiDeclaration, which independently computes the matrix. */
export function calculatePersonalAiDeclarationFromMatrix(payload: StoredPersonalAiDeclaration, matrix: PersonalAiScenarioMatrix) {
  const selection = payload.scenarioSelection;
  const selected = matrix.cases.find(item => item.usageProfile.id === selection?.usageProfileId);
  if (!selection || !selected || selection.usageProfileQualification !== selected.usageProfile.qualification
    || selection.nativeReasoningLevel !== (matrix.nativeReasoningSetting?.value ?? null)
    || selection.nativeReasoningQualification !== (matrix.nativeReasoningSetting?.qualification ?? null)) {
    throw new PersonalAiDeclarationInputError();
  }
  const estimate = attachTokenAllocation(applyPersonalAiPhysicalRefinement(selectPersonalAiReferenceEstimate(selected.results), payload), payload);
  return {
    methodologyVersion: estimate.version,
    factorVersion: getAppliedFactorVersion(estimate, payload.inferenceRegion),
    snapshot: payload.apiPricing ? { ...estimate, apiEquivalent: calculateApiEquivalentForProfile(payload, selected.usageProfile.profiles) } : estimate,
  };
}

function getAppliedFactorVersion(
  estimate: ReturnType<typeof estimatePersonalAiFootprint>,
  declaredRegion: string | null,
): string {
  const applied = new Set<string>();
  const unavailable: string[] = [];
  const addFactor = (id: string) => {
    const factor = getScientificFactor(id);
    applied.add(`${factor.id}@${factor.version}`);
  };
  const totals = estimate.physicalTotals;
  const hasEnergy = totals.itEnergyKwh !== null || totals.facilityEnergyKwh !== null || totals.localWallEnergyKwh != null;
  const hasTextActivity = (estimate.modalities.text.activityCount ?? 0) > 0;
  const formula = estimate.methodologyTrace.formula;
  const usesEcologits = formula.includes("E_GPU") || estimate.scientificTrace.method.startsWith("ECOLOGITS");
  if (estimate.scientificTrace.sensitivityEndpoints) {
    for (const endpoint of Object.values(estimate.scientificTrace.sensitivityEndpoints)) {
      for (const factor of endpoint.factors) applied.add(`${factor.id}@${factor.version}`);
    }
  }
  if (estimate.scientificTrace.physicalEngine.id === "cleanmymap-cache-hybrid") {
    for (const factor of estimate.scientificTrace.factors) applied.add(`${factor.id}@${factor.version}`);
  }
  for (const factor of estimate.scientificTrace.factors) {
    if (factor.role === "deployment_latency_assumption") applied.add(`${factor.id}@${factor.version}`);
  }

  if (hasTextActivity && formula.includes("Tokens / 1M")) {
    const scenarioFactorId = estimate.scenario === "low"
      ? "ai-inference-energy-scenario-low-v1"
      : estimate.scenario === "high"
        ? "ai-inference-energy-scenario-high-v1"
        : "ai-inference-energy-scenario-central-v1";
    addFactor(scenarioFactorId);
  }

  if (totals.operationalKgCo2e !== null) {
    const electricityFactor = estimate.scientificTrace.factors.find(factor => factor.role === "operational_grid_gwp" || factor.role === "operational_grid_gwp_kgco2e_per_kwh")
      ?? resolveElectricityFactorForRegion(estimate.region);
    if (electricityFactor && typeof electricityFactor.value === "number") {
      applied.add(`${electricityFactor.id}@${electricityFactor.version}`);
    } else {
      unavailable.push(`location-based electricity: no numeric registry factor for ${declaredRegion ?? "UNKNOWN"}`);
    }
  } else if (hasEnergy || hasTextActivity) {
    unavailable.push(`location-based electricity: no compatible regional factor for ${declaredRegion ?? "UNKNOWN"}`);
  }

  const waterFactor = estimate.scientificTrace.factors.find(factor => factor.role === "indirect_grid_water" || factor.role === "indirect_grid_water_l_per_kwh")
    ?? resolveIndirectWaterFactorForRegion(estimate.region);
  if (totals.indirectWaterLiters !== null && waterFactor?.value != null) {
    applied.add(`${waterFactor.id}@${waterFactor.version}`);
  } else if (hasEnergy && totals.indirectWaterLiters === null) {
    unavailable.push(`indirect water: no registered factor for ${declaredRegion ?? "UNKNOWN"}`);
  }

  if (totals.partialLcaKgCo2e !== null) {
    if (usesEcologits) {
      unavailable.push("EcoLogits embodied factors are bundled with the method and have no separate scientific-registry factor ID");
    } else {
      addFactor("ai-partial-lca-overhead-v1");
    }
  }

  if (applied.size === 0 && unavailable.length === 0) {
    unavailable.push("no scientific-registry factor applied by the selected calculation branch");
  }

  return JSON.stringify({ applied: [...applied].sort(), unavailable });
}

export function isPersonalAiId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
