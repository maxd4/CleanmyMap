import { AI_MODEL_REASONING_CONTROLS, findAiModel, findAiModelArchitectureReference, findAiModelSelection } from "./model-catalog";
import type { PersonalAiFootprintInput } from "./personal-ai-estimator";
import { isCountryCode } from "../user-location-preference";
import { resolvePersonalAiTokenAllocation, resolvePersonalAiTokenPercentages, TOKEN_PERCENTAGE_FIELDS, type PersonalAiTokenAllocation, type TokenPercentageField, type TokenPercentages } from "./personal-ai-token-percentages";
import type { ApiPricingInput } from "./ai-api-equivalent";
import { apiPricingSchema } from "./ai-api-pricing-schema";

export const PERSONAL_AI_DECLARATION_VERSION = "personal-ai-declaration-v1";

export type PersonalAiQuickScenario = {
  version: "personal-ai-chat-usage-v1";
  sourceKind: "SELF_REPORTED_CHAT_USAGE";
  chatbot: "CHATGPT" | "CLAUDE" | "GEMINI" | "COPILOT" | "MISTRAL" | "PERPLEXITY" | "OTHER" | "UNKNOWN";
  chatbotLabel: string | null;
  accessMode: "FREE" | "SUBSCRIPTION" | "UNKNOWN";
  frequency: "OCCASIONAL" | "WEEKLY" | "SEVERAL_WEEKLY" | "DAILY" | "MULTIPLE_DAILY" | "UNKNOWN";
  exchanges: number | null;
  questionCharacters: number | null;
  answerCharacters: number | null;
  imageUse: boolean | null;
  audioUse: boolean | null;
};

type PersonalAiScenarioSelection = {
  version: "personal-ai-scenario-selection-v1";
  usageProfileId: "OBSERVED_RECONSTRUCTION" | "U1" | "U2" | "U3";
  usageProfileQualification: "OBSERVED" | "ASSUMPTION";
  pue: number;
  pueQualification: "DECLARED" | "ASSUMPTION";
  nativeReasoningLevel: string | null;
  nativeReasoningQualification: "DOCUMENTED" | "OBSERVED_NEEDS_API_CHECK" | "UNVERIFIED" | null;
};

export type PersonalAiDeclarationDraft = {
  /** Original exclusive input, retained with its declared or hypothetical units. */
  tokenAllocation?: PersonalAiTokenAllocation;
  physicalRefinement?: { version: "cache-aware-v1"; batchSize: number; kvPrecisionBits: 4 | 8 | 16 | 32;
    allowReferenceShape: boolean; allowUniformContext: boolean; assumedContextTokens: number;
    contextDistribution?: readonly { inputTokens: number; outputTokens: number | null; requests: number }[] };
  /** Optional, versioned financial comparison. Historical declarations may omit it. */
  apiPricing?: ApiPricingInput;
  provider: "MANUAL" | "OPENAI" | "ANTHROPIC" | "GOOGLE" | "MISTRAL" | "OTHER";
  source: "MANUAL" | "PROVIDER_EXPORT" | "PROVIDER_DASHBOARD" | "LOCAL_LOG";
  sourceVersion: string | null;
  provenance: "USER_DECLARED" | "PROVIDER_REPORTED" | "DEVICE_MEASURED";
  granularity: "PER_REQUEST" | "AGGREGATE" | "UNKNOWN";
  periodStartUtc: string | null;
  periodEndUtc: string | null;
  modelRaw: string | null;
  modelCanonical: string | null;
  /** Optional user context; omitted by historical declarations. */
  applicationName?: string | null;
  professionalProfile?: "CODE" | "ECONOMY" | "ART" | "BIBLIOGRAPHY" | null;
  /** Documented model metadata only; never an energy multiplier. */
  modelReasoningLevel?: string | null;
  operator: string | null;
  execution: "CLOUD" | "LOCAL";
  inferenceRegion: string | null;
  access: "API" | "SUBSCRIPTION" | "LOCAL_OWNED" | "UNKNOWN";
  requestCount: number | null;
  tokens: {
    /** Total de tokens connu sans ventilation entrée/sortie. */
    aggregateTotal?: number | null;
    inputTotal: number | null;
    inputUncached: number | null;
    cacheRead: number | null;
    cacheWrite: number | null;
    outputVisible: number | null;
    outputReasoning: number | null;
    outputTotal: number | null;
    reasoningRelation: "INCLUDED" | "ADDITIONAL" | "UNKNOWN";
  };
  /** User-entered percentages describe hypothetical token allocations. */
  tokenPercentages?: TokenPercentages;
  /** Absolute values converted from a hypothetical allocation retain this qualification. */
  hypotheticalTokenFields?: TokenPercentageField[];
  /** Counters reconstructed as the remainder of an input total. */
  derivedTokenFields?: TokenPercentageField[];
  modality: {
    images: number | null;
    audioMinutes: number | null;
    videoSeconds: number | null;
  };
  energy: {
    kwh: number | null;
    boundary: "IT_FULL" | "FACILITY" | "LOCAL_WALL" | null;
    evidence: "MEASURED" | "DECLARED" | "ASSUMPTION" | null;
    averageWatts: number | null;
    durationSeconds: number | null;
    idleWatts: number | null;
  };
  quickScenario?: PersonalAiQuickScenario;
  scenarioSelection?: PersonalAiScenarioSelection;
};

