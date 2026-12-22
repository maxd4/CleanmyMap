import { CmmCard } from "@/components/ui/cmm-card";
import { AiWorkspaceOutput } from "./personal-ai-estimator-workspace";
import { PersonalAiImpactFlow } from "./personal-ai-impact-flow";
import { calculateApiEquivalent } from "@/lib/environmental-impact-estimator/ai-api-equivalent";
import { AiCollectionScenarioPanel } from "@/components/learn/ai-collection-scenario-panel";
import type { PersonalAiFootprintEstimate } from "@/lib/environmental-impact-estimator/personal-ai-estimator";
import type { PersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { PersonalAiScenarioResults } from "./personal-ai-scenario-results";
import { FrenchAnnualImpactComparison } from "./french-annual-impact-comparison";
import { AiClimateContributionsPanel } from "./ai-climate-contributions-panel";
import { OpenAiDirectWaterReference } from "./openai-water-reference";
import { ScientificTraceDetails } from "@/components/environmental-impact-estimator/scientific-trace-details";
import { PersonalAiResultCards } from "./personal-ai-result-cards";
import { PersonalAiCollectionImpact } from "./personal-ai-impact-flow";
import { PersonalAiApiEquivalentCard } from "./personal-ai-api-equivalent";
import { qualityLabel, refinementExplanation } from "./personal-ai-declaration-form";
import type { DeclarationRow } from "./personal-ai-declaration-form";

type Props = {
  estimate: PersonalAiFootprintEstimate | null; scenarioMatrix: PersonalAiScenarioMatrix | null; scenarioProfileId: string;
  scenarioEstimate: PersonalAiFootprintEstimate | null; scenarioSourceLabel: string; selectedScenarioSourceId: string; apiEquivalent: ReturnType<typeof calculateApiEquivalent> | null; error: string;
  visibleItems: DeclarationRow[]; unifiedAction: boolean; isSignedIn: boolean; hasDraftEstimate: boolean; locale: "fr" | "en";
  onProfileChange: (id: string) => void; onSelectScenarioSource: (id: string) => void;
};

export function PersonalAiDeclarationResultsPanel({ estimate, scenarioMatrix, scenarioProfileId, scenarioEstimate, scenarioSourceLabel, selectedScenarioSourceId, visibleItems, unifiedAction, isSignedIn, hasDraftEstimate, locale, apiEquivalent, error, onProfileChange, onSelectScenarioSource }: Props) {
  const t = (fr: string, en: string) => locale === "fr" ? fr : en;
  const number = (value: number | null) => value === null ? "NA" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 6 }).format(value);
  return (
    <>
    {!estimate && <AiWorkspaceOutput>
      <CmmCard as="section" tone="slate" variant="outlined" size="md" className="flex flex-1 flex-col gap-3" ariaLabel={t("Résultats qualifiés", "Qualified results")}>
        <div className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
          <p>{t("Méthode déterminée après saisie", "Method determined after input")}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />EcoLogits</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" aria-hidden="true" />CleanMyMap</span>
          </p>
        </div>
        <PersonalAiImpactFlow totals={null} isFrench={locale === "fr"} pending />
        <PersonalAiApiEquivalentCard result={null} locale={locale} />
      </CmmCard>
      <PersonalAiCollectionImpact position={null} isFrench={locale === "fr"} pending
        statusLabel={error ? t("Calcul indisponible", "Calculation unavailable") : t("Comparaison illustrative, sans compensation.", "Illustrative comparison, without offsetting.")} />
    </AiWorkspaceOutput>}
    <AiWorkspaceOutput>{estimate ? <CmmCard as="section" tone="slate" variant={unifiedAction ? "outlined" : "glass"} size={unifiedAction ? "md" : "lg"} className={unifiedAction ? "flex flex-1 flex-col gap-3" : undefined} aria-label={t("Résultats qualifiés", "Qualified results")}>
      {!unifiedAction && <><h2 id="personal-ai-results-title" className="text-xl font-black text-slate-950 dark:text-slate-100">{t("Résultats qualifiés", "Qualified results")}</h2>
      <p className="mt-2 text-sm text-slate-700 dark:text-slate-100">{t("Qualité des données", "Data quality")} : <strong>{qualityLabel(estimate.dataQuality, locale === "fr")}</strong>. {t("Une valeur indisponible reste distincte de zéro.", "An unavailable value remains distinct from zero.")}</p></>}
      <PersonalAiResultCards indicators={estimate.scientificTrace.indicators} locale={locale} energyKwh={estimate.physicalTotals.facilityEnergyKwh} carbonKg={estimate.physicalTotals.operationalKgCo2e} waterLiters={estimate.physicalTotals.totalWaterLiters} method={estimate.scientificTrace.method.startsWith("ECOLOGITS") ? "ecologits" : (estimate.scientificTrace.method === "CLEANMYMAP_EQUIVALENCE" || estimate.scientificTrace.method === "CLEANMYMAP_CACHE_HYBRID") ? "cleanmymap" : estimate.scientificTrace.method === "MEASURED" ? "measured" : estimate.scientificTrace.method === "AGGREGATED_MIXED" ? "mixed" : estimate.scientificTrace.method === "UNAVAILABLE" ? "unknown" : "generic"} methodLabel={estimate.scientificTrace.method === "CLEANMYMAP_CACHE_HYBRID" ? "CleanMyMap" : estimate.scientificTrace.method.startsWith("ECOLOGITS") ? (estimate.referenceSensitivity ? t("EcoLogits · sensibilité", "EcoLogits · sensitivity") : "EcoLogits") : estimate.scientificTrace.method === "MEASURED" ? t("Mesure qualifiée", "Qualified measurement") : estimate.scientificTrace.method === "UNAVAILABLE" ? t("Indisponible", "Unavailable") : t("Scénario générique", "Generic scenario")} fallbackReason={estimate.physicalRefinement?.status === "UNAVAILABLE" ? refinementExplanation(estimate.physicalRefinement.reasons[0], locale === "fr") : estimate.referenceSensitivity ? t("Point central géométrique de sensibilités documentées ; bornes dans les détails.", "Geometric sensitivity midpoint; bounds are available in the details.") : estimate.physicalRefinement?.status === "APPLIED" && estimate.physicalRefinement.reasons.length ? t("Extension hypothétique : les limites et la capacité mémoire sont détaillées dans la trace.", "Hypothetical extension: limitations and memory capacity are documented in the trace.") : estimate.scientificTrace.method === "GENERIC_FALLBACK" ? (unifiedAction ? (scenarioMatrix?.cases.find(item => item.usageProfile.id === scenarioProfileId)?.architectures.low ? t("La valeur centrale utilise la référence générique indépendante. Les scénarios d’architecture figurent dans les détails.", "The central value uses the independent generic reference. Architecture scenarios are available in the details.") : t("Architecture ou compteurs de génération insuffisamment documentés.", "Architecture or generation counters are insufficiently documented.")) : null) : null}/>
      <PersonalAiApiEquivalentCard result={apiEquivalent} locale={locale} />
      <details className="mt-4 rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-semibold">{locale === "fr" ? "Détails, contributions, comparaison et méthode" : "Details, contributions, comparison and method"}</summary>
      {estimate.referenceSensitivity && <details className="mt-3"><summary className="cursor-pointer font-semibold">{t("Bornes de sensibilité EcoLogits", "EcoLogits sensitivity bounds")}</summary><dl className="mt-2 grid gap-2 text-sm">{([["facilityEnergyKwh", t("Électricité", "Electricity"), "kWh"], ["operationalKgCo2e", t("Carbone opérationnel", "Operational carbon"), "kgCO₂e"], ["totalWaterLiters", t("Eau", "Water"), "L"]] as const).map(([key, label, unit]) => <div key={key}><dt className="font-medium">{label}</dt><dd>{number(estimate.referenceSensitivity!.lower[key] ?? null)} – {number(estimate.referenceSensitivity!.upper[key] ?? null)} {unit}</dd></div>)}</dl></details>}
      {scenarioMatrix && !unifiedAction ? <PersonalAiScenarioResults matrix={scenarioMatrix} selectedProfileId={scenarioProfileId} onProfileChange={onProfileChange} isFrench={locale === "fr"} /> : <><dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{[["Énergie IT", estimate.physicalTotals.itEnergyKwh, "kWh"], ["Énergie site", estimate.physicalTotals.facilityEnergyKwh, "kWh"], ["Énergie murale locale", estimate.physicalTotals.localWallEnergyKwh ?? null, "kWh"], ["CO₂e opérationnel", estimate.physicalTotals.operationalKgCo2e, "kgCO₂e"], ["Eau directe", estimate.physicalTotals.directWaterLiters, "L"], ["Eau indirecte", estimate.physicalTotals.indirectWaterLiters, "L"], ["Eau totale", estimate.physicalTotals.totalWaterLiters, "L"], ["ACV partielle", estimate.physicalTotals.partialLcaKgCo2e, "kgCO₂e"]].map(([label, value, unit]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-600 dark:text-slate-100">{label}</dt><dd className="mt-1 font-bold tabular-nums text-slate-950 dark:text-slate-100">{number(value as number | null)} {unit}</dd></div>)}</dl><FrenchAnnualImpactComparison series={[{ label: { fr: "Cette estimation", en: "This estimate" }, amounts: estimate.educationalComparisonAmounts }]} isFrench={locale === "fr"} /><OpenAiDirectWaterReference estimate={estimate} isFrench={locale === "fr"} /><AiClimateContributionsPanel estimate={estimate} isFrench={locale === "fr"} /><details className="mt-4 rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer font-semibold">{locale === "fr" ? "Hypothèses et méthode de calcul" : "Assumptions and calculation method"}</summary><ScientificTraceDetails isFrench={locale === "fr"} trace={estimate.scientificTrace} /></details></>}
      <p className="mt-4 text-sm text-slate-700 dark:text-slate-100">{estimate.methodologyNotes.join(" ")}</p><p className="mt-2 text-xs text-slate-600 dark:text-slate-100">Méthode {estimate.methodologyTrace.version} · facteurs versionnés {estimate.version} · aucune compensation carbone ou hydrique revendiquée.</p>
      <ul aria-label={locale === "fr" ? "Sources scientifiques" : "Scientific sources"} className="mt-3 grid gap-1 text-sm">{estimate.methodologyTrace.sources.map((source) => { let url = false; try { const parsed = new URL(source); url = (parsed.protocol === "http:" || parsed.protocol === "https:") && !/\s/.test(source); } catch { /* Bibliographic citation, not a URL. */ } return <li key={source} className="break-words">{url ? <a className="text-rose-800 underline" href={source} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{source}</a> : <span>{source}</span>}</li>; })}</ul></details>
    </CmmCard> : null}</AiWorkspaceOutput>

    <AiWorkspaceOutput>{(estimate || (!unifiedAction && visibleItems.some((item) => item.status === "ACTIVE"))) ? <section className={unifiedAction ? "grid gap-3" : "grid gap-3 rounded-2xl border border-sky-300 bg-sky-50 p-4 dark:bg-sky-950/40"} aria-label={t("Équivalence en collecte de déchets", "Waste collection equivalence")}>
      {!unifiedAction && <><h2 id="ai-collection-source-title" className="text-lg font-bold text-sky-950">{t("Équivalence en collecte de déchets", "Waste collection equivalence")}</h2>
      <p className="text-sm text-sky-950">{t("Cette comparaison illustrative ne constitue pas une compensation environnementale.", "This illustrative comparison is not an environmental offset.")}</p></>}
      {(!unifiedAction || isSignedIn) && <details open={!unifiedAction || undefined}>
      {unifiedAction && <summary className="cursor-pointer text-sm">{t("Choisir une autre source", "Choose another source")}</summary>}
      <label className="grid gap-1 text-sm font-semibold text-slate-800 dark:text-slate-100">{t("Source unique pour le scénario de collecte", "Single source for the collection scenario")}
        <select value={selectedScenarioSourceId} onChange={(event) => onSelectScenarioSource(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
          <option value="">{t("Choisir une estimation sans les cumuler", "Choose one estimate")}</option>
          {hasDraftEstimate ? <option value="draft">{t("Estimation courante (non enregistrée)", "Current estimate (not saved)")}</option> : null}
          {visibleItems.filter((item) => item.status === "ACTIVE").map((item) => <option key={item.id} value={item.id}>{item.declaration.source} · {item.declaration.periodStartUtc?.slice(0, 10) ?? "période inconnue"} · {item.id.slice(0, 8)}</option>)}
        </select>
      </label></details>}
      {scenarioEstimate && selectedScenarioSourceId !== "draft" ? <><OpenAiDirectWaterReference estimate={scenarioEstimate} isFrench={locale === "fr"} /><AiClimateContributionsPanel estimate={scenarioEstimate} isFrench={locale === "fr"} /></> : null}
      {scenarioEstimate ? <AiCollectionScenarioPanel carbonTargetKgCo2e={scenarioEstimate.physicalTotals.operationalKgCo2e} cloudEstimate={scenarioEstimate} sourceLabel={scenarioSourceLabel} isFrench={locale === "fr"} compact={unifiedAction} /> : null}
    </section> : null}</AiWorkspaceOutput>

    </>
  );
}
