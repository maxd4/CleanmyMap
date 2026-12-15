"use client";

import { useEffect, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { OpenAiWaterQueryReference, OpenAiDirectWaterReference } from "./openai-water-reference";
import { AiClimateContributionsPanel } from "./ai-climate-contributions-panel";
import { PersonalAiModelSelection, aiProviderForPublisher, compatibleAiPublisher, type AiProfessionalProfile } from "./personal-ai-model-selection";
import { estimateQuickChatScenario, quickChatProviderFor, type QuickChatScenarioInput, type QuickChatScenarioResult } from "@/lib/environmental-impact-estimator/personal-ai-quick-scenario";
import type { PersonalAiDeclarationDraft, PersonalAiQuickScenario } from "@/lib/environmental-impact-estimator/personal-ai-usage-normalization";
import { PersonalAiResultCards } from "./personal-ai-result-cards";
import { AiWorkspaceOutput } from "./personal-ai-estimator-workspace";

type DeclarationRow = {
  id: string;
  declaration: Pick<PersonalAiDeclarationDraft, "periodStartUtc" | "periodEndUtc" | "provider" | "modelCanonical" | "modelReasoningLevel" | "applicationName" | "professionalProfile" | "execution" | "access"> & { quickScenario?: PersonalAiQuickScenario };
};

type FormState = Omit<QuickChatScenarioInput, "periodStart" | "periodEnd"> & { periodStart: string; periodEnd: string; periodUnknown: boolean };

function emptyForm(): FormState {
  return {
    chatbot: "UNKNOWN", chatbotLabel: null, accessMode: "UNKNOWN", frequency: "UNKNOWN", exchanges: null,
    questionCharacters: null, answerCharacters: null, imageUse: null, audioUse: null,
    periodStart: "", periodEnd: "", periodUnknown: true, hypotheticalRegion: "UNKNOWN", provider: "OTHER",
    modelCanonical: null, modelReasoningLevel: null, applicationName: null, professionalProfile: null, execution: "CLOUD", access: "UNKNOWN",
  };
}

function parseOptionalInteger(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : Number.NaN;
}

function asRequestDraft(result: QuickChatScenarioResult) {
  const declaration = { ...result.declaration };
  const tokens = { ...declaration.tokens };
  delete (declaration as Partial<typeof declaration>).normalizationVersion;
  delete (tokens as Partial<typeof tokens>).logicalTotal;
  return { ...declaration, tokens };
}

function fromSaved(row: DeclarationRow): FormState | null {
  const quick = row.declaration.quickScenario;
  if (!quick) return null;
  return {
    ...quick,
    provider: row.declaration.provider,
    modelCanonical: row.declaration.modelCanonical ?? null,
    modelReasoningLevel: row.declaration.modelReasoningLevel ?? null,
    applicationName: row.declaration.applicationName ?? null,
    professionalProfile: row.declaration.professionalProfile ?? null,
    execution: row.declaration.execution ?? "CLOUD",
    access: row.declaration.access ?? "UNKNOWN",
    periodStart: row.declaration.periodStartUtc?.slice(0, 10) ?? "",
    periodEnd: row.declaration.periodEndUtc?.slice(0, 10) ?? "",
    periodUnknown: false,
    hypotheticalRegion: "UNKNOWN",
  };
}

function number(value: number | null): string {
  return value === null ? "NA" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 6 }).format(value);
}

const CHATBOT_LABELS: Record<PersonalAiQuickScenario["chatbot"], string> = {
  CHATGPT: "ChatGPT", CLAUDE: "Claude", GEMINI: "Gemini", COPILOT: "Copilot", MISTRAL: "Mistral",
  PERPLEXITY: "Perplexity", OTHER: "Autre", UNKNOWN: "Non précisé",
};

const FREQUENCY_LABELS: Record<PersonalAiQuickScenario["frequency"], string> = {
  OCCASIONAL: "occasionnelle", WEEKLY: "environ une fois par semaine", SEVERAL_WEEKLY: "plusieurs fois par semaine",
  DAILY: "chaque jour", MULTIPLE_DAILY: "plusieurs fois par jour", UNKNOWN: "inconnue",
};