export type PersonalAiNormalizedDeclaration = PersonalAiDeclarationDraft & {
  normalizationVersion: typeof PERSONAL_AI_DECLARATION_VERSION;
  tokens: PersonalAiDeclarationDraft["tokens"] & { inputTotal: number | null; outputTotal: number | null; logicalTotal: number | null };
};

const SAFE_MAX = Number.MAX_SAFE_INTEGER;
const ID_PATTERN = /^(?!.*\/\/)[a-z0-9][a-z0-9._\/-]{0,79}$/i;

function assertCount(value: number | null, field: string): void {
  if (value !== null && (!Number.isSafeInteger(value) || value < 0 || value > SAFE_MAX)) {
    throw new Error(`${field}: entier sûr non négatif requis`);
  }
}

function assertMeasure(value: number | null, field: string): void {
  if (value !== null && (!Number.isFinite(value) || value < 0)) throw new Error(`${field}: nombre fini non négatif requis`);
}

function assertText(value: string | null, field: string, max = 160): void {
  if (value !== null && (value.trim() !== value || value.length > max || /[\u0000-\u001f\u007f]/.test(value))) {
    throw new Error(`${field}: texte invalide`);
  }
}

function assertShortLabel(value: string | null, field: string): void {
  const labelPattern = /^[A-Za-z0-9][A-Za-z0-9._+/-]*(?: [A-Za-z0-9][A-Za-z0-9._+/-]*){0,4}$/;
  const accountLike = /^(?:sk|key|acct|account|org|proj)[-_]?[a-z0-9_-]{8,}$/i.test(value ?? "")
    || /^\d{8,}$/.test(value ?? "")
    || /^[a-f0-9]{8}-[a-f0-9-]{27,}$/i.test(value ?? "");
  if (value !== null && (value.length > 80 || !labelPattern.test(value) || accountLike)) {
    throw new Error(`${field}: libellé court requis, sans URL ni identifiant de compte`);
  }
}

