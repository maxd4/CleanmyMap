"use client";

import { useEffect, useMemo, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { CmmCard } from "@/components/ui/cmm-card";
import type { PersonalAiFootprintEstimate } from "@/lib/environmental-impact-estimator/personal-ai-estimator";
import { AI_MODEL_REASONING_CONTROLS, findAiModelSelection, listAiModelSelections } from "@/lib/environmental-impact-estimator/model-catalog";
import { estimatePersonalAiScenarioMatrix, type PersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { normalizePersonalAiDeclaration, toPersonalAiEstimatorInput, type PersonalAiDeclarationDraft, type PersonalAiNormalizedDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import { AiCollectionScenarioPanel } from "@/components/learn/ai-collection-scenario-panel";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";
import { PersonalAiScenarioResults } from "./personal-ai-scenario-results";
import { FrenchAnnualImpactComparison } from "./french-annual-impact-comparison";
import { AiClimateContributionsPanel } from "./ai-climate-contributions-panel";
import { OpenAiDirectWaterReference } from "./openai-water-reference";
import { ScientificTraceDetails } from "@/components/environmental-impact-estimator/scientific-trace-details";
import { PersonalAiLedgerPanel } from "./personal-ai-ledger-panel";
import { PersonalAiRevisions } from "./personal-ai-revisions";

type FormState = {
  periodStart: string; periodEnd: string; provider: PersonalAiDeclarationDraft["provider"];
  source: PersonalAiDeclarationDraft["source"]; granularity: PersonalAiDeclarationDraft["granularity"];
  modelRaw: string; modelCanonical: string; operator: string; execution: PersonalAiDeclarationDraft["execution"];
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
  snapshot: PersonalAiFootprintEstimate; created_at: string; source_identity_hash?: string | null;
};

function utcDay(offsetDays: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function emptyForm(): FormState {
  return {
    periodStart: utcDay(0), periodEnd: utcDay(1), provider: "MANUAL", source: "MANUAL", granularity: "UNKNOWN",
    modelRaw: "", modelCanonical: "", operator: "", execution: "CLOUD", inferenceRegion: "", access: "API", requestCount: "", aggregateTotal: "",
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

function toDraft(form: FormState): PersonalAiDeclarationDraft {
  const start = new Date(`${form.periodStart}T00:00:00.000Z`).toISOString();
  const end = new Date(`${form.periodEnd}T00:00:00.000Z`).toISOString();
  return {
    provider: form.provider,
    source: form.source,
    sourceVersion: null,
    provenance: form.source === "PROVIDER_EXPORT" || form.source === "PROVIDER_DASHBOARD" ? "PROVIDER_REPORTED" : form.source === "LOCAL_LOG" ? "DEVICE_MEASURED" : "USER_DECLARED",
    granularity: form.granularity,
    periodStartUtc: start,
    periodEndUtc: end,
    modelRaw: form.modelRaw.trim() || null,
    modelCanonical: form.modelCanonical || null,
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
}

function formFromDraft(draft: PersonalAiNormalizedDeclaration): FormState {
  const value = (input: number | null | undefined) => input == null ? "" : String(input);
  return {
    ...emptyForm(), periodStart: draft.periodStartUtc?.slice(0, 10) ?? "", periodEnd: draft.periodEndUtc?.slice(0, 10) ?? "",
    provider: draft.provider, source: draft.source, granularity: draft.granularity, modelRaw: draft.modelRaw ?? "",
    modelCanonical: draft.modelCanonical ?? "", operator: draft.operator ?? "", execution: draft.execution,
    inferenceRegion: draft.inferenceRegion ?? "", access: draft.access, requestCount: value(draft.requestCount),
    inputTotal: value(draft.tokens.inputTotal), inputUncached: value(draft.tokens.inputUncached), cacheRead: value(draft.tokens.cacheRead), cacheWrite: value(draft.tokens.cacheWrite),
    outputVisible: value(draft.tokens.outputVisible), outputReasoning: value(draft.tokens.outputReasoning), outputTotal: value(draft.tokens.outputTotal), reasoningRelation: draft.tokens.reasoningRelation,
    images: value(draft.modality.images), audioMinutes: value(draft.modality.audioMinutes), videoSeconds: value(draft.modality.videoSeconds),
    aggregateTotal: value(draft.tokens.aggregateTotal ?? (
      draft.tokens.inputTotal === null && draft.tokens.outputTotal === null
        ? draft.tokens.logicalTotal
        : null
    )),
    energyKwh: value(draft.energy.kwh), energyBoundary: draft.energy.boundary, energyEvidence: draft.energy.evidence,
    averageWatts: value(draft.energy.averageWatts), durationSeconds: value(draft.energy.durationSeconds), idleWatts: value(draft.energy.idleWatts),
  };
}

const models = listAiModelSelections();

export function PersonalAiDeclarationClient({ locale = "fr", showQuickScenario = true }: { locale?: "fr" | "en"; showQuickScenario?: boolean }) {
  const { isSignedIn, isLoaded, user } = useUser();
  const userId = isSignedIn ? user?.id ?? null : null;
  const identityKey = isLoaded && userId ? `account:${userId}` : "anonymous";
  return <PersonalAiDeclarationSession key={identityKey} isSignedIn={Boolean(isSignedIn)} isLoaded={isLoaded} userId={userId} locale={locale} showQuickScenario={showQuickScenario} />;
}

function PersonalAiDeclarationSession({ isSignedIn, isLoaded, userId, locale, showQuickScenario }: { isSignedIn: boolean; isLoaded: boolean; userId: string | null; locale: "fr" | "en"; showQuickScenario: boolean }) {
  const [form, setForm] = useState<FormState>(emptyForm);
  const [estimate, setEstimate] = useState<PersonalAiFootprintEstimate | null>(null);
  const [hasDraftEstimate, setHasDraftEstimate] = useState(false);
  const [scenarioMatrix, setScenarioMatrix] = useState<PersonalAiScenarioMatrix | null>(null);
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

  function resetSimulation() {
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
    try { return normalizePersonalAiDeclaration(toDraft(form)); } catch { return null; }
  }, [estimate, form]);

  function setField<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [field]: value }));
    setEstimate(null);
    setHasDraftEstimate(false);
    setScenarioMatrix(null);
    setSelectedScenarioSourceId("");
  }

  function calculate() {
    setError(""); setMessage("");
    try {
      const declaration = normalizePersonalAiDeclaration(toDraft(form));
      const estimatorInput = toPersonalAiEstimatorInput(declaration);
      const pue = scenarioPue.trim() ? Number(scenarioPue) : declaration.execution === "LOCAL" ? 1 : 1.15;
      const selection = findAiModelSelection(declaration.modelCanonical);
      const reasoning = selection && nativeReasoningLevel
        ? AI_MODEL_REASONING_CONTROLS.find((control) => control.modelId === selection.id && control.levels.includes(nativeReasoningLevel as never))
        : undefined;
      const matrix = estimatePersonalAiScenarioMatrix({
        input: { ...estimatorInput, pue },
        hostingScenarios: [{
          id: "DECLARATION_SELECTED_HOSTING", region: estimatorInput.region, pue,
          qualification: scenarioPueQualification,
          source: scenarioPueQualification === "DECLARED" ? "PUE déclaré par l'utilisateur" : "PUE hypothétique par défaut conservé avec sa qualification",
        }],
        nativeReasoningSetting: reasoning ? {
          value: nativeReasoningLevel, provider: selection!.publisher, modelId: selection!.id, source: reasoning.source, qualification: "DOCUMENTED",
        } : undefined,
      });
      const defaultProfile = matrix.cases.find((item) => item.usageProfile.id === scenarioProfileId)
        ?? matrix.cases.find((item) => item.usageProfile.id === "U2") ?? matrix.cases[0];
      if (!defaultProfile) throw new Error("Aucun scénario calculable n’est disponible pour ces données.");
      setScenarioProfileId(defaultProfile.usageProfile.id);
      setScenarioMatrix(matrix);
      setEstimate(defaultProfile.results.central);
      setHasDraftEstimate(true);
      setSelectedScenarioSourceId("draft");
    } catch (cause) {
      setEstimate(null);
      setHasDraftEstimate(false);
      setScenarioMatrix(null);
      setError(cause instanceof Error ? cause.message : "Vérifiez les champs de la déclaration.");
    }
  }

  async function save() {
    const requestUserId = userId;
    if (!normalized || !requestUserId || (!editingId && (!hasDraftEstimate || selectedScenarioSourceId !== "draft"))) return;
    const baseDraft = toDraft(form);
    const selectedCase = scenarioMatrix?.cases.find((item) => item.usageProfile.id === scenarioProfileId);
    const storedSelection = editingId ? items.find((item) => item.id === editingId)?.declaration.scenarioSelection : undefined;
    if (scenarioMatrix && !selectedCase) {
      setError("Le profil sélectionné n’est plus disponible. Recalculez la déclaration.");
      return;
    }
    const draft: PersonalAiDeclarationDraft = {
      ...baseDraft,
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
      setEditingId(null); setForm(emptyForm()); resetSimulation();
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
    if (editingId === item.id) { setEditingId(null); setForm(emptyForm()); resetSimulation(); }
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
  const selectedScenario = scenarioMatrix?.cases.find((item) => item.usageProfile.id === scenarioProfileId);
  const scenarioEstimate = selectedScenarioSourceId === "draft" && hasDraftEstimate ? selectedScenario?.results.central ?? estimate : selectedScenarioRow?.snapshot ?? null;
  const scenarioSourceLabel = selectedScenarioSourceId === "draft" && hasDraftEstimate
    ? `Estimation courante non enregistrée · ${form.source} · ${form.periodStart}–${form.periodEnd} UTC`
    : selectedScenarioRow
      ? `${selectedScenarioRow.declaration.source} · ${selectedScenarioRow.declaration.periodStartUtc?.slice(0, 10) ?? "période inconnue"}–${selectedScenarioRow.declaration.periodEndUtc?.slice(0, 10) ?? "période inconnue"} UTC · méthode ${selectedScenarioRow.snapshot.methodologyTrace.version}`
      : "";
  const fields = (values: Array<[string, string, (value: string) => void, string?]>) => values.map(([label, value, onChange, type = "number"]) => (
    <label key={label} className="grid gap-1 text-sm text-slate-800">{label}<input type={type} min={type === "number" ? "0" : undefined} step={type === "number" ? "any" : undefined} value={value} onChange={(event) => onChange(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
  ));

  return <div className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-8 sm:px-6">
    <header><p className="text-sm font-bold uppercase tracking-wide text-rose-700">Apprendre · calcul personnel</p><h2 className="mt-2 text-3xl font-black text-slate-950">Mon empreinte IA</h2><p className="mt-3 max-w-3xl text-slate-700">Déclarez une période d’usage et consultez une estimation à partir des données disponibles. Les champs laissés vides restent inconnus; aucune conversation ni aucun prompt ne sont demandés.</p></header>
    {showQuickScenario && <PersonalAiQuickScenarioClient isSignedIn={isSignedIn === true} isLoaded={isLoaded} />}
    <CmmCard as="section" tone="slate" variant="glass" size="lg">
      <h2 className="text-xl font-black text-slate-950">Déclaration d’usage</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {fields([["Début de période (UTC)", form.periodStart, (v) => setField("periodStart", v), "date"], ["Fin exclusive (UTC)", form.periodEnd, (v) => setField("periodEnd", v), "date"]])}
      <label className="grid gap-1 text-sm text-slate-800">Fournisseur<select value={form.provider} disabled={Boolean(form.modelCanonical)} onChange={(e) => setField("provider", e.target.value as FormState["provider"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950 disabled:bg-slate-100">{["MANUAL", "OPENAI", "ANTHROPIC", "GOOGLE", "MISTRAL", "OTHER"].map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="grid gap-1 text-sm text-slate-800">Source déclarée<select value={form.source} onChange={(e) => setField("source", e.target.value as FormState["source"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">{[["MANUAL", "Saisie manuelle"], ["PROVIDER_EXPORT", "Export fournisseur"], ["PROVIDER_DASHBOARD", "Tableau de bord fournisseur"], ["LOCAL_LOG", "Journal local"]].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
        <label className="grid gap-1 text-sm text-slate-800">Granularité<select value={form.granularity} onChange={(e) => setField("granularity", e.target.value as FormState["granularity"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">Inconnue</option><option value="AGGREGATE">Agrégat de période</option><option value="PER_REQUEST">Requête explicitement ventilée</option></select></label>
        <label className="grid gap-1 text-sm text-slate-800">Modèle canonique<select value={form.modelCanonical} onChange={(e) => { const selection = findAiModelSelection(e.target.value); setField("modelCanonical", e.target.value); if (selection) { const publisher = selection.publisher === "OpenAI" ? "OPENAI" : selection.publisher === "Anthropic" ? "ANTHROPIC" : selection.publisher === "Google" ? "GOOGLE" : selection.publisher === "Mistral AI" ? "MISTRAL" : "OTHER"; setField("provider", publisher); } setNativeReasoningLevel(""); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="">Inconnu / autre</option>{models.map((model) => <option key={model.id} value={model.id}>{model.name} · {model.publisher} · {model.version}</option>)}</select></label>
        {fields([["Nom de modèle déclaré (facultatif)", form.modelRaw, (v) => setField("modelRaw", v), "text"], ["Opérateur d’inférence (facultatif)", form.operator, (v) => setField("operator", v), "text"]])}
        <label className="grid gap-1 text-sm text-slate-800">Environnement<select value={form.execution} onChange={(e) => { const execution = e.target.value as FormState["execution"]; setField("execution", execution); setField("access", execution === "LOCAL" ? "LOCAL_OWNED" : "API"); if (execution === "CLOUD" && form.energyBoundary === "LOCAL_WALL") setField("energyBoundary", null); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="CLOUD">Cloud</option><option value="LOCAL">Appareil local possédé</option></select></label>
        <label className="grid gap-1 text-sm text-slate-800">Accès déclaré<select value={form.access} onChange={(e) => setField("access", e.target.value as FormState["access"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="API">API</option><option value="SUBSCRIPTION">Abonnement</option><option value="LOCAL_OWNED">Appareil possédé</option></select></label>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {fields([["Total de tokens période (si ventilation inconnue)", form.aggregateTotal, (v) => setField("aggregateTotal", v)], ["Tokens d’entrée déclarés", form.inputTotal, (v) => setField("inputTotal", v)], ["Tokens d’entrée non cachés", form.inputUncached, (v) => setField("inputUncached", v)], ["Cache lu (tokens)", form.cacheRead, (v) => setField("cacheRead", v)], ["Cache écrit (tokens)", form.cacheWrite, (v) => setField("cacheWrite", v)], ["Tokens de sortie visibles", form.outputVisible, (v) => setField("outputVisible", v)], ["Tokens de raisonnement", form.outputReasoning, (v) => setField("outputReasoning", v)], ["Total sortie déclaré", form.outputTotal, (v) => setField("outputTotal", v)], ["Nombre de requêtes déclaré", form.requestCount, (v) => setField("requestCount", v)]])}
        <label className="grid gap-1 text-sm text-slate-800">Relation du raisonnement<select value={form.reasoningRelation} onChange={(e) => setField("reasoningRelation", e.target.value as FormState["reasoningRelation"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">Inconnue</option><option value="INCLUDED">Inclus dans la sortie</option><option value="ADDITIONAL">S’ajoute à la sortie visible</option></select></label>
      </div>
      <details open={advanced} onToggle={(event) => setAdvanced(event.currentTarget.open)} className="mt-5 rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-bold text-slate-900">Données avancées, multimodalité et énergie</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {fields([["Région physique connue (code ISO alpha-2 ou UNKNOWN)", form.inferenceRegion, (v) => setField("inferenceRegion", v), "text"], ["PUE déclaré ou hypothétique (facultatif)", scenarioPue, (v) => { setScenarioPue(v); setScenarioPueQualification(v.trim() ? "DECLARED" : "ASSUMPTION"); setEstimate(null); setHasDraftEstimate(false); setScenarioMatrix(null); setSelectedScenarioSourceId(""); }], ["Images (compte déclaré)", form.images, (v) => setField("images", v)], ["Audio (minutes)", form.audioMinutes, (v) => setField("audioMinutes", v)], ["Vidéo (secondes)", form.videoSeconds, (v) => setField("videoSeconds", v)], ["Énergie mesurée/déclarée (kWh)", form.energyKwh, (v) => setField("energyKwh", v)], ["Puissance moyenne locale (W)", form.averageWatts, (v) => setField("averageWatts", v)], ["Durée de mesure locale (s)", form.durationSeconds, (v) => setField("durationSeconds", v)], ["Puissance à vide locale (W)", form.idleWatts, (v) => setField("idleWatts", v)]])}
          {(() => { const selected = findAiModelSelection(form.modelCanonical); const control = AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === selected?.id); return control ? <label className="grid gap-1 text-sm text-slate-800">Effort natif du modèle (métadonnée uniquement)<select value={nativeReasoningLevel} onChange={(event) => { setNativeReasoningLevel(event.target.value); setEstimate(null); setHasDraftEstimate(false); setScenarioMatrix(null); setSelectedScenarioSourceId(""); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="">Non renseigné</option>{control.levels.map((level) => <option key={level} value={level}>{level}</option>)}</select><span className="text-xs text-slate-600">Niveaux documentés pour cette identité : <a className="underline" href={control.source} target="_blank" rel="noreferrer">source fournisseur</a>. Aucun multiplicateur énergétique n’est appliqué.</span></label> : null; })()}
          <label className="grid gap-1 text-sm text-slate-800">Frontière énergétique<select value={form.energyBoundary ?? ""} onChange={(e) => setField("energyBoundary", (e.target.value || null) as FormState["energyBoundary"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="">Inconnue / non mesurée</option><option value="IT_FULL">IT complète (IT_FULL)</option><option value="FACILITY">Site complet (FACILITY)</option><option value="LOCAL_WALL">Prise murale locale (LOCAL_WALL)</option></select></label>
          <label className="grid gap-1 text-sm text-slate-800">Preuve énergétique<select value={form.energyEvidence ?? ""} onChange={(e) => setField("energyEvidence", (e.target.value || null) as FormState["energyEvidence"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="">Inconnue</option><option value="MEASURED">Mesurée</option><option value="DECLARED">Déclarée</option><option value="ASSUMPTION">Hypothèse</option></select></label>
        </div>
      </details>
      <p className="mt-4 text-sm text-slate-600">Une valeur vide reste inconnue; zéro doit être saisi explicitement. Les coûts et forfaits ne sont pas estimés.</p>
      <div className="mt-5 flex flex-wrap gap-3"><button type="button" onClick={calculate} className="rounded-lg bg-rose-700 px-4 py-2 font-bold text-white hover:bg-rose-800">Calculer</button>{isSignedIn && estimate && ((hasDraftEstimate && selectedScenarioSourceId === "draft") || editingId) ? <button type="button" onClick={() => void save()} disabled={busy || !normalized || (!editingId && (!hasDraftEstimate || selectedScenarioSourceId !== "draft"))} className="rounded-lg border border-rose-700 px-4 py-2 font-bold text-rose-800 disabled:opacity-50">{busy ? "Enregistrement…" : editingId ? "Enregistrer la modification" : "Enregistrer dans mon espace privé"}</button> : null}{editingId ? <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm()); resetSimulation(); }} className="rounded-lg border border-slate-300 px-4 py-2 font-bold text-slate-700">Annuler la modification</button> : null}</div>
      {!isSignedIn && isLoaded && estimate ? <p className="mt-3 text-sm text-slate-700">Le calcul reste anonyme sur cette page. <a className="font-bold underline" href="/sign-in?redirect_url=%2Freports%3Ftab%3Dempreinte-ia">Connectez-vous pour enregistrer cette déclaration</a>.</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm font-semibold text-rose-800">{error}</p> : null}{message ? <p role="status" className="mt-3 text-sm font-semibold text-emerald-800">{message}</p> : null}
    </CmmCard>

    {estimate ? <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="personal-ai-results-title">
      <h2 id="personal-ai-results-title" className="text-xl font-black text-slate-950">Résultats qualifiés</h2>
      <p className="mt-2 text-sm text-slate-700">Qualité des données : <strong>{estimate.dataQuality}</strong>. Les valeurs NA sont indisponibles, jamais assimilées à zéro.</p>
      {scenarioMatrix ? <PersonalAiScenarioResults matrix={scenarioMatrix} selectedProfileId={scenarioProfileId} onProfileChange={setScenarioProfileId} isFrench={locale === "fr"} /> : <><dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{[["Énergie IT", estimate.physicalTotals.itEnergyKwh, "kWh"], ["Énergie site", estimate.physicalTotals.facilityEnergyKwh, "kWh"], ["Énergie murale locale", estimate.physicalTotals.localWallEnergyKwh ?? null, "kWh"], ["CO₂e opérationnel", estimate.physicalTotals.operationalKgCo2e, "kgCO₂e"], ["Eau directe", estimate.physicalTotals.directWaterLiters, "L"], ["Eau indirecte", estimate.physicalTotals.indirectWaterLiters, "L"], ["Eau totale", estimate.physicalTotals.totalWaterLiters, "L"], ["ACV partielle", estimate.physicalTotals.partialLcaKgCo2e, "kgCO₂e"]].map(([label, value, unit]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 font-bold tabular-nums text-slate-950">{number(value as number | null)} {unit}</dd></div>)}</dl><FrenchAnnualImpactComparison series={[{ label: { fr: "Cette estimation", en: "This estimate" }, amounts: estimate.educationalComparisonAmounts }]} isFrench={locale === "fr"} /><OpenAiDirectWaterReference estimate={estimate} isFrench={locale === "fr"} /><AiClimateContributionsPanel estimate={estimate} isFrench={locale === "fr"} /><details className="mt-4 rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-semibold">{locale === "fr" ? "Hypothèses et méthode de calcul" : "Assumptions and calculation method"}</summary><ScientificTraceDetails isFrench={locale === "fr"} trace={estimate.scientificTrace} /></details></>}
      <p className="mt-4 text-sm text-slate-700">{estimate.methodologyNotes.join(" ")}</p><p className="mt-2 text-xs text-slate-600">Méthode {estimate.methodologyTrace.version} · facteurs versionnés {estimate.version} · aucune compensation carbone ou hydrique revendiquée.</p>
      <ul aria-label={locale === "fr" ? "Sources scientifiques" : "Scientific sources"} className="mt-3 grid gap-1 text-sm">{estimate.methodologyTrace.sources.map((source) => { let url = false; try { const parsed = new URL(source); url = (parsed.protocol === "http:" || parsed.protocol === "https:") && !/\s/.test(source); } catch { /* Bibliographic citation, not a URL. */ } return <li key={source} className="break-words">{url ? <a className="text-rose-800 underline" href={source} target="_blank" rel="noreferrer">{source}</a> : <span>{source}</span>}</li>; })}</ul>
    </CmmCard> : null}

    {(estimate || visibleItems.some((item) => item.status === "ACTIVE")) ? <section className="grid gap-3" aria-labelledby="ai-collection-source-title">
      <label id="ai-collection-source-title" className="grid gap-1 text-sm font-semibold text-slate-800">Source unique pour le scénario de collecte
        <select value={selectedScenarioSourceId} onChange={(event) => setSelectedScenarioSourceId(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
          <option value="">Choisir une estimation sans les cumuler</option>
          {hasDraftEstimate ? <option value="draft">Estimation courante (non enregistrée)</option> : null}
          {visibleItems.filter((item) => item.status === "ACTIVE").map((item) => <option key={item.id} value={item.id}>{item.declaration.source} · {item.declaration.periodStartUtc?.slice(0, 10) ?? "période inconnue"} · {item.id.slice(0, 8)}</option>)}
        </select>
      </label>
      {scenarioEstimate && selectedScenarioSourceId !== "draft" ? <><OpenAiDirectWaterReference estimate={scenarioEstimate} isFrench={locale === "fr"} /><AiClimateContributionsPanel estimate={scenarioEstimate} isFrench={locale === "fr"} /></> : null}
      {scenarioEstimate ? <AiCollectionScenarioPanel carbonTargetKgCo2e={scenarioEstimate.physicalTotals.operationalKgCo2e} cloudEstimate={scenarioEstimate} sourceLabel={scenarioSourceLabel} isFrench /> : null}
    </section> : null}

    {isSignedIn ? (
      <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="personal-ai-history-title">
        <h2 id="personal-ai-history-title" className="text-xl font-black text-slate-950">Mes déclarations privées</h2>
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
          <p className="mt-3 text-sm text-slate-700">{visibleItems.length === 0 ? "Aucune déclaration enregistrée." : "Aucune déclaration ne correspond à ces filtres."}</p>
        ) : (
          <ul className="mt-4 grid gap-3">
            {historyItems.map((item) => (
              <li key={item.id} data-testid="personal-ai-declaration-row" data-declaration-id={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="font-bold text-slate-950">
                  {item.declaration.quickScenario
                    ? `Estimation rapide · ${item.declaration.quickScenario.chatbot === "OTHER" ? item.declaration.quickScenario.chatbotLabel : item.declaration.quickScenario.chatbot}`
                    : item.declaration.provider} · {item.declaration.periodStartUtc?.slice(0, 10) ?? "Période inconnue"}
                  {item.declaration.periodEndUtc ? ` – ${item.declaration.periodEndUtc.slice(0, 10)} UTC` : ""}
                  {" · "}{item.status === "ACTIVE" ? "Active" : "Exclue"}
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  CO₂e : {number(item.snapshot.physicalTotals.operationalKgCo2e)} kg · eau : {number(item.snapshot.physicalTotals.totalWaterLiters)} L · tokens : {number(item.declaration.tokens?.logicalTotal ?? null)}
                </p>
                <p className="mt-1 text-xs text-slate-600">Source : {item.declaration.source} · provenance : {item.declaration.provenance} · normalisation : {item.declaration.normalizationVersion} · méthode : {item.snapshot.methodologyTrace?.version ?? "NA"} · facteurs : {item.snapshot.version ?? "NA"}</p>
                <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer font-semibold">{locale === "fr" ? "Trace scientifique du snapshot enregistré" : "Scientific trace of the saved snapshot"}</summary><ScientificTraceDetails isFrench={locale === "fr"} trace={item.snapshot.scientificTrace} /></details>
                <PersonalAiRevisions declarationId={item.id} imported={Boolean(item.source_identity_hash)} />
                <div className="mt-3 flex flex-wrap gap-3 text-sm">
                  {item.source_identity_hash ? (
                    <span className="text-slate-700">Pour modifier ce relevé, réimportez la source.</span>
                  ) : (
                    <button type="button" className="font-bold text-rose-800 underline" onClick={() => {
                      if (item.declaration.quickScenario) {
                        window.dispatchEvent(new CustomEvent("personal-ai-edit-chat-scenario", { detail: item }));
                      } else {
                        resetSimulation();
                        setForm(formFromDraft(item.declaration)); setEditingId(item.id); setEstimate(item.snapshot); setScenarioMatrix(null);
                        setScenarioProfileId(item.declaration.scenarioSelection?.usageProfileId ?? "U2");
                        setScenarioPue(item.declaration.scenarioSelection ? String(item.declaration.scenarioSelection.pue) : "");
                        setScenarioPueQualification(item.declaration.scenarioSelection?.pueQualification ?? "ASSUMPTION");
                        setNativeReasoningLevel(item.declaration.scenarioSelection?.nativeReasoningLevel ?? "");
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
    ) : null}
  </div>;
}