export function PersonalAiQuickScenarioClient({ isSignedIn, isLoaded, isFrench = true, unifiedAction = false }: { isSignedIn: boolean; isLoaded: boolean; isFrench?: boolean; unifiedAction?: boolean }) {
  const [form, setForm] = useState<FormState>(emptyForm);
  const [modelCreator, setModelCreator] = useState<string | null>(null);
  const [result, setResult] = useState<QuickChatScenarioResult | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const onEdit = (event: Event) => {
      const row = (event as CustomEvent<DeclarationRow>).detail;
      const saved = fromSaved(row);
      if (!saved) return;
      setForm(saved);
      setModelCreator(compatibleAiPublisher(saved.modelCanonical, saved.provider ?? "MANUAL"));
      setResult(null);
      setEditingId(row.id);
      setError("");
      setMessage("");
    };
    window.addEventListener("personal-ai-edit-chat-scenario", onEdit);
    return () => window.removeEventListener("personal-ai-edit-chat-scenario", onEdit);
  }, []);

  function setField<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [field]: value }));
    setResult(null);
  }

  function calculate() {
    setError("");
    setMessage("");
    try {
      const { periodUnknown, ...values } = form;
      setResult(estimateQuickChatScenario({ ...values, periodStart: periodUnknown ? null : form.periodStart || null, periodEnd: periodUnknown ? null : form.periodEnd || null }));
    } catch (cause) {
      setResult(null);
      setError(cause instanceof Error ? cause.message : "Vérifiez les informations saisies.");
    }
  }

  async function save() {
    if (!isSignedIn || !result) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(editingId ? `/api/personal-ai/declarations/${editingId}` : "/api/personal-ai/declarations", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? { declaration: asRequestDraft(result) } : asRequestDraft(result)),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Enregistrement indisponible.");
      setEditingId(null);
      setMessage("Scénario enregistré dans votre espace privé comme activité déclarée.");
      window.dispatchEvent(new Event("personal-ai-chat-scenario-saved"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enregistrement indisponible.");
    } finally {
      setBusy(false);
    }
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm());
    setModelCreator(null);
    setResult(null);
    setError("");
    setMessage("");
  }

  return <div className="grid gap-6">
    <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby={unifiedAction ? undefined : "personal-ai-quick-title"} aria-label={unifiedAction ? (isFrench ? "Modèle et utilisation" : "Model and usage") : undefined}>
      {!unifiedAction && <><p className="text-sm font-bold uppercase tracking-wide text-rose-700">Sans facture ni tokens</p><h2 id="personal-ai-quick-title" className="mt-1 text-xl font-black text-slate-950">Estimation rapide</h2><p className="mt-2 max-w-3xl text-sm text-slate-700">Décrivez votre usage sans prompt ni compte fournisseur. Les longueurs restent des caractères visibles déclarés; elles ne sont pas converties en tokens.</p></>}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <PersonalAiModelSelection locale={isFrench ? "fr" : "en"} compact={unifiedAction} environment={form.execution ?? "CLOUD"} publisher={modelCreator ?? compatibleAiPublisher(form.modelCanonical, form.provider ?? quickChatProviderFor(form.chatbot))} modelId={form.modelCanonical ?? ""} access={form.access ?? "UNKNOWN"} reasoning={form.modelReasoningLevel ?? ""} applicationName={form.applicationName ?? ""} professionalProfile={(form.professionalProfile ?? "") as AiProfessionalProfile | ""} onEnvironment={(execution) => { setField("execution", execution); setField("access", execution === "LOCAL" ? "LOCAL_OWNED" : "UNKNOWN"); }} onPublisher={setModelCreator} onModel={(modelId) => { setField("modelCanonical", modelId || null); if (modelId) { const publisher = compatibleAiPublisher(modelId, "MANUAL"); setModelCreator(publisher); setField("provider", aiProviderForPublisher(publisher)); } else { setField("provider", quickChatProviderFor(form.chatbot)); } setField("modelReasoningLevel", null); }} onAccess={(access) => setField("access", access)} onReasoning={(value) => setField("modelReasoningLevel", value || null)} onApplicationName={(value) => setField("applicationName", value || null)} onProfessionalProfile={(value) => setField("professionalProfile", value || null)} />
        <label className="grid gap-1 text-sm text-slate-800">Chatbot
          <select value={form.chatbot} onChange={(event) => {
            const chatbot = event.target.value as FormState["chatbot"];
            setField("chatbot", chatbot);
            if (!form.modelCanonical) setField("provider", quickChatProviderFor(chatbot));
            if (chatbot !== "OTHER") setField("chatbotLabel", null);
          }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
            <option value="UNKNOWN">{isFrench ? "Je ne sais pas" : "I don’t know"}</option><option value="CHATGPT">ChatGPT</option><option value="CLAUDE">Claude</option><option value="GEMINI">Gemini</option><option value="COPILOT">Copilot</option><option value="MISTRAL">Mistral</option><option value="PERPLEXITY">Perplexity</option><option value="OTHER">{isFrench ? "Autre" : "Other"}</option>
          </select>
        </label>
        {form.chatbot === "OTHER" ? <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Nom du chatbot (facultatif)" : "Chatbot name (optional)"}
          <input maxLength={80} value={form.chatbotLabel ?? ""} onChange={(event) => setField("chatbotLabel", event.target.value || null)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" />
        </label> : null}
        <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Fréquence approximative" : "Approximate frequency"}
          <select value={form.frequency} onChange={(event) => setField("frequency", event.target.value as FormState["frequency"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
            <option value="UNKNOWN">{isFrench ? "Je ne sais pas" : "I don’t know"}</option><option value="OCCASIONAL">{isFrench ? "Occasionnelle" : "Occasional"}</option><option value="WEEKLY">{isFrench ? "Environ une fois par semaine" : "About once a week"}</option><option value="SEVERAL_WEEKLY">{isFrench ? "Plusieurs fois par semaine" : "Several times a week"}</option><option value="DAILY">{isFrench ? "Chaque jour" : "Every day"}</option><option value="MULTIPLE_DAILY">{isFrench ? "Plusieurs fois par jour" : "Several times a day"}</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Nombre d’échanges sur cette période (facultatif)" : "Number of exchanges in this period (optional)"}
          <input type="number" min="0" step="1" value={form.exchanges ?? ""} onChange={(event) => setField("exchanges", parseOptionalInteger(event.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" />
        </label>
        <details open={unifiedAction ? undefined : true} className="rounded-lg border border-slate-200 p-3 sm:col-span-2">
        <summary className="cursor-pointer font-semibold text-slate-900">{isFrench ? "Période et paramètres avancés" : "Period and advanced settings"}</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm text-slate-800"><input type="checkbox" checked={form.periodUnknown} onChange={(event) => {
          setField("periodUnknown", event.target.checked);
          if (event.target.checked) { setField("periodStart", ""); setField("periodEnd", ""); }
        }} /> {isFrench ? "Je ne sais pas la période" : "I don’t know the period"}
        </label>
        <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Début de l’activité (UTC, inclus)" : "Period start (UTC, inclusive)"}
          <input type="date" disabled={form.periodUnknown} value={form.periodStart} onChange={(event) => { setField("periodStart", event.target.value); setField("periodUnknown", false); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950 disabled:bg-slate-100" />
        </label>
        <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Fin de période (UTC, exclue)" : "Period end (UTC, exclusive)"}
          <input type="date" disabled={form.periodUnknown} value={form.periodEnd} onChange={(event) => { setField("periodEnd", event.target.value); setField("periodUnknown", false); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950 disabled:bg-slate-100" />
        </label>
        <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Longueur habituelle d’une question, en caractères (facultatif)" : "Typical question length, in characters (optional)"}
          <input type="number" min="0" max="1000000" step="1" value={form.questionCharacters ?? ""} onChange={(event) => setField("questionCharacters", parseOptionalInteger(event.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" />
        </label>
        <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Longueur habituelle d’une réponse, en caractères (facultatif)" : "Typical answer length, in characters (optional)"}
          <input type="number" min="0" max="1000000" step="1" value={form.answerCharacters ?? ""} onChange={(event) => setField("answerCharacters", parseOptionalInteger(event.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" />
        </label>
        <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Offre utilisée (n’influence pas le calcul énergétique)" : "Plan used (does not affect energy calculation)"}
          <select value={form.accessMode} onChange={(event) => setField("accessMode", event.target.value as FormState["accessMode"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
            <option value="UNKNOWN">{isFrench ? "Je ne sais pas" : "I don’t know"}</option><option value="FREE">{isFrench ? "Gratuite" : "Free"}</option><option value="SUBSCRIPTION">{isFrench ? "Abonnement" : "Subscription"}</option>
          </select>
        </label>
        {(["imageUse", "audioUse"] as const).map((field) => <label key={field} className="grid gap-1 text-sm text-slate-800">{field === "imageUse" ? (isFrench ? "Utilisation d’images" : "Image use") : (isFrench ? "Utilisation audio" : "Audio use")}
          <select value={form[field] === null ? "UNKNOWN" : form[field] ? "YES" : "NO"} onChange={(event) => setField(field, event.target.value === "UNKNOWN" ? null : event.target.value === "YES")} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
            <option value="UNKNOWN">{isFrench ? "Je ne sais pas" : "I don’t know"}</option><option value="YES">{isFrench ? "Oui, non quantifiable ici" : "Yes, not quantifiable here"}</option><option value="NO">{isFrench ? "Non" : "No"}</option>
          </select>
        </label>)}
        <label className="grid gap-1 text-sm text-slate-800">{isFrench ? "Simulation régionale séparée (hypothétique)" : "Separate regional simulation (hypothetical)"}
          <select value={form.hypotheticalRegion} onChange={(event) => setField("hypotheticalRegion", event.target.value as FormState["hypotheticalRegion"])} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
            <option value="UNKNOWN">{isFrench ? "Aucune région hypothétique" : "No hypothetical region"}</option><option value="FR">France — simulation</option><option value="US">{isFrench ? "États-Unis — simulation" : "United States — simulation"}</option>
          </select>
        </label>
        </div>
        </details>
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" onClick={calculate} className="rounded-lg bg-rose-700 px-4 py-2 font-semibold text-white hover:bg-rose-800">{unifiedAction ? (isFrench ? "Calculer" : "Calculate") : (isFrench ? "Calculer sans compte" : "Calculate without an account")}</button>
        {isSignedIn && result && result.declaration.periodStartUtc !== null ? <button type="button" onClick={() => void save()} disabled={busy} className="rounded-lg border border-rose-700 px-4 py-2 font-bold text-rose-800 disabled:opacity-50">{busy ? "Enregistrement…" : editingId ? "Enregistrer la modification" : "Enregistrer mon scénario"}</button> : null}
        {editingId ? <button type="button" onClick={cancelEdit} className="rounded-lg border border-slate-300 px-4 py-2 font-bold text-slate-700">Annuler la modification</button> : null}
      </div>
      {!isSignedIn && isLoaded && result && result.declaration.periodStartUtc !== null ? <p className="mt-3 text-sm text-slate-700">Le calcul reste anonyme. <a className="font-bold underline" href="/sign-in?redirect_url=%2Freports%3Ftab%3Dempreinte-ia">Connectez-vous pour enregistrer ce scénario privé</a>.</p> : null}
      {!isSignedIn && isLoaded && result && result.declaration.periodStartUtc === null ? <p className="mt-3 text-sm text-slate-700">La période est inconnue; le calcul reste anonyme et cette activité ne peut pas encore être enregistrée.</p> : null}
      {isSignedIn && result && result.declaration.periodStartUtc === null ? <p className="mt-3 text-sm text-slate-700">La période est inconnue; ce scénario reste anonyme et ne peut pas encore être enregistré.</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm font-semibold text-rose-800">{error}</p> : null}
      {message ? <p role="status" className="mt-3 text-sm font-semibold text-emerald-800">{message}</p> : null}
    </CmmCard>

    <AiWorkspaceOutput>{result ? <>
      <PersonalAiResultCards locale={isFrench ? "fr" : "en"} energyKwh={result.personalEstimate.physicalTotals.facilityEnergyKwh} carbonKg={result.personalEstimate.physicalTotals.operationalKgCo2e} waterLiters={result.personalEstimate.physicalTotals.totalWaterLiters} method="generic" methodLabel={isFrench ? "Scénario générique qualifié" : "Qualified generic scenario"} fallbackReason={isFrench ? "Les échanges déclarés ne révèlent pas les tokens ni l’infrastructure." : "Declared exchanges do not reveal token counts or infrastructure."}/>
      <section className="rounded-2xl border border-sky-300 bg-sky-50 p-4" aria-label={isFrench ? "Équivalence en collecte de déchets" : "Waste collection equivalence"}><h3 className="text-lg font-bold text-sky-950">{isFrench ? "Équivalence en collecte de déchets" : "Waste collection equivalence"}</h3><p className="mt-2 text-sm text-sky-950">{isFrench ? "Indisponible : le scénario générique ne fournit pas de cible carbone qualifiée. Cette comparaison ne constitue pas une compensation environnementale." : "Unavailable: the generic scenario does not provide a qualified carbon target. This comparison is not an environmental offset."}</p></section>
      <details className="rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-semibold">{isFrench ? "Interpréter ce résultat · simulation de référence et détails" : "Interpret this result · reference simulation and details"}</summary>
      <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="personal-ai-quick-activity-title">
        <h3 id="personal-ai-quick-activity-title" className="text-lg font-black text-slate-950">Votre activité déclarée</h3>
        <p className="mt-2 text-sm text-slate-700">Chatbot : {result.declaration.quickScenario?.chatbot === "OTHER" ? result.declaration.quickScenario.chatbotLabel : CHATBOT_LABELS[result.declaration.quickScenario?.chatbot ?? "UNKNOWN"]} · offre : {result.declaration.quickScenario?.accessMode === "FREE" ? "gratuite" : result.declaration.quickScenario?.accessMode === "SUBSCRIPTION" ? "abonnement" : "inconnue"} · fréquence : {FREQUENCY_LABELS[result.declaration.quickScenario?.frequency ?? "UNKNOWN"]}.</p>
        <p className="mt-1 text-sm text-slate-700">Période UTC : {result.declaration.periodStartUtc?.slice(0, 10) ?? "inconnue"}{result.declaration.periodEndUtc ? ` – ${result.declaration.periodEndUtc.slice(0, 10)} (fin exclue)` : ""} · {result.declaration.quickScenario?.exchanges === null ? "nombre d’échanges inconnu" : `${number(result.declaration.quickScenario?.exchanges ?? null)} échanges déclarés`} · questions : {number(result.declaration.quickScenario?.questionCharacters ?? null)} caractères · réponses : {number(result.declaration.quickScenario?.answerCharacters ?? null)} caractères.</p>
        <p className="mt-2 text-xs text-slate-600">{isFrench ? "Le modèle, son créateur, l’application et le profil sont des métadonnées déclarées. Cette estimation rapide reste générique et ne qualifie pas l’architecture sélectionnée." : "Model, creator, application and profile are declared metadata. This quick estimate remains generic and does not qualify the selected architecture."}</p>
        <p className="mt-3 text-sm font-semibold text-slate-800">Énergie attribuable à cette activité : {number(result.personalEstimate.physicalTotals.facilityEnergyKwh)} kWh. CO₂e et eau : NA. Les longueurs visibles ne révèlent ni les tokens réellement traités, ni le contexte caché, ni le matériel ou sa région.</p>
        <p className="mt-2 text-xs text-slate-600">Les usages d’image ({result.declaration.quickScenario?.imageUse === null ? "inconnu" : result.declaration.quickScenario?.imageUse ? "déclaré" : "aucun déclaré"}) et d’audio ({result.declaration.quickScenario?.audioUse === null ? "inconnu" : result.declaration.quickScenario?.audioUse ? "déclaré" : "aucun déclaré"}) restent séparés et non quantifiés. Source : déclaration utilisateur; statut physique : non calculable.</p>
      </CmmCard>

      <OpenAiWaterQueryReference count={result.declaration.quickScenario?.exchanges ?? null} region={result.referenceSimulation.region} isFrench={isFrench} />
      <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="personal-ai-reference-simulation-title">
        <h3 id="personal-ai-reference-simulation-title" className="text-lg font-black text-slate-950">Simulation indépendante : 1 million de tokens hypothétiques</h3>
        <p className="mt-2 text-sm text-slate-700">Cette simulation n’est pas déduite de vos échanges et ne représente pas votre consommation. Les scénarios bas, central et haut sont des sensibilités, pas des bornes garanties. Région de la simulation : {result.referenceSimulation.region === "UNKNOWN" ? "inconnue — aucune hypothèse géographique" : `${result.referenceSimulation.region} — hypothèse choisie`}.</p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">{result.referenceSimulation.scenarios.map(({ scenario, factorId, factorVersion, estimate }) => <div key={scenario} className="rounded-xl border border-slate-200 bg-white p-3"><dt className="font-bold capitalize text-slate-950">{scenario}</dt><dd className="mt-2 text-sm text-slate-700">Énergie site : {number(estimate.physicalTotals.facilityEnergyKwh)} kWh<br />CO₂e opérationnel : {number(estimate.physicalTotals.operationalKgCo2e)} kg<br />Eau directe : {number(estimate.physicalTotals.directWaterLiters)} L<br />Eau indirecte : {number(estimate.physicalTotals.indirectWaterLiters)} L</dd><dd className="mt-2 text-xs text-slate-600">Facteur {factorId}@{factorVersion}; méthode {estimate.methodologyTrace.version}.</dd></div>)}</dl>
        {result.referenceSimulation.scenarios.filter(({ scenario }) => scenario === "low").map(({ estimate }) => <OpenAiDirectWaterReference key="low" estimate={estimate} isFrench={isFrench} />)}
        {result.referenceSimulation.scenarios.filter(({ scenario }) => scenario === "central").map(({ estimate }) => <AiClimateContributionsPanel key="central" estimate={estimate} isFrench={isFrench} />)}
        <p className="mt-3 text-xs text-slate-600">Les émissions dépendent uniquement de la région hypothétique et des facteurs disponibles; toute région ou tout facteur inconnu conserve le résultat correspondant à NA. Aucune conformité EcoLogits ni compensation n’est revendiquée.</p>
      </CmmCard>
      </details>
    </> : null}</AiWorkspaceOutput>
  </div>;
}
