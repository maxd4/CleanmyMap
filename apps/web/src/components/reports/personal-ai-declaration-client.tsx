"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { CmmCard } from "@/components/ui/cmm-card";
import type { PersonalAiFootprintEstimate } from "@/lib/environmental-impact-estimator/personal-ai-estimator";
import { AI_MODEL_REASONING_CONTROLS, findAiModelSelection } from "@/lib/environmental-impact-estimator/model-catalog";
import { PersonalAiModelSelection, aiProviderForPublisher, compatibleAiPublisher, type AiProfessionalProfile } from "./personal-ai-model-selection";
import { estimatePersonalAiScenarioMatrix, type PersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { normalizePersonalAiDeclaration, toPersonalAiEstimatorInput, type PersonalAiDeclarationDraft, type PersonalAiNormalizedDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import { resolvePersonalAiTokenPercentages, TOKEN_PERCENTAGE_FIELDS, type TokenPercentageField, type TokenPercentages } from "@/lib/environmental-impact-estimator/personal-ai-token-percentages";
import { AiCollectionScenarioPanel } from "@/components/learn/ai-collection-scenario-panel";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";
import { emptyTokenAllocationEntry, TokenAllocationInput, TokenVolumeInput, type TokenAllocationEntry } from "./token-volume-input";
import { PersonalAiScenarioResults } from "./personal-ai-scenario-results";
import { FrenchAnnualImpactComparison } from "./french-annual-impact-comparison";
import { AiClimateContributionsPanel } from "./ai-climate-contributions-panel";
import { OpenAiDirectWaterReference } from "./openai-water-reference";
import { ScientificTraceDetails } from "@/components/environmental-impact-estimator/scientific-trace-details";
import { PersonalAiLedgerPanel } from "./personal-ai-ledger-panel";
import { PersonalAiRevisions } from "./personal-ai-revisions";
import { PersonalAiResultCards } from "./personal-ai-result-cards";
import { PersonalAiCollectionImpact, PersonalAiImpactFlow } from "./personal-ai-impact-flow";
import { AiWorkspaceOutput, AiWorkspaceActions } from "./personal-ai-estimator-workspace";
import { PersonalAiOrganizationHistory } from "./personal-ai-organization-history";
import { PersonalAiPostEstimateActions, takePersonalAiSignInDraft } from "./personal-ai-post-estimate-actions";
import { GoalAdoption, GoalBalance } from "./environmental-goal-workspace";
import { calculatePersonalAiDeclarationFromMatrix, parsePersonalAiDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { DEFAULT_API_PRICING, calculateApiEquivalent, type ApiPricingInput } from "@/lib/environmental-impact-estimator/ai-api-equivalent";
import { PersonalAiApiEquivalentCard, PersonalAiApiPricingFields } from "./personal-ai-api-equivalent";
import { PersonalAiRefinementFields } from "./personal-ai-refinement-fields";

type FormState = {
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

type DeclarationRow = {
  id: string; status: "ACTIVE" | "EXCLUDED"; declaration: PersonalAiNormalizedDeclaration;
  snapshot: PersonalAiFootprintEstimate; created_at: string; source_identity_hash?: string | null; scoped_snapshot?: boolean;
};

function utcDay(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function emptyForm(): FormState {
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

function nullableNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function allocationNumber(raw: string): number | null {
  if (!raw.trim()) return null;
  if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(raw.trim())) throw new Error("Valeur de ventilation invalide.");
  return Number(raw.trim().replace(",", "."));
}

function refinementExplanation(reason: string | undefined, fr: boolean): string {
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

function qualityLabel(quality: PersonalAiFootprintEstimate["dataQuality"], fr: boolean): string {
  const labels = {
    MEASURED: ["Mesure qualifiée", "Qualified measurement"],
    DECLARED: ["Déclaré", "Declared"],
    DOCUMENTED_MODEL: ["Modèle documenté", "Documented model"],
    PROXY_SCENARIO: ["Scénario indicatif", "Indicative scenario"],
    NOT_CALCULABLE: ["Calcul incomplet", "Incomplete calculation"],
  };
  return labels[quality][fr ? 0 : 1]!;
}

function toDraft(form: FormState, percentages: TokenPercentages = {}, assumptions: TokenPercentageField[] = [], entry: TokenAllocationEntry | null = null): PersonalAiDeclarationDraft {
  const start = form.periodStart ? new Date(`${form.periodStart}T00:00:00.000Z`).toISOString() : null;
  const end = form.periodEnd ? new Date(`${form.periodEnd}T00:00:00.000Z`).toISOString() : null;
  const draft: PersonalAiDeclarationDraft = {
    apiPricing: form.apiPricing,
    ...(form.physicalRefinement ? { physicalRefinement: form.physicalRefinement } : {}),
    provider: form.provider,
    source: form.source,
    sourceVersion: null,
    provenance: form.source === "PROVIDER_EXPORT" || form.source === "PROVIDER_DASHBOARD" ? "PROVIDER_REPORTED" : form.source === "LOCAL_LOG" ? "DEVICE_MEASURED" : "USER_DECLARED",
    granularity: form.granularity,
    periodStartUtc: start,
    periodEndUtc: end,
    modelRaw: form.modelRaw.trim() || null,
    modelCanonical: form.modelCanonical || null,
    applicationName: form.applicationName.trim() || null,
    professionalProfile: form.professionalProfile || null,
    operator: form.operator.trim() || null,
    execution: form.execution,
    inferenceRegion: form.inferenceRegion.trim().toUpperCase() || null,
    access: form.access,
    requestCount: nullableNumber(form.requestCount),
    tokens: {
      aggregateTotal: nullableNumber(form.aggregateTotal),
      inputTotal: nullableNumber(form.inputTotal), inputUncached: nullableNumber(form.inputUncached),
      cacheRead: nullableNumber(form.cacheRead), cacheWrite: nullableNumber(form.cacheWrite),
      outputVisible: nullableNumber(form.outputVisible), outputReasoning: nullableNumber(form.outputReasoning),
      outputTotal: nullableNumber(form.outputTotal), reasoningRelation: form.reasoningRelation,
    },
    modality: { images: nullableNumber(form.images), audioMinutes: nullableNumber(form.audioMinutes), videoSeconds: nullableNumber(form.videoSeconds) },
    energy: {
      kwh: nullableNumber(form.energyKwh), boundary: form.energyBoundary, evidence: form.energyEvidence,
      averageWatts: nullableNumber(form.averageWatts), durationSeconds: nullableNumber(form.durationSeconds), idleWatts: nullableNumber(form.idleWatts),
    },
  };
  if (entry && [...Object.values(entry.percent), ...Object.values(entry.tokens)].some(value => value.trim())) {
    const values = entry.mode === "PERCENT" ? entry.percent : entry.tokens;
    draft.tokenAllocation = { version: "exclusive-v1", mode: entry.mode,
      qualification: entry.mode === "PERCENT" ? "ASSUMPTION" : entry.qualification,
      total: allocationNumber(form.aggregateTotal), processed: allocationNumber(values.processed),
      read: allocationNumber(values.read), output: allocationNumber(values.output) };
    // The exclusive allocation owns these totals. Detailed counters remain available for reconciliation.
    draft.tokens = { ...draft.tokens, aggregateTotal: undefined, inputTotal: null, cacheRead: null, outputTotal: null };
    return draft;
  }
  // The total remains a consistency check when a complete breakdown is supplied.
  const tokens = draft.tokens;
  if (tokens.aggregateTotal !== null && [tokens.inputTotal, tokens.outputTotal, tokens.inputUncached, tokens.cacheRead, tokens.cacheWrite, tokens.outputVisible, tokens.outputReasoning].some(value => value !== null)) {
    if (tokens.inputTotal === null || tokens.outputTotal === null || tokens.inputTotal + tokens.outputTotal !== tokens.aggregateTotal) {
      throw new Error("Le total doit correspondre aux totaux d’entrée et de sortie renseignés.");
    }
    tokens.aggregateTotal = null;
  }
  draft.tokens = resolvePersonalAiTokenPercentages(draft.tokens, percentages);
  if (Object.keys(percentages).length) draft.tokenPercentages = percentages;
  const derived = (["inputUncached", "cacheRead", "cacheWrite"] as const).filter(field => !form[field].trim() && !(field in percentages) && draft.tokens[field] !== null);
  if (derived.length) draft.derivedTokenFields = [...derived];
  const inputIsHypothetical = (["inputUncached", "cacheRead", "cacheWrite"] as const).some(field => field in percentages || assumptions.includes(field));
  const knownAssumptions = [...new Set([...assumptions, ...(inputIsHypothetical ? derived : [])])].filter(field => draft.tokens[field] !== null);
  if (knownAssumptions.length) draft.hypotheticalTokenFields = knownAssumptions;
  return draft;
}

function previewDraft(form: FormState, percentages: TokenPercentages, assumptions: TokenPercentageField[], entry: TokenAllocationEntry | null) {
  return { declaration: normalizePersonalAiDeclaration(toDraft(form, percentages, assumptions, entry)), complete: true };
}

function allocationFromDraft(draft: PersonalAiNormalizedDeclaration): TokenAllocationEntry | null {
  const allocation = draft.tokenAllocation;
  if (!allocation) return null;
  const values = { processed: allocation.processed == null ? "" : String(allocation.processed),
    read: allocation.read == null ? "" : String(allocation.read), output: allocation.output == null ? "" : String(allocation.output) };
  const entry = emptyTokenAllocationEntry();
  return { ...entry, mode: allocation.mode, qualification: allocation.qualification,
    ...(allocation.mode === "PERCENT" ? { percent: values } : { tokens: values }) };
}

function allocationFromForm(form: FormState, hypothetical: boolean): TokenAllocationEntry {
  const entry = emptyTokenAllocationEntry();
  const input = nullableNumber(form.inputTotal), read = nullableNumber(form.cacheRead), output = nullableNumber(form.outputTotal);
  if (input === null || read === null || output === null || read > input) return entry;
  return { ...entry, mode: "TOKENS", qualification: hypothetical ? "ASSUMPTION" : "DECLARED",
    tokens: { processed: String(input - read), read: String(read), output: String(output) } };
}

function formFromDraft(draft: PersonalAiNormalizedDeclaration): FormState {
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

export function PersonalAiDeclarationClient({ locale = "fr", showQuickScenario = true, unifiedAction = false }: { locale?: "fr" | "en"; showQuickScenario?: boolean; unifiedAction?: boolean }) {
  const { isSignedIn, isLoaded, user } = useUser();
  const userId = isSignedIn ? user?.id ?? null : null;
  const identityKey = isLoaded && userId ? `account:${userId}` : "anonymous";
  return <PersonalAiDeclarationSession key={identityKey} isSignedIn={Boolean(isSignedIn)} isLoaded={isLoaded} userId={userId} locale={locale} showQuickScenario={showQuickScenario} unifiedAction={unifiedAction} />;
}

function PersonalAiDeclarationSession({ isSignedIn, isLoaded, userId, locale, showQuickScenario, unifiedAction }: { isSignedIn: boolean; isLoaded: boolean; userId: string | null; locale: "fr" | "en"; showQuickScenario: boolean; unifiedAction: boolean }) {
  const [form, setForm] = useState<FormState>(() => unifiedAction ? { ...emptyForm(), periodStart: "", periodEnd: "" } : emptyForm());
  const [percentages, setPercentages] = useState<TokenPercentages>({});
  const [assumptions, setAssumptions] = useState<TokenPercentageField[]>([]);
  const [allocation, setAllocation] = useState<TokenAllocationEntry | null>(null);
  const [modelCreator, setModelCreator] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<PersonalAiFootprintEstimate | null>(null);
  const [autoPreview, setAutoPreview] = useState(false);
  const [hasDraftEstimate, setHasDraftEstimate] = useState(false);
  const [scenarioMatrix, setScenarioMatrix] = useState<PersonalAiScenarioMatrix | null>(null);
  const previewCache = useRef<{ key: string; matrix: PersonalAiScenarioMatrix } | null>(null);
  const [scenarioProfileId, setScenarioProfileId] = useState("U2");
  const [nativeReasoningLevel, setNativeReasoningLevel] = useState("");
  const [scenarioPue, setScenarioPue] = useState("");
  const [scenarioPueQualification, setScenarioPueQualification] = useState<"DECLARED" | "ASSUMPTION">("ASSUMPTION");
  const [items, setItems] = useState<DeclarationRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const [selectedScenarioSourceId, setSelectedScenarioSourceId] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState("");
  const [historyFilters, setHistoryFilters] = useState({ provider: "", status: "", execution: "", source: "", modality: "", model: "", start: "", end: "" });

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !unifiedAction) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const saved = takePersonalAiSignInDraft();
      if (!saved) return;
      let draft: PersonalAiNormalizedDeclaration;
      try { draft = parsePersonalAiDeclaration(saved); } catch { return; }
      setForm(formFromDraft(draft)); setAllocation(allocationFromDraft(draft)); setPercentages(draft.tokenPercentages ?? {});
      setAssumptions(draft.hypotheticalTokenFields ?? []);
      const selection = draft.scenarioSelection;
      if (selection) {
        setScenarioProfileId(selection.usageProfileId); setScenarioPue(String(selection.pue));
        setScenarioPueQualification(selection.pueQualification); setNativeReasoningLevel(selection.nativeReasoningLevel ?? "");
      }
      setAutoPreview(true);
    });
    return () => { active = false; };
  }, [isLoaded, isSignedIn, unifiedAction]);

  function resetSimulation() {
    setAutoPreview(false);
    setEstimate(null);
    setHasDraftEstimate(false);
    setScenarioMatrix(null);
    setScenarioProfileId("U2");
    setNativeReasoningLevel("");
    setScenarioPue("");
    setScenarioPueQualification("ASSUMPTION");
    setSelectedScenarioSourceId("");
  }

  useEffect(() => {
    if (!isLoaded || !userId) return;
    let active = true;
    let latestHistoryRequest = 0;
    const refresh = (showLoading = false) => {
      const requestId = ++latestHistoryRequest;
      if (showLoading) { setHistoryLoading(true); setHistoryError(false); }
      void fetch("/api/personal-ai/declarations?limit=50", { cache: "no-store" })
        .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("Historique privé indisponible.")))
        .then((payload: { items: DeclarationRow[]; hasMore: boolean }) => { if (active && requestId === latestHistoryRequest) { setItems(payload.items); setHasMore(payload.hasMore); setError(""); } })
        .catch((cause: unknown) => { if (active && requestId === latestHistoryRequest) { setError(cause instanceof Error ? cause.message : "Historique privé indisponible."); setHistoryError(true); } })
        .finally(() => { if (active && requestId === latestHistoryRequest) setHistoryLoading(false); });
    };
    refresh();
    const refreshAfterChange = () => refresh(true);
    window.addEventListener("personal-ai-chat-scenario-saved", refreshAfterChange);
    window.addEventListener("personal-ai-declarations-updated", refreshAfterChange);
    return () => {
      active = false;
      window.removeEventListener("personal-ai-chat-scenario-saved", refreshAfterChange);
      window.removeEventListener("personal-ai-declarations-updated", refreshAfterChange);
    };
  }, [isLoaded, userId]);

  const normalized = useMemo(() => {
    if (!estimate) return null;
    try { return normalizePersonalAiDeclaration(toDraft(form, percentages, assumptions, allocation)); } catch { return null; }
  }, [estimate, form, percentages, assumptions, allocation]);

  const displayedTokens = useMemo(() => {
    try { return toDraft(form, percentages).tokens; } catch { return null; }
  }, [form, percentages]);
  const apiEquivalent = useMemo(() => {
    if (!estimate) return null;
    if (estimate.apiEquivalent) return estimate.apiEquivalent;
    if (selectedScenarioSourceId !== "draft") return null;
    try { return calculateApiEquivalent(previewDraft(form, percentages, assumptions, allocation).declaration); }
    catch { return null; }
  }, [estimate, selectedScenarioSourceId, form, percentages, assumptions, allocation]);

  function setField<K extends keyof FormState>(field: K, value: FormState[K]) {
    setAutoPreview(true);
    setForm((current) => ({ ...current, [field]: value }));
    setError("");
    setEstimate(null);
    setHasDraftEstimate(false);
    setScenarioMatrix(null);
    setSelectedScenarioSourceId("");
  }

  const calculate = useCallback(() => {
    setError(""); setMessage("");
    try {
      const { declaration, complete } = previewDraft(form, percentages, assumptions, allocation);
      const estimatorInput = toPersonalAiEstimatorInput(declaration);
      const pue = scenarioPue.trim() ? Number(scenarioPue) : declaration.execution === "LOCAL" ? 1 : 1.15;
      const selection = findAiModelSelection(declaration.modelCanonical);
      const reasoning = selection && nativeReasoningLevel
        ? AI_MODEL_REASONING_CONTROLS.find((control) => control.modelId === selection.id && control.levels.includes(nativeReasoningLevel as never))
        : undefined;
      const cacheKey = JSON.stringify({ input: estimatorInput, pue, qualification: scenarioPueQualification, reasoning: nativeReasoningLevel });
      const matrix = previewCache.current?.key === cacheKey ? previewCache.current.matrix : estimatePersonalAiScenarioMatrix({
        input: { ...estimatorInput, pue },
        hostingScenarios: [{
          id: "DECLARATION_SELECTED_HOSTING", region: estimatorInput.region, pue,
          qualification: scenarioPueQualification,
          source: scenarioPueQualification === "DECLARED" ? "PUE déclaré par l'utilisateur" : "PUE hypothétique par défaut",
        }],
        nativeReasoningSetting: reasoning ? {
          value: nativeReasoningLevel, provider: selection!.publisher, modelId: selection!.id, source: reasoning.source, qualification: "DOCUMENTED",
        } : undefined,
      });
      previewCache.current = { key: cacheKey, matrix };
      const defaultProfile = matrix.cases.find((item) => item.usageProfile.id === scenarioProfileId)
        ?? matrix.cases.find((item) => item.usageProfile.id === "U2") ?? matrix.cases[0];
      if (!defaultProfile) throw new Error("Aucun scénario calculable n’est disponible pour ces données.");
      setScenarioProfileId(defaultProfile.usageProfile.id);
      setScenarioMatrix(matrix);
      const displayed = calculatePersonalAiDeclarationFromMatrix(parsePersonalAiDeclaration({
        ...toDraft(form, percentages, assumptions, allocation), modelReasoningLevel: nativeReasoningLevel || null,
        scenarioSelection: {
          version: "personal-ai-scenario-selection-v1", usageProfileId: defaultProfile.usageProfile.id,
          usageProfileQualification: defaultProfile.usageProfile.qualification, pue: defaultProfile.hosting.pue,
          pueQualification: defaultProfile.hosting.qualification ?? scenarioPueQualification,
          nativeReasoningLevel: matrix.nativeReasoningSetting?.value ?? null,
          nativeReasoningQualification: matrix.nativeReasoningSetting?.qualification ?? null,
        },
      }), matrix).snapshot;
      setEstimate(displayed);
      setHasDraftEstimate(complete);
      setSelectedScenarioSourceId("draft");
    } catch (cause) {
      setEstimate(null);
      setHasDraftEstimate(false);
      setScenarioMatrix(null);
      setError(cause instanceof Error ? cause.message : "Vérifiez les champs de la déclaration.");
    }
  }, [form, percentages, assumptions, allocation, scenarioPue, scenarioPueQualification, nativeReasoningLevel, scenarioProfileId]);

  useEffect(() => {
    if (!autoPreview) return;
    const hasActivity = Boolean(form.aggregateTotal.trim() || (allocation && [...Object.values(allocation.percent), ...Object.values(allocation.tokens)].some(value => value.trim())) || (form.inputTotal.trim() && form.outputTotal.trim())
      || (form.energyKwh.trim() && form.energyBoundary && form.energyEvidence)
      || (form.averageWatts.trim() && form.durationSeconds.trim()));
    if (!hasActivity) return;
    const timer = window.setTimeout(calculate, 350);
    return () => window.clearTimeout(timer);
  }, [autoPreview, form, percentages, allocation, calculate]);

  async function save() {
    const requestUserId = userId;
    if (!normalized || !requestUserId || (!editingId && (!hasDraftEstimate || selectedScenarioSourceId !== "draft"))) return;
    const baseDraft = toDraft(form, percentages, assumptions, allocation);
    const selectedCase = scenarioMatrix?.cases.find((item) => item.usageProfile.id === scenarioProfileId);
    const storedSelection = editingId ? items.find((item) => item.id === editingId)?.declaration.scenarioSelection : undefined;
    if (scenarioMatrix && !selectedCase) {
      setError("Le profil sélectionné n’est plus disponible. Recalculez la déclaration.");
      return;
    }
    const draft: PersonalAiDeclarationDraft = {
      ...baseDraft,
      modelReasoningLevel: nativeReasoningLevel || null,
      ...(scenarioMatrix && selectedCase ? { scenarioSelection: {
        version: "personal-ai-scenario-selection-v1",
        usageProfileId: selectedCase.usageProfile.id,
        usageProfileQualification: selectedCase.usageProfile.qualification,
        pue: selectedCase.hosting.pue,
        pueQualification: selectedCase.hosting.qualification ?? scenarioPueQualification,
        nativeReasoningLevel: scenarioMatrix.nativeReasoningSetting?.value ?? null,
        nativeReasoningQualification: scenarioMatrix.nativeReasoningSetting?.qualification ?? null,
      } } : storedSelection ? { scenarioSelection: storedSelection } : {}),
    };
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(editingId ? `/api/personal-ai/declarations/${editingId}` : "/api/personal-ai/declarations", {
        method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? { declaration: draft } : draft),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Enregistrement indisponible.");
      if (userId !== requestUserId) return;
      if (editingId) setItems((current) => current.map((item) => item.id === editingId ? payload.item : item));
      else setItems((current) => [payload.item, ...current]);
      setEditingId(null); setForm(emptyForm()); setAllocation(null); setPercentages({}); setAssumptions([]); setModelCreator(null); resetSimulation();
      setEstimate(payload.item.snapshot); setSelectedScenarioSourceId(payload.item.id);
      setMessage("Déclaration enregistrée dans votre espace privé.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enregistrement indisponible.");
    } finally { setBusy(false); }
  }

  async function updateStatus(item: DeclarationRow, status: "ACTIVE" | "EXCLUDED") {
    const requestUserId = userId;
    if (!requestUserId) return;
    const response = await fetch(`/api/personal-ai/declarations/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    if (!response.ok) throw new Error("Mise à jour indisponible.");
    const payload = await response.json();
    if (userId !== requestUserId) return;
    setItems((current) => current.map((row) => row.id === item.id ? payload.item : row));
  }

  async function remove(item: DeclarationRow) {
    if (!window.confirm("Supprimer définitivement cette déclaration ?")) return;
    const requestUserId = userId;
    if (!requestUserId) return;
    const response = await fetch(`/api/personal-ai/declarations/${item.id}`, { method: "DELETE" });
    if (!response.ok) { setError("Suppression indisponible."); return; }
    if (userId !== requestUserId) return;
    setItems((current) => current.filter((row) => row.id !== item.id));
    if (editingId === item.id) { setEditingId(null); setForm(emptyForm()); setAllocation(null); setPercentages({}); setAssumptions([]); setModelCreator(null); resetSimulation(); }
  }

  async function loadMore() {
    const requestUserId = userId;
    if (!requestUserId) return;
    setBusy(true); setHistoryLoading(true); setHistoryError(false); setError("");
    try {
      const response = await fetch(`/api/personal-ai/declarations?limit=50&offset=${visibleItems.length}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Historique privé indisponible.");
      if (userId !== requestUserId) return;
      setItems((current) => [...current, ...payload.items]); setHasMore(payload.hasMore);
    } catch (cause) {
      setHistoryError(true);
      setError(cause instanceof Error ? cause.message : "Historique privé indisponible.");
    } finally { setBusy(false); setHistoryLoading(false); }
  }

  const visibleItems = userId ? items : [];
  const historyItems = visibleItems.filter((item) => {
    const declaration = item.declaration;
    const start = declaration.periodStartUtc?.slice(0, 10) ?? "";
    const model = `${declaration.modelCanonical ?? ""} ${declaration.modelRaw ?? ""} ${declaration.operator ?? ""}`.toLocaleLowerCase();
    const modality = declaration.modality;
    return (!historyFilters.provider || declaration.provider === historyFilters.provider)
      && (!historyFilters.status || item.status === historyFilters.status)
      && (!historyFilters.execution || declaration.execution === historyFilters.execution)
      && (!historyFilters.source || declaration.source === historyFilters.source)
      && (!historyFilters.modality || (historyFilters.modality === "IMAGES" ? modality.images !== null : historyFilters.modality === "AUDIO" ? modality.audioMinutes !== null : modality.videoSeconds !== null))
      && (!historyFilters.model || model.includes(historyFilters.model.toLocaleLowerCase()))
      && (!historyFilters.start || start >= historyFilters.start)
      && (!historyFilters.end || start <= historyFilters.end);
  });
  const number = (value: number | null) => value === null ? "NA" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 6 }).format(value);
  const selectedScenarioRow = visibleItems.find((item) => item.id === selectedScenarioSourceId && item.status === "ACTIVE") ?? null;
  const scenarioEstimate = selectedScenarioSourceId === "draft" ? estimate : selectedScenarioRow?.snapshot ?? null;
  const scenarioSourceLabel = selectedScenarioSourceId === "draft" && estimate
    ? `Estimation courante non enregistrée · ${form.source} · ${form.periodStart}–${form.periodEnd} UTC`
    : selectedScenarioRow
      ? `${selectedScenarioRow.declaration.source} · ${selectedScenarioRow.declaration.periodStartUtc?.slice(0, 10) ?? "période inconnue"}–${selectedScenarioRow.declaration.periodEndUtc?.slice(0, 10) ?? "période inconnue"} UTC · méthode ${selectedScenarioRow.snapshot.methodologyTrace.version}`
      : "";
  const fields = (values: Array<[string, string, (value: string) => void, string?]>) => values.map(([label, value, onChange, type = "number"]) => (
    <label key={label} className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">{label}<input type={type} min={type === "number" ? "0" : undefined} step={type === "number" ? "any" : undefined} value={value} onChange={(event) => onChange(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
  ));
  const t = (fr: string, en: string) => locale === "fr" ? fr : en;
  const tokenField = (label: string, key: "aggregateTotal" | "inputTotal" | "inputUncached" | "cacheRead" | "cacheWrite" | "outputVisible" | "outputReasoning" | "outputTotal", referenceTotal: string | null = null, denominatorLabel?: string) => {
    const field = TOKEN_PERCENTAGE_FIELDS.find(item => item === key);
    const isPercent = field !== undefined && field in percentages;
    const value = field && displayedTokens ? displayedTokens[field] : isPercent ? null : nullableNumber(form[key]);
    const changePercentage = (next: number | null) => {
      if (!field) return;
      if (field in percentages && Object.is(percentages[field], next)) return;
      setPercentages(current => Object.is(current[field], next) && field in current ? current : { ...current, [field]: next });
      setField(key, "");
    };
    return <TokenVolumeInput key={key} label={label} value={value} onChange={(next) => {
      if (!isPercent) {
        if (field && next !== value) setAssumptions(current => current.filter(item => item !== field));
        setField(key, next === null ? "" : String(next));
      }
    }} locale={locale} sourceKey={editingId}
      allowPercent={referenceTotal !== null || isPercent} referenceTotal={referenceTotal === null ? null : nullableNumber(referenceTotal)} denominatorLabel={denominatorLabel}
      initialUnit={isPercent ? "PERCENT" : undefined} initialAmount={isPercent ? String(percentages[field!] ?? "") : undefined}
      onPercentChange={isPercent ? changePercentage : undefined} onUnitChange={(unit) => {
        if (!field) return;
        if (unit === "PERCENT") { changePercentage(null); return; }
        if (isPercent) {
          setPercentages(current => { const next = { ...current }; delete next[field]; return next; });
          setAssumptions(current => [...new Set([...current, field, ...(displayedTokens?.inputUncached != null && !form.inputUncached.trim() && (field === "cacheRead" || field === "cacheWrite") ? ["inputUncached" as const] : [])])]);
          setField(key, value === null ? "" : String(value));
        }
      }} />;
  };

  return <div className={unifiedAction ? "flex min-w-0 flex-1 flex-col gap-3" : "mx-auto grid w-full max-w-5xl gap-6 px-4 py-8 sm:px-6"}>
    {!unifiedAction && <header><p className="text-sm font-bold uppercase tracking-wide text-rose-700">Apprendre · calcul personnel</p><h2 className="mt-2 text-3xl font-black text-slate-950 dark:text-slate-100">Mon empreinte IA</h2><p className="mt-3 max-w-3xl text-slate-700 dark:text-slate-100">Déclarez une période d’usage et consultez une estimation à partir des données disponibles. Les champs laissés vides restent inconnus; aucune conversation ni aucun prompt ne sont demandés.</p></header>}
    {showQuickScenario && <PersonalAiQuickScenarioClient isSignedIn={isSignedIn === true} isLoaded={isLoaded} isFrench={locale === "fr"} />}
    <CmmCard as="section" tone="slate" variant={unifiedAction ? "outlined" : "glass"} size={unifiedAction ? "md" : "lg"}>
      {!unifiedAction && <h2 className="text-xl font-black text-slate-950 dark:text-slate-100">{t("Déclaration d’usage", "Usage declaration")}</h2>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">

        {!unifiedAction && fields([["Début de période (UTC)", form.periodStart, (v) => setField("periodStart", v), "date"], ["Fin exclusive (UTC)", form.periodEnd, (v) => setField("periodEnd", v), "date"]])}
        {!unifiedAction && <label className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">{t("Source déclarée", "Declared source")}<select value={form.source} onChange={(e) => setField("source", e.target.value as FormState["source"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">{[["MANUAL", t("Saisie manuelle", "Manual entry")], ["PROVIDER_EXPORT", t("Export fournisseur", "Provider export")], ["PROVIDER_DASHBOARD", t("Tableau de bord fournisseur", "Provider dashboard")], ["LOCAL_LOG", t("Journal local", "Local log")]].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>}
        {!unifiedAction && <label className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">Granularité<select value={form.granularity} onChange={(e) => setField("granularity", e.target.value as FormState["granularity"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">Inconnue</option><option value="AGGREGATE">Agrégat de période</option><option value="PER_REQUEST">Requête explicitement ventilée</option></select></label>}
        <PersonalAiModelSelection locale={locale} compact={unifiedAction} environment={form.execution} publisher={modelCreator ?? compatibleAiPublisher(form.modelCanonical, form.provider)} modelId={form.modelCanonical} access={form.access} reasoning={nativeReasoningLevel} applicationName={form.applicationName} professionalProfile={form.professionalProfile} onEnvironment={(execution) => { setField("execution", execution); setField("access", execution === "LOCAL" ? "LOCAL_OWNED" : "UNKNOWN"); if (execution === "CLOUD" && form.energyBoundary === "LOCAL_WALL") setField("energyBoundary", null); }} onPublisher={setModelCreator} onModel={(modelId) => { if (form.physicalRefinement) setField("physicalRefinement", { ...form.physicalRefinement, allowReferenceShape: false }); const selection = findAiModelSelection(modelId); setField("modelCanonical", modelId); if (selection) setModelCreator(selection.publisher); setField("provider", aiProviderForPublisher(selection?.publisher ?? "")); setNativeReasoningLevel(""); }} onAccess={(access) => setField("access", access)} onReasoning={(value) => { setAutoPreview(true); setNativeReasoningLevel(value); setEstimate(null); setHasDraftEstimate(false); setScenarioMatrix(null); setSelectedScenarioSourceId(""); }} onApplicationName={(value) => setField("applicationName", value)} onProfessionalProfile={(value) => setField("professionalProfile", value)} />
        {!unifiedAction && fields([[t("Nom de modèle déclaré (facultatif)", "Declared model name (optional)"), form.modelRaw, (v) => setField("modelRaw", v), "text"], [t("Opérateur d’inférence (facultatif)", "Inference operator (optional)"), form.operator, (v) => setField("operator", v), "text"]])}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div className={unifiedAction ? "sm:col-span-2" : undefined}>{tokenField(unifiedAction ? t("Nombre total de tokens", "Total tokens") : t("Total de tokens période (si ventilation inconnue)", "Period token total (if split unknown)"), "aggregateTotal")}</div>
        <div className="sm:col-span-2"><TokenAllocationInput locale={locale} sourceKey={editingId} total={nullableNumber(form.aggregateTotal)}
          value={allocation ?? allocationFromForm(form, Boolean(Object.keys(percentages).length || assumptions.length))}
          onChange={next => {
            setPercentages({}); setAssumptions([]); setAllocation(next);
            setForm(current => ({ ...current, inputTotal: "", cacheRead: "", outputTotal: "",
              aggregateTotal: current.aggregateTotal || (!allocation && current.inputTotal && current.outputTotal ? String(Number(current.inputTotal) + Number(current.outputTotal)) : "") }));
            setAutoPreview(true); setError(""); setEstimate(null); setHasDraftEstimate(false); setScenarioMatrix(null); setSelectedScenarioSourceId("");
          }} /></div>
        {!unifiedAction && fields([[t("Nombre de requêtes déclaré", "Declared request count"), form.requestCount, (v) => setField("requestCount", v)]])}
        {!unifiedAction && <label className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">Relation du raisonnement<select value={form.reasoningRelation} onChange={(e) => setField("reasoningRelation", e.target.value as FormState["reasoningRelation"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">Inconnue</option><option value="INCLUDED">Inclus dans la sortie</option><option value="ADDITIONAL">S’ajoute à la sortie visible</option></select></label>}
      </div>
      {unifiedAction && <PersonalAiRefinementFields value={form.physicalRefinement} locale={locale} onChange={value => setField("physicalRefinement", value)} />}
      <details open={!unifiedAction && advanced} onToggle={(event) => setAdvanced(event.currentTarget.open)} className="mt-5 rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-bold text-slate-900 dark:text-slate-100">{t("Données avancées, multimodalité et énergie", "Advanced data, modalities and energy")}</summary>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><h3 className="mb-2 font-semibold">{t("Compteurs détaillés facultatifs", "Optional detailed counters")}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {tokenField(t("Entrée non cachée hors écriture", "Uncached input excluding cache writes"), "inputUncached")}
              {tokenField(t("Cache écrit", "Cache writes"), "cacheWrite")}
              {tokenField(t("Sortie visible", "Visible output"), "outputVisible")}
              {tokenField(t("Raisonnement", "Reasoning"), "outputReasoning")}
            </div></div>
          <div className="sm:col-span-2"><PersonalAiApiPricingFields locale={locale} value={form.apiPricing} onChange={value => setField("apiPricing", value)} /></div>
          {unifiedAction && fields([[t("Nombre de requêtes déclaré", "Declared request count"), form.requestCount, (v) => setField("requestCount", v)]])}
          {unifiedAction && fields([[t("Nom de modèle déclaré (facultatif)", "Declared model name (optional)"), form.modelRaw, (v) => setField("modelRaw", v), "text"], [t("Opérateur d’inférence (facultatif)", "Inference operator (optional)"), form.operator, (v) => setField("operator", v), "text"]])}
          {unifiedAction && <label className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">{t("Source déclarée", "Declared source")}<select value={form.source} onChange={(e) => setField("source", e.target.value as FormState["source"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">{[["MANUAL", t("Saisie manuelle", "Manual entry")], ["PROVIDER_EXPORT", t("Export fournisseur", "Provider export")], ["PROVIDER_DASHBOARD", t("Tableau de bord fournisseur", "Provider dashboard")], ["LOCAL_LOG", t("Journal local", "Local log")]].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>}
          {unifiedAction && <><label className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">Granularité<select value={form.granularity} onChange={(e) => setField("granularity", e.target.value as FormState["granularity"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">Inconnue</option><option value="AGGREGATE">Agrégat de période</option><option value="PER_REQUEST">Requête explicitement ventilée</option></select></label><label className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">Relation du raisonnement<select value={form.reasoningRelation} onChange={(e) => setField("reasoningRelation", e.target.value as FormState["reasoningRelation"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">Inconnue</option><option value="INCLUDED">Inclus dans la sortie</option><option value="ADDITIONAL">S’ajoute à la sortie visible</option></select></label></>}
          {fields([[t("Région physique connue (code ISO alpha-2 ou UNKNOWN)", "Known physical region (ISO alpha-2 or UNKNOWN)"), form.inferenceRegion, (v) => setField("inferenceRegion", v), "text"], [t("PUE déclaré ou hypothétique (facultatif)", "Declared or hypothetical PUE (optional)"), scenarioPue, (v) => { if (unifiedAction) setAutoPreview(true); setScenarioPue(v); setScenarioPueQualification(v.trim() ? "DECLARED" : "ASSUMPTION"); setEstimate(null); setHasDraftEstimate(false); setScenarioMatrix(null); setSelectedScenarioSourceId(""); }], [t("Images (compte déclaré)", "Images (declared count)"), form.images, (v) => setField("images", v)], [t("Audio (minutes)", "Audio (minutes)"), form.audioMinutes, (v) => setField("audioMinutes", v)], [t("Vidéo (secondes)", "Video (seconds)"), form.videoSeconds, (v) => setField("videoSeconds", v)], [t("Énergie mesurée/déclarée (kWh)", "Measured/declared energy (kWh)"), form.energyKwh, (v) => setField("energyKwh", v)], [t("Puissance moyenne locale (W)", "Local average power (W)"), form.averageWatts, (v) => setField("averageWatts", v)], [t("Durée de mesure locale (s)", "Local measurement duration (s)"), form.durationSeconds, (v) => setField("durationSeconds", v)], [t("Puissance à vide locale (W)", "Local idle power (W)"), form.idleWatts, (v) => setField("idleWatts", v)]])}
          <label className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">Frontière énergétique<select value={form.energyBoundary ?? ""} onChange={(e) => setField("energyBoundary", (e.target.value || null) as FormState["energyBoundary"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="">Inconnue / non mesurée</option><option value="IT_FULL">IT complète (IT_FULL)</option><option value="FACILITY">Site complet (FACILITY)</option><option value="LOCAL_WALL">Prise murale locale (LOCAL_WALL)</option></select></label>
          <label className="grid gap-1 text-sm text-slate-800 dark:text-slate-100">Preuve énergétique<select value={form.energyEvidence ?? ""} onChange={(e) => setField("energyEvidence", (e.target.value || null) as FormState["energyEvidence"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="">Inconnue</option><option value="MEASURED">Mesurée</option><option value="DECLARED">Déclarée</option><option value="ASSUMPTION">Hypothèse</option></select></label>
        </div>
      </details>
      {!unifiedAction && <><p className="mt-4 text-sm text-slate-600 dark:text-slate-100">Une valeur vide reste inconnue; zéro doit être saisi explicitement. Les coûts et forfaits ne sont pas estimés.</p>
      <p className="mt-2 text-xs text-slate-500">Les pourcentages calculent une ventilation hypothétique. Les compteurs absolus restent des valeurs déclarées.</p></>}
      <div className="mt-5 flex flex-wrap gap-3">{!unifiedAction && isSignedIn && estimate && ((hasDraftEstimate && selectedScenarioSourceId === "draft") || editingId) ? <button type="button" onClick={() => void save()} disabled={busy || !normalized || (!editingId && (!hasDraftEstimate || selectedScenarioSourceId !== "draft"))} className="rounded-lg border border-rose-700 px-4 py-2 font-bold text-rose-800 disabled:opacity-50">{busy ? "Enregistrement…" : editingId ? "Enregistrer la modification" : "Enregistrer dans mon espace privé"}</button> : null}{editingId ? <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm()); setAllocation(null); setPercentages({}); setAssumptions([]); setModelCreator(null); resetSimulation(); }} className="rounded-lg border border-slate-300 px-4 py-2 font-bold text-slate-700 dark:text-slate-100">Annuler la modification</button> : null}</div>
      {!unifiedAction && !isSignedIn && isLoaded && estimate ? <p className="mt-3 text-sm text-slate-700 dark:text-slate-100">{t("Le calcul reste anonyme sur cette page.", "Calculations can be made anonymously.")} <a className="font-bold underline" href="/sign-in?redirect_url=%2Freports%3Ftab%3Dempreinte-ia">{t("Connectez-vous pour enregistrer cette déclaration", "Sign in to save this declaration")}</a>.</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm font-semibold text-rose-800">{error}</p> : null}{message ? <p role="status" className="mt-3 text-sm font-semibold text-emerald-800">{message}</p> : null}
    </CmmCard>

    {!estimate && <AiWorkspaceOutput>
      <CmmCard as="section" tone="slate" variant="outlined" size="md" className="flex flex-1 flex-col gap-3" ariaLabel={t("Résultats qualifiés", "Qualified results")}>
        <div className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
          <p>{t("Méthode déterminée après saisie", "Method determined after input")}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />EcoLogits</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" aria-hidden="true" />CleanMyMap</span>
          </p>
        </div>
        <PersonalAiImpactFlow totals={null} isFrench={locale === "fr"} pending />
        <PersonalAiApiEquivalentCard result={null} locale={locale} />
      </CmmCard>
      <PersonalAiCollectionImpact position={null} isFrench={locale === "fr"} pending
        statusLabel={error ? t("Calcul indisponible", "Calculation unavailable") : t("Comparaison illustrative, sans compensation.", "Illustrative comparison, without offsetting.")} />
    </AiWorkspaceOutput>}
    <AiWorkspaceOutput>{estimate ? <CmmCard as="section" tone="slate" variant={unifiedAction ? "outlined" : "glass"} size={unifiedAction ? "md" : "lg"} className={unifiedAction ? "flex flex-1 flex-col gap-3" : undefined} aria-label={t("Résultats qualifiés", "Qualified results")}>
      {!unifiedAction && <><h2 id="personal-ai-results-title" className="text-xl font-black text-slate-950 dark:text-slate-100">{t("Résultats qualifiés", "Qualified results")}</h2>
      <p className="mt-2 text-sm text-slate-700 dark:text-slate-100">{t("Qualité des données", "Data quality")} : <strong>{qualityLabel(estimate.dataQuality, locale === "fr")}</strong>. {t("Une valeur indisponible reste distincte de zéro.", "An unavailable value remains distinct from zero.")}</p></>}
      <PersonalAiResultCards indicators={estimate.scientificTrace.indicators} locale={locale} energyKwh={estimate.physicalTotals.facilityEnergyKwh} carbonKg={estimate.physicalTotals.operationalKgCo2e} waterLiters={estimate.physicalTotals.totalWaterLiters} method={estimate.scientificTrace.method.startsWith("ECOLOGITS") ? "ecologits" : (estimate.scientificTrace.method === "CLEANMYMAP_EQUIVALENCE" || estimate.scientificTrace.method === "CLEANMYMAP_CACHE_HYBRID") ? "cleanmymap" : estimate.scientificTrace.method === "MEASURED" ? "measured" : estimate.scientificTrace.method === "AGGREGATED_MIXED" ? "mixed" : estimate.scientificTrace.method === "UNAVAILABLE" ? "unknown" : "generic"} methodLabel={estimate.scientificTrace.method === "CLEANMYMAP_CACHE_HYBRID" ? "CleanMyMap" : estimate.scientificTrace.method.startsWith("ECOLOGITS") ? (estimate.referenceSensitivity ? t("EcoLogits · sensibilité", "EcoLogits · sensitivity") : "EcoLogits") : estimate.scientificTrace.method === "MEASURED" ? t("Mesure qualifiée", "Qualified measurement") : estimate.scientificTrace.method === "UNAVAILABLE" ? t("Indisponible", "Unavailable") : t("Scénario générique", "Generic scenario")} fallbackReason={estimate.physicalRefinement?.status === "UNAVAILABLE" ? refinementExplanation(estimate.physicalRefinement.reasons[0], locale === "fr") : estimate.referenceSensitivity ? t("Point central géométrique de sensibilités documentées ; bornes dans les détails.", "Geometric sensitivity midpoint; bounds are available in the details.") : estimate.physicalRefinement?.status === "APPLIED" && estimate.physicalRefinement.reasons.length ? t("Extension hypothétique : les limites et la capacité mémoire sont détaillées dans la trace.", "Hypothetical extension: limitations and memory capacity are documented in the trace.") : estimate.scientificTrace.method === "GENERIC_FALLBACK" ? (unifiedAction ? (scenarioMatrix?.cases.find(item => item.usageProfile.id === scenarioProfileId)?.architectures.low ? t("La valeur centrale utilise la référence générique indépendante. Les scénarios d’architecture figurent dans les détails.", "The central value uses the independent generic reference. Architecture scenarios are available in the details.") : t("Architecture ou compteurs de génération insuffisamment documentés.", "Architecture or generation counters are insufficiently documented.")) : null) : null}/>
      <PersonalAiApiEquivalentCard result={apiEquivalent} locale={locale} />
      <details className="mt-4 rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-semibold">{locale === "fr" ? "Détails, contributions, comparaison et méthode" : "Details, contributions, comparison and method"}</summary>
      {estimate.referenceSensitivity && <details className="mt-3"><summary className="cursor-pointer font-semibold">{t("Bornes de sensibilité EcoLogits", "EcoLogits sensitivity bounds")}</summary><dl className="mt-2 grid gap-2 text-sm">{([["facilityEnergyKwh", t("Électricité", "Electricity"), "kWh"], ["operationalKgCo2e", t("Carbone opérationnel", "Operational carbon"), "kgCO₂e"], ["totalWaterLiters", t("Eau", "Water"), "L"]] as const).map(([key, label, unit]) => <div key={key}><dt className="font-medium">{label}</dt><dd>{number(estimate.referenceSensitivity!.lower[key] ?? null)} – {number(estimate.referenceSensitivity!.upper[key] ?? null)} {unit}</dd></div>)}</dl></details>}
      {scenarioMatrix && !unifiedAction ? <PersonalAiScenarioResults matrix={scenarioMatrix} selectedProfileId={scenarioProfileId} onProfileChange={(id) => { setAutoPreview(true); setEstimate(null); setHasDraftEstimate(false); setScenarioMatrix(null); setSelectedScenarioSourceId(""); setScenarioProfileId(id); }} isFrench={locale === "fr"} /> : <><dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{[["Énergie IT", estimate.physicalTotals.itEnergyKwh, "kWh"], ["Énergie site", estimate.physicalTotals.facilityEnergyKwh, "kWh"], ["Énergie murale locale", estimate.physicalTotals.localWallEnergyKwh ?? null, "kWh"], ["CO₂e opérationnel", estimate.physicalTotals.operationalKgCo2e, "kgCO₂e"], ["Eau directe", estimate.physicalTotals.directWaterLiters, "L"], ["Eau indirecte", estimate.physicalTotals.indirectWaterLiters, "L"], ["Eau totale", estimate.physicalTotals.totalWaterLiters, "L"], ["ACV partielle", estimate.physicalTotals.partialLcaKgCo2e, "kgCO₂e"]].map(([label, value, unit]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-600 dark:text-slate-100">{label}</dt><dd className="mt-1 font-bold tabular-nums text-slate-950 dark:text-slate-100">{number(value as number | null)} {unit}</dd></div>)}</dl><FrenchAnnualImpactComparison series={[{ label: { fr: "Cette estimation", en: "This estimate" }, amounts: estimate.educationalComparisonAmounts }]} isFrench={locale === "fr"} /><OpenAiDirectWaterReference estimate={estimate} isFrench={locale === "fr"} /><AiClimateContributionsPanel estimate={estimate} isFrench={locale === "fr"} /><details className="mt-4 rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-semibold">{locale === "fr" ? "Hypothèses et méthode de calcul" : "Assumptions and calculation method"}</summary><ScientificTraceDetails isFrench={locale === "fr"} trace={estimate.scientificTrace} /></details></>}
      <p className="mt-4 text-sm text-slate-700 dark:text-slate-100">{estimate.methodologyNotes.join(" ")}</p><p className="mt-2 text-xs text-slate-600 dark:text-slate-100">Méthode {estimate.methodologyTrace.version} · facteurs versionnés {estimate.version} · aucune compensation carbone ou hydrique revendiquée.</p>
      <ul aria-label={locale === "fr" ? "Sources scientifiques" : "Scientific sources"} className="mt-3 grid gap-1 text-sm">{estimate.methodologyTrace.sources.map((source) => { let url = false; try { const parsed = new URL(source); url = (parsed.protocol === "http:" || parsed.protocol === "https:") && !/\s/.test(source); } catch { /* Bibliographic citation, not a URL. */ } return <li key={source} className="break-words">{url ? <a className="text-rose-800 underline" href={source} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{source}</a> : <span>{source}</span>}</li>; })}</ul></details>
    </CmmCard> : null}</AiWorkspaceOutput>

    <AiWorkspaceOutput>{(estimate || (!unifiedAction && visibleItems.some((item) => item.status === "ACTIVE"))) ? <section className={unifiedAction ? "grid gap-3" : "grid gap-3 rounded-2xl border border-sky-300 bg-sky-50 p-4 dark:bg-sky-950/40"} aria-label={t("Équivalence en collecte de déchets", "Waste collection equivalence")}>
      {!unifiedAction && <><h2 id="ai-collection-source-title" className="text-lg font-bold text-sky-950">{t("Équivalence en collecte de déchets", "Waste collection equivalence")}</h2>
      <p className="text-sm text-sky-950">{t("Cette comparaison illustrative ne constitue pas une compensation environnementale.", "This illustrative comparison is not an environmental offset.")}</p></>}
      {(!unifiedAction || isSignedIn) && <details open={!unifiedAction || undefined}>
      {unifiedAction && <summary className="cursor-pointer text-sm">{t("Choisir une autre source", "Choose another source")}</summary>}
      <label className="grid gap-1 text-sm font-semibold text-slate-800 dark:text-slate-100">{t("Source unique pour le scénario de collecte", "Single source for the collection scenario")}
        <select value={selectedScenarioSourceId} onChange={(event) => setSelectedScenarioSourceId(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
          <option value="">{t("Choisir une estimation sans les cumuler", "Choose one estimate")}</option>
          {hasDraftEstimate ? <option value="draft">{t("Estimation courante (non enregistrée)", "Current estimate (not saved)")}</option> : null}
          {visibleItems.filter((item) => item.status === "ACTIVE").map((item) => <option key={item.id} value={item.id}>{item.declaration.source} · {item.declaration.periodStartUtc?.slice(0, 10) ?? "période inconnue"} · {item.id.slice(0, 8)}</option>)}
        </select>
      </label></details>}
      {scenarioEstimate && selectedScenarioSourceId !== "draft" ? <><OpenAiDirectWaterReference estimate={scenarioEstimate} isFrench={locale === "fr"} /><AiClimateContributionsPanel estimate={scenarioEstimate} isFrench={locale === "fr"} /></> : null}
      {scenarioEstimate ? <AiCollectionScenarioPanel carbonTargetKgCo2e={scenarioEstimate.physicalTotals.operationalKgCo2e} cloudEstimate={scenarioEstimate} sourceLabel={scenarioSourceLabel} isFrench={locale === "fr"} compact={unifiedAction} /> : null}
    </section> : null}</AiWorkspaceOutput>
    {unifiedAction && isSignedIn && <AiWorkspaceActions><PersonalAiOrganizationHistory isFrench={locale === "fr"} />
      <GoalBalance scope={{ kind: "personal" }} locale={locale} /></AiWorkspaceActions>}
    {unifiedAction && estimate && hasDraftEstimate && selectedScenarioSourceId === "draft" && scenarioMatrix && <AiWorkspaceActions>
      <PersonalAiPostEstimateActions locale={locale} signedIn={isSignedIn} estimate={estimate}
        draft={{
          ...toDraft(form, percentages, assumptions, allocation), modelReasoningLevel: nativeReasoningLevel || null,
          scenarioSelection: {
            version: "personal-ai-scenario-selection-v1",
            usageProfileId: scenarioMatrix.cases.find(item => item.usageProfile.id === scenarioProfileId)!.usageProfile.id,
            usageProfileQualification: scenarioMatrix.cases.find(item => item.usageProfile.id === scenarioProfileId)!.usageProfile.qualification,
            pue: scenarioMatrix.cases.find(item => item.usageProfile.id === scenarioProfileId)!.hosting.pue,
            pueQualification: scenarioMatrix.cases.find(item => item.usageProfile.id === scenarioProfileId)!.hosting.qualification ?? scenarioPueQualification,
            nativeReasoningLevel: scenarioMatrix.nativeReasoningSetting?.value ?? null,
            nativeReasoningQualification: scenarioMatrix.nativeReasoningSetting?.qualification ?? null,
          },
        }} />
    </AiWorkspaceActions>}

    {isSignedIn ? <details open={unifiedAction ? undefined : true}>
      <summary className={unifiedAction ? "cursor-pointer text-sm font-semibold" : "sr-only"}>{t("Mes déclarations privées", "My private declarations")}</summary>
      <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="personal-ai-history-title">
        <h2 id="personal-ai-history-title" className="text-xl font-black text-slate-950 dark:text-slate-100">Mes déclarations privées</h2>
        <PersonalAiLedgerPanel complete={!hasMore} loading={historyLoading} error={historyError} rows={visibleItems.map((item) => ({
          id: item.id, status: item.status, period_start_utc: item.declaration.periodStartUtc,
          period_end_utc: item.declaration.periodEndUtc, declaration: item.declaration, snapshot: item.snapshot,
          methodology_version: item.snapshot.methodologyTrace?.version ?? "UNKNOWN", factor_version: item.snapshot.version ?? "UNKNOWN",
          source_identity_hash: item.source_identity_hash, cost_amount: (item as DeclarationRow & { cost_amount?: number | string | null }).cost_amount,
          cost_currency: (item as DeclarationRow & { cost_currency?: string | null }).cost_currency,
          quick_scenario: item.declaration.quickScenario,
        }))} />
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1 text-xs font-semibold">Fournisseur<select value={historyFilters.provider} onChange={(event) => setHistoryFilters((value) => ({ ...value, provider: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Tous</option>{["MANUAL", "OPENAI", "ANTHROPIC", "GOOGLE", "MISTRAL", "OTHER"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-semibold">Statut<select value={historyFilters.status} onChange={(event) => setHistoryFilters((value) => ({ ...value, status: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Tous</option><option value="ACTIVE">Active</option><option value="EXCLUDED">Exclue</option></select></label>
          <label className="grid gap-1 text-xs font-semibold">Exécution<select value={historyFilters.execution} onChange={(event) => setHistoryFilters((value) => ({ ...value, execution: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Toutes</option><option value="CLOUD">Cloud</option><option value="LOCAL">Locale</option></select></label>
          <label className="grid gap-1 text-xs font-semibold">Origine<select value={historyFilters.source} onChange={(event) => setHistoryFilters((value) => ({ ...value, source: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Toutes</option>{["MANUAL", "PROVIDER_EXPORT", "PROVIDER_DASHBOARD", "LOCAL_LOG"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-semibold">Modalité<select value={historyFilters.modality} onChange={(event) => setHistoryFilters((value) => ({ ...value, modality: event.target.value }))} className="rounded border border-slate-300 px-2 py-1"><option value="">Toutes</option><option value="IMAGES">Images</option><option value="AUDIO">Audio</option><option value="VIDEO">Vidéo</option></select></label>
          <label className="grid gap-1 text-xs font-semibold">Modèle, éditeur ou hébergeur<input value={historyFilters.model} onChange={(event) => setHistoryFilters((value) => ({ ...value, model: event.target.value }))} className="rounded border border-slate-300 px-2 py-1" /></label>
          <label className="grid gap-1 text-xs font-semibold">À partir de<input type="date" value={historyFilters.start} onChange={(event) => setHistoryFilters((value) => ({ ...value, start: event.target.value }))} className="rounded border border-slate-300 px-2 py-1" /></label>
          <label className="grid gap-1 text-xs font-semibold">Jusqu’au<input type="date" value={historyFilters.end} onChange={(event) => setHistoryFilters((value) => ({ ...value, end: event.target.value }))} className="rounded border border-slate-300 px-2 py-1" /></label>
        </div>
        {historyItems.length === 0 ? (
          <p className="mt-3 text-sm text-slate-700 dark:text-slate-100">{visibleItems.length === 0 ? "Aucune déclaration enregistrée." : "Aucune déclaration ne correspond à ces filtres."}</p>
        ) : (
          <ul className="mt-4 grid gap-3">
            {historyItems.map((item) => (
              <li key={item.id} id={`personal-ai-declaration-${item.id}`} data-testid="personal-ai-declaration-row" data-declaration-id={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
                {unifiedAction && item.status === "ACTIVE" && <GoalAdoption locale={locale} scope={{ kind: "personal" }}
                  source={{ kind: "declaration", id: item.id, version: null }} />}
                <p className="font-bold text-slate-950 dark:text-slate-100">
                  {item.declaration.quickScenario
                    ? `Estimation rapide · ${item.declaration.quickScenario.chatbot === "OTHER" ? item.declaration.quickScenario.chatbotLabel : item.declaration.quickScenario.chatbot}`
                    : item.declaration.provider} · {item.declaration.periodStartUtc?.slice(0, 10) ?? "Période inconnue"}
                  {item.declaration.periodEndUtc ? ` – ${item.declaration.periodEndUtc.slice(0, 10)} UTC` : ""}
                  {" · "}{item.status === "ACTIVE" ? "Active" : "Exclue"}
                </p>
                {(Object.keys(item.declaration.tokenPercentages ?? {}).length > 0 || Boolean(item.declaration.hypotheticalTokenFields?.length)) && <p className="mt-1 text-sm text-slate-600 dark:text-slate-100">{t("Ventilation des tokens hypothétique", "Hypothetical token allocation")}</p>}
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-100">
                  CO₂e : {number(item.snapshot.physicalTotals.operationalKgCo2e)} kg · eau : {number(item.snapshot.physicalTotals.totalWaterLiters)} L · tokens : {number(item.declaration.tokens?.logicalTotal ?? null)}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-100">Source : {item.declaration.source} · provenance : {item.declaration.provenance} · normalisation : {item.declaration.normalizationVersion} · méthode : {item.snapshot.methodologyTrace?.version ?? "NA"} · facteurs : {item.snapshot.version ?? "NA"}</p>
                <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer font-semibold">{locale === "fr" ? "Trace scientifique du snapshot enregistré" : "Scientific trace of the saved snapshot"}</summary><ScientificTraceDetails isFrench={locale === "fr"} trace={item.snapshot.scientificTrace} /></details>
                <PersonalAiRevisions declarationId={item.id} imported={Boolean(item.source_identity_hash)} />
                <div className="mt-3 flex flex-wrap gap-3 text-sm">
                  {item.scoped_snapshot ? <span className="text-slate-700 dark:text-slate-100">{t("Bilan lié, snapshot scientifique conservé.", "Linked report with a preserved scientific snapshot.")}</span> : unifiedAction && item.declaration.quickScenario ? <span className="text-slate-700 dark:text-slate-100">Scénario hebdomadaire conservé en lecture seule.</span> : item.source_identity_hash ? (
                    <span className="text-slate-700 dark:text-slate-100">Pour modifier ce relevé, réimportez la source.</span>
                  ) : (
                    <button type="button" className="font-bold text-rose-800 underline" onClick={() => {
                      if (item.declaration.quickScenario) {
                        window.dispatchEvent(new CustomEvent("personal-ai-edit-chat-scenario", { detail: item }));
                      } else {
                        resetSimulation();
                        setForm(formFromDraft(item.declaration)); setAllocation(allocationFromDraft(item.declaration)); setPercentages(item.declaration.tokenPercentages ?? {}); setAssumptions(item.declaration.hypotheticalTokenFields ?? []); setModelCreator(compatibleAiPublisher(item.declaration.modelCanonical, item.declaration.provider)); setEditingId(item.id); setEstimate(item.snapshot); setScenarioMatrix(null);
                        setScenarioProfileId(item.declaration.scenarioSelection?.usageProfileId ?? "U2");
                        setScenarioPue(item.declaration.scenarioSelection ? String(item.declaration.scenarioSelection.pue) : "");
                        setScenarioPueQualification(item.declaration.scenarioSelection?.pueQualification ?? "ASSUMPTION");
                        setNativeReasoningLevel(item.declaration.modelReasoningLevel ?? item.declaration.scenarioSelection?.nativeReasoningLevel ?? "");
                        setSelectedScenarioSourceId(item.id);
                      }
                    }}>Modifier</button>
                  )}
                  <button type="button" className="font-bold text-rose-800 underline" onClick={() => void updateStatus(item, item.status === "ACTIVE" ? "EXCLUDED" : "ACTIVE").catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Mise à jour indisponible."))}>
                    {item.status === "ACTIVE" ? "Exclure" : "Réactiver"}
                  </button>
                  <button type="button" className="font-bold text-rose-800 underline" onClick={() => void remove(item)}>Supprimer</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {hasMore ? (
          <button type="button" onClick={() => void loadMore()} disabled={busy} className="mt-4 rounded-lg border border-rose-700 px-4 py-2 font-bold text-rose-800 disabled:opacity-50">
            {busy ? "Chargement…" : "Charger plus"}
          </button>
        ) : null}
      </CmmCard>
    </details> : null}
  </div>;
}