function validateQuickScenario(draft: PersonalAiDeclarationDraft): void {
  const quick = draft.quickScenario;
  if (!quick) return;
  const onlyUnknownMeasurements = Object.entries(draft.tokens).every(([key, value]) => key === "reasoningRelation" || value === null)
    && draft.requestCount === null
    && draft.modality.images === null && draft.modality.audioMinutes === null && draft.modality.videoSeconds === null
    && draft.energy.kwh === null && draft.energy.averageWatts === null && draft.energy.durationSeconds === null && draft.energy.idleWatts === null;
  const validType = quick.version === "personal-ai-chat-usage-v1" && quick.sourceKind === "SELF_REPORTED_CHAT_USAGE"
    && ["CHATGPT", "CLAUDE", "GEMINI", "COPILOT", "MISTRAL", "PERPLEXITY", "OTHER", "UNKNOWN"].includes(quick.chatbot)
    && ["FREE", "SUBSCRIPTION", "UNKNOWN"].includes(quick.accessMode)
    && ["OCCASIONAL", "WEEKLY", "SEVERAL_WEEKLY", "DAILY", "MULTIPLE_DAILY", "UNKNOWN"].includes(quick.frequency);
  if (!validType) throw new Error("Type de scénario de chatbot invalide");
  assertShortLabel(quick.chatbotLabel, "quickScenario.chatbotLabel");
  if ((quick.chatbot === "OTHER") !== (quick.chatbotLabel !== null)) throw new Error("Le nom du chatbot est requis uniquement pour Autre");
  assertCount(quick.exchanges, "quickScenario.exchanges");
  assertCount(quick.questionCharacters, "quickScenario.questionCharacters");
  assertCount(quick.answerCharacters, "quickScenario.answerCharacters");
  if ([quick.questionCharacters, quick.answerCharacters].some((value) => value !== null && value > 1_000_000)) {
    throw new Error("La longueur déclarée dépasse la limite autorisée");
  }
  if (![true, false, null].includes(quick.imageUse) || ![true, false, null].includes(quick.audioUse)) {
    throw new Error("Les usages image et audio doivent être oui, non ou inconnus");
  }
  const selectedModel = draft.modelCanonical ? findAiModelSelection(draft.modelCanonical) : null;
  const expectedSelectedProvider = selectedModel?.publisher === "OpenAI" ? "OPENAI"
    : selectedModel?.publisher === "Anthropic" ? "ANTHROPIC" : selectedModel?.publisher === "Google" ? "GOOGLE"
      : selectedModel?.publisher === "Mistral AI" ? "MISTRAL" : "OTHER";
  const safeDeclaration = (!selectedModel || draft.provider === expectedSelectedProvider) && draft.source === "MANUAL" && draft.provenance === "USER_DECLARED"
    && draft.granularity === "UNKNOWN" && draft.inferenceRegion === null && draft.modelRaw === null && draft.operator === null
    && (draft.execution !== "LOCAL" || draft.access === "LOCAL_OWNED" || draft.access === "UNKNOWN")
    && (draft.execution !== "CLOUD" || draft.access !== "LOCAL_OWNED")
    && (!draft.modelCanonical || Boolean(selectedModel));
  if (!safeDeclaration || !onlyUnknownMeasurements) {
    throw new Error("Un scénario rapide ne peut pas contenir une mesure, de tokens ou de modèle non vérifiés");
  }
}

function assertInferenceRegion(value: string | null): void {
  if (value === null || value === "UNKNOWN" || isCountryCode(value)) return;
  throw new Error("inferenceRegion doit être null, UNKNOWN ou un code ISO 3166-1 alpha-2 valide");
}

function parseUtc(value: string, field: string): number {
  if (value.length > 30 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) throw new Error(`${field}: date UTC ISO requise`);
  const time = Date.parse(value);
  const canonical = new Date(time).toISOString().replace(/(\.\d*?)0+Z$/, "$1Z").replace(/\.Z$/, "Z");
  const normalized = value.replace(/(\.\d*?)0+Z$/, "$1Z").replace(/\.Z$/, "Z");
  if (!Number.isFinite(time) || canonical !== normalized) {
    throw new Error(`${field}: date UTC invalide`);
  }
  return time;
}

function sumIfComplete(values: Array<number | null>): number | null {
  if (values.some((value) => value === null)) return null;
  const result = (values as number[]).reduce((total, value) => total + value, 0);
  if (!Number.isSafeInteger(result)) throw new Error("Total de tokens supérieur à la précision sûre");
  return result;
}

