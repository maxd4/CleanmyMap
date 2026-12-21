import type { PersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";
import { ScientificTraceDetails } from "@/components/environmental-impact-estimator/scientific-trace-details";
import { FrenchAnnualImpactComparison } from "./french-annual-impact-comparison";
import { AiClimateContributionsPanel } from "./ai-climate-contributions-panel";
import { OpenAiDirectWaterReference } from "./openai-water-reference";

const rows = [
  ["Électricité IT", "itEnergyKwh", "kWh"],
  ["Électricité totale/site", "facilityEnergyKwh", "kWh"],
  ["Électricité mesurée à la prise locale", "localWallEnergyKwh", "kWh"],
  ["Émissions opérationnelles", "operationalKgCo2e", "kgCO₂e"],
  ["Émissions incorporées", "embodiedKgCo2e", "kgCO₂e"],
  ["ACV partielle", "partialLcaKgCo2e", "kgCO₂e"],
  ["Eau directe", "directWaterLiters", "L"],
  ["Eau indirecte", "indirectWaterLiters", "L"],
  ["Eau totale", "totalWaterLiters", "L"],
  ["Énergie primaire", "primaryEnergyMj", "MJ"],
  ["Épuisement des ressources", "abioticDepletionKgSbEq", "kg Sb eq"],
] as const;

function amount(value: number | null | undefined, isFrench: boolean): string {
  return value == null ? (isFrench ? "Indisponible (NA)" : "Unavailable (NA)") : new Intl.NumberFormat(isFrench ? "fr-FR" : "en-US", { maximumFractionDigits: 6 }).format(value);
}

function evidenceLabel(evidence: string | undefined, measured: boolean, isFrench: boolean): string {
  if (measured) return isFrench ? "Mesure énergétique qualifiée" : "Qualified energy measurement";
  switch (evidence) {
    case "ECOLOGITS_EXACT": return isFrench ? "Architecture exacte EcoLogits" : "Exact EcoLogits architecture";
    case "EXTERNAL_DOCUMENTED": return isFrench ? "Architecture documentée par source externe" : "Architecture documented by an external source";
    case "ECOLOGITS_ESTIMATE": return isFrench ? "Estimation d’architecture EcoLogits" : "EcoLogits architecture estimate";
    case "CMM_HYPOTHESIS": return isFrench ? "Hypothèse CleanMyMap" : "CleanMyMap hypothesis";
    case "VALIDATED_EQUIVALENCE": return isFrench ? "Équivalence CleanMyMap validée" : "Validated CleanMyMap equivalence";
    default: return isFrench ? "Scénario générique historique" : "Historical generic scenario";
  }
}

function isHttpUrl(value: string): boolean {
  try { const url = new URL(value); return (url.protocol === "http:" || url.protocol === "https:") && !/\s/.test(value) && Boolean(url.hostname); } catch { return false; }
}

export function PersonalAiScenarioResults({ matrix, selectedProfileId, onProfileChange, hostingId, isFrench = true }: {
  matrix: PersonalAiScenarioMatrix;
  selectedProfileId: string;
  onProfileChange: (profileId: string) => void;
  hostingId?: string;
  isFrench?: boolean;
}) {
  const scenarios = matrix.cases.filter((item) => item.hosting.id === (hostingId ?? matrix.cases[0]?.hosting.id));
  const scenario = scenarios.find((item) => item.usageProfile.id === selectedProfileId) ?? scenarios[0];
  if (!scenario) return null;
  const entries = ["low", "central", "high"] as const;
  const selected = scenario.usageProfile;
  const measured = Object.values(scenario.results).some((estimate) => estimate.dataQuality === "MEASURED");
  const evidence = scenario.architectures.central?.evidence ?? scenario.architectures.low?.evidence;
  const centralIsIndependentReference = scenario.centralIsIndependentReference;
  const sources = [...new Set([
    ...entries.flatMap((key) => scenario.results[key].methodologyTrace.sources),
    scenario.architectures.low?.source,
    scenario.architectures.central?.source,
    scenario.architectures.high?.source,
    ...matrix.references,
  ].filter((source): source is string => Boolean(source)))];
  const notes = [...new Set(entries.flatMap((key) => scenario.results[key].methodologyNotes))];

  const text = isFrench ? {
    title: "Empreinte environnementale de votre utilisation de l’IA", profile: "Profil représentatif", observed: "Ventilation des données déclarées", hypothetical: "profil hypothétique qualifié",
    method: "Méthode", sensitivity: "Les scénarios de sensibilité ne sont pas un intervalle de confiance statistique. Les valeurs indisponibles restent NA.",
    indicator: "Indicateur", low: "Bas", central: "Central", high: "Haut", assumptions: "Hypothèses et méthode de calcul", unknownRegion: "La région d’hébergement est inconnue; aucun facteur américain n’est appliqué.",
    simulatedRegion: "Région simulée", quality: "qualité", limits: "Limites", sources: "Sources scientifiques",
  } : {
    title: "Environmental footprint of your AI use", profile: "Representative profile", observed: "Declared data breakdown", hypothetical: "qualified hypothetical profile",
    method: "Method", sensitivity: "Sensitivity scenarios are not a statistical confidence interval. Unavailable values remain NA.",
    indicator: "Indicator", low: "Low", central: "Central", high: "High", assumptions: "Assumptions and calculation method", unknownRegion: "The hosting region is unknown; no US factor is applied.",
    simulatedRegion: "Simulated region", quality: "quality", limits: "Limitations", sources: "Scientific sources",
  };
  const methodNames: Record<string, [string, string]> = { MEASURED: ["Mesure", "Measurement"], MEASURED_QUALIFIED: ["Mesure qualifiée", "Qualified measurement"], ECOLOGITS_EXACT: ["Architecture exacte EcoLogits", "Exact EcoLogits architecture"], ECOLOGITS_DOCUMENTED_ARCHITECTURE: ["EcoLogits sur architecture documentée", "EcoLogits on documented architecture"], ECOLOGITS_GEOMETRIC_SENSITIVITY: ["Sensibilité géométrique EcoLogits", "EcoLogits geometric sensitivity"], ECOLOGITS_ESTIMATED_ARCHITECTURE: ["EcoLogits sur architecture estimée", "EcoLogits on estimated architecture"], CLEANMYMAP_EQUIVALENCE: ["Équivalence CleanMyMap", "CleanMyMap equivalence"], VALIDATED_EQUIVALENCE: ["Équivalence CleanMyMap", "CleanMyMap equivalence"], AGGREGATED_MIXED: ["Agrégation de méthodes mixtes", "Mixed-method aggregation"], GENERIC_FALLBACK: ["Repli générique CleanMyMap", "CleanMyMap generic fallback"], UNAVAILABLE: ["Indisponible", "Unavailable"] };
  const qualificationNames: Record<string, [string, string]> = { MEASURED: ["Mesuré", "Measured"], OBSERVED: ["Observé", "Observed"], DECLARED: ["Déclaré", "Declared"], DERIVED: ["Dérivé", "Derived"], ASSUMPTION: ["Hypothèse", "Assumption"], PROXY: ["Proxy", "Proxy"], MIXED: ["Mixte", "Mixed"], DOCUMENTED: ["Documenté", "Documented"], ESTIMATED: ["Estimé", "Estimated"], HYPOTHETICAL: ["Hypothétique", "Hypothetical"], HYPOTHESIS_PROXY_UNCALIBRATED: ["Proxy hypothétique non calibré", "Uncalibrated hypothesis proxy"], UNAVAILABLE: ["Indisponible", "Unavailable"], NA: ["Indisponible (NA)", "Unavailable (NA)"] };
  const labelsEn: Record<string, string> = { "Électricité IT": "IT electricity", "Électricité totale/site": "Total/site electricity", "Électricité mesurée à la prise locale": "Local wall-metered electricity", "Émissions opérationnelles": "Operational emissions", "Émissions incorporées": "Embodied emissions", "ACV partielle": "Partial LCA", "Eau directe": "Direct water", "Eau indirecte": "Indirect water", "Eau totale": "Total water", "Énergie primaire": "Primary energy", "Épuisement des ressources": "Resource depletion" };
  const method = scenario.results.central.scientificTrace.method;
  const methodLabel = centralIsIndependentReference
    ? (isFrench ? "Bas et haut : estimation EcoLogits; valeur centrale : référence générique CleanMyMap indépendante" : "Low and high: EcoLogits estimate; central value: independent CleanMyMap generic reference")
    : methodNames[method]?.[isFrench ? 0 : 1] ?? evidenceLabel(evidence, measured, isFrench);
  const annualReferenceSeries = entries.map((entry) => ({
    label: {
      fr: entry === "low" ? "Bas" : entry === "central" ? "Central" : "Haut",
      en: entry === "low" ? "Low" : entry === "central" ? "Central" : "High",
    },
    amounts: {
      ...scenario.results[entry].educationalComparisonAmounts,
    },
  }));
  return <section aria-label={text.title} className="mt-5 space-y-4 rounded-2xl border border-rose-200 bg-rose-50/40 p-4">
    <h3 className="text-lg font-bold text-slate-950">{text.title}</h3>
    {scenarios.length > 1 && <label className="grid max-w-xl gap-1 text-sm font-medium text-slate-800">{text.profile}
      <select value={scenario.usageProfile.id} onChange={(event) => onProfileChange(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
        {scenarios.map((item) => <option key={item.usageProfile.id} value={item.usageProfile.id}>{item.usageProfile.id === "OBSERVED_RECONSTRUCTION" ? text.observed : `${item.usageProfile.id} · ${text.hypothetical}`}</option>)}
      </select>
    </label>}
    <p className="text-sm text-slate-700">{text.method} : <strong>{methodLabel}</strong>. {text.sensitivity}</p>
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[42rem] text-left text-sm">
        <thead className="bg-slate-50 text-slate-700"><tr><th className="p-3">{text.indicator}</th><th className="p-3">{text.low}</th><th className="p-3">{centralIsIndependentReference ? (isFrench ? "Référence indépendante" : "Independent reference") : text.central}</th><th className="p-3">{text.high}</th></tr></thead>
        <tbody>{rows.map(([label, key, unit]) => <tr key={key} className="border-t border-slate-100"><th scope="row" className="p-3 font-medium text-slate-800">{isFrench ? label : labelsEn[label] ?? label}</th>{entries.map((entry) => {
          const value = scenario.results[entry].physicalTotals[key];
          const indicator = scenario.results[entry].scientificTrace.indicators[key];
          return <td key={entry} className="p-3 tabular-nums text-slate-950">{amount(value, isFrench)} {value == null ? "" : unit}<span className="mt-1 block whitespace-normal text-xs text-slate-600">{methodNames[indicator?.method ?? ""]?.[isFrench ? 0 : 1] ?? indicator?.method ?? (isFrench ? "Indisponible" : "Unavailable")} · {qualificationNames[indicator?.qualification ?? "NA"]?.[isFrench ? 0 : 1] ?? indicator?.qualification ?? "NA"}</span></td>;
        })}</tr>)}</tbody>
      </table>
    </div>
    <OpenAiDirectWaterReference estimate={scenario.results.low} isFrench={isFrench} />
    <FrenchAnnualImpactComparison series={annualReferenceSeries} isFrench={isFrench} />
    <AiClimateContributionsPanel estimate={scenario.results.central} isFrench={isFrench} />
    <details className="rounded-xl border border-slate-200 p-4">
      <summary className="cursor-pointer font-semibold text-slate-900">{text.assumptions}</summary>
      <p className="mt-3 text-sm text-slate-700">{text.method} {scenario.results.central.methodologyTrace.version}; {text.quality} {scenario.results.central.dataQuality}; {text.profile} {selected.qualification}. {scenario.hosting.region === "UNKNOWN" ? text.unknownRegion : `${text.simulatedRegion}: ${scenario.hosting.region}.`} PUE {scenario.hosting.pue} ({scenario.hosting.qualification ?? "ASSUMPTION"}).</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">{[...scenario.limits, ...notes].map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}</ul>
      <ul aria-label={isFrench ? "Détails des architectures de scénario" : "Scenario architecture details"} className="mt-3 space-y-2 text-sm text-slate-700">{entries.flatMap((entry) => {
        const architecture = scenario.architectures[entry];
        if (!architecture) return [];
        return [<li key={entry}>{entry}: {evidenceLabel(architecture.evidence, false, isFrench)} — {architecture.activeParametersBillion} B actifs / {architecture.totalParametersBillion} B totaux; {isFrench ? "confiance" : "confidence"}: {architecture.confidence ?? (isFrench ? "non fournie" : "not provided")}; {isFrench ? "revue" : "reviewed"}: {architecture.reviewedOn ?? (isFrench ? "non datée" : "undated")}</li>];
      })}</ul>
      {sources.length > 0 && <ul aria-label={text.sources} className="mt-3 space-y-1 text-sm">{sources.map((source) => <li key={source}>{isHttpUrl(source) ? <a href={source} target="_blank" rel="noopener noreferrer" className="break-all text-rose-800 underline" aria-describedby="cmm-new-tab-hint">{source}</a> : <span>{source}</span>}</li>)}</ul>}
      <ScientificTraceDetails isFrench={isFrench} trace={{ matrix: matrix.scientificTrace, profile: scenario.usageProfile, hosting: scenario.hosting, architectures: scenario.architectures, individualComparisons: scenario.individualComparisons.map(({ id, source, result }) => ({ id, source, trace: result.scientificTrace })), results: Object.fromEntries(entries.map((key) => [key, scenario.results[key].scientificTrace])), limits: scenario.limits }} />
    </details>
  </section>;
}
