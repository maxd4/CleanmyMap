import { CmmButton } from "@/components/ui/cmm-button";
import { buildReportProductionFootprintReference } from "@/lib/reports/report-production-footprint";

function formatNumber(value: number, isFrench: boolean): string {
  return new Intl.NumberFormat(isFrench ? "fr-FR" : "en-US", { maximumFractionDigits: 2 }).format(value);
}

function stageSummary(isFrench: boolean, stages: ReturnType<typeof buildReportProductionFootprintReference>["productionStages"]): string {
  return stages.map((stage) => {
    const label = isFrench ? stage.label.fr : stage.label.en;
    const status = stage.status === "NOT_PRODUCED_BY_CLEANYMAP_V1"
      ? (isFrench ? "non produit v1" : "not produced v1")
      : stage.status === "PROXY_SCENARIO"
        ? (isFrench ? "scénario" : "scenario")
        : (isFrench ? "indisponible" : "unavailable");
    return `${label} (${status})`;
  }).join(" · ");
}

function inferenceScenarioSummary(
  scenarios: ReturnType<typeof buildReportProductionFootprintReference>["externalPdf"]["inferenceEnergy"]["scenarios"],
  isFrench: boolean,
): string {
  return scenarios.map((scenario, index) => {
    const level = isFrench
      ? ["bas", "central", "haut"][index]
      : ["low", "central", "high"][index];
    const value = scenario.value === null
      ? (isFrench ? "indisponible" : "unavailable")
      : formatNumber(scenario.value, isFrench);
    const unit = scenario.unit === "kWh/million_tokens"
      ? (isFrench ? "kWh / 1 M tokens" : "kWh / 1M tokens")
      : scenario.unit;
    return `${level} ${value} ${unit}`;
  }).join(" · ");
}

function publishedComparatorText(
  comparator: ReturnType<typeof buildReportProductionFootprintReference>["publishedComparator"],
  isFrench: boolean,
): string {
  const energy = formatNumber(comparator.energy.value, isFrench);
  const greenhouseGas = formatNumber(comparator.greenhouseGas.value, isFrench);
  const water = formatNumber(comparator.water.value, isFrench);
  return isFrench
    ? `Repère publié distinct : Google rapporte ${energy} Wh, ${greenhouseGas} gCO₂e et ${water} mL pour un prompt textuel médian Gemini Apps (${comparator.workload}). Ce chiffre ne représente pas ce rapport.`
    : `Separate published reference: Google reports ${energy} Wh, ${greenhouseGas} gCO₂e, and ${water} mL for a median Gemini Apps text prompt (${comparator.workload}). This does not represent this report.`;
}

export function ReportProductionFootprintDetails({ isFrench }: { isFrench: boolean }) {
  const footprint = buildReportProductionFootprintReference();
  const scenarios = footprint.externalPdf.inferenceEnergy.scenarios;
  const comparator = footprint.publishedComparator;
  return (
    <aside aria-labelledby="report-production-footprint-title" className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
      <h4 id="report-production-footprint-title" className="font-semibold text-slate-950">
        {isFrench ? "Empreinte environnementale de la production du rapport" : "Environmental footprint of report production"}
      </h4>
      <p className="text-slate-700">{isFrench
        ? "L’export Markdown de CleanMyMap est indisponible : aucune énergie serveur ni eau par export n’est mesurée. Il n’y a pas d’inférence IA dans ce parcours."
        : "CleanMyMap Markdown export is unavailable: server energy and water per export are not measured. This path performs no AI inference."}</p>
      <p className="text-xs text-slate-600">
        {isFrench ? "Postes suivis; les valeurs manquantes restent inconnues : " : "Tracked stages; missing values remain unknown: "}
        {stageSummary(isFrench, footprint.productionStages)}
      </p>
      <p className="text-slate-700">
        {isFrench
          ? `Pour une IA externe, le repli CleanMyMap est un scénario d’énergie IT par ${formatNumber(footprint.externalPdf.referenceVolume.value, isFrench)} tokens : `
          : `For an external AI, the CleanMyMap fallback is an IT energy scenario per ${formatNumber(footprint.externalPdf.referenceVolume.value, isFrench)} tokens: `}
        {inferenceScenarioSummary(scenarios, isFrench)}. {isFrench
          ? "Ce sont des scénarios non calibrés, pas des mesures ni un intervalle probabiliste. CO₂e : tokens réels, région physique et facteur réseau compatibles manquants. Eau : région physique, WUE direct et facteur hydrique indirect compatibles manquants."
          : "These are uncalibrated scenarios, not measurements or a probability interval. CO₂e: actual tokens, physical region, and compatible grid factor are missing. Water: physical region, direct WUE, and compatible indirect water factor are missing."}
      </p>
      <p className="text-xs text-slate-600">
        {publishedComparatorText(comparator, isFrench)}
      </p>
      {footprint.empiricalObservations.status === "INSUFFICIENT_DATA" ? (
        <p className="text-xs text-slate-600">{isFrench
          ? `Référentiel expérimental ${footprint.empiricalObservations.datasetVersion} : données insuffisantes; aucune moyenne, plage ou fréquence n’est affichée.`
          : `Experimental reference ${footprint.empiricalObservations.datasetVersion}: insufficient data; no mean, range, or sample count is displayed.`}</p>
      ) : footprint.empiricalObservations.statistics.map((statistic) => (
        statistic.status === "AVAILABLE" && statistic.mean !== null && statistic.unit !== null
          && statistic.minimum !== null && statistic.maximum !== null && statistic.dateRange !== null ? (
            <p key={`${statistic.comparisonKey}-${statistic.metricId}`} className="text-xs text-slate-600">
              {isFrench ? "Observations comparables" : "Comparable observations"}: {statistic.metricId}; {isFrench ? "moyenne" : "mean"} {formatNumber(statistic.mean, isFrench)} {statistic.unit}; {isFrench ? "plage" : "range"} {formatNumber(statistic.minimum, isFrench)}–{formatNumber(statistic.maximum, isFrench)} {statistic.unit}; n={statistic.sampleSize}; {statistic.dateRange.from}–{statistic.dateRange.to}.
              {statistic.p10 !== null && statistic.p90 !== null ? ` P10–P90: ${formatNumber(statistic.p10, isFrench)}–${formatNumber(statistic.p90, isFrench)} ${statistic.unit} (${statistic.percentileMethod}).` : ""}
            </p>
          ) : null
      ))}
      <CmmButton asChild tone="secondary" variant="pill" className="min-h-10">
        <a href={comparator.source} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">
          {isFrench ? "Source Google sur l’inférence IA" : "Google AI inference source"}
        </a>
      </CmmButton>
      <p className="text-xs text-slate-600">{isFrench
        ? `Source des scénarios : registre scientifique CleanMyMap, version ${footprint.version}; facteurs ${scenarios.map((scenario) => scenario.version).join(", ")}.`
        : `Scenario source: CleanMyMap scientific registry, version ${footprint.version}; factors ${scenarios.map((scenario) => scenario.version).join(", ")}.`}</p>
    </aside>
  );
}
