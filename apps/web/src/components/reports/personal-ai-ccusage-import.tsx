"use client";
import { useRef, useState } from "react";
import { buildCcusageCommand, ccusageDataDirectoryVariable, CCUSAGE_AGENTS, CCUSAGE_MAX_BYTES, CCUSAGE_VALIDATED_VERSION, parseCcusageDaily, type CcusageAgent, type CcusageReport } from "@/lib/environmental-impact-estimator/cleanmymap-ccusage";

export function PersonalAiCcusageImport({ isFrench, onReport }: { isFrench: boolean; onReport: (report: CcusageReport | null) => void }) {
  const fr = isFrench;
  const [agent, setAgent] = useState<CcusageAgent>("codex");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [shell, setShell] = useState<"posix" | "powershell" | "cmd">("posix");
  const [customDataDir, setCustomDataDir] = useState("");
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [report, setReport] = useState<CcusageReport | null>(null);
  const generation = useRef(0);
  const names: Partial<Record<CcusageAgent, string>> = { all: fr ? "Tous les agents" : "All agents", codex: "OpenAI Codex", claude: "Claude Code", gemini: "Gemini CLI", antigravity: "Google Antigravity", copilot: "GitHub Copilot CLI", opencode: "OpenCode", qwen: "Qwen", kimi: "Kimi" };
  let command = "";
  try { command = buildCcusageCommand(agent, start, end, shell, customDataDir); } catch { /* Missing or invalid dates/path: no shell command. */ }
  async function load(file: File | undefined) {
    const version = ++generation.current;
    setError(""); setReport(null); onReport(null);
    if (!file) return;
    try {
      if (file.size > CCUSAGE_MAX_BYTES || !file.name.toLowerCase().endsWith(".json")) throw new Error("invalid file");
      const parsed = parseCcusageDaily(await file.text(), agent);
      if (generation.current !== version) return;
      setReport(parsed); onReport(parsed);
    } catch { if (generation.current === version) setError(fr ? "Rapport quotidien ccusage non reconnu ou compteurs incohérents. Vérifiez la commande, la version et l’application." : "Unrecognized ccusage daily report or inconsistent counters. Check the command, version and agent."); }
  }
  async function copyCommand() {
    if (!command) return;
    try { await navigator.clipboard.writeText(command); setCopyStatus(fr ? "Commande copiée" : "Command copied"); }
    catch { setCopyStatus(fr ? "Copie indisponible : sélectionnez le texte." : "Clipboard unavailable: select the text."); }
  }
  return <section className="space-y-3" aria-label="ccusage">
    <p className="text-sm">{fr ? "Exportez les compteurs des journaux locaux. Pas de clé API ni de transcript requis. Un seul rapport quotidien à la fois; les usages sur d’autres appareils peuvent manquer." : "Export local log counters. No API key or transcript required. One daily report at a time; activity on other devices may be missing."} <a className="underline" href="https://ccusage.com/guide/installation" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "Installation et version" : "Installation and version"}</a></p>
    <div className="grid gap-2 sm:grid-cols-2 text-sm">
      <label className="grid gap-1">{fr ? "Application" : "Agent"}<select className="rounded border p-2" value={agent} onChange={event => { generation.current++; setAgent(event.target.value as CcusageAgent); setCustomDataDir(""); setReport(null); onReport(null); setError(""); }}>{CCUSAGE_AGENTS.map(a => <option key={a} value={a}>{names[a] ?? a}</option>)}</select></label>
      <label className="grid gap-1">Terminal<select className="rounded border p-2" value={shell} onChange={event => setShell(event.target.value as typeof shell)}><option value="posix">Bash / macOS / Linux</option><option value="cmd">Windows CMD</option><option value="powershell">Windows PowerShell</option></select></label>
      <label className="grid gap-1">{fr ? "Début inclus (UTC)" : "Start inclusive (UTC)"}<input className="rounded border p-2" type="date" value={start} onChange={event => setStart(event.target.value)} /></label>
      <label className="grid gap-1">{fr ? "Fin incluse (UTC)" : "End inclusive (UTC)"}<input className="rounded border p-2" type="date" min={start || undefined} value={end} onChange={event => setEnd(event.target.value)} /></label>
    </div>
    {command ? <div className="space-y-1"><code className="block break-all rounded bg-slate-100 p-2 text-xs select-all">{command}</code><button type="button" className="rounded border px-3 py-1 text-sm font-medium" onClick={() => void copyCommand()}>{fr ? "Copier" : "Copy"}</button><span role="status" className="ml-2 text-xs">{copyStatus}</span></div> : <p className="text-xs">{fr ? "Choisissez une période valide pour générer la commande." : "Choose a valid date range to generate a command."}</p>}
    {ccusageDataDirectoryVariable(agent) && <label className="grid gap-1 text-sm">{fr ? `Répertoire de journaux personnalisé (${ccusageDataDirectoryVariable(agent)})` : `Custom log directory (${ccusageDataDirectoryVariable(agent)})`}<input className="rounded border p-2" type="text" value={customDataDir} onChange={event => setCustomDataDir(event.target.value)} autoComplete="off" /></label>}
    <details className="text-sm"><summary className="cursor-pointer font-medium">{fr ? "Configurer les journaux" : "Configure logs"}</summary><p>{fr ? `Vérifiez d’abord npx --yes ccusage@${CCUSAGE_VALIDATED_VERSION} --version. Le chemin saisi est utilisé uniquement dans la commande locale affichée; pour plusieurs agents, configurez leurs variables séparément.` : `First verify npx --yes ccusage@${CCUSAGE_VALIDATED_VERSION} --version. The path is used only in the displayed local command; configure each source separately for unified reports.`} <a className="underline" href="https://ccusage.com/guide/environment-variables" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "Chemins" : "Paths"}</a> · <a className="underline" href="https://ccusage.com/guide/configuration" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{fr ? "Périodes et options" : "Date ranges and options"}</a></p></details>
    <label className="grid gap-1 text-sm font-medium">{fr ? "Importer le JSON ccusage" : "Import ccusage JSON"}<input key={agent} type="file" accept=".json,application/json" onChange={event => void load(event.currentTarget.files?.[0])} className="max-w-full text-sm" /></label>
    {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
    {report && <div className="text-sm space-y-1">{report.rows.length === 0
      ? <p role="status">{fr ? "Aucune donnée quotidienne sur la période; aucune consommation n'est calculée." : "No daily data for this period; no usage is calculated."}</p>
      : <p>{new Intl.NumberFormat(fr ? "fr-FR" : "en-US").format(report.total)} tokens · {report.rows.length} {fr ? "lignes" : "rows"} · {fr ? "journaux locaux partiels" : "partial local logs"}.</p>}{report.remainder > 0 && <p role="status">{fr ? "Tokens non ventilés :" : "Unclassified tokens:"} {report.remainder}. {fr ? "Projection complète indisponible." : "Complete projection unavailable."}</p>} {report.ignoredSections.length > 0 && <p>{fr ? "Autres sections ignorées pour éviter les doublons :" : "Other sections ignored to prevent duplication:"} {report.ignoredSections.join(", ")}.</p>}</div>}
  </section>;
}
