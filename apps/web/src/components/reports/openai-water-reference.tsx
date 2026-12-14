import { CmmCard } from "@/components/ui/cmm-card";
import type { PersonalAiFootprintEstimate } from "@/lib/environmental-impact-estimator/personal-ai-estimator.types";
import {
  projectOpenAiLowEnergyDirectWaterReference,
  projectOpenAiWaterQueryReference,
} from "@/lib/environmental-impact-estimator/openai-water-reference";

function format(value: number | null, isFrench = true) {
  return value === null ? "NA" : new Intl.NumberFormat(isFrench ? "fr-FR" : "en-US", { maximumSignificantDigits: 6 }).format(value);
}

export function OpenAiWaterQueryReference({ count, region, isFrench = true }: { count: number | null; region: "UNKNOWN" | "FR" | "US"; isFrench?: boolean }) {
  const reference = projectOpenAiWaterQueryReference(count, region);
  const labels = isFrench
    ? { median: "Médiane", mean: "Moyenne", p90: "90e percentile" }
    : { median: "Median", mean: "Mean", p90: "90th percentile" };
  return <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="openai-water-query-reference-title">
    <h3 id="openai-water-query-reference-title" className="text-lg font-bold text-slate-950">{isFrench ? "Repères OpenAI par interaction · 2026" : "OpenAI per-interaction references · 2026"}</h3>
    <p className="mt-2 text-sm text-slate-700">{isFrench
      ? <>Référence indépendante par interaction utilisateur complète ChatGPT/Codex. {count === null ? "Nombre d’interactions inconnu : aucun total projeté." : <>{format(count)} interactions déclarées.</>} Ce n’est pas une mesure de votre usage ni une estimation d’un autre fournisseur.</>
      : <>Independent reference per complete ChatGPT/Codex user interaction. {count === null ? "Interaction count unknown: no projected total." : <>{format(count)} declared interactions.</>} This is not a measurement of your usage or an estimate for another provider.</>}</p>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead><tr>
          <th scope="col" className="p-2">{isFrench ? "Statistique" : "Statistic"}</th>
          <th scope="col" className="p-2">{isFrench ? "Énergie totale" : "Total energy"}</th>
          <th scope="col" className="p-2">{isFrench ? "Eau directe" : "Direct water"}</th>
          <th scope="col" className="p-2">{isFrench ? "Eau indirecte (USA)" : "Indirect water (US)"}</th>
          <th scope="col" className="p-2">{isFrench ? "Variante USA sans hydroélectricité" : "US variant excluding hydropower"}</th>
        </tr></thead>
        <tbody>{reference.statistics.map((row) => <tr key={row.statistic}>
          <th scope="row" className="p-2 font-medium">{labels[row.statistic]}</th>
          <td className="p-2 tabular-nums">{format(row.totalEnergy.kWh)}{row.totalEnergy.kWh === null ? "" : " kWh"}<span className="block text-xs text-slate-600">{format(row.totalEnergy.kWhPerQuery)} kWh/interaction</span></td>
          {[row.direct, row.indirect, row.indirectNoHydro].map((component) => <td key={component.factorId} className="p-2 tabular-nums">{format(component.liters)}{component.liters === null ? "" : " L"}<span className="block text-xs text-slate-600">{component.litersPerQuery === null ? "NA" : `${format(component.litersPerQuery * 1000)} mL/interaction`}</span></td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="mt-3 text-xs text-slate-600">{isFrench
      ? "Énergie totale par interaction : médiane 0,33 Wh, moyenne 2,9 Wh, P90 2,7 Wh. Les composantes d’eau ont des distributions marginales distinctes et ne s’additionnent pas. Eau indirecte uniquement pour la référence américaine sélectionnée. L’étude inclut des interactions texte, image et audio, ainsi que l’énergie des serveurs, du refroidissement et de la capacité inactive; elle exclut entraînement et fabrication. Ces valeurs ne définissent aucun facteur universel par token. "
      : "Total energy per interaction: median 0.33 Wh, mean 2.9 Wh, P90 2.7 Wh. Water components have distinct marginal distributions and are not added together. Indirect water applies only to the selected US reference. The study includes text, image and audio interactions, and server, cooling and idle-capacity energy; it excludes training and manufacturing. These values do not define a universal per-token factor. "}
      <a className="underline" href={reference.sourceUrl} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">{isFrench ? "Source : OpenAI, 9 décembre 2026, tableau 1" : "Source: OpenAI, December 9, 2026, Table 1"} ({reference.statistics[0]?.totalEnergy.factorVersion}).</a></p>
  </CmmCard>;
}

export function OpenAiDirectWaterReference({ estimate, isFrench }: { estimate: PersonalAiFootprintEstimate; isFrench: boolean }) {
  const reference = projectOpenAiLowEnergyDirectWaterReference(estimate);
  if (!reference) return null;
  const { liters, itEnergyKwh, litersPerKwhIt, factors } = reference;
  return <div className="mt-3 rounded-xl border border-slate-200 p-3 text-sm text-slate-700" aria-label={isFrench ? "Référence eau directe du scénario bas" : "Low-energy direct water reference"}>
    <p><strong>{isFrench ? "Référence eau directe du scénario bas" : "Low-energy direct water reference"} : {format(liters, isFrench)} L.</strong> {format(itEnergyKwh, isFrench)} kWh IT × {format(litersPerKwhIt, isFrench)} L/kWh IT.</p>
    <p className="mt-1 text-xs">{isFrench ? "Proxy indépendant calculé avec l’énergie basse et le rapport des moyennes OpenAI. Ce n’est pas une WUE basse ou médiane, ni une mesure personnelle. Le total d’eau reste inchangé." : "Independent proxy using low IT energy and the ratio of OpenAI’s means. It is not a low or median WUE or a personal measurement. Total water remains unchanged."} <a className="underline" href={reference.sourceUrl} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">OpenAI, 2026-12-09 ({factors[0]?.version})</a>.</p>
  </div>;
}
