"use client";

import { useMemo, useRef, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { calculatePersonalAiUsageCoverage, HISTORICAL_CLEANMYMAP_USAGE, MAX_COVERAGE_TRACE_SEGMENTS, type PersonalAiUsageSegment } from "@/lib/environmental-impact-estimator/personal-ai-usage-coverage";
import { personalAiProductLabel, type PersonalAiProductIdentity } from "@/lib/environmental-impact-estimator/personal-ai-product-identity";
import { FrenchAnnualImpactComparison } from "./french-annual-impact-comparison";

function fmt(value: number | null): string { return value === null ? "Inconnu / NA" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value); }

export function PersonalAiUsageCoveragePanel({ documented = [] }: { documented?: readonly PersonalAiUsageSegment[] }) {
  const [supplements, setSupplements] = useState<PersonalAiUsageSegment[]>([]);
  const supplementSequence = useRef(0);
  const [productIdentity, setProductIdentity] = useState<PersonalAiProductIdentity>("openai:assistant-allocation");
  const [volume, setVolume] = useState("");
  const [kind, setKind] = useState<"DECLARED" | "ESTIMATED">("ESTIMATED");
  const [model, setModel] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [periodUnknown, setPeriodUnknown] = useState(false);
  const [provenance, setProvenance] = useState("");
  const [uncertainty, setUncertainty] = useState("");
  const [outsideScope, setOutsideScope] = useState(false);
  const [historicalExample, setHistoricalExample] = useState(false);
  const [error, setError] = useState("");
  const coverage = useMemo(() => calculatePersonalAiUsageCoverage(historicalExample ? HISTORICAL_CLEANMYMAP_USAGE : [...documented, ...supplements]), [documented, historicalExample, supplements]);

  function addSupplement() {
    const parsed = volume.trim() === "" ? null : Number(volume);
    if (!outsideScope) { setError("Confirmez que cette activité est hors du périmètre des lignes déjà importées."); return; }
    if ((parsed !== null && (!Number.isSafeInteger(parsed) || parsed < 0)) || (!periodUnknown && (!periodStart || !periodEnd || periodStart > periodEnd)) || !provenance.trim() || !uncertainty.trim()) {
      setError("Renseignez un volume entier ou laissez-le inconnu, des bornes de période valides (ou inconnues), la provenance et l'incertitude."); return;
    }
    const dayAfterEnd = periodUnknown ? null : new Date(`${periodEnd}T00:00:00.000Z`);
    if (dayAfterEnd) dayAfterEnd.setUTCDate(dayAfterEnd.getUTCDate() + 1);
    const candidate: PersonalAiUsageSegment = {
      id: `supplement-${++supplementSequence.current}`, platform: personalAiProductLabel(productIdentity), productIdentity,
      model: model.trim() || null, profile: "ALL_SCENARIOS",
      periodStartUtc: periodUnknown ? null : new Date(`${periodStart}T00:00:00.000Z`).toISOString(),
      periodEndUtc: dayAfterEnd?.toISOString() ?? null, volume: parsed, status: kind,
      provenance: provenance.trim(), uncertainty: uncertainty.trim(),
    };
    setHistoricalExample(false);
    setSupplements((current) => [...current, candidate]);
    setVolume(""); setOutsideScope(false); setError("");
  }

  function addHistoricalExample() {
    setHistoricalExample(true);
  }

  const shownSegments = coverage.segments.slice(0, MAX_COVERAGE_TRACE_SEGMENTS);
  return <CmmCard className="p-5">
    <h3 className="text-lg font-bold text-slate-900">Compléter un relevé partiel</h3>
    <p className="mt-2 text-sm text-slate-700">Usage physique, usage comptabilisé par le fournisseur, usage facturé et usage estimé sont des notions distinctes. Un coût facturé seul ne permet pas de déduire les tokens. Les ajouts restent locaux à cette simulation et ne modifient pas les fichiers ou relevés originaux.</p>
    <p className="mt-2 text-sm text-slate-700">OpenAI partage progressivement l’allocation ChatGPT/Codex de certains forfaits à partir de décembre 2026; les chats Instant n’y consomment pas de quota (<a className="font-semibold underline" href="https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">allocation officielle</a>). L’API OpenAI est <a className="font-semibold underline" href="https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">facturée séparément</a>. Cela ne garantit pas un inventaire exhaustif de l’activité physique.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Fournisseur / produit<select className="rounded border p-2" value={productIdentity} onChange={(event) => setProductIdentity(event.target.value as PersonalAiProductIdentity)}><option value="openai:assistant-allocation">ChatGPT / Codex (allocation partagée)</option><option value="openai:api">OpenAI API</option><option value="anthropic:api">Anthropic API</option><option value="google:api">Google API</option><option value="mistral:api">Mistral API</option><option value="other:provider">Autre fournisseur</option></select></label>
      <label className="grid gap-1 text-sm">Statut du volume<select className="rounded border p-2" value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="DECLARED">Déclaré par l’utilisateur</option><option value="ESTIMATED">Estimé</option></select></label>
      <label className="grid gap-1 text-sm">Tokens<input inputMode="numeric" className="rounded border p-2" value={volume} onChange={(event) => setVolume(event.target.value)} /></label>
      <label className="grid gap-1 text-sm">Modèle (facultatif)<input className="rounded border p-2" value={model} onChange={(event) => setModel(event.target.value)} /></label>
      <fieldset className="grid gap-2 text-sm"><legend>Période UTC</legend><label className="flex items-center gap-2"><input type="checkbox" checked={periodUnknown} onChange={(event) => setPeriodUnknown(event.target.checked)} />Période inconnue</label>{!periodUnknown ? <><label className="grid gap-1">Début inclus<input type="date" className="rounded border p-2" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} /></label><label className="grid gap-1">Fin incluse<input type="date" className="rounded border p-2" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} /></label></> : null}</fieldset>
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
      {coverage.performanceLimitReached ? <p role="status" className="mt-3 text-sm text-amber-900">Les compteurs de toutes les lignes restent conservés, mais les traces et agrégats d&apos;impact sont suspendus au-delà de {MAX_COVERAGE_TRACE_SEGMENTS} lignes avec données calculables afin de préserver les performances du navigateur. Réduisez la sélection pour calculer les traces.</p> : null}
      {coverage.aggregates.length > 0 ? <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold">Agrégats d&apos;impacts compatibles par profil d&apos;usage</summary><ul className="mt-2 grid gap-1 text-sm">{coverage.aggregates.map((item) => <li key={`${item.profile}-${item.scenario}`}>{item.profile} · {item.scenario} : électricité IT {fmt(item.physicalTotals.itEnergyKwh)} kWh; émissions opérationnelles {fmt(item.physicalTotals.operationalKgCo2e)} kg CO₂e. Les indicateurs ne sont additionnés que si chaque profil contribue une valeur calculable.</li>)}</ul></details> : null}
      {supplements.length > 0 ? <ul className="mt-3 grid gap-2 text-sm">{coverage.segments.filter(({ segment }) => segment.status !== "DOCUMENTED").map(({ segment, compatibilityIssue }) => <li key={segment.id} className="rounded border p-3"><strong>{segment.platform}</strong> · {segment.status === "ESTIMATED" ? "estimé" : "déclaré"} · {fmt(segment.volume)} tokens · {segment.model ?? "modèle inconnu"} · profils simulés U1/U2/U3 · {segment.periodStartUtc && segment.periodEndUtc ? `${segment.periodStartUtc} – ${segment.periodEndUtc} UTC` : "Période inconnue"}<br />Provenance : {segment.provenance}. Incertitude : {segment.uncertainty}.{compatibilityIssue ? <span className="block text-rose-800">{compatibilityIssue}</span> : null}</li>)}</ul> : null}
    <details className="mt-4"><summary className="cursor-pointer font-semibold">Impacts calculés séparément par profil (bas, central, haut)</summary><div className="mt-2 grid gap-3">{coverage.segments.length > shownSegments.length ? <p role="status">Traces affichées pour {shownSegments.length} lignes au maximum; les autres données importées restent conservées.</p> : null}{shownSegments.map(({ segment, scenarios, compatibilityIssue }) => <section key={segment.id} className="rounded border p-3 text-sm"><h4 className="font-semibold">{segment.platform} · {segment.status === "ESTIMATED" ? "estimation" : segment.status === "DECLARED" ? "déclaration" : "relevé fournisseur"} · {segment.model ?? "modèle inconnu"}</h4>{compatibilityIssue ? <p className="text-rose-800">{compatibilityIssue}</p> : null}{scenarios ? scenarios.cases.map((profileCase) => <div key={`${profileCase.usageProfile.id}-${profileCase.hosting.id}`} className="mt-2"><strong>Profil {profileCase.usageProfile.id} ({profileCase.usageProfile.qualification})</strong><ul className="grid gap-1">{(["low", "central", "high"] as const).map((scenario) => { const result = profileCase.results[scenario]; const totals = result.physicalTotals; return <li key={scenario}>{scenario === "low" ? "Bas" : scenario === "central" ? "Central" : "Haut"} : électricité IT/site {fmt(totals.itEnergyKwh)} / {fmt(totals.facilityEnergyKwh)} kWh; carbone opérationnel/incorporé/ACV partielle {fmt(totals.operationalKgCo2e)} / {fmt(totals.embodiedKgCo2e)} / {fmt(totals.partialLcaKgCo2e)} kg CO₂e; eau directe/indirecte/totale {fmt(totals.directWaterLiters)} / {fmt(totals.indirectWaterLiters)} / {fmt(totals.totalWaterLiters)} L; énergie primaire {fmt(totals.primaryEnergyMj ?? null)} MJ; épuisement des ressources {fmt(totals.abioticDepletionKgSbEq ?? null)} kg Sb-éq. Méthode : {result.scientificTrace.method}. <details><summary className="inline cursor-pointer underline">Trace et hypothèses</summary><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2 text-xs">{JSON.stringify(result.scientificTrace, null, 2)}</pre></details></li>; })}</ul><FrenchAnnualImpactComparison series={(["low", "central", "high"] as const).map((scenario) => ({
        label: { fr: scenario === "low" ? "Bas" : scenario === "central" ? "Central" : "Haut", en: scenario === "low" ? "Low" : scenario === "central" ? "Central" : "High" },
        amounts: profileCase.results[scenario].educationalComparisonAmounts,
      }))} /></div>) : <p>{compatibilityIssue ?? "Impacts indisponibles faute de volume qualifié."}</p>}<p className="mt-1 text-slate-600">{segment.provenance} · {segment.uncertainty} · période : {segment.periodStartUtc && segment.periodEndUtc ? `${segment.periodStartUtc} – ${segment.periodEndUtc}` : "inconnue"}. Région de source : {segment.sourceRegion ?? "inconnue"}; facteur régional scientifique utilisé : {segment.estimatorInput?.region ?? "aucun"}.</p></section>)}</div></details>
  </CmmCard>;
}
