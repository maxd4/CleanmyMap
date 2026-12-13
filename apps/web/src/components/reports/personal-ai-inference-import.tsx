"use client";

import { useRef, useState } from "react";
import { estimatePhysicalInferences, exportRedactedInferenceRecords, parseCodexInferenceTraceJsonl, parseRedactedInferenceExport, type PhysicalInferenceReport } from "@/lib/environmental-impact-estimator/cleanmymap-request-usage";

const MAX_BYTES = 10_000_000;
export function PersonalAiInferenceImport({ isFrench }: { isFrench: boolean }) {
  const [report, setReport] = useState<PhysicalInferenceReport | null>(null);
  const [redacted, setRedacted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const fr = isFrench;
  async function load(file?: File) {
    const version = ++generation.current;
    setReport(null); setRedacted(null); setError(null);
    if (!file) return;
    if (file.size > MAX_BYTES) { setError(fr ? "Fichier trop volumineux (10 Mo maximum)." : "File too large (10 MB maximum)."); return; }
    try {
      const inputs = file.name.toLowerCase().endsWith(".jsonl") ? parseCodexInferenceTraceJsonl(await file.text()) : parseRedactedInferenceExport(JSON.parse(await file.text()) as unknown);
      if (generation.current !== version) return;
      const next = estimatePhysicalInferences(inputs);
      setReport(next); setRedacted(exportRedactedInferenceRecords(next.records));
    } catch { if (generation.current === version) setError(fr ? "Export local expurgé non reconnu ou invalide; aucun contenu n'a été transmis." : "Redacted local export is unrecognized or invalid; no content was transmitted."); }
  }
  const percent = (n: number) => new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { style: "percent", maximumFractionDigits: 1 }).format(n);
  return <section className="space-y-3" aria-label={fr ? "Données par requête" : "Per-request data"}>
    <p className="text-sm">{fr ? "Import local d'un export expurgé contenant uniquement des identifiants d'inférence, dates, modèles, compteurs et métadonnées techniques. Les sessions, tours et réponses avec outils ne sont pas interprétés comme des inférences." : "Locally import a redacted export containing only inference IDs, dates, models, counters and technical metadata. Sessions, turns and tool responses are not treated as inferences."}</p>
    <label className="grid gap-1 text-sm">{fr ? "Trace Codex ou export expurgé (JSONL/JSON)" : "Codex trace or redacted export (JSONL/JSON)"}<input type="file" accept="application/json,.json,.jsonl,application/x-ndjson" onChange={event => void load(event.currentTarget.files?.[0])} /></label>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {report && <div className="space-y-2 text-sm" role="status">
      <p>{fr ? "Couverture de ce fichier seulement · inférences explicitement identifiées" : "This file only · explicitly identified inferences"}: {report.records.length} · {fr ? "modèles inconnus" : "unknown models"}: {report.unknownModelCount} · {fr ? "architectures non calculables" : "unmodelled architectures"}: {report.unresolvedArchitectureCount} · {fr ? "doublons exacts ignorés" : "exact duplicates ignored"}: {report.duplicatesIgnored} · {fr ? "identifiants contradictoires exclus" : "conflicting IDs excluded"}: {report.conflictingIds.length}</p>
      {report.qualifications.length > 0 && <p>{fr ? "Qualifications scientifiques manquantes ou limites : " : "Scientific qualifications or limits: "}{report.qualifications.map((qualification) => ({ COMPLETE_RESULT: fr ? "résultat énergétique complet" : "complete energy result", PARTIAL_RESULT: fr ? "résultat énergétique partiel" : "partial energy result", INCOMPLETE_COUNTERS: fr ? "compteurs incomplets" : "incomplete counters", UNRESOLVED_ARCHITECTURE: fr ? "architecture scalaire non résolue" : "scalar architecture unresolved", CACHE_ONLY_UNMODELED: fr ? "lecture cache seule non modélisable (NA)" : "cache-only read is not modeled (NA)", OUTSIDE_CALIBRATION_RANGE: fr ? "paramètres hors plage calibrée" : "parameters outside calibration range", HYPOTHETICAL_REQUEST_COUNT: fr ? "nombre de requêtes hypothétique" : "hypothetical request count", UNIFORM_AGGREGATE_PROXY: fr ? "proxy agrégé uniforme" : "uniform aggregate proxy" }[qualification])).join(" · ")}</p>}
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3"><dt>{fr ? "Calculées individuellement" : "Calculated individually"}</dt><dd>{percent(report.individualShare)}</dd><dt>{fr ? "Estimées depuis agrégats" : "Estimated from aggregates"}</dt><dd>{percent(report.aggregateEstimatedShare)}</dd><dt>{fr ? "Non calculables" : "Not calculable"}</dt><dd>{percent(report.nonCalculableShare)}</dd></dl>
      {report.energy ? <><p>{fr ? "Modèle analytique cache-aware GH200 · énergie GPU" : "GH200 cache-aware analytical model · GPU energy"}: {new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 4 }).format(report.energy.gpuJ)} J · IT {new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 4 }).format(report.energy.itJ)} J · site (PUE 1,20 une fois) {new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 4 }).format(report.energy.facilityJ)} J.</p><details className="text-xs"><summary>{fr ? "Composantes des requêtes calculables" : "Calculable request components"}</summary><dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">{([[fr ? "Prétraitement nouvelles entrées" : "Fresh input prefill", report.energy.prefillComputeJ], [fr ? "Attention du prétraitement" : "Prefill attention", report.energy.prefillAttentionComputeJ], [fr ? "Génération" : "Generation", report.energy.generationComputeJ], [fr ? "Attention de génération" : "Generation attention", report.energy.generationAttentionComputeJ], [fr ? "Lectures KV" : "KV reads", report.energy.kvReadsJ], [fr ? "Écritures KV" : "KV writes", report.energy.kvWritesJ], [fr ? "Accès paramètres" : "Parameter access", report.energy.parameterAccessJ], [fr ? "Serveurs hors GPU" : "Non-GPU server", report.energy.serverJ]] as const).map(([label, amount]) => <div key={label} className="contents"><dt>{label}</dt><dd>{new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 4 }).format(amount)} J</dd></div>)}</dl></details></> : <p>{fr ? "Énergie hybride : NA; il faut des compteurs complets et un modèle à paramètres scalaires documentés. Les hypothèses CMM et identités ambiguës ne sont pas injectées." : "Hybrid energy: NA; complete counters and a model with documented scalar parameters are required. CMM hypotheses and ambiguous identities are not injected."}</p>}
      <p>{fr ? "Les sommes sont calculées requête par requête; l'énergie des lectures KV est intégrée une fois au terme d'attention. Le contenu du fichier reste dans ce navigateur." : "Energies are calculated per inference and summed; KV reads are included once in the attention term. The file remains in this browser."}</p>
      {report.records.length === 0 && <p>{fr ? "Aucun appel d'inférence explicite n'a été trouvé. Les compteurs de session/tour restent agrégés et ne sont pas répartis arbitrairement." : "No explicit inference call was found. Session/turn counters remain aggregate and are not arbitrarily split."}</p>}
      {redacted && report.records.length > 0 && <button type="button" className="rounded border px-3 py-1 underline" onClick={() => { const url = URL.createObjectURL(new Blob([redacted], { type: "application/json" })); const link = document.createElement("a"); link.href = url; link.download = "cleanmymap-inferences-redacted.json"; link.click(); URL.revokeObjectURL(url); }}>{fr ? "Télécharger l'export local expurgé" : "Download redacted local export"}</button>}
    </div>}
  </section>;
}
