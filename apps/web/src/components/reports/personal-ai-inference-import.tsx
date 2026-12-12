"use client";

import { useState } from "react";
import { estimatePhysicalInferences, exportRedactedInferenceRecords, parseCodexInferenceTraceJsonl, parseRedactedInferenceExport, type PhysicalInferenceReport } from "@/lib/environmental-impact-estimator/cleanmymap-request-usage";

const MAX_BYTES = 10_000_000;
export function PersonalAiInferenceImport({ isFrench }: { isFrench: boolean }) {
  const [report, setReport] = useState<PhysicalInferenceReport | null>(null);
  const [redacted, setRedacted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fr = isFrench;
  async function load(file?: File) {
    setReport(null); setRedacted(null); setError(null);
    if (!file) return;
    if (file.size > MAX_BYTES) { setError(fr ? "Fichier trop volumineux (10 Mo maximum)." : "File too large (10 MB maximum)."); return; }
    try {
      const inputs = file.name.toLowerCase().endsWith(".jsonl") ? parseCodexInferenceTraceJsonl(await file.text()) : parseRedactedInferenceExport(JSON.parse(await file.text()) as unknown);
      const next = estimatePhysicalInferences(inputs);
      setReport(next); setRedacted(exportRedactedInferenceRecords(next.records));
    } catch { setError(fr ? "Export local expurgé non reconnu ou invalide; aucun contenu n'a été transmis." : "Redacted local export is unrecognized or invalid; no content was transmitted."); }
  }
  const percent = (n: number) => new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { style: "percent", maximumFractionDigits: 1 }).format(n);
  return <section className="space-y-3" aria-label={fr ? "Données par requête" : "Per-request data"}>
    <p className="text-sm">{fr ? "Import local d'un export expurgé contenant uniquement des identifiants d'inférence, dates, modèles, compteurs et métadonnées techniques. Les sessions, tours et réponses avec outils ne sont pas interprétés comme des inférences." : "Locally import a redacted export containing only inference IDs, dates, models, counters and technical metadata. Sessions, turns and tool responses are not treated as inferences."}</p>
    <label className="grid gap-1 text-sm">{fr ? "Trace Codex ou export expurgé (JSONL/JSON)" : "Codex trace or redacted export (JSONL/JSON)"}<input type="file" accept="application/json,.json,.jsonl,application/x-ndjson" onChange={event => void load(event.currentTarget.files?.[0])} /></label>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {report && <div className="space-y-2 text-sm" role="status">
      <p>{fr ? "Couverture de ce fichier seulement · inférences explicitement identifiées" : "This file only · explicitly identified inferences"}: {report.records.length} · {fr ? "modèles inconnus" : "unknown models"}: {report.unknownModelCount} · {fr ? "doublons exacts ignorés" : "exact duplicates ignored"}: {report.duplicatesIgnored} · {fr ? "identifiants contradictoires exclus" : "conflicting IDs excluded"}: {report.conflictingIds.length}</p>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3"><dt>{fr ? "Calculées individuellement" : "Calculated individually"}</dt><dd>{percent(report.individualShare)}</dd><dt>{fr ? "Estimées depuis agrégats" : "Estimated from aggregates"}</dt><dd>{percent(report.aggregateEstimatedShare)}</dd><dt>{fr ? "Non calculables" : "Not calculable"}</dt><dd>{percent(report.nonCalculableShare)}</dd></dl>
      <p>{fr ? "Énergie GPU modélisée" : "Modelled GPU energy"}: {report.energy === null ? "NA" : `${new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 4 }).format(report.energy.gpuJ)} J`}. {fr ? "Proxy exploratoire non calibré; sommes calculées requête par requête. Le contenu du fichier reste dans ce navigateur." : "Uncalibrated exploratory proxy; computed and summed per inference. The file remains in this browser."}</p>
      {report.records.length === 0 && <p>{fr ? "Aucun appel d'inférence explicite n'a été trouvé. Les compteurs de session/tour restent agrégés et ne sont pas répartis arbitrairement." : "No explicit inference call was found. Session/turn counters remain aggregate and are not arbitrarily split."}</p>}
      {redacted && report.records.length > 0 && <button type="button" className="rounded border px-3 py-1 underline" onClick={() => { const url = URL.createObjectURL(new Blob([redacted], { type: "application/json" })); const link = document.createElement("a"); link.href = url; link.download = "cleanmymap-inferences-redacted.json"; link.click(); URL.revokeObjectURL(url); }}>{fr ? "Télécharger l'export local expurgé" : "Download redacted local export"}</button>}
    </div>}
  </section>;
}
