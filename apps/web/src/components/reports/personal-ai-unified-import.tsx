"use client";

import { useEffect, useRef, useState } from "react";
import { CCUSAGE_AGENTS, parseCcusageDaily, type CcusageAgent, type CcusageReport } from "@/lib/environmental-impact-estimator/cleanmymap-ccusage";
import { PersonalAiImportClient } from "./personal-ai-import-client";
import { PersonalAiInferenceImport } from "./personal-ai-inference-import";
import { PersonalAiCleanMyMapPanel, ProviderPreview } from "./personal-ai-cleanmymap-panel";
import { PersonalAiCacheResults } from "./personal-ai-cache-results";

type Format = "provider" | "inference" | "ccusage";

/** Inspect local file structure only; each existing importer remains responsible for validation. */
export async function detectPersonalAiFileFormat(file: File): Promise<{ format: Format; agent?: CcusageAgent }> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (!["json", "jsonl", "csv", "pdf"].includes(extension ?? "")) throw new Error("UNSUPPORTED_FILE");
  if (extension === "json" && file.size <= 10_000_000) {
    const data: unknown = JSON.parse(await file.text());
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const root = data as Record<string, unknown>;
      if (root.schema === "cmm-physical-inferences-v1") return { format: "inference" };
      if (Array.isArray(root.daily)) {
        const first = root.daily[0] as Record<string, unknown> | undefined;
        const agent = Array.isArray(first?.agents) ? "all" : typeof first?.agent === "string" && CCUSAGE_AGENTS.includes(first.agent as CcusageAgent) ? first.agent as CcusageAgent : undefined;
        return { format: "ccusage", agent };
      }
    }
  }
  if (extension === "jsonl") {
    const lines = (await file.slice(0, 100_000).text()).split(/\r?\n/);
    for (const line of lines) {
      try {
        const row = JSON.parse(line) as Record<string, unknown>;
        if (!row || typeof row !== "object") continue;
        const payload = row.payload && typeof row.payload === "object" ? row.payload as Record<string, unknown> : null;
        const call = row.inference_call ?? payload?.inference_call ?? row;
        if (call && typeof call === "object" && (typeof (call as Record<string, unknown>).inference_call_id === "string" || typeof (call as Record<string, unknown>).inferenceId === "string")) return { format: "inference" };
      } catch { /* Ignore incomplete lines in the local prefix. */ }
    }
  }
  return { format: "provider" };
}

function DailyImport({ file, agent, isFrench: fr }: { file: File; agent?: CcusageAgent; isFrench: boolean }) {
  const [report, setReport] = useState<CcusageReport | null>(null);
  const [error, setError] = useState("");
  const [cloud, setCloud] = useState(false);
  const [calculated, setCalculated] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<CcusageAgent | "">(agent ?? "");
  useEffect(() => {
    let active = true;
    if (!selectedAgent || file.size > 10_000_000) return () => { active = false; };
    void file.text().then(content => {
      const parsed = parseCcusageDaily(content, selectedAgent);
      if (active) setReport(parsed);
    }).catch(() => {
      if (active) setError(fr ? "Rapport quotidien non reconnu. Vérifiez l’application source." : "Unrecognized daily report. Check the source application.");
    });
    return () => { active = false; };
  }, [file, selectedAgent, fr]);
  return <div className="space-y-3">
    <label className="grid gap-1 text-sm">{fr ? "Application source" : "Source application"}
      <select value={selectedAgent} onChange={event => { setSelectedAgent(event.target.value as CcusageAgent | ""); setReport(null); setCalculated(false); setCloud(false); setError(""); }}>
        <option value="">{fr ? "Sélectionner l’application" : "Select application"}</option>
        {CCUSAGE_AGENTS.map(item => <option key={item} value={item}>{item}</option>)}
      </select>
    </label>
    {(error || file.size > 10_000_000) && <p role="alert">{error || (fr ? "Rapport trop volumineux." : "Report too large.")}</p>}
    {report && report.rows.length > 0 && report.remainder === 0 && <>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={cloud} onChange={event => { setCloud(event.target.checked); setCalculated(false); }} />{fr ? "Je confirme que ces usages concernent des modèles cloud." : "I confirm these usages concern cloud models."}</label>
      {cloud && !calculated && <button type="button" className="rounded bg-rose-700 px-4 py-2 font-semibold text-white" onClick={() => setCalculated(true)}>{fr ? "Calculer" : "Calculate"}</button>}
      {calculated && <details><summary className="cursor-pointer text-sm">{fr ? "Détails du calcul" : "Calculation details"}</summary>
        <PersonalAiCacheResults input={{ groups: report.rows.map(row => ({ split: row.split, requests: null, model: row.model })) }} isFrench={fr} provenance={fr ? "Relevé quotidien local, couverture partielle" : "Local daily report, partial coverage"} />
      </details>}
    </>}
    {report && (report.rows.length === 0 || report.remainder > 0) && <p role="status">{fr ? "Relevé incomplet : ventilation indisponible." : "Incomplete report: breakdown unavailable."}</p>}
  </div>;
}

export function PersonalAiUnifiedImport({ isFrench: fr }: { isFrench: boolean }) {
  const [selection, setSelection] = useState<{ file: File; format: Format; agent?: CcusageAgent; id: number } | null>(null);
  const [error, setError] = useState("");
  const generation = useRef(0);
  async function select(file?: File) {
    const current = ++generation.current;
    setSelection(null); setError("");
    if (!file) return;
    try {
      const detected = await detectPersonalAiFileFormat(file);
      if (generation.current === current) setSelection({ file, ...detected, id: current });
    } catch {
      if (generation.current === current) setError(fr ? "Fichier non reconnu. Formats acceptés : JSON, JSONL, CSV et PDF textuel." : "Unrecognized file. Supported formats: JSON, JSONL, CSV and text PDF.");
    }
  }
  return <section className="space-y-3 rounded-xl border border-slate-400/40 p-4">
    <label className="grid gap-2 text-sm font-semibold">{fr ? "Votre facture ou relevé de consommation" : "Your invoice or usage report"}
      <input type="file" accept=".json,.jsonl,.csv,.pdf,application/json,text/csv,application/pdf" onChange={event => void select(event.currentTarget.files?.[0])} className="max-w-full text-sm" />
    </label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {selection && <div key={selection.id}>
      {selection.format === "inference" ? <PersonalAiInferenceImport isFrench={fr} requireCalculation externalFile={selection.file} />
        : selection.format === "ccusage" ? <DailyImport file={selection.file} agent={selection.agent} isFrench={fr} />
        : <PersonalAiImportClient externalFile={selection.file} renderSimulation={rows => <ProviderPreview rows={rows} isFrench={fr} requireCalculation />} />}
    </div>}
    <details className="text-sm"><summary className="cursor-pointer">{fr ? "Options d’import avancées" : "Advanced import options"}</summary>
      <PersonalAiCleanMyMapPanel isFrench={fr} allowImports importsOnly />
    </details>
  </section>;
}
