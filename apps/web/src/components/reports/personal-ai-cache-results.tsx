"use client";
import { useState } from "react";
import { AiCollectionScenarioPanel } from "@/components/learn/ai-collection-scenario-panel";
import { CACHE_ENERGY_REFERENCE, CONTEXT_SENSITIVITIES, estimateCacheGpuEnergy } from "@/lib/environmental-impact-estimator/cleanmymap-cache-energy";
import { estimateUnsplitTokens, projectRegionalCacheEnergy, type CacheInfrastructure, type CacheRegion } from "@/lib/environmental-impact-estimator/cleanmymap-cache-regional";
import { sumTokenSplits, type TokenSplit } from "@/lib/environmental-impact-estimator/cleanmymap-token-split";

export type CacheGroup = { split: TokenSplit; requests: number | null };
export type CacheSimulationInput = { groups: readonly CacheGroup[]; totalOnly?: never } | { totalOnly: number; groups?: never };
const optional = (s: string) => s.trim() === "" ? null : Number(s);
function compute(input: CacheSimulationInput, infra: CacheInfrastructure, context: number) {
  if (input.totalOnly !== undefined) return { physical: estimateUnsplitTokens(input.totalOnly, "central", infra), details: null };
  const parts = input.groups.map(group => estimateCacheGpuEnergy({ ...group, assumedContext: context }));
  if (parts.some(part => part.incompleteCacheOnly)) throw new Error("CACHE_ONLY_UNMODELLED");
  const aggregate = parts.reduce((s, p) => ({ prefillJ: s.prefillJ + p.prefillJ, attentionJ: s.attentionJ + p.attentionJ, generationJ: s.generationJ + p.generationJ, gpuJ: s.gpuJ + p.gpuJ }), { prefillJ: 0, attentionJ: 0, generationJ: 0, gpuJ: 0 });
  return { physical: projectRegionalCacheEnergy(aggregate.gpuJ, infra), details: { ...aggregate, hypothetical: parts.some(p => p.contextQualification === "HYPOTHETICAL_REQUEST_COUNT"), uniform: parts.some(p => p.contextQualification === "UNIFORM_AGGREGATE_PROXY"), outside: parts.some(p => p.outsideReference), requests: parts.reduce((n, p) => n + p.requests, 0) } };
}
export function PersonalAiCacheResults({ input, isFrench, provenance }: { input: CacheSimulationInput; isFrench: boolean; provenance: string }) {
  const fr = isFrench;
  const [region, setRegion] = useState<CacheRegion>("UNKNOWN");
  const [gpuToIt, setGpuToIt] = useState("1.5");
  const [pue, setPue] = useState("1.15");
  const [wue, setWue] = useState("");
  const [context, setContext] = useState("68000");
  const [collection, setCollection] = useState(false);
  const format = (v: number | null, unit = "") => v === null ? "NA" : `${new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 5 }).format(v)}${unit ? ` ${unit}` : ""}`;
  const infra = { region, gpuToIt: optional(gpuToIt), pue: optional(pue), wue: optional(wue) };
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
    <p className="text-xs text-slate-700">{split ? (fr ? "Proxy exploratoire Llama 3.1 8B / H100, non calibré pour votre modèle. Prétraitement, attention et génération. Ce n’est ni une mesure ni le moteur SIMPLE complet." : "Exploratory Llama 3.1 8B / H100 proxy, not calibrated for your model. Prefill, attention and generation. Neither a measurement nor the full SIMPLE engine.") : (fr ? "Référence générique historique, sans effet du cache." : "Historical generic reference, without cache effects.")}</p>
    <div className="grid gap-2 sm:grid-cols-2 text-sm">
      <label className="grid gap-1">{fr ? "Région d'inférence" : "Inference region"}<select value={region} className="rounded border p-2" onChange={event => setRegion(event.target.value === "FR" ? "FR" : event.target.value === "US" ? "US" : "UNKNOWN")}><option value="UNKNOWN">{fr ? "Inconnue" : "Unknown"}</option><option value="FR">France · RTE 2025</option><option value="US">USA · proxy 2024</option></select></label>
      {input.groups?.some(group => group.requests === null) && <label className="grid gap-1">{fr ? "Contexte moyen supposé" : "Assumed mean context"}<select className="rounded border p-2" value={context} onChange={event => setContext(event.target.value)}>{CONTEXT_SENSITIVITIES.map(c => <option key={c} value={c}>{format(c)} tokens</option>)}</select></label>}
    </div>
    <details className="text-sm"><summary className="cursor-pointer font-medium">{fr ? "Hypothèses infrastructure" : "Infrastructure assumptions"}</summary><div className="grid gap-2 sm:grid-cols-3 mt-2">
      {split && <label className="grid gap-1">{fr ? "GPU → IT (hypothèse)" : "GPU → IT (assumed)"}<input className="rounded border p-2 min-w-0" type="number" min="1" max="10" step="0.05" value={gpuToIt} onChange={e => setGpuToIt(e.target.value)}/></label>}
      <label className="grid gap-1">{fr ? "PUE (hypothèse)" : "PUE (assumed)"}<input className="rounded border p-2 min-w-0" type="number" min="1" max="5" step="0.01" value={pue} onChange={e => setPue(e.target.value)}/></label>
      <label className="grid gap-1">{fr ? "WUE direct (L/kWh IT)" : "Direct WUE (L/kWh IT)"}<input className="rounded border p-2 min-w-0" type="number" min="0" step="any" value={wue} onChange={e => setWue(e.target.value)}/></label>
    </div><p className="text-xs">{fr ? "Valeurs facultatives : laissez vide si inconnues. Le multiplicateur GPU → IT et le PUE sont distincts et ne sont appliqués qu’une fois." : "Optional values: leave blank when unknown. GPU-to-IT and PUE are distinct and each is applied once."}</p></details>
    {!physical ? <p role="alert" className="text-sm text-rose-800">{fr ? "Projection indisponible : vérifiez les hypothèses. Une lecture du cache sans génération ne peut pas être quantifiée par ce proxy." : "Projection unavailable: check assumptions. Cache reading without generation cannot be quantified by this proxy."}</p> : <>
      {details && <>
        <p className="text-xs">{format(details.requests)} {fr ? "requêtes" : "requests"} · {details.hypothetical ? (fr ? "nombre hypothétique" : "hypothetical count") : details.uniform ? (fr ? "répartition uniforme supposée" : "assumed uniform allocation") : (fr ? "compteurs par requête" : "per-request counters")}.</p>
        {details.outside && <p className="text-xs text-amber-900">{fr ? "Extrapolation au-delà du contexte ou de la sortie de référence; incertitude élevée." : "Extrapolation beyond reference context or output; high uncertainty."}</p>}
        <div className="grid gap-1" aria-label={fr ? "Décomposition de l’énergie GPU" : "GPU energy breakdown"}>
          {([[fr ? "Prétraitement" : "Prefill", details.prefillJ, "bg-emerald-700"], [fr ? "Attention au contexte" : "Context attention", details.attentionJ, "bg-slate-600"], [fr ? "Génération hors attention" : "Generation excluding attention", details.generationJ, "bg-amber-600"]] as const).map(([label, amount, color]) => <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 text-xs"><span>{label}</span><strong>{format(amount / 3600000, "kWh")}</strong><div className="col-span-2 h-2 rounded bg-slate-100"><div aria-hidden="true" className={`h-2 rounded ${color}`} style={{ width: `${details.gpuJ > 0 ? amount / details.gpuJ * 100 : 0}%` }}/></div></div>)}
        </div>
      </>}
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 text-sm">
        {([[fr ? "Énergie GPU modélisée" : "Modelled GPU energy", physical.gpuKwh, "kWh"], ["IT", physical.itEnergyKwh, "kWh"], [fr ? "Électricité site" : "Site electricity", physical.facilityEnergyKwh, "kWh"], [fr ? "CO₂e opérationnel" : "Operational CO₂e", physical.operationalKgCo2e, "kg"], ["France", physical.franceKgCo2e, "kgCO₂e"], ["USA", physical.usaKgCo2e, "kgCO₂e"], [fr ? "Eau directe" : "Direct water", physical.directWaterLiters, "L"], [fr ? "Eau indirecte" : "Indirect water", physical.indirectWaterLiters, "L"]] as const).map(([label, v, unit]) => <div key={label} className="contents"><dt>{label}</dt><dd className="font-semibold tabular-nums text-right">{format(v, unit)}</dd></div>)}
      </dl>
      {alternatives.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-medium">{fr ? "Sensibilités (pas un intervalle de confiance)" : "Sensitivities (not a confidence interval)"}</summary><dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-1">{alternatives.map(a => <div className="contents" key={a.label}><dt>{a.label}</dt><dd>{format(a.value, "kWh")}</dd></div>)}</dl></details>}
      <p className="text-xs">{fr ? "Comparaison France/USA à énergie identique. Région inconnue : carbone attribué NA. Pas d’ACV complète ni de total hydrique automatique." : "France/US comparison at identical energy. Unknown region: attributed carbon NA. No full LCA or automatic total water."}</p>
      <label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={collection} onChange={e => setCollection(e.target.checked)} disabled={physical.operationalKgCo2e === null}/>{fr ? "Comparer ce scénario à une collecte illustrative" : "Compare this scenario with an illustrative cleanup"}</label>
      {collection && physical.operationalKgCo2e !== null && <AiCollectionScenarioPanel carbonTargetKgCo2e={physical.operationalKgCo2e} sourceLabel={fr ? "Proxy CleanMyMap non calibré, non persisté" : "Uncalibrated, non-persisted CleanMyMap proxy"} isFrench={fr}/>}
    </>}
    <details className="text-xs"><summary className="cursor-pointer">{fr ? "Sources et limites" : "Sources and limits"}</summary><p>{CACHE_ENERGY_REFERENCE.id} · {CACHE_ENERGY_REFERENCE.version} · {CACHE_ENERGY_REFERENCE.reviewedAt}. <a className="underline" href={CACHE_ENERGY_REFERENCE.source}>SIMPLE, table 8</a> · <a className="underline" href="https://arxiv.org/abs/2611.20873">Re-Reading Is Not Free</a>. {fr ? "Aucun coefficient validé pour les modèles propriétaires; le coût de transfert ou stockage du cache sans génération reste inconnu." : "No validated coefficients for proprietary models; cache storage or transfers without generation remain unknown."}</p></details>
  </section>;
}
