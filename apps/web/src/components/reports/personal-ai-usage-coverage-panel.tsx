"use client";

import { useMemo, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { calculatePersonalAiUsageCoverage, HISTORICAL_CLEANMYMAP_USAGE, type PersonalAiUsageSegment } from "@/lib/environmental-impact-estimator/personal-ai-usage-coverage";

function fmt(value: number | null): string { return value === null ? "Inconnu / NA" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value); }

export function PersonalAiUsageCoveragePanel({ documented = [] }: { documented?: readonly PersonalAiUsageSegment[] }) {
  const [supplements, setSupplements] = useState<PersonalAiUsageSegment[]>([]);
  const [platform, setPlatform] = useState("ChatGPT");
  const [volume, setVolume] = useState("");
  const [kind, setKind] = useState<"DECLARED" | "ESTIMATED">("ESTIMATED");
  const [model, setModel] = useState("");
  const [period, setPeriod] = useState("");
  const [provenance, setProvenance] = useState("");
  const [uncertainty, setUncertainty] = useState("");
  const [outsideScope, setOutsideScope] = useState(false);
  const [historicalExample, setHistoricalExample] = useState(false);
  const [error, setError] = useState("");
  const coverage = useMemo(() => calculatePersonalAiUsageCoverage(historicalExample ? HISTORICAL_CLEANMYMAP_USAGE : [...documented, ...supplements]), [documented, historicalExample, supplements]);

  function overlapsImportedScope(candidate: PersonalAiUsageSegment): boolean {
    const isoRange = (value: string): [number, number] | null => {
      const match = /^(\d{4}-\d{2}-\d{2}T[^ ]+) – (\d{4}-\d{2}-\d{2}T[^ ]+)$/.exec(value);
      if (!match) return null;
      const start = Date.parse(match[1]!); const end = Date.parse(match[2]!);
      return Number.isFinite(start) && Number.isFinite(end) && start < end ? [start, end] : null;
    };
    return [...documented, ...supplements].some((item) => {
      if (item.platform.trim().toLowerCase() !== candidate.platform.trim().toLowerCase()) return false;
      const current = isoRange(item.period); const incoming = isoRange(candidate.period);
      return !current || !incoming || (current[0] < incoming[1] && incoming[0] < current[1]);
    });
  }

  function addSupplement() {
    const parsed = Number(volume);
    if (!outsideScope) { setError("Confirmez que cette activité est hors du périmètre des lignes déjà importées."); return; }
    if (!Number.isSafeInteger(parsed) || parsed < 0 || !platform.trim() || !period.trim() || !provenance.trim() || !uncertainty.trim()) {
      setError("Renseignez un volume entier, le fournisseur, la période, la provenance et l'incertitude."); return;
    }
    const candidate: PersonalAiUsageSegment = { id: `supplement-${supplements.length + 1}`, platform: platform.trim(), model: model.trim() || null, profile: "ALL_SCENARIOS", period: period.trim(), volume: parsed, status: kind, provenance: provenance.trim(), uncertainty: uncertainty.trim() };
    if (overlapsImportedScope(candidate)) { setError("Chevauchement possible avec le relevé importé pour ce produit. Gardez cette ligne séparée ou corrigez son fournisseur/produit et sa période; ne l'ajoutez pas au total."); return; }
    setHistoricalExample(false);
    setSupplements((current) => [...current, candidate]);
    setVolume(""); setOutsideScope(false); setError("");
  }

  function addHistoricalExample() {
    setHistoricalExample(true);
  }

  return <CmmCard className="p-5">
    <h3 className="text-lg font-bold text-slate-900">Compléter un relevé partiel</h3>
    <p className="mt-2 text-sm text-slate-700">Usage physique, usage comptabilisé par le fournisseur, usage facturé et usage estimé sont des notions distinctes. Un coût facturé seul ne permet pas de déduire les tokens. Les ajouts restent locaux à cette simulation et ne modifient pas les fichiers ou relevés originaux.</p>
    <p className="mt-2 text-sm text-slate-700">OpenAI annonce le démarrage progressif de l’unification des allocations ChatGPT/Codex en décembre 2026; les chats Instant sont exclus de cette allocation. Cette unification ne garantit donc pas un inventaire exhaustif de l’activité physique. <a className="font-semibold underline" href="https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits" target="_blank" rel="noreferrer">Documentation officielle OpenAI</a>.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Fournisseur / produit<input className="rounded border p-2" value={platform} onChange={(event) => setPlatform(event.target.value)} /></label>
      <label className="grid gap-1 text-sm">Statut du volume<select className="rounded border p-2" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="DECLARED">Déclaré par l’utilisateur</option><option value="ESTIMATED">Estimé</option></select></label>
      <label className="grid gap-1 text-sm">Tokens<input inputMode="numeric" className="rounded border p-2" value={volume} onChange={(event) => setVolume(event.target.value)} /></label>
      <label className="grid gap-1 text-sm">Modèle (facultatif)<input className="rounded border p-2" value={model} onChange={(event) => setModel(event.target.value)} /></label>
      <label className="grid gap-1 text-sm">Période<textarea className="rounded border p-2" value={period} onChange={(event) => setPeriod(event.target.value)} placeholder="Dates ou période inconnue explicitement" /></label>
      <label className="grid gap-1 text-sm">Provenance<textarea className="rounded border p-2" value={provenance} onChange={(event) => setProvenance(event.target.value)} /></label>
      <label className="grid gap-1 text-sm sm:col-span-2">Incertitude / limites<textarea className="rounded border p-2" value={uncertainty} onChange={(event) => setUncertainty(event.target.value)} /></label>
    </div>
    <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={outsideScope} onChange={(event) => setOutsideScope(event.target.checked)} /><span>Je confirme que cette ligne décrit une activité hors du périmètre fournisseur/modèle/période déjà comptabilisé ci-dessus.</span></label>
    <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={addSupplement} className="rounded-lg bg-rose-700 px-4 py-2 font-semibold text-white">Ajouter au calcul local</button><button type="button" onClick={addHistoricalExample} className="rounded-lg border px-4 py-2 font-semibold">Charger l’exemple historique CleanMyMap (isolé)</button><button type="button" onClick={() => { setSupplements([]); setHistoricalExample(false); }} className="rounded-lg border px-4 py-2">Effacer les ajouts locaux</button></div>
    {error ? <p role="alert" className="mt-2 text-sm text-rose-800">{error}</p> : null}
    {historicalExample ? <p className="mt-3 rounded bg-amber-50 p-3 text-sm text-amber-950">Exemple historique isolé : il remplace la vue de couverture du relevé sélectionné le temps de l&apos;illustration et n&apos;est jamais additionné aux imports.</p> : null}
    <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
      <p>Volume documenté dans les relevés sélectionnés : <strong>{fmt(coverage.documentedTokens)}</strong></p>
      <p>Volume déclaré en complément : <strong>{fmt(coverage.declaredTokens)}</strong> · estimé : <strong>{fmt(coverage.estimatedTokens)}</strong></p>
      <p>Total consolidé connu : <strong>{fmt(coverage.consolidatedTokens)}</strong> · usages potentiellement manquants : <strong>Inconnus</strong></p>
      {coverage.correctionPercent !== null ? <p>Correction par rapport au relevé documenté et déclaré : <strong>+{fmt(coverage.correctionPercent)} %</strong>. Cette comparaison ne mesure pas l’activité physique.</p> : null}
      <p className="mt-1 text-amber-900">{coverage.warning}</p>
    </div>
    {coverage.aggregates.length > 0 ? <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold">Agrégats d&apos;impacts compatibles par profil d&apos;usage</summary><ul className="mt-2 grid gap-1 text-sm">{coverage.aggregates.map((item) => <li key={`${item.profile}-${item.scenario}`}>{item.profile} · {item.scenario} : électricité IT {fmt(item.physicalTotals.itEnergyKwh)} kWh; émissions opérationnelles {fmt(item.physicalTotals.operationalKgCo2e)} kg CO₂e. Les indicateurs ne sont additionnés que si chaque profil contribue une valeur calculable.</li>)}</ul></details> : null}
    {supplements.length > 0 ? <ul className="mt-3 grid gap-2 text-sm">{supplements.map((item) => <li key={item.id} className="rounded border p-3"><strong>{item.platform}</strong> · {item.status === "ESTIMATED" ? "estimé" : "déclaré"} · {fmt(item.volume)} tokens · {item.model ?? "modèle inconnu"} · profils simulés U1/U2/U3 · {item.period}<br />Provenance : {item.provenance}. Incertitude : {item.uncertainty}.</li>)}</ul> : null}
    <details className="mt-4"><summary className="cursor-pointer font-semibold">Impacts calculés séparément par profil (bas, central, haut)</summary><div className="mt-2 grid gap-3">{coverage.segments.map(({ segment, scenarios }) => <section key={segment.id} className="rounded border p-3 text-sm"><h4 className="font-semibold">{segment.platform} · {segment.status === "ESTIMATED" ? "estimation" : segment.status === "DECLARED" ? "déclaration" : "relevé fournisseur"} · {segment.model ?? "modèle inconnu"}</h4>{scenarios ? scenarios.cases.map((profileCase) => <div key={`${profileCase.usageProfile.id}-${profileCase.hosting.id}`} className="mt-2"><strong>Profil {profileCase.usageProfile.id} ({profileCase.usageProfile.qualification})</strong><ul className="grid gap-1">{(["low", "central", "high"] as const).map((scenario) => { const result = profileCase.results[scenario]; const totals = result.physicalTotals; return <li key={scenario}>{scenario === "low" ? "Bas" : scenario === "central" ? "Central" : "Haut"} : électricité IT/site {fmt(totals.itEnergyKwh)} / {fmt(totals.facilityEnergyKwh)} kWh; carbone opérationnel/incorporé/ACV partielle {fmt(totals.operationalKgCo2e)} / {fmt(totals.embodiedKgCo2e)} / {fmt(totals.partialLcaKgCo2e)} kg CO₂e; eau directe/indirecte/totale {fmt(totals.directWaterLiters)} / {fmt(totals.indirectWaterLiters)} / {fmt(totals.totalWaterLiters)} L; énergie primaire {fmt(totals.primaryEnergyMj ?? null)} MJ; épuisement des ressources {fmt(totals.abioticDepletionKgSbEq ?? null)} kg Sb-éq. Méthode : {result.scientificTrace.method}. <details><summary className="inline cursor-pointer underline">Trace et hypothèses</summary><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2 text-xs">{JSON.stringify(result.scientificTrace, null, 2)}</pre></details></li>; })}</ul></div>) : <p>Impacts indisponibles faute de volume.</p>}<p className="mt-1 text-slate-600">{segment.provenance} · {segment.uncertainty} · période : {segment.period}. Région inconnue; les facteurs régionaux restent indisponibles si le moteur ne possède pas de facteur compatible.</p></section>)}</div></details>
  </CmmCard>;
}
