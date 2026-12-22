import type { PersonalAiFootprintEstimate } from "@/lib/environmental-impact-estimator/personal-ai-estimator";
import type { AiProfessionalProfile } from "./personal-ai-model-selection";
import { emptyTokenAllocationEntry, type TokenAllocationEntry } from "./token-volume-input";
import { normalizePersonalAiDeclaration, type PersonalAiDeclarationDraft, type PersonalAiNormalizedDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import { resolvePersonalAiTokenPercentages, type TokenPercentageField, type TokenPercentages } from "@/lib/environmental-impact-estimator/personal-ai-token-percentages";
import { DEFAULT_API_PRICING, type ApiPricingInput } from "@/lib/environmental-impact-estimator/ai-api-equivalent";


export type FormState = {
  apiPricing: ApiPricingInput;
  physicalRefinement: NonNullable<PersonalAiDeclarationDraft["physicalRefinement"]> | null;
  periodStart: string; periodEnd: string; provider: PersonalAiDeclarationDraft["provider"];
  source: PersonalAiDeclarationDraft["source"]; granularity: PersonalAiDeclarationDraft["granularity"];
  modelRaw: string; modelCanonical: string; operator: string; execution: PersonalAiDeclarationDraft["execution"];
  applicationName: string; professionalProfile: AiProfessionalProfile | "";
  inferenceRegion: string; access: PersonalAiDeclarationDraft["access"]; requestCount: string; aggregateTotal: string;
  inputTotal: string; inputUncached: string; cacheRead: string; cacheWrite: string;
  outputVisible: string; outputReasoning: string; outputTotal: string;
  reasoningRelation: PersonalAiDeclarationDraft["tokens"]["reasoningRelation"];
  images: string; audioMinutes: string; videoSeconds: string;
  energyKwh: string; energyBoundary: PersonalAiDeclarationDraft["energy"]["boundary"];
  energyEvidence: PersonalAiDeclarationDraft["energy"]["evidence"];
  averageWatts: string; durationSeconds: string; idleWatts: string;
};

export type DeclarationRow = {
  id: string; status: "ACTIVE" | "EXCLUDED"; declaration: PersonalAiNormalizedDeclaration;
  snapshot: PersonalAiFootprintEstimate; created_at: string; source_identity_hash?: string | null; scoped_snapshot?: boolean;
};

function createDraft(form: FormState): PersonalAiDeclarationDraft {
  const start = form.periodStart ? new Date(`${form.periodStart}T00:00:00.000Z`).toISOString() : null;
  const end = form.periodEnd ? new Date(`${form.periodEnd}T00:00:00.000Z`).toISOString() : null;
  return {
    apiPricing: form.apiPricing,
    ...(form.physicalRefinement ? { physicalRefinement: form.physicalRefinement } : {}),
    provider: form.provider, source: form.source, sourceVersion: null,
    provenance: form.source === "PROVIDER_EXPORT" || form.source === "PROVIDER_DASHBOARD" ? "PROVIDER_REPORTED" : form.source === "LOCAL_LOG" ? "DEVICE_MEASURED" : "USER_DECLARED",
    granularity: form.granularity, periodStartUtc: start, periodEndUtc: end,
    modelRaw: form.modelRaw.trim() || null, modelCanonical: form.modelCanonical || null,
    applicationName: form.applicationName.trim() || null, professionalProfile: form.professionalProfile || null,
    operator: form.operator.trim() || null, execution: form.execution,
    inferenceRegion: form.inferenceRegion.trim().toUpperCase() || null, access: form.access,
    requestCount: nullableNumber(form.requestCount),
    tokens: {
      aggregateTotal: nullableNumber(form.aggregateTotal), inputTotal: nullableNumber(form.inputTotal),
      inputUncached: nullableNumber(form.inputUncached), cacheRead: nullableNumber(form.cacheRead),
      cacheWrite: nullableNumber(form.cacheWrite), outputVisible: nullableNumber(form.outputVisible),
      outputReasoning: nullableNumber(form.outputReasoning), outputTotal: nullableNumber(form.outputTotal),
      reasoningRelation: form.reasoningRelation,
    },
    modality: { images: nullableNumber(form.images), audioMinutes: nullableNumber(form.audioMinutes), videoSeconds: nullableNumber(form.videoSeconds) },
    energy: {
      kwh: nullableNumber(form.energyKwh), boundary: form.energyBoundary, evidence: form.energyEvidence,
      averageWatts: nullableNumber(form.averageWatts), durationSeconds: nullableNumber(form.durationSeconds), idleWatts: nullableNumber(form.idleWatts),
    },
  };
}

function applyAllocation(draft: PersonalAiDeclarationDraft, form: FormState, entry: TokenAllocationEntry): void {
  const values = entry.mode === "PERCENT" ? entry.percent : entry.tokens;
  draft.tokenAllocation = {
    version: "exclusive-v1", mode: entry.mode,
    qualification: entry.mode === "PERCENT" ? "ASSUMPTION" : entry.qualification,
    total: allocationNumber(form.aggregateTotal), processed: allocationNumber(values.processed),
    read: allocationNumber(values.read), output: allocationNumber(values.output),
  };
  // The exclusive allocation owns these totals. Detailed counters remain available for reconciliation.
  draft.tokens = { ...draft.tokens, aggregateTotal: undefined, inputTotal: null, cacheRead: null, outputTotal: null };
}

function reconcileTokenTotals(draft: PersonalAiDeclarationDraft): void {
  const tokens = draft.tokens;
  const hasBreakdown = [tokens.inputTotal, tokens.outputTotal, tokens.inputUncached, tokens.cacheRead, tokens.cacheWrite, tokens.outputVisible, tokens.outputReasoning].some(value => value !== null);
  if (tokens.aggregateTotal === null || !hasBreakdown) return;
  if (tokens.inputTotal === null || tokens.outputTotal === null || tokens.inputTotal + tokens.outputTotal !== tokens.aggregateTotal) {
    throw new Error("Le total doit correspondre aux totaux d’entrée et de sortie renseignés.");
  }
  tokens.aggregateTotal = null;
}

function applyTokenMetadata(draft: PersonalAiDeclarationDraft, form: FormState, percentages: TokenPercentages, assumptions: TokenPercentageField[]): void {
  draft.tokens = resolvePersonalAiTokenPercentages(draft.tokens, percentages);
  if (Object.keys(percentages).length) draft.tokenPercentages = percentages;
  const fields = ["inputUncached", "cacheRead", "cacheWrite"] as const;
  const derived = fields.filter(field => !form[field].trim() && !(field in percentages) && draft.tokens[field] !== null);
  if (derived.length) draft.derivedTokenFields = [...derived];
  const inputIsHypothetical = fields.some(field => field in percentages || assumptions.includes(field));
  const knownAssumptions = [...new Set([...assumptions, ...(inputIsHypothetical ? derived : [])])].filter(field => draft.tokens[field] !== null);
  if (knownAssumptions.length) draft.hypotheticalTokenFields = knownAssumptions;
}

export function toDraft(form: FormState, percentages: TokenPercentages = {}, assumptions: TokenPercentageField[] = [], entry: TokenAllocationEntry | null = null): PersonalAiDeclarationDraft {
  const draft = createDraft(form);
  if (entry && [...Object.values(entry.percent), ...Object.values(entry.tokens)].some(value => value.trim())) {
    applyAllocation(draft, form, entry);
    return draft;
  }
  reconcileTokenTotals(draft);
  applyTokenMetadata(draft, form, percentages, assumptions);
  return draft;
}


export function previewDraft(form: FormState, percentages: TokenPercentages, assumptions: TokenPercentageField[], entry: TokenAllocationEntry | null) {
  return { declaration: normalizePersonalAiDeclaration(toDraft(form, percentages, assumptions, entry)), complete: true };
}

export function utcDay(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

export function emptyForm(): FormState {
  return {
    apiPricing: { ...DEFAULT_API_PRICING, priceAsOf: utcDay(0) },
    physicalRefinement: null,
    periodStart: utcDay(0), periodEnd: utcDay(1), provider: "MANUAL", source: "MANUAL", granularity: "UNKNOWN",
    modelRaw: "", modelCanonical: "", operator: "", execution: "CLOUD", applicationName: "", professionalProfile: "", inferenceRegion: "", access: "API", requestCount: "", aggregateTotal: "",
    inputTotal: "", inputUncached: "", cacheRead: "", cacheWrite: "", outputVisible: "", outputReasoning: "", outputTotal: "", reasoningRelation: "UNKNOWN",
    images: "", audioMinutes: "", videoSeconds: "", energyKwh: "", energyBoundary: null, energyEvidence: null,
    averageWatts: "", durationSeconds: "", idleWatts: "",
  };
}

export function nullableNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function allocationNumber(raw: string): number | null {
  if (!raw.trim()) return null;
  if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(raw.trim())) throw new Error("Valeur de ventilation invalide.");
  return Number(raw.trim().replace(",", "."));
}

export function refinementExplanation(reason: string | undefined, fr: boolean): string {
  const explanations: Record<string, [string, string]> = {
    TOKEN_BREAKDOWN_REQUIRED: ["La ventilation entrée, cache lu et sortie est incomplète.", "The input, cache-read and output breakdown is incomplete."],
    CLOUD_REFERENCE_REQUIRED: ["L’extension nécessite une exécution cloud.", "The extension requires cloud execution."],
    ARCHITECTURE_OR_CONSENT_REQUIRED: ["L’architecture est inconnue et aucune forme de référence n’a été autorisée.", "The architecture is unknown and no reference shape was authorized."],
    KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION: ["La précision KV contredit la configuration documentée.", "KV precision conflicts with the documented configuration."],
    CONTEXT_ASSUMPTION_CONSENT_REQUIRED: ["La distribution des contextes exige une hypothèse explicite.", "The context distribution requires an explicit assumption."],
    FRESH_INPUT_DISTRIBUTION_CONSENT_REQUIRED: ["La répartition des entrées exige une hypothèse explicite.", "The input distribution requires an explicit assumption."],
    INVALID_REQUEST_COUNT: ["Le nombre de requêtes est incompatible avec l’activité.", "The request count is incompatible with the activity."],
  };
  const explanation = explanations[reason ?? ""] ?? ["Les données nécessaires à l’extension sont insuffisantes.", "The extension has insufficient supporting data."];
  return fr ? `Extension CleanMyMap indisponible. ${explanation[0]} La référence calculable est conservée.`
    : `CleanMyMap extension unavailable. ${explanation[1]} The calculable reference is retained.`;
}

export function qualityLabel(quality: PersonalAiFootprintEstimate["dataQuality"], fr: boolean): string {
  const labels = {
    MEASURED: ["Mesure qualifiée", "Qualified measurement"],
    DECLARED: ["Déclaré", "Declared"],
    DOCUMENTED_MODEL: ["Modèle documenté", "Documented model"],
    PROXY_SCENARIO: ["Scénario indicatif", "Indicative scenario"],
    NOT_CALCULABLE: ["Calcul incomplet", "Incomplete calculation"],
  };
  return labels[quality][fr ? 0 : 1]!;
}

export function allocationFromDraft(draft: PersonalAiNormalizedDeclaration): TokenAllocationEntry | null {
  const allocation = draft.tokenAllocation;
  if (!allocation) return null;
  const values = { processed: allocation.processed == null ? "" : String(allocation.processed),
    read: allocation.read == null ? "" : String(allocation.read), output: allocation.output == null ? "" : String(allocation.output) };
  const entry = emptyTokenAllocationEntry();
  return { ...entry, mode: allocation.mode, qualification: allocation.qualification,
    ...(allocation.mode === "PERCENT" ? { percent: values } : { tokens: values }) };
}

export function allocationFromForm(form: FormState, hypothetical: boolean): TokenAllocationEntry {
  const entry = emptyTokenAllocationEntry();
  const input = nullableNumber(form.inputTotal), read = nullableNumber(form.cacheRead), output = nullableNumber(form.outputTotal);
  if (input === null || read === null || output === null || read > input) return entry;
  return { ...entry, mode: "TOKENS", qualification: hypothetical ? "ASSUMPTION" : "DECLARED",
    tokens: { processed: String(input - read), read: String(read), output: String(output) } };
}

export function formFromDraft(draft: PersonalAiNormalizedDeclaration): FormState {
  const value = (input: number | null | undefined) => input == null ? "" : String(input);
  const counter = (field: TokenPercentageField) => draft.derivedTokenFields?.includes(field) ? "" : value(draft.tokens[field]);
  return {
    ...emptyForm(), periodStart: draft.periodStartUtc?.slice(0, 10) ?? "", periodEnd: draft.periodEndUtc?.slice(0, 10) ?? "",
    apiPricing: draft.apiPricing ?? DEFAULT_API_PRICING,
    physicalRefinement: draft.physicalRefinement ?? null,
    provider: draft.provider, source: draft.source, granularity: draft.granularity, modelRaw: draft.modelRaw ?? "",
    modelCanonical: draft.modelCanonical ?? "", operator: draft.operator ?? "", execution: draft.execution,
    applicationName: draft.applicationName ?? "", professionalProfile: draft.professionalProfile ?? "",
    inferenceRegion: draft.inferenceRegion ?? "", access: draft.access, requestCount: value(draft.requestCount),
    inputTotal: draft.tokenAllocation ? "" : value(draft.tokens.inputTotal), inputUncached: counter("inputUncached"), cacheRead: draft.tokenAllocation ? "" : counter("cacheRead"), cacheWrite: counter("cacheWrite"),
    outputVisible: value(draft.tokens.outputVisible), outputReasoning: value(draft.tokens.outputReasoning), outputTotal: draft.tokenAllocation ? "" : value(draft.tokens.outputTotal), reasoningRelation: draft.tokens.reasoningRelation,
    images: value(draft.modality.images), audioMinutes: value(draft.modality.audioMinutes), videoSeconds: value(draft.modality.videoSeconds),
    aggregateTotal: value(draft.tokenAllocation ? draft.tokenAllocation.total : draft.tokens.aggregateTotal ?? (
      draft.tokens.inputTotal === null && draft.tokens.outputTotal === null
        ? draft.tokens.logicalTotal
        : null
    )),
    energyKwh: value(draft.energy.kwh), energyBoundary: draft.energy.boundary, energyEvidence: draft.energy.evidence,
    averageWatts: value(draft.energy.averageWatts), durationSeconds: value(draft.energy.durationSeconds), idleWatts: value(draft.energy.idleWatts),
  };
}
