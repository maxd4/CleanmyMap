"use client";
import { useState, type ReactNode } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { PersonalAiMethodTabStrip } from "./personal-ai-method-tab-strip";
import { PersonalAiImportClient } from "./personal-ai-import-client";
import { PersonalAiCcusageImport } from "./personal-ai-ccusage-import";
import { PersonalAiInferenceImport } from "./personal-ai-inference-import";
import { PersonalAiCacheResults, type CacheGroup } from "./personal-ai-cache-results";
import { resolveTokenBreakdown, splitFromCounters, tokenCount, tokenTotal, type TokenSplit } from "@/lib/environmental-impact-estimator/cleanmymap-token-split";
import type { PersonalAiImportRow } from "@/lib/environmental-impact-estimator/ai-personal-import";
import type { CcusageReport } from "@/lib/environmental-impact-estimator/cleanmymap-ccusage";
import { listHybridScenarioModelOptions } from "@/lib/environmental-impact-estimator/cleanmymap-hybrid-scenario";
import { TokenVolumeInput } from "./token-volume-input";
import { AiWorkspaceOutput, useAiEstimatorWorkspace } from "./personal-ai-estimator-workspace";
import { PersonalAiResultCards } from "./personal-ai-result-cards";

const inputStyle = "w-full min-w-0 rounded border border-slate-300 bg-white px-2 py-1.5 text-slate-950";
function requiredCount(s: string) { if (!s.trim()) throw new Error("UNKNOWN"); return tokenCount(Number(s)); }
function CountField({ label, value, setValue, step = "1", max }: { label: string; value: string; setValue: (v: string) => void; step?: string; max?: number }) {
  return <label className="grid gap-1 text-sm min-w-0">{label}<input type="number" min="0" max={max} step={step} value={value} onChange={e => setValue(e.target.value)} className={inputStyle}/></label>;
}
function TokenField({ label, value, setValue, isFrench }: { label: string; value: string; setValue: (v: string) => void; isFrench: boolean }) {
  const parsed = value.trim() ? Number(value) : null;
  return <TokenVolumeInput label={label} value={Number.isSafeInteger(parsed) ? parsed : null} onChange={next => setValue(next === null ? "" : String(next))} locale={isFrench ? "fr" : "en"}/>;
}
function SplitSummary({ split, isFrench }: { split: TokenSplit; isFrench: boolean }) {
  const fr = isFrench; const total = tokenTotal(split); const fmt = new Intl.NumberFormat(fr ? "fr-FR" : "en-US");
  const entries = [[fr ? "Entrée traitée" : "Processed input", split.processed, "bg-emerald-700"], [fr ? "Cache lu" : "Cache read", split.read, "bg-slate-600"], [fr ? "Sortie" : "Output", split.output, "bg-amber-600"]] as const;
  return <div className="space-y-2 text-sm"><p className="font-medium">{fr ? "Total" : "Total"} : {fmt.format(total)}</p><div className="flex h-3 overflow-hidden rounded bg-slate-100" aria-hidden="true">{entries.map(([label, count, color]) => <div key={label} className={color} style={{ width: `${total === 0 ? 0 : count / total * 100}%` }}/>)}</div><dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1">{entries.map(([label,count]) => <div className="contents" key={label}><dt>{label}</dt><dd className="text-right tabular-nums">{fmt.format(count)} · {new Intl.NumberFormat(fr ? "fr-FR" : "en-US", {style:"percent",maximumFractionDigits:2}).format(total ? count/total : 0)}</dd></div>)}</dl></div>;
}
function ManualTokens({ isFrench, percentages }: { isFrench: boolean; percentages: boolean }) {
  const fr = isFrench;
  const [total, setTotal] = useState("");
  const [processed, setProcessed] = useState("");
  const [cache, setCache] = useState("");
  const [output, setOutput] = useState("");
  const [requests, setRequests] = useState("");
  const [write, setWrite] = useState("");
  const [reasoning, setReasoning] = useState("");
  const [model, setModel] = useState("");
  const [cacheIsPercent, setCacheIsPercent] = useState(true);
  const [outputIsPercent, setOutputIsPercent] = useState(true);
  let allocated: (number | null)[] = [null, null];
  let split: TokenSplit | null = null; let count: number | null = null;
  try {
    if (percentages) {
      const totalCount = total.trim() ? requiredCount(total) : null;
      const percent = (s: string) => s.trim() ? Number(s.replace(",", ".")) : null;
      allocated = resolveTokenBreakdown(totalCount, [cacheIsPercent || !cache.trim() ? null : requiredCount(cache), outputIsPercent || !output.trim() ? null : requiredCount(output)],
        [cacheIsPercent ? percent(cache) : null, outputIsPercent ? percent(output) : null]);
      if (totalCount === null || allocated[0] == null || allocated[1] == null) throw new Error("UNKNOWN");
      split = { processed: totalCount - allocated[0] - allocated[1], read: allocated[0], output: allocated[1] };
    } else split = { processed: requiredCount(processed), read: requiredCount(cache), output: requiredCount(output) };
    if (!percentages && ((write.trim() && requiredCount(write) > split.processed) || (reasoning.trim() && requiredCount(reasoning) > split.output))) throw new Error("SUBSET");
    const sum = tokenTotal(split); count = requests.trim() ? requiredCount(requests) : null;
    if (count === 0 && sum > 0) throw new Error("COUNT");
  } catch { split = null; }
  function percentageField(label: string, index: number, raw: string, setRaw: (value: string) => void, isPercent: boolean, setPercent: (value: boolean) => void) {
    const reference = total.trim() && Number.isSafeInteger(Number(total)) && Number(total) >= 0 ? Number(total) : null;
    return <TokenVolumeInput label={label} value={allocated[index] ?? null} locale={fr ? "fr" : "en"} allowPercent referenceTotal={reference}
      denominatorLabel={fr ? "% des tokens totaux" : "% of total tokens"} initialUnit={isPercent ? "PERCENT" : undefined} initialAmount={isPercent ? raw : undefined}
      onChange={value => { if (!isPercent) setRaw(value === null ? "" : String(value)); }}
      onPercentChange={value => { if (isPercent) setRaw(value === null ? "" : String(value)); }}
      onUnitChange={unit => { if (unit === "PERCENT") { setPercent(true); setRaw(""); } else if (isPercent) { setPercent(false); setRaw(allocated[index] == null ? "" : String(allocated[index])); } }} />;
  }
  return <div className="space-y-3">
    <label className="grid gap-1 text-sm min-w-0">{fr ? "Modèle du référentiel architectural" : "Model from the architectural registry"}<select value={model} onChange={event => setModel(event.target.value)} className={inputStyle}><option value="">{fr ? "Inconnu : résultat hybride NA" : "Unknown: hybrid result NA"}</option>{listHybridScenarioModelOptions().map(option => <option key={option.id} value={option.id}>{option.name}{option.requiresReferenceShape ? (fr ? ` · plage EcoLogits (${option.warningCodes.join(", ")}), hypothèse GQA explicite requise` : ` · EcoLogits range (${option.warningCodes.join(", ")}); explicit GQA assumption required`) : ""}</option>)}</select></label>
{percentages ? <><TokenField label={fr ? "Total de tokens" : "Total tokens"} value={total} setValue={setTotal} isFrench={fr}/><div className="grid grid-cols-2 gap-2">{percentageField(fr ? "Cache lu" : "Cache read", 0, cache, setCache, cacheIsPercent, setCacheIsPercent)}{percentageField(fr ? "Sortie" : "Output", 1, output, setOutput, outputIsPercent, setOutputIsPercent)}</div><p className="text-xs">{fr ? "Entrée traitée = total − cache lu − sortie. Les arrondis entiers conservent le total. La ventilation reste hypothétique." : "Processed input = total − cache read − output. Integer rounding preserves the total. The split remains hypothetical."}</p></> : <>
      <div className="grid gap-2 sm:grid-cols-3"><TokenField label={fr ? "Entrée traitée (cache écrit inclus)" : "Processed input (incl. cache writes)"} value={processed} setValue={setProcessed} isFrench={fr}/><TokenField label={fr ? "Cache lu" : "Cache read"} value={cache} setValue={setCache} isFrench={fr}/><TokenField label={fr ? "Sortie (raisonnement inclus)" : "Output (incl. reasoning)"} value={output} setValue={setOutput} isFrench={fr}/></div>
      <details className="text-sm"><summary className="cursor-pointer">{fr ? "Ventilation avancée" : "Advanced breakdown"}</summary><div className="grid gap-2 sm:grid-cols-2 mt-2"><TokenField label={fr ? "Dont cache écrit (facultatif)" : "Of which cache writes (optional)"} value={write} setValue={setWrite} isFrench={fr}/><TokenField label={fr ? "Dont raisonnement (facultatif)" : "Of which reasoning (optional)"} value={reasoning} setValue={setReasoning} isFrench={fr}/></div><p className="text-xs">{fr ? "Sous-ensembles, non additionnés aux trois compteurs." : "Subsets, not added to the three counters."}</p></details>
    </>}
    <CountField label={fr ? "Nombre de requêtes (facultatif, 1 pour une requête)" : "Request count (optional, 1 for one request)"} value={requests} setValue={setRequests}/>
    {split ? <><SplitSummary split={split} isFrench={fr}/><PersonalAiCacheResults input={{groups:[{split,requests:count,model:model || null}]}} isFrench={fr} provenance={percentages ? (fr ? "Ventilation hypothétique déclarée" : "User-declared hypothetical split") : (fr ? "Compteurs déclarés" : "Declared counters")}/></> : <p className="text-xs">{fr ? "Renseignez les trois volumes ou les deux pourcentages et le total. Une valeur inconnue n'est pas zéro." : "Enter the three volumes or both percentages and the total. Unknown does not mean zero."}</p>}
  </div>;
}
function TotalTokens({ isFrench }: { isFrench: boolean }) {
  const [total, setTotal] = useState(""); const fr = isFrench;
  let count: number | null = null; try { count = requiredCount(total); } catch { /* incomplete */ }
  return <div className="space-y-3"><TokenField label={fr ? "Total de tokens" : "Total tokens"} value={total} setValue={setTotal} isFrench={fr}/><p className="text-xs">{fr ? "Sans ventilation, aucun effet du cache n'est calculable. Les trois scénarios historiques restent des repères." : "Without a split, cache effects cannot be calculated. The three historical scenarios remain references."}</p>{count !== null && <PersonalAiCacheResults input={{totalOnly:count}} isFrench={fr} provenance={fr ? "Volume total non ventilé" : "Undifferentiated token total"}/>}</div>;
}
function ImportCalculation({ isFrench, required, children }: { isFrench: boolean; required: boolean; children: ReactNode }) {
  const [calculated, setCalculated] = useState(false);
  const workspace = useAiEstimatorWorkspace();
  if (!required) return children;
  return <div className="space-y-3">
    {!calculated && <button type="button" className="rounded-lg bg-rose-700 px-4 py-2 font-semibold text-white" onClick={() => setCalculated(true)}>{isFrench ? "Calculer" : "Calculate"}</button>}
    {calculated && (workspace ? <details className="text-sm"><summary className="cursor-pointer">{isFrench ? "Détails scientifiques" : "Scientific details"}</summary>{children}</details> : children)}
  </div>;
}
export function ProviderPreview({ rows, isFrench, requireCalculation = false }: { rows: readonly PersonalAiImportRow[]; isFrench: boolean; requireCalculation?: boolean }) {
  const fr = isFrench;
  const [cloudConfirmed, setCloudConfirmed] = useState(false);
  const workspace = useAiEstimatorWorkspace();
  if (!rows.length) return null;
  const groups: CacheGroup[] = [];
  try {
    for (const {declaration: d} of rows) {
      if (d.execution !== "CLOUD" || d.quickScenario || d.energy.kwh !== null || d.energy.averageWatts !== null || [d.modality.images, d.modality.audioMinutes, d.modality.videoSeconds].some(v=>v!==null&&v>0)) throw new Error("OUT_OF_SCOPE");
      const split = splitFromCounters(d.tokens); if (!split) throw new Error("UNKNOWN");
      groups.push({ split, requests: d.granularity === "PER_REQUEST" ? 1 : d.requestCount, model: d.modelCanonical ?? d.modelRaw,
        ...(d.granularity === "PER_REQUEST" ? { requestContextTokens: [split.processed + split.read], requestOutputTokens: [split.output] } : {}) });
    }
    // Reject the aggregate if it cannot be represented safely.
    tokenCount(groups.reduce((sum,g)=>sum+tokenTotal(g.split),0));
  } catch {
    const reason = fr ? "Projection cache indisponible pour cette sélection : compteurs incomplets, mesure prioritaire, multimodalité ou exécution locale." : "Cache-aware projection unavailable for this selection: incomplete counters, priority measurement, multimodal use or local execution.";
    return <><p className="text-sm">{reason}</p>{workspace && <ImportCalculation isFrench={fr} required={requireCalculation}>
      <PersonalAiResultCards locale={fr ? "fr" : "en"} energyKwh={null} carbonKg={null} waterLiters={null} method="unknown" methodLabel="NA" fallbackReason={reason} />
      <AiWorkspaceOutput><section className="rounded-xl border border-sky-300 bg-sky-50 p-4 text-sky-950 dark:bg-sky-950/40 dark:text-sky-100">
        <h3 className="font-semibold">{fr ? "Équivalence en collecte de déchets" : "Waste collection equivalence"}</h3>
        <p className="text-sm">{fr ? "NA · cible carbone indisponible. Cette comparaison ne constitue pas une compensation." : "N/A · carbon target unavailable. This comparison is not an offset."}</p>
      </section></AiWorkspaceOutput>
    </ImportCalculation>}</>;
  }
  return <div className="space-y-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={cloudConfirmed} onChange={event => setCloudConfirmed(event.target.checked)}/>{fr ? "Je confirme que les lignes sélectionnées concernent des usages cloud." : "I confirm the selected records describe cloud usage."}</label>{cloudConfirmed && <ImportCalculation isFrench={fr} required={requireCalculation}><PersonalAiCacheResults input={{groups}} isFrench={fr} provenance={fr ? "Relevés sélectionnés, couverture limitée aux lignes importées" : "Selected records, coverage limited to imported rows"}/></ImportCalculation>}</div>;
}
function ImportSourceChoice({ label, choices }: { label: string; choices: { id: string; label: string; content: ReactNode }[] }) {
  const [selected, setSelected] = useState(choices[0]?.id ?? "");
  return <div className="space-y-3">
    <label className="grid max-w-md gap-1 text-sm font-semibold">{label}<select value={selected} onChange={(event) => setSelected(event.target.value)} className={inputStyle}>{choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}</select></label>
    {choices.map((choice) => <div key={choice.id} hidden={selected !== choice.id}>{choice.content}</div>)}
  </div>;
}
function ImportedTokens({ isFrench, requireCalculation = false }: { isFrench: boolean; requireCalculation?: boolean }) {
  const [ccusage, setCcusage] = useState<CcusageReport|null>(null);
  const [cloudConfirmed, setCloudConfirmed] = useState(false);
  const fr = isFrench;
  return <ImportSourceChoice label={fr ? "Source du relevé agrégé" : "Aggregate report source"} choices={[
    {id:"ccusage",label:"ccusage",content:<div className="space-y-3"><PersonalAiCcusageImport isFrench={fr} onReport={report => { setCcusage(report); setCloudConfirmed(false); }}/>{ccusage && ccusage.rows.length > 0 && <><SplitSummary split={ccusage.split} isFrench={fr}/><label className="flex gap-2 text-sm"><input type="checkbox" checked={cloudConfirmed} onChange={event => setCloudConfirmed(event.target.checked)}/>{fr ? "Je confirme que les usages de ce relevé concernent des modèles cloud." : "I confirm this report contains cloud model usage."}</label>{cloudConfirmed && ccusage.remainder === 0 && <ImportCalculation isFrench={fr} required={requireCalculation}><PersonalAiCacheResults input={{groups:ccusage.rows.map(r=>({split:r.split,requests:null,model:r.model}))}} isFrench={fr} provenance={fr ? "ccusage : relevé agrégé local, non exhaustif et non persisté" : "ccusage: local aggregate, incomplete coverage, not persisted"}/></ImportCalculation>}</>}</div>},
    {id:"provider",label:fr ? "API / CSV / facture" : "API / CSV / invoice",content:<PersonalAiImportClient renderSimulation={rows=><ProviderPreview key={rows.map(row=>row.normalizedContentHash).join(":")} rows={rows} isFrench={fr} requireCalculation={requireCalculation}/>}/>},
  ]}/>;
}
export function PersonalAiCleanMyMapPanel({ isFrench, allowImports, quickContent, importsOnly = false }: { isFrench: boolean; allowImports: boolean; quickContent?: ReactNode; importsOnly?: boolean }) {
  const fr = isFrench;
  if (importsOnly && allowImports) return <CmmCard as="section" tone="slate" variant="glass" size="lg" className="space-y-3 min-w-0">
    <h2 className="text-lg font-bold">{fr ? "Importer une consommation" : "Import usage"}</h2>
    <ImportSourceChoice label={fr ? "Type de fichier" : "File type"} choices={[
      { id: "requests", label: fr ? "Requêtes individuelles" : "Individual requests", content: <PersonalAiInferenceImport isFrench={fr} requireCalculation/> },
      { id: "aggregate", label: fr ? "Relevé agrégé" : "Aggregate report", content: <ImportedTokens isFrench={fr} requireCalculation/> },
    ]}/>
  </CmmCard>;
  return <CmmCard as="section" tone="slate" variant="glass" size="lg" className="space-y-3 min-w-0"><h2 className="text-lg font-bold">{fr ? "Estimation CleanMyMap" : "CleanMyMap estimate"}</h2><p className="text-xs">{fr ? "Choisissez les données les plus détaillées dont vous disposez. Calculs exploratoires cloud, sans enregistrement des résultats ni récompense. Les mesures qualifiées restent prioritaires." : "Choose the most detailed data you have. Exploratory cloud calculations, without saving results or granting rewards. Qualified measurements take priority."}</p><PersonalAiMethodTabStrip activateOnQuickEdit={quickContent ? "quick" : undefined} label={fr ? "Qualité des données de tokens" : "Token data quality"} tabs={[
    ...(allowImports ? [{id:"requests",label:fr ? "1. Données par requête" : "1. Per-request data",content:<PersonalAiInferenceImport isFrench={fr}/>}, {id:"import",label:fr ? "2. Relevés agrégés" : "2. Aggregate reports",content:<ImportedTokens isFrench={fr}/>}]:[]),
    {id:"counts",label:fr ? `${allowImports ? 3 : 1}. Compteurs` : `${allowImports ? 3 : 1}. Counters`,content:<ManualTokens isFrench={fr} percentages={false}/>},
    {id:"percent",label:fr ? `${allowImports ? 4 : 2}. Total + %` : `${allowImports ? 4 : 2}. Total + %`,content:<ManualTokens isFrench={fr} percentages={true}/>},
    {id:"total",label:fr ? `${allowImports ? 5 : 3}. Total seul` : `${allowImports ? 5 : 3}. Total only`,content:<TotalTokens isFrench={fr}/>},
    {id:"quick",label:fr ? `${allowImports ? 6 : 4}. Sans tokens` : `${allowImports ? 6 : 4}. No tokens`,content:quickContent ?? <p className="text-sm"><a className="underline" href="/reports?tab=empreinte-ia">{fr ? "Ouvrir Reports pour le scénario rapide sans tokens" : "Open Reports for the quick scenario without tokens"}</a></p>},
  ]}/></CmmCard>;
}
