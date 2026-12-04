"use client";

import { useMemo, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { estimatePersonalAiFootprint } from "@/lib/environmental-impact-estimator/personal-ai-estimator";
import { AiCollectionScenarioPanel } from "./ai-collection-scenario-panel";

type Props = { isFrench: boolean };
type RegionChoice = "FR_2025" | "US_PROXY" | "UNKNOWN";

export function AiFootprintMethodologySection({ isFrench }: Props) {
  const [energyScenario, setEnergyScenario] = useState<"low" | "central" | "high">("central");
  const [regionChoice, setRegionChoice] = useState<RegionChoice>("FR_2025");
  const fr = isFrench;
  const estimated = useMemo(() => estimatePersonalAiFootprint({
    textUsage: { totalTokens: 1_000_000 },
    energyScenario,
    region: regionChoice === "FR_2025" ? "FR" : regionChoice === "US_PROXY" ? "US" : "UNKNOWN",
    ...(regionChoice === "FR_2025" ? { electricityFactorId: "electricity-fr-rte-consumption-2025" } : {}),
  }, "2026-11-21T00:00:00.000Z"), [energyScenario, regionChoice]);
  const number = (value: number | null) => value === null
    ? "NA"
    : new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 6 }).format(value);
  const labels = fr
    ? { title: "Mon empreinte IA : scénario de référence", intro: "Cette simulation distincte porte sur un million de tokens hypothétiques; elle ne décrit ni un fournisseur précis ni une collecte réelle.", energy: "Scénario énergétique", region: "Scénario géographique hypothétique", low: "Bas", central: "Central", high: "Haut", fr2025: "France 2025 (RTE, consommation)", us: "États-Unis (proxy 2024)", unknown: "Région inconnue", it: "Énergie IT", site: "Énergie site", carbon: "Carbone opérationnel estimé", water: "Eau indirecte estimée", source: "Les facteurs et la méthode restent versionnés; une région inconnue conserve le carbone à NA." }
    : { title: "My AI footprint: reference scenario", intro: "This separate simulation covers one million hypothetical tokens; it does not describe a specific provider or real collection.", energy: "Energy scenario", region: "Hypothetical geographic scenario", low: "Low", central: "Central", high: "High", fr2025: "France 2025 (RTE, consumption)", us: "United States (2024 proxy)", unknown: "Unknown region", it: "IT energy", site: "Facility energy", carbon: "Estimated operational carbon", water: "Estimated indirect water", source: "Factors and method remain versioned; an unknown region keeps carbon as NA." };

  return <section aria-labelledby="ai-footprint-methodology-title" className="scroll-mt-28">
    <CmmCard as="article" tone="slate" variant="glass" size="lg" className="border-rose-200/20">
      <h2 id="ai-footprint-methodology-title" className="text-xl font-black text-slate-900">{labels.title}</h2>
      <p className="mt-2 max-w-4xl cmm-text-body cmm-text-primary">{labels.intro}</p>
      <p className="mt-3 text-sm"><a href="/reports?tab=empreinte-ia" className="font-bold text-rose-800 underline underline-offset-4">{fr ? "Déclarer et estimer mon usage IA" : "Declare and estimate my AI usage"}</a></p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm text-slate-800">{labels.energy}
          <select value={energyScenario} onChange={(event) => setEnergyScenario(event.target.value as typeof energyScenario)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
            <option value="low">{labels.low} ({fr ? "0,06" : "0.06"} kWh IT/M)</option><option value="central">{labels.central} ({fr ? "0,30" : "0.30"} kWh IT/M)</option><option value="high">{labels.high} ({fr ? "0,60" : "0.60"} kWh IT/M)</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm text-slate-800">{labels.region}
          <select value={regionChoice} onChange={(event) => setRegionChoice(event.target.value as RegionChoice)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">
            <option value="FR_2025">{labels.fr2025}</option><option value="US_PROXY">{labels.us}</option><option value="UNKNOWN">{labels.unknown}</option>
          </select>
        </label>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[[labels.it, estimated.physicalTotals.itEnergyKwh, "kWh"], [labels.site, estimated.physicalTotals.facilityEnergyKwh, "kWh"], [labels.carbon, estimated.physicalTotals.operationalKgCo2e, "kgCO₂e"], [labels.water, estimated.physicalTotals.indirectWaterLiters, "L"]].map(([label, value, unit]) => <div key={String(label)} className="rounded-xl border border-rose-200 bg-white p-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 font-bold tabular-nums text-slate-950">{number(value as number | null)} {unit}</dd></div>)}
      </dl>
      <p className="mt-3 text-xs text-slate-600">{estimated.methodologyNotes.join(" ")} {labels.source}</p>
      <ul aria-label={fr ? "Sources du scénario" : "Scenario sources"} className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-rose-700">
        <li><a href="https://analysesetdonnees.rte-france.com/bilan-electrique-2025/emissions" target="_blank" rel="noreferrer" className="underline underline-offset-4">RTE 2025</a></li>
        <li><a href="https://www.epa.gov/egrid" target="_blank" rel="noreferrer" className="underline underline-offset-4">EPA eGRID</a></li>
      </ul>
    </CmmCard>
    <div className="mt-6">
      <AiCollectionScenarioPanel carbonTargetKgCo2e={estimated.physicalTotals.operationalKgCo2e} sourceLabel={`${energyScenario} · ${regionChoice} · 1 000 000 tokens hypothétiques`} isFrench={fr} />
    </div>
  </section>;
}
