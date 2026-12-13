"use client";
import { useState } from "react";
import { AiCollectionScenarioPanel } from "@/components/learn/ai-collection-scenario-panel";
import { CACHE_ENERGY_REFERENCE, CONTEXT_SENSITIVITIES, emptyCacheComponents, estimateCacheGpuEnergy } from "@/lib/environmental-impact-estimator/cleanmymap-cache-energy";
import { estimateUnsplitTokens, projectRegionalCacheEnergy, type CacheInfrastructure, type CacheRegion } from "@/lib/environmental-impact-estimator/cleanmymap-cache-regional";
import { sumTokenSplits, type TokenSplit } from "@/lib/environmental-impact-estimator/cleanmymap-token-split";
import { resolveHybridModelConfiguration } from "@/lib/environmental-impact-estimator/cleanmymap-request-usage";

export type CacheGroup = { split: TokenSplit; requests: number | null; model: string | null };
export type CacheSimulationInput = { groups: readonly CacheGroup[]; totalOnly?: never } | { totalOnly: number; groups?: never };
const optional = (s: string) => s.trim() === "" ? null : Number(s);
function compute(input: CacheSimulationInput, infra: CacheInfrastructure, context: number) {
  if (input.totalOnly !== undefined) return { physical: estimateUnsplitTokens(input.totalOnly, "central", infra), details: null };
  const resolved = input.groups.map(group => ({ group, configuration: resolveHybridModelConfiguration(group.model, null) }));
  if (resolved.some(item => item.configuration === null)) throw new Error("MODEL_ARCHITECTURE_UNAVAILABLE");
  const parts = resolved.map(({ group, configuration }) => estimateCacheGpuEnergy({ ...group, ...configuration!, assumedContext: context, importedAccelerator: "GH200" }));
  const aggregate = parts.reduce((s, p) => {
    for (const key of Object.keys(s) as (keyof typeof s)[]) s[key] += p[key];
    return s;
  }, { ...emptyCacheComponents() } as { -readonly [K in keyof ReturnType<typeof emptyCacheComponents>]: number });
  const gpuJ = parts.reduce((s, p) => s + p.gpuJ, 0);
  return { physical: projectRegionalCacheEnergy(gpuJ, aggregate.serverJ, infra), details: { ...aggregate, gpuJ,
    hypothetical: parts.some(p => p.contextQualification === "HYPOTHETICAL_REQUEST_COUNT"),
    uniform: parts.some(p => p.contextQualification === "UNIFORM_AGGREGATE_PROXY"),
    outsideSize: parts.some(p => p.extrapolations.parameterSize),
    outsideContext: parts.some(p => p.extrapolations.contextLength),
    outsideArchitecture: parts.some(p => p.extrapolations.architecture),
    outsideHardware: parts.some(p => p.extrapolations.hardware),
    kvFits: parts.every(p => p.memoryCapacity.referenceBatchFits),
    maxKvAtBatch: Math.max(...parts.map(p => p.memoryCapacity.kvCacheBytesAtReferenceBatch)),
    requests: parts.reduce((n, p) => n + p.requests, 0) } };
}
export function PersonalAiCacheResults({ input, isFrench, provenance }: { input: CacheSimulationInput; isFrench: boolean; provenance: string }) {
  const fr = isFrench;
  const [region, setRegion] = useState<CacheRegion>("UNKNOWN");
  const [pue, setPue] = useState("1.20");
  const [wue, setWue] = useState("");
  const [context, setContext] = useState("68000");
  const [collection, setCollection] = useState(false);
  const format = (v: number | null, unit = "") => v === null ? "NA" : `${new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 5 }).format(v)}${unit ? ` ${unit}` : ""}`;
  const infra = { region, pue: optional(pue), wue: optional(wue) };
  let result: ReturnType<typeof compute> | null = null;
  let alternatives: { label: string; value: number | null }[] = [];
  try {
    result = compute(input, infra, Number(context));
    alternatives = input.totalOnly !== undefined
      ? (["low", "central", "high"] as const).map((level,i) => ({ label: (fr ? ["Bas", "Central", "Haut"] : ["Low", "Central", "High"])[i]!, value: estimateUnsplitTokens(input.totalOnly!, level, infra).facilityEnergyKwh }))
      : input.groups.some(group => group.requests === null) ? CONTEXT_SENSITIVITIES.map(c => ({ label: `${format(c)} ${fr ? "tokens/requête" : "tokens/request"}`, value: compute(input, infra, c).physical.facilityEnergyKwh })) : [];
  } catch { result = null; }
  const split = input.groups ? sumTokenSplits(input.groups.map(g => g.split)) : null;
  const physical = result?.physical;
  const details = result?.details;
  return <section className="space-y-3 border-t pt-3" aria-label={fr ? "Estimation CleanMyMap" : "CleanMyMap estimate"}>
    <p className="text-sm font-semibold">{provenance}</p>
    <p className="text-xs text-slate-700">{split ? (fr ? "Scénario de référence GH200 explicite · moteur analytique cache-aware de Vartziotis et al. · dimensions et attention compatibles exigées · résultats exploratoires, non mesurés." : "Explicit GH200 reference scenario · Vartziotis cache-aware analytical model · compatible documented dimensions and attention required · exploratory, not measured.") : (fr ? "Référence générique historique, sans effet du cache." : "Historical generic reference, without cache effects.")}</p>
    <div className="grid gap-2 sm:grid-cols-2 text-sm">
      <label className="grid gap-1">{fr ? "Région d'inférence" : "Inference region"}<select value={region} className="rounded border p-2" onChange={event => setRegion(event.target.value === "FR" ? "FR" : event.target.value === "US" ? "US" : "UNKNOWN")}><option value="UNKNOWN">{fr ? "Inconnue" : "Unknown"}</option><option value="FR">France · RTE 2025</option><option value="US">USA · proxy 2024</option></select></label>
      {input.groups?.some(group => group.requests === null) && <label className="grid gap-1">{fr ? "Contexte moyen supposé" : "Assumed mean context"}<select className="rounded border p-2" value={context} onChange={event => setContext(event.target.value)}>{CONTEXT_SENSITIVITIES.map(c => <option key={c} value={c}>{format(c)} tokens</option>)}</select></label>}
    </div>
    <details className="text-sm"><summary className="cursor-pointer font-medium">{fr ? "Hypothèses infrastructure" : "Infrastructure assumptions"}</summary><div className="grid gap-2 sm:grid-cols-3 mt-2">
      <label className="grid gap-1">{fr ? "PUE (hypothèse)" : "PUE (assumed)"}<input className="rounded border p-2 min-w-0" type="number" min="1" max="5" step="0.01" value={pue} onChange={e => setPue(e.target.value)}/></label>
      <label className="grid gap-1">{fr ? "WUE direct (L/kWh IT)" : "Direct WUE (L/kWh IT)"}<input className="rounded border p-2 min-w-0" type="number" min="0" step="any" value={wue} onChange={e => setWue(e.target.value)}/></label>
    </div><p className="text-xs">{fr ? "La puissance serveur (1 200 W par 8 GPU) est allouée selon la latence de génération. Le PUE est appliqué une fois au total IT; laissez WUE vide s'il est inconnu." : "Non-GPU server power (1,200 W per 8 GPUs) is allocated by generation latency. PUE is applied once to total IT energy; leave WUE blank when unknown."}</p></details>
    {!physical ? <p role="alert" className="text-sm text-rose-800">{fr ? "Projection indisponible : modèle ou paramètres architecturaux scalaires incompatibles/inconnus, hypothèses invalides, ou cache lu sans sortie quantifiable." : "Projection unavailable: model or scalar architecture parameters are unknown/incompatible, assumptions are invalid, or cache reads have no quantifiable output."}</p> : <>
      {details && <>
        <p className="text-xs">{format(details.requests)} {fr ? "requêtes" : "requests"} · {details.hypothetical ? (fr ? "nombre hypothétique" : "hypothetical count") : details.uniform ? (fr ? "répartition uniforme supposée" : "assumed uniform allocation") : (fr ? "compteurs par requête" : "per-request counters")}.</p>
        {details.outsideSize && <p className="text-xs text-amber-900">{fr ? "Extrapolation de taille : paramètres actifs hors de la plage 8–72 B calibrée." : "Size extrapolation: active parameters outside the calibrated 8–72B range."}</p>}
        {details.outsideContext && <p className="text-xs text-amber-900">{fr ? "Extrapolation de contexte : attention cache-aware ou volumes dépassant la référence non cachée 500/500." : "Context extrapolation: cache-aware attention or token volumes beyond the uncached 500/500 reference."}</p>}
        {details.outsideArchitecture && <p className="text-xs text-amber-900">{fr ? "Extrapolation architecturale : dimensions dérivées ou transférées, non documentées directement." : "Architecture extrapolation: dimensions derived or transferred rather than directly documented."}</p>}
        {details.outsideHardware && <p className="text-xs text-amber-900">{fr ? "Matériel hors référence : coefficients GH200 conservés comme scénario explicite; aucune substitution de coefficients." : "Hardware differs from reference: GH200 coefficients remain an explicit scenario; no coefficient substitution."}</p>}
        {!details.kvFits && <p className="text-xs text-amber-900">{fr ? "Capacité indicative dépassée : poids plus cache KV au batch de référence 16 excèdent la mémoire allouée par le dimensionnement poids seul (équation 20). Le nombre de GPU de référence n'est pas modifié." : "Indicative capacity exceeded: weights plus KV cache at reference batch 16 exceed memory allocated by the weight-only sizing (Eq. 20). Reference GPU count is unchanged."}</p>}
        <p className="text-xs">{fr ? "Capacité KV indicative au batch 16" : "Indicative KV capacity at batch 16"}: {format(details.maxKvAtBatch / (1024 ** 3), "GiB")} · {details.kvFits ? (fr ? "compatible avec l'allocation de référence poids seuls" : "fits the weight-only reference allocation") : (fr ? "dépasse l'allocation de référence" : "exceeds reference allocation")}.</p>
        <div className="grid gap-1" aria-label={fr ? "Décomposition énergétique hybride" : "Hybrid energy breakdown"}>
          {([[fr ? "Prétraitement des entrées nouvelles" : "Fresh input prefill", details.prefillComputeJ, "bg-emerald-700"],
            [fr ? "Attention du prétraitement" : "Prefill attention", details.prefillAttentionComputeJ, "bg-emerald-500"],
            [fr ? "Génération des nouveaux tokens" : "New-token generation", details.generationComputeJ, "bg-amber-700"],
            [fr ? "Attention pendant la génération" : "Generation attention", details.generationAttentionComputeJ, "bg-amber-500"],
            [fr ? "Lectures mémoire KV" : "KV memory reads", details.kvReadsJ, "bg-slate-600"],
            [fr ? "Écritures mémoire KV" : "KV memory writes", details.kvWritesJ, "bg-slate-400"],
            [fr ? "Accès aux paramètres" : "Parameter access", details.parameterAccessJ, "bg-indigo-600"],
            [fr ? "Serveurs hors GPU" : "Non-GPU server", details.serverJ, "bg-rose-600"]] as const).map(([label, amount, color]) => <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 text-xs"><span>{label}</span><strong>{format(amount / 3600000, "kWh")}</strong><div className="col-span-2 h-2 rounded bg-slate-100"><div aria-hidden="true" className={`h-2 rounded ${color}`} style={{ width: `${(details.gpuJ + details.serverJ) > 0 ? amount / (details.gpuJ + details.serverJ) * 100 : 0}%` }}/></div></div>)}
        </div>
      </>}
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 text-sm">
        {([[fr ? "Énergie GPU modélisée" : "Modelled GPU energy", physical.gpuKwh, "kWh"], [fr ? "Serveurs hors GPU" : "Non-GPU server", "serverKwh" in physical ? physical.serverKwh : null, "kWh"], ["IT", physical.itEnergyKwh, "kWh"], [fr ? "Électricité site (PUE appliqué une fois)" : "Facility electricity (PUE applied once)", physical.facilityEnergyKwh, "kWh"], [fr ? "CO₂e opérationnel" : "Operational CO₂e", physical.operationalKgCo2e, "kg"], ["France", physical.franceKgCo2e, "kgCO₂e"], ["USA", physical.usaKgCo2e, "kgCO₂e"], [fr ? "Eau directe" : "Direct water", physical.directWaterLiters, "L"], [fr ? "Eau indirecte" : "Indirect water", physical.indirectWaterLiters, "L"]] as const).map(([label, v, unit]) => <div key={label} className="contents"><dt>{label}</dt><dd className="font-semibold tabular-nums text-right">{format(v, unit)}</dd></div>)}
      </dl>
      {alternatives.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-medium">{fr ? "Sensibilités (pas un intervalle de confiance)" : "Sensitivities (not a confidence interval)"}</summary><dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-1">{alternatives.map(a => <div className="contents" key={a.label}><dt>{a.label}</dt><dd>{format(a.value, "kWh")}</dd></div>)}</dl></details>}
      <p className="text-xs">{fr ? "Comparaison France/USA à énergie identique. Région inconnue : carbone attribué NA. Pas d’ACV complète ni de total hydrique automatique." : "France/US comparison at identical energy. Unknown region: attributed carbon NA. No full LCA or automatic total water."}</p>
      <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={collection} onChange={e => setCollection(e.target.checked)} disabled={physical.operationalKgCo2e === null}/>{fr ? "Comparer ce scénario à une collecte illustrative" : "Compare this scenario with an illustrative cleanup"}</label>
      {collection && physical.operationalKgCo2e !== null && <AiCollectionScenarioPanel carbonTargetKgCo2e={physical.operationalKgCo2e} sourceLabel={fr ? "Proxy CleanMyMap non calibré, non persisté" : "Uncalibrated, non-persisted CleanMyMap proxy"} isFrench={fr}/>}
    </>}
    <details className="text-xs"><summary className="cursor-pointer">{fr ? "Sources et limites" : "Sources and limits"}</summary><p>{CACHE_ENERGY_REFERENCE.id} · {CACHE_ENERGY_REFERENCE.version} · {CACHE_ENERGY_REFERENCE.reviewedAt}. <a className="underline" href={CACHE_ENERGY_REFERENCE.source}>Vartziotis et al., équations 13–22</a> · <a className="underline" href="https://arxiv.org/html/2611.03330v2">SIMPLE, modèle expérimental indépendant (équation 22/tableau 9)</a>. {fr ? "Les dimensions cataloguées proviennent des configurations documentées; les autres modèles restent non calculables sans source d'architecture et mécanisme d'attention compatibles. Les coefficients GH200 sont conservés comme scénario de référence explicite. Le nombre de GPU de l'équation 20 reste calculé sur les poids seuls; le contrôle du cache KV au batch 16 est informatif et ne redimensionne pas silencieusement le scénario. L'équation 23 concerne le carbone incorporé et n'est pas exécutée. Les extrapolations de taille, contexte, architecture et matériel sont qualifiées séparément. Transferts distants, stockage prolongé, capacité inactive, entraînement et outils sont exclus." : "Catalogued dimensions come from documented configs; other models are not calculable without a source-backed architecture and compatible attention mechanism. GH200 coefficients remain an explicit reference scenario. Eq. 20 GPU count remains based on weights alone; the batch-16 KV cache check is informational and does not silently resize the scenario. Eq. 23 concerns embodied carbon and is not executed. Extrapolations for size, context, architecture and hardware are qualified separately. Remote transfers, long-term storage, idle capacity, training and tools are excluded."}</p></details>
  </section>;
}
