import type { PersonalAiScenarioMatrix } from "@/lib/environmental-impact-estimator/personal-ai-scenario-estimator";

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

function amount(value: number | null | undefined): string {
  return value == null ? "Indisponible (NA)" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 6 }).format(value);
}

function evidenceLabel(evidence: string | undefined, measured: boolean): string {
  if (measured) return "Mesure énergétique qualifiée";
  switch (evidence) {
    case "ECOLOGITS_EXACT": return "Architecture exacte EcoLogits";
    case "EXTERNAL_DOCUMENTED": return "Architecture documentée par source externe";
    case "ECOLOGITS_ESTIMATE": return "Estimation d’architecture EcoLogits";
    case "CMM_HYPOTHESIS": return "Hypothèse CleanMyMap";
    case "VALIDATED_EQUIVALENCE": return "Équivalence CleanMyMap validée";
    default: return "Scénario générique historique";
  }
}

export function PersonalAiScenarioResults({ matrix, selectedProfileId, onProfileChange, hostingId }: {
  matrix: PersonalAiScenarioMatrix;
  selectedProfileId: string;
  onProfileChange: (profileId: string) => void;
  hostingId?: string;
}) {
  const scenarios = matrix.cases.filter((item) => item.hosting.id === (hostingId ?? matrix.cases[0]?.hosting.id));
  const scenario = scenarios.find((item) => item.usageProfile.id === selectedProfileId) ?? scenarios[0];
  if (!scenario) return null;
  const entries = ["low", "central", "high"] as const;
  const selected = scenario.usageProfile;
  const measured = Object.values(scenario.results).some((estimate) => estimate.dataQuality === "MEASURED");
  const evidence = scenario.architectures.central?.evidence ?? scenario.architectures.low?.evidence;
  const sources = [...new Set([
    ...entries.flatMap((key) => scenario.results[key].methodologyTrace.sources),
    scenario.architectures.low?.source,
    scenario.architectures.central?.source,
    scenario.architectures.high?.source,
    ...matrix.references,
  ].filter((source): source is string => Boolean(source)))];
  const notes = [...new Set(entries.flatMap((key) => scenario.results[key].methodologyNotes))];

  return <section aria-label="Scénarios d’impact IA" className="mt-5 space-y-4">
    {scenarios.length > 1 && <label className="grid max-w-xl gap-1 text-sm font-medium text-slate-800">Profil représentatif
      <select value={scenario.usageProfile.id} onChange={(event) => onProfileChange(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
        {scenarios.map((item) => <option key={item.usageProfile.id} value={item.usageProfile.id}>{item.usageProfile.id === "OBSERVED_RECONSTRUCTION" ? "Ventilation des données déclarées" : `${item.usageProfile.id} · profil hypothétique qualifié`}</option>)}
      </select>
    </label>}
    <p className="text-sm text-slate-700">Méthode : <strong>{evidenceLabel(evidence, measured)}</strong>. Les scénarios bas, central et haut décrivent une sensibilité, pas un intervalle de confiance statistique. Les valeurs indisponibles restent NA.</p>
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[42rem] text-left text-sm">
        <thead className="bg-slate-50 text-slate-700"><tr><th className="p-3">Indicateur</th><th className="p-3">Bas</th><th className="p-3">Central</th><th className="p-3">Haut</th></tr></thead>
        <tbody>{rows.map(([label, key, unit]) => <tr key={key} className="border-t border-slate-100"><th scope="row" className="p-3 font-medium text-slate-800">{label}</th>{entries.map((entry) => <td key={entry} className="p-3 tabular-nums text-slate-950">{amount(scenario.results[entry].physicalTotals[key])} {scenario.results[entry].physicalTotals[key] == null ? "" : unit}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <details className="rounded-xl border border-slate-200 p-4">
      <summary className="cursor-pointer font-semibold text-slate-900">Hypothèses, preuves et limites</summary>
      <p className="mt-3 text-sm text-slate-700">Méthode {scenario.results.central.methodologyTrace.version}; qualité {scenario.results.central.dataQuality}; profil {selected.qualification}. {scenario.hosting.region === "UNKNOWN" ? "La région d’hébergement est inconnue; aucun facteur américain n’est appliqué." : `Région simulée : ${scenario.hosting.region}.`} PUE {scenario.hosting.pue} ({scenario.hosting.qualification ?? "ASSUMPTION"}). Les méthodes et coefficients peuvent différer par indicateur : consultez les traces détaillées de chaque scénario.</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">{[...scenario.limits, ...notes].map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}</ul>
      {sources.length > 0 && <ul aria-label="Sources scientifiques" className="mt-3 space-y-1 text-sm">{sources.map((source) => <li key={source}><a href={source} target="_blank" rel="noreferrer" className="break-all text-rose-800 underline">{source}</a></li>)}</ul>}
      <p className="mt-3 text-sm text-slate-700">Aucun modèle comparable n’est utilisé comme substitution : aucune pondération d’équivalence validée n’est définie pour ce scénario. Les comparaisons d’architecture restent accessibles dans le référentiel scientifique.</p>
      <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer font-semibold">Contrat scientifique structuré des trois scénarios</summary><pre className="mt-3 max-h-[32rem] overflow-auto whitespace-pre-wrap break-words text-xs text-slate-700">{JSON.stringify({ matrix: matrix.scientificTrace, profile: scenario.usageProfile, hosting: scenario.hosting, architectures: scenario.architectures, individualComparisons: scenario.individualComparisons.map(({ id, source, result }) => ({ id, source, trace: result.scientificTrace })), results: Object.fromEntries(entries.map((key) => [key, scenario.results[key].scientificTrace])), limits: scenario.limits }, null, 2)}</pre></details>
    </details>
  </section>;
}
