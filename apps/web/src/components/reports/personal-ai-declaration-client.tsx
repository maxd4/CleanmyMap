"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { CmmCard } from "@/components/ui/cmm-card";
import type { PersonalAiFootprintEstimate } from "@/lib/environmental-impact-estimator/personal-ai-estimator";
import { AI_MODEL_REASONING_CONTROLS, findAiModelSelection } from "@/lib/environmental-impact-estimator/model-catalog";
import { PersonalAiModelSelection, aiProviderForPublisher, compatibleAiPublisher } from "./personal-ai-model-selection";
import { estimatePersonalAiScenarioMatrix, type PersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { normalizePersonalAiDeclaration, toPersonalAiEstimatorInput, type PersonalAiNormalizedDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import { TOKEN_PERCENTAGE_FIELDS, type TokenPercentageField, type TokenPercentages } from "@/lib/environmental-impact-estimator/personal-ai-token-percentages";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";
import { TokenAllocationInput, TokenVolumeInput, type TokenAllocationEntry } from "./token-volume-input";
import { PersonalAiOrganizationHistory } from "./personal-ai-organization-history";
import { PersonalAiPostEstimateActions, takePersonalAiSignInDraft } from "./personal-ai-post-estimate-actions";
import { GoalBalance } from "./environmental-goal-workspace";
import { calculatePersonalAiDeclarationFromMatrix, parsePersonalAiDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { calculateApiEquivalent } from "@/lib/environmental-impact-estimator/ai-api-equivalent";
import { AiWorkspaceActions } from "./personal-ai-estimator-workspace";
import { PersonalAiApiPricingFields } from "./personal-ai-api-equivalent";
import { PersonalAiRefinementFields } from "./personal-ai-refinement-fields";
import { PersonalAiDeclarationHistory } from "./personal-ai-declaration-history";
import { PersonalAiDeclarationResultsPanel } from "./personal-ai-declaration-results-panel";

import type { PersonalAiDeclarationDraft } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import { allocationFromDraft, allocationFromForm, emptyForm, formFromDraft, nullableNumber, previewDraft, toDraft, type DeclarationRow, type FormState } from "./personal-ai-declaration-form";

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
  function editDeclaration(item: DeclarationRow) {
    if (item.declaration.quickScenario) {
      window.dispatchEvent(new CustomEvent("personal-ai-edit-chat-scenario", { detail: item }));
      return;
    }
    resetSimulation();
    setForm(formFromDraft(item.declaration)); setAllocation(allocationFromDraft(item.declaration)); setPercentages(item.declaration.tokenPercentages ?? {}); setAssumptions(item.declaration.hypotheticalTokenFields ?? []); setModelCreator(compatibleAiPublisher(item.declaration.modelCanonical, item.declaration.provider)); setEditingId(item.id); setEstimate(item.snapshot); setScenarioMatrix(null);
    setScenarioProfileId(item.declaration.scenarioSelection?.usageProfileId ?? "U2");
    setScenarioPue(item.declaration.scenarioSelection ? String(item.declaration.scenarioSelection.pue) : "");
    setScenarioPueQualification(item.declaration.scenarioSelection?.pueQualification ?? "ASSUMPTION");
    setNativeReasoningLevel(item.declaration.modelReasoningLevel ?? item.declaration.scenarioSelection?.nativeReasoningLevel ?? "");
    setSelectedScenarioSourceId(item.id);
  }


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

    <PersonalAiDeclarationResultsPanel estimate={estimate} scenarioMatrix={scenarioMatrix} scenarioProfileId={scenarioProfileId} scenarioEstimate={scenarioEstimate} scenarioSourceLabel={scenarioSourceLabel} selectedScenarioSourceId={selectedScenarioSourceId} visibleItems={visibleItems} unifiedAction={unifiedAction} isSignedIn={isSignedIn === true} hasDraftEstimate={hasDraftEstimate} locale={locale} apiEquivalent={apiEquivalent} error={error} onProfileChange={(id) => { setAutoPreview(true); setEstimate(null); setHasDraftEstimate(false); setScenarioMatrix(null); setSelectedScenarioSourceId(""); setScenarioProfileId(id); }} onSelectScenarioSource={setSelectedScenarioSourceId} />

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

    <PersonalAiDeclarationHistory isSignedIn={isSignedIn === true} locale={locale} unifiedAction={unifiedAction} hasMore={hasMore} historyLoading={historyLoading} historyError={historyError} visibleItems={visibleItems} historyItems={historyItems} historyFilters={historyFilters} setHistoryFilters={setHistoryFilters} busy={busy} onEdit={editDeclaration} onStatusChange={(item, status) => updateStatus(item, status).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Mise à jour indisponible."))} onRemove={remove} onLoadMore={loadMore} />
  </div>;
}