function normalizeTokenCounters(draft: PersonalAiDeclarationDraft): PersonalAiNormalizedDeclaration["tokens"] {
  for (const [field, value] of Object.entries(draft.tokens)) {
    if (field !== "reasoningRelation") assertCount(value as number | null, `tokens.${field}`);
  }
  assertCount(draft.requestCount, "requestCount");
  const aggregateTotal = draft.tokens.aggregateTotal ?? null;
  if (aggregateTotal !== null && [draft.tokens.inputTotal, draft.tokens.outputTotal, draft.tokens.inputUncached, draft.tokens.cacheRead, draft.tokens.cacheWrite, draft.tokens.outputVisible, draft.tokens.outputReasoning].some((value) => value !== null)) {
    throw new Error("Un total agrégé non ventilé ne peut pas être combiné avec des compteurs directionnels");
  }
  const cacheParts = sumIfComplete([draft.tokens.inputUncached, draft.tokens.cacheRead, draft.tokens.cacheWrite]);
  let inputTotal = draft.tokens.inputTotal;
  if (cacheParts !== null) {
    if (inputTotal !== null && inputTotal !== cacheParts) throw new Error("La ventilation entrée ne correspond pas au total déclaré");
    inputTotal ??= cacheParts;
  }
  if (inputTotal !== null && [draft.tokens.inputUncached, draft.tokens.cacheRead, draft.tokens.cacheWrite].some((value) => value !== null && value > inputTotal!)) {
    throw new Error("Une catégorie d'entrée dépasse inputTotal");
  }
  const cacheTotal = sumIfComplete([draft.tokens.cacheRead, draft.tokens.cacheWrite]);
  if (cacheTotal !== null && inputTotal !== null && cacheTotal > inputTotal) throw new Error("Les caches dépassent inputTotal");

  let outputTotal = draft.tokens.outputTotal;
  if (draft.tokens.reasoningRelation === "ADDITIONAL") {
    const reconstructed = sumIfComplete([draft.tokens.outputVisible, draft.tokens.outputReasoning]);
    if (reconstructed !== null && outputTotal !== null && reconstructed !== outputTotal) throw new Error("La ventilation de sortie ne correspond pas à outputTotal");
    outputTotal ??= reconstructed;
  } else if (draft.tokens.reasoningRelation === "INCLUDED") {
    if (outputTotal !== null && [draft.tokens.outputVisible, draft.tokens.outputReasoning].some((value) => value !== null && value > outputTotal!)) {
      throw new Error("Une catégorie incluse dépasse outputTotal");
    }
  }

  const declaredActivity = [
    aggregateTotal, inputTotal, outputTotal, draft.tokens.inputUncached, draft.tokens.cacheRead, draft.tokens.cacheWrite,
    draft.tokens.outputVisible, draft.tokens.outputReasoning, draft.modality.images,
    draft.modality.audioMinutes, draft.modality.videoSeconds, draft.energy.kwh,
    draft.energy.averageWatts, draft.energy.durationSeconds,
  ];
  if (draft.requestCount === 0 && declaredActivity.some((value) => value !== null && value > 0)) {
    throw new Error("Une activité positive ne peut pas avoir zéro requête");
  }

  const logicalTotal = sumIfComplete([inputTotal, outputTotal]) ?? aggregateTotal;
  const tokens: PersonalAiDeclarationDraft["tokens"] & { inputTotal: number | null; outputTotal: number | null; logicalTotal: number | null } = {
    ...draft.tokens, inputTotal, outputTotal, logicalTotal,
  };
  delete tokens.aggregateTotal;
  return tokens;
}

