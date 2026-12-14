"use client";

import { useMemo, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { PersonalAiScenarioResults } from "@/components/reports/personal-ai-scenario-results";
import { estimatePersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { AI_MODEL_REASONING_CONTROLS, findAiModelSelection, listAiModelSelections } from "@/lib/environmental-impact-estimator/model-catalog";
import { AiCollectionScenarioPanel } from "./ai-collection-scenario-panel";
import { PersonalAiMethodTabs } from "@/components/reports/personal-ai-method-tabs";

type Props = { isFrench: boolean };
type RegionChoice = "FR_2025" | "US_PROXY" | "UNKNOWN";
type MatrixResult = { matrix: ReturnType<typeof estimatePersonalAiScenarioMatrix>; error: null } | { matrix: null; error: string };
const models = listAiModelSelections();

export function AiFootprintMethodologySection({ isFrench }: Props) {
  return <PersonalAiMethodTabs isFrench={isFrench} ecoContent={<EcoLogitsMethodologySection isFrench={isFrench} />} />;
}

function EcoLogitsMethodologySection({ isFrench }: Props) {
  const [regionChoice, setRegionChoice] = useState<RegionChoice>("FR_2025");
  const [modelId, setModelId] = useState("");
  const [totalTokens, setTotalTokens] = useState("1000000");
  const [inputTokens, setInputTokens] = useState("");
  const [outputTokens, setOutputTokens] = useState("");
  const [requestCount, setRequestCount] = useState("");
  const [pue, setPue] = useState("1.15");
  const [nativeReasoningLevel, setNativeReasoningLevel] = useState("");
  const [profileId, setProfileId] = useState("U2");
  const [includeArchitectureHypotheses, setIncludeArchitectureHypotheses] = useState(false);
  const fr = isFrench;
  const selectedModel = findAiModelSelection(modelId);
  const reasoningControl = AI_MODEL_REASONING_CONTROLS.find((control) => control.modelId === selectedModel?.id);
  const matrixResult = useMemo<MatrixResult>(() => {
    const invalid = (value: string, label: string, optional = false): number | null => {
      if (!value.trim()) {
        if (optional) return null;
        throw new Error(fr ? `${label}: valeur requise.` : `${label}: value is required.`);
      }
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(fr
        ? `${label}: saisissez un entier sûr non négatif.`
        : `${label}: enter a non-negative safe integer.`);
      return parsed;
    };
    try {
    const region = regionChoice === "FR_2025" ? "FR" : regionChoice === "US_PROXY" ? "US" : "UNKNOWN";
    const total = invalid(totalTokens, fr ? "Total de tokens" : "Total tokens");
    if (total === null) throw new Error(fr ? "Total de tokens: valeur requise." : "Total tokens: value is required.");
    const input = invalid(inputTokens, fr ? "Tokens d’entrée" : "Input tokens", true);
    const output = invalid(outputTokens, fr ? "Tokens de sortie" : "Output tokens", true);
    const requests = invalid(requestCount, fr ? "Nombre de requêtes" : "Request count", true);
    const pueValue = pue.trim() ? Number(pue) : Number.NaN;
    if (!Number.isFinite(pueValue) || pueValue < 1 || pueValue > 5) throw new Error(fr ? "Le PUE doit être compris entre 1 et 5." : "PUE must be between 1 and 5.");
    if (input !== null && output !== null && input + output !== total) throw new Error(fr ? "Les tokens d’entrée et de sortie doivent égaler le total déclaré." : "Input and output tokens must equal the declared total.");
    if ((input !== null && input > total) || (output !== null && output > total)) throw new Error(fr ? "Une ventilation ne peut pas dépasser le total déclaré." : "A token split cannot exceed the declared total.");
    if (requests === 0 && total > 0) throw new Error(fr ? "Une activité positive exige au moins une requête." : "Positive activity requires at least one request.");
    const selected = findAiModelSelection(modelId);
    const control = AI_MODEL_REASONING_CONTROLS.find((item) => item.modelId === selected?.id);
    return { matrix: estimatePersonalAiScenarioMatrix({
      input: {
        ...(modelId ? { modelId } : {}),
        textUsage: { totalTokens: total, inputTokens: input, outputTokens: output },
        requestCount: requests,
        region,
        pue: pueValue,
        ...(region === "FR" ? { electricityFactorId: "electricity-fr-rte-consumption-2025" } : {}),
      },
      nativeReasoningSetting: selected && control && nativeReasoningLevel ? {
        value: nativeReasoningLevel, provider: selected.publisher, modelId: selected.id,
        source: control.source, qualification: "DOCUMENTED",
      } : undefined,
      includeArchitectureHypotheses,
    }), error: null };
    } catch (error) {
      return { matrix: null, error: error instanceof Error ? error.message : (fr ? "Saisie invalide." : "Invalid input.") };
    }
  }, [fr, includeArchitectureHypotheses, inputTokens, modelId, nativeReasoningLevel, outputTokens, pue, regionChoice, requestCount, totalTokens]);
  const matrix = matrixResult.matrix;
  const scenarios = matrix ? matrix.cases.filter((item) => item.hosting.id === matrix.cases[0]?.hosting.id) : [];
  const selectedScenario = scenarios.find((item) => item.usageProfile.id === profileId) ?? scenarios[0];
  const central = selectedScenario?.results.central;
  const formattedTokens = totalTokens.trim() && Number.isFinite(Number(totalTokens))
    ? new Intl.NumberFormat(fr ? "fr-FR" : "en-US").format(Number(totalTokens))
    : fr ? "tokens inconnus" : "unknown tokens";
  const labels = fr
    ? { title: "Mon empreinte IA : scénario de référence", intro: "Saisissez les volumes connus ou gardez une ventilation hypothétique. Les champs facultatifs n’empêchent pas le calcul; les inconnues restent indisponibles.", energy: "Volume total de tokens", input: "Tokens d’entrée (si connus)", output: "Tokens de sortie (si connus)", requests: "Nombre de requêtes (si connu)", model: "Modèle et version du référentiel canonique", region: "Scénario géographique", pue: "PUE déclaré ou hypothétique", low: "Bas", central: "Central", high: "Haut", fr2025: "France 2025 (RTE, consommation)", us: "États-Unis (proxy 2024)", unknown: "Région inconnue", profile: "Profil d’usage", generic: "Modèle inconnu · scénario générique historique", source: "Les valeurs sont des sensibilités, non un intervalle de confiance statistique. Une région inconnue conserve le carbone et l’eau indirecte à NA." }
    : { title: "My AI footprint: reference scenario", intro: "Enter known volumes or keep a hypothetical split. Optional fields do not block calculation; unknown values remain unavailable.", energy: "Total tokens", input: "Input tokens (if known)", output: "Output tokens (if known)", requests: "Request count (if known)", model: "Model and version from the canonical reference", region: "Geographic scenario", pue: "Declared or hypothetical PUE", low: "Low", central: "Central", high: "High", fr2025: "France 2025 (RTE, consumption)", us: "United States (2024 proxy)", unknown: "Unknown region", profile: "Usage profile", generic: "Unknown model · historical generic scenario", source: "Values are sensitivities, not a statistical confidence interval. Unknown region keeps carbon and indirect water NA." };

  return <section aria-labelledby="ai-footprint-methodology-title" className="scroll-mt-28">
    <CmmCard as="article" tone="slate" variant="glass" size="lg" className="border-rose-200/20">
      <h2 id="ai-footprint-methodology-title" className="text-xl font-black text-slate-900">{labels.title}</h2>
      <p className="mt-2 max-w-4xl cmm-text-body cmm-text-primary">{labels.intro}</p>
      <p className="mt-3 text-sm"><a href="/reports?tab=empreinte-ia" className="font-bold text-rose-800 underline underline-offset-4">{fr ? "Déclarer et estimer mon usage IA" : "Declare and estimate my AI usage"}</a></p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm text-slate-800">{labels.model}<select value={modelId} onChange={(event) => { setModelId(event.target.value); setNativeReasoningLevel(""); setProfileId("U2"); }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="">{labels.generic}</option>{models.map((model) => <option key={model.id} value={model.id}>{model.name} · {model.publisher} · {model.version}</option>)}</select></label>
        <label className="grid gap-1 text-sm text-slate-800">{labels.energy}<input type="number" min="0" step="1" value={totalTokens} onChange={(event) => setTotalTokens(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
        <label className="grid gap-1 text-sm text-slate-800">{labels.input}<input type="number" min="0" step="1" value={inputTokens} onChange={(event) => setInputTokens(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
        <label className="grid gap-1 text-sm text-slate-800">{labels.output}<input type="number" min="0" step="1" value={outputTokens} onChange={(event) => setOutputTokens(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
        <label className="grid gap-1 text-sm text-slate-800">{labels.requests}<input type="number" min="1" step="1" value={requestCount} onChange={(event) => setRequestCount(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
        <label className="grid gap-1 text-sm text-slate-800">{labels.pue}<input type="number" min="1" max="5" step="0.01" value={pue} onChange={(event) => setPue(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
        <label className="grid gap-1 text-sm text-slate-800">{labels.region}<select value={regionChoice} onChange={(event) => setRegionChoice(event.target.value as RegionChoice)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="FR_2025">{labels.fr2025}</option><option value="US_PROXY">{labels.us}</option><option value="UNKNOWN">{labels.unknown}</option></select></label>
        {reasoningControl && <label className="grid gap-1 text-sm text-slate-800">{fr ? "Niveau natif de raisonnement" : "Native reasoning level"}<select value={nativeReasoningLevel} onChange={(event) => setNativeReasoningLevel(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="">{fr ? "Non renseigné" : "Not provided"}</option>{reasoningControl.levels.map((level) => <option key={level} value={level}>{level}</option>)}</select></label>}
      </div>
      <label className="mt-4 flex max-w-3xl items-start gap-2 text-sm text-slate-800"><input type="checkbox" checked={includeArchitectureHypotheses} onChange={(event) => setIncludeArchitectureHypotheses(event.target.checked)} className="mt-1 accent-rose-700" /><span>{fr ? "Inclure la simulation de sensibilité architecturale CMM" : "Include the CMM architecture sensitivity simulation"}<span className="mt-1 block text-xs text-slate-600">{fr ? "Optionnel : active les centres arithmétiques EcoLogits et hypothèses CMM documentés pour cette simulation seulement. Ce ne sont ni des médianes statistiques ni des faits fournisseur; les déclarations et recalculs historiques gardent le repli générique." : "Optional: enables documented EcoLogits arithmetic centers and CMM hypotheses for this simulation only. They are not statistical medians or provider facts; declarations and historical recalculations keep the generic fallback."}</span></span></label>
      <p className="mt-3 text-xs text-slate-600">{labels.source} {matrix?.nativeReasoningSetting ? (fr ? "L’effort natif est documenté et n’applique aucun multiplicateur énergétique." : "Native effort is documented and applies no energy multiplier.") : ""}</p>
      {matrixResult.error ? <p role="alert" className="mt-3 text-sm font-semibold text-rose-800">{matrixResult.error}</p> : null}
      {matrix && selectedScenario && <PersonalAiScenarioResults matrix={matrix} selectedProfileId={profileId} onProfileChange={setProfileId} isFrench={fr} />}
      <ul aria-label={fr ? "Sources du scénario" : "Scenario sources"} className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-rose-700">
        <li><a href="https://analysesetdonnees.rte-france.com/bilan-electrique-2025/emissions" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4" aria-describedby="cmm-new-tab-hint">RTE 2025</a></li>
        <li><a href="https://www.epa.gov/egrid" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4" aria-describedby="cmm-new-tab-hint">EPA eGRID</a></li>
        <li><a href="https://ecologits.ai" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4" aria-describedby="cmm-new-tab-hint">EcoLogits · DAG officiel</a></li>
      </ul>
      <p className="mt-4 text-sm text-slate-700">{fr ? "Les comparables ne sont retenus qu’avec équivalence documentée et pondération justifiée. Aucun impact IA estimé ne constitue une compensation de la pollution ou de la collecte." : "Comparable models are used only with documented equivalence and justified weighting. No estimated AI impact constitutes compensation for pollution or cleanup."}</p>
    </CmmCard>
    <div className="mt-6">
      <AiCollectionScenarioPanel carbonTargetKgCo2e={matrix ? central?.physicalTotals.operationalKgCo2e ?? null : null} cloudEstimate={central} sourceLabel={`${modelId || "scénario générique"} · ${profileId} · ${formattedTokens} tokens hypothétiques · ${regionChoice}`} isFrench={fr} />
    </div>
  </section>;
}