function validateTokenAllocationMetadata(draft: PersonalAiDeclarationDraft): void {
  if (draft.hypotheticalTokenFields && (draft.source !== "MANUAL" || draft.provenance !== "USER_DECLARED"
    || new Set(draft.hypotheticalTokenFields).size !== draft.hypotheticalTokenFields.length
    || draft.hypotheticalTokenFields.some(field => !TOKEN_PERCENTAGE_FIELDS.includes(field) || draft.tokens[field] === null))) {
    throw new Error("Qualification de ventilation hypothétique invalide");
  }
  if (draft.derivedTokenFields && (draft.source !== "MANUAL" || new Set(draft.derivedTokenFields).size !== draft.derivedTokenFields.length
    || draft.derivedTokenFields.some(field => !["inputUncached", "cacheRead", "cacheWrite"].includes(field) || draft.tokens[field] === null))) {
    throw new Error("Qualification de compteur dérivé invalide");
  }
  if (draft.derivedTokenFields?.length) {
    const original = { ...draft.tokens };
    for (const field of draft.derivedTokenFields) original[field] = null;
    const resolved = resolvePersonalAiTokenPercentages(original, draft.tokenPercentages ?? {});
    if (draft.derivedTokenFields.some(field => resolved[field] !== draft.tokens[field])) throw new Error("Compteur dérivé incohérent");
  }
  if (draft.tokenPercentages) {
    if (draft.provenance !== "USER_DECLARED" || draft.source !== "MANUAL") throw new Error("Une ventilation hypothétique exige une déclaration manuelle");
    const resolved = resolvePersonalAiTokenPercentages(draft.tokens, draft.tokenPercentages);
    for (const field of TOKEN_PERCENTAGE_FIELDS) {
      if (resolved[field] !== draft.tokens[field]) throw new Error("Ventilation hypothétique incohérente avec les compteurs");
    }
  }
}

function applyTokenAllocation(draft: PersonalAiDeclarationDraft): PersonalAiDeclarationDraft {
  if (!draft.tokenAllocation) return draft;
  if (draft.tokenAllocation.mode === "PERCENT" && draft.tokenAllocation.qualification !== "ASSUMPTION") throw new Error("Une ventilation en pourcentage est une hypothèse.");
  if (draft.tokenPercentages || draft.derivedTokenFields || draft.hypotheticalTokenFields) throw new Error("Ventilations de tokens concurrentes");
  const { total, split } = resolvePersonalAiTokenAllocation(draft.tokenAllocation);
  if (!split) throw new Error("Renseignez le total et deux catégories, ou les trois volumes absolus.");
  const inputTotal = split.processed + split.read;
  const tokens = draft.tokens;
  const matches = (value: number | null | undefined, expected: number | null) => value == null || value === expected;
  if (!matches(tokens.aggregateTotal, total) || !matches(tokens.inputTotal, inputTotal) || !matches(tokens.cacheRead, split.read)
    || !matches(tokens.outputTotal, split.output) || (tokens.cacheWrite !== null && tokens.cacheWrite > split.processed)
    || (tokens.inputUncached !== null && tokens.inputUncached > split.processed)
    || (tokens.inputUncached !== null && tokens.cacheWrite !== null && tokens.inputUncached + tokens.cacheWrite !== split.processed)
    || (tokens.outputVisible !== null && tokens.outputReasoning !== null && tokens.outputVisible + tokens.outputReasoning !== split.output)) {
    throw new Error("Les compteurs détaillés contredisent la ventilation principale.");
  }
  const resolved = { ...tokens, inputTotal, cacheRead: split.read, outputTotal: split.output,
    reasoningRelation: tokens.reasoningRelation === "UNKNOWN" ? "INCLUDED" as const : tokens.reasoningRelation };
  delete resolved.aggregateTotal;
  return { ...draft, tokens: resolved };
}

export function normalizePersonalAiDeclaration(draft: PersonalAiDeclarationDraft): PersonalAiNormalizedDeclaration {
  draft = applyTokenAllocation(draft);
  if (draft.apiPricing !== undefined) apiPricingSchema.parse(draft.apiPricing);
  const hasStart = draft.periodStartUtc !== null;
  const hasEnd = draft.periodEndUtc !== null;
  if (hasStart !== hasEnd) throw new Error("Les bornes de période doivent être présentes ensemble");
  if (hasStart && hasEnd) {
    const start = parseUtc(draft.periodStartUtc!, "periodStartUtc");
    const end = parseUtc(draft.periodEndUtc!, "periodEndUtc");
    if (start >= end) throw new Error("La période UTC doit respecter [début, fin[");
  }

  assertText(draft.sourceVersion, "sourceVersion", 80);
  assertShortLabel(draft.modelRaw, "modelRaw");
  assertShortLabel(draft.operator, "operator");
  assertShortLabel(draft.applicationName ?? null, "applicationName");
  assertInferenceRegion(draft.inferenceRegion);
  const canonicalModel = draft.modelCanonical === null ? null : findAiModelSelection(draft.modelCanonical);
  if (draft.modelCanonical !== null && (!ID_PATTERN.test(draft.modelCanonical) || !canonicalModel)) {
    throw new Error("modelCanonical doit référencer un modèle du catalogue scientifique");
  }
  if (draft.professionalProfile !== undefined && draft.professionalProfile !== null
    && !["CODE", "ECONOMY", "ART", "BIBLIOGRAPHY"].includes(draft.professionalProfile)) {
    throw new Error("professionalProfile invalide");
  }
  if (draft.modelReasoningLevel !== undefined && draft.modelReasoningLevel !== null) {
    const controls = canonicalModel && AI_MODEL_REASONING_CONTROLS.find((control) => control.modelId === canonicalModel.id);
    if (!controls?.levels.includes(draft.modelReasoningLevel as never)) throw new Error("modelReasoningLevel non documenté pour ce modèle");
  }
  validateTokenAllocationMetadata(draft);
  const tokens = normalizeTokenCounters(draft);
  assertCount(draft.modality.images, "modality.images");
  assertMeasure(draft.modality.audioMinutes, "modality.audioMinutes");
  assertMeasure(draft.modality.videoSeconds, "modality.videoSeconds");
  assertMeasure(draft.energy.kwh, "energy.kwh");
  assertMeasure(draft.energy.averageWatts, "energy.averageWatts");
  assertMeasure(draft.energy.durationSeconds, "energy.durationSeconds");
  assertMeasure(draft.energy.idleWatts, "energy.idleWatts");

  validateQuickScenario(draft);

  const energyFields = [draft.energy.kwh, draft.energy.boundary, draft.energy.evidence];
  if (energyFields.some((value) => value !== null) && energyFields.some((value) => value === null)) {
    throw new Error("La mesure énergétique exige kWh, frontière et preuve qualifiés ensemble");
  }
  if (draft.energy.averageWatts !== null && draft.energy.durationSeconds === null) throw new Error("Une puissance déclarée exige sa durée");
  if (draft.energy.idleWatts !== null && draft.energy.averageWatts === null) throw new Error("La puissance à vide exige la puissance moyenne");
  if (draft.energy.kwh !== null && draft.energy.averageWatts !== null) throw new Error("Choisir une seule méthode de mesure énergétique");
  if (draft.execution === "LOCAL") {
    const localModel = canonicalModel ? findAiModel(canonicalModel.id) : undefined;
    const localReference = canonicalModel ? findAiModelArchitectureReference(canonicalModel.id) : undefined;
    const localWeightsEstablished = localModel?.weightsAvailability === "open_weights" || localModel?.weightsAvailability === "open_source" ||
      localReference?.selectionDetails?.availability === "OPEN_WEIGHTS_LOCAL_OR_CLOUD";
    if (canonicalModel && !localWeightsEstablished) {
      throw new Error("Une exécution locale exige un modèle canonique dont les poids ouverts sont explicitement établis");
    }
    if (draft.energy.boundary !== null && draft.energy.boundary !== "LOCAL_WALL") throw new Error("Une mesure locale doit être qualifiée LOCAL_WALL");
    if (draft.access !== "LOCAL_OWNED" && draft.access !== "UNKNOWN") throw new Error("Un calcul local doit déclarer un accès LOCAL_OWNED ou inconnu");
  } else {
    if (draft.energy.boundary === "LOCAL_WALL") throw new Error("LOCAL_WALL ne qualifie pas une exécution cloud");
    if (draft.access === "LOCAL_OWNED") throw new Error("LOCAL_OWNED exige une exécution locale");
  }
  if ((draft.source === "PROVIDER_EXPORT" || draft.source === "PROVIDER_DASHBOARD") && draft.provenance !== "PROVIDER_REPORTED") {
    throw new Error("La provenance fournisseur doit être déclarée comme rapportée par le fournisseur");
  }
  if (draft.source === "LOCAL_LOG" && (draft.provenance !== "DEVICE_MEASURED" || draft.execution !== "LOCAL")) {
    throw new Error("Un journal local exige une mesure d'appareil en environnement local");
  }
  if (draft.provenance === "DEVICE_MEASURED" && draft.execution !== "LOCAL") throw new Error("Une mesure d'appareil exige un environnement local");

  return {
    ...draft,
    modelCanonical: canonicalModel?.id ?? null,
    normalizationVersion: PERSONAL_AI_DECLARATION_VERSION,
    tokens,
  };
}

export function toPersonalAiEstimatorInput(declaration: PersonalAiNormalizedDeclaration): PersonalAiFootprintInput {
  const knownModel = declaration.modelCanonical ? findAiModel(declaration.modelCanonical) : null;
  const referenceModel = declaration.modelCanonical ? findAiModelArchitectureReference(declaration.modelCanonical) : null;
  const region = declaration.inferenceRegion ?? "UNKNOWN";
  const perRequest = declaration.granularity === "PER_REQUEST" && (declaration.requestCount === null || declaration.requestCount === 1);
  const hasMeasuredEnergy = declaration.energy.kwh !== null && declaration.energy.boundary !== null && declaration.energy.evidence !== null;
  return {
    ...(knownModel ? { modelId: knownModel.id } : referenceModel ? { modelId: referenceModel.id } : declaration.modelRaw ? { modelId: declaration.modelRaw } : {}),
    executionEnvironment: declaration.execution === "LOCAL" ? "local_device" : "cloud_api",
    hosterOperator: declaration.operator,
    region,
    textUsage: {
      totalTokens: declaration.tokens.logicalTotal,
      inputTokens: declaration.tokens.inputTotal,
      outputTokens: declaration.tokens.outputTotal,
      cachedTokens: declaration.tokens.cacheRead,
      reasoningTokensIncluded: declaration.tokenAllocation || declaration.tokens.reasoningRelation === "INCLUDED" ? declaration.tokens.outputReasoning : null,
      granularity: perRequest ? "PER_REQUEST" : declaration.granularity === "UNKNOWN" ? "UNKNOWN" : "AGGREGATE",
    },
    imageUsage: { imageCount: declaration.modality.images },
    audioUsage: { durationMinutes: declaration.modality.audioMinutes },
    videoUsage: { durationSeconds: declaration.modality.videoSeconds },
    requestCount: declaration.requestCount,
    ...(hasMeasuredEnergy ? { energyMeasurement: { kwh: declaration.energy.kwh!, boundary: declaration.energy.boundary!, evidence: declaration.energy.evidence! } } : {}),
    ...(declaration.execution === "LOCAL" && declaration.energy.averageWatts !== null && declaration.energy.durationSeconds !== null
      ? { localPower: { watts: declaration.energy.averageWatts, durationSeconds: declaration.energy.durationSeconds, ...(declaration.energy.idleWatts === null ? {} : { idleWatts: declaration.energy.idleWatts }) } }
      : {}),
  };
}
