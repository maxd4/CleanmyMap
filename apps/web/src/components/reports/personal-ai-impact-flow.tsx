"use client";

import { ArrowDown, Droplets, Leaf, Zap } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmIcon } from "@/components/ui/cmm-icon";
import type { Position } from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";

export type AiImpactFlowTotals = Readonly<{
  facilityEnergyKwh?: number | null;
  operationalKgCo2e?: number | null;
  totalWaterLiters?: number | null;
}>;
type ImpactTone = "slate" | "emerald" | "sky";

/** Present the qualified outputs of one calculation without deriving new indicators. */
export function PersonalAiImpactFlow({ totals, methodLabel, isFrench, tone = "slate", sectionTones, warning, pending = false }: {
  totals: AiImpactFlowTotals | null;
  methodLabel?: string;
  isFrench: boolean;
  tone?: ImpactTone;
  sectionTones?: Partial<Record<"electricity" | "carbon" | "water", ImpactTone>>;
  warning?: string | null;
  pending?: boolean;
}) {
  const fr = isFrench;
  const metrics = [
    { key: "electricity", label: fr ? "Électricité" : "Electricity", value: totals?.facilityEnergyKwh, unit: "kWh", icon: Zap, tone: "sky" as const,
      help: fr ? "Énergie estimée du site, avec le rendement du centre de données lorsqu’il est connu." : "Estimated facility energy, including data-center overhead when known." },
    { key: "carbon", label: fr ? "Empreinte carbone" : "Carbon footprint", value: totals?.operationalKgCo2e, unit: "kg CO₂e", icon: Leaf, tone: "emerald" as const,
      help: fr ? "Émissions opérationnelles estimées à partir de l’électricité et du facteur géographique compatible." : "Operational emissions estimated from electricity and a compatible geographic factor." },
    { key: "water", label: fr ? "Eau" : "Water", value: totals?.totalWaterLiters, unit: "L", icon: Droplets, tone: "sky" as const,
      help: fr ? "Le total exige les composantes directe sur site et indirecte liée à l’électricité." : "The total requires both on-site direct water and electricity-related indirect water." },
  ] as const;
  return <section aria-label={fr ? "Résultats environnementaux" : "Environmental results"} className="flex flex-1 flex-col gap-2" data-testid="personal-ai-result-summary">
    {methodLabel && <p className="text-sm text-slate-600 dark:text-slate-300">{methodLabel}</p>}
    {metrics.map(({ key, label, value, unit, icon, tone: metricTone, help }, index) => <div key={label} className="flex flex-1 flex-col">
      {index > 0 && <div className="flex justify-center py-1 text-slate-500" aria-hidden="true"><CmmIcon icon={ArrowDown} /></div>}
      <CmmCard tone={sectionTones?.[key] ?? (tone === "slate" ? metricTone : tone)} size="md" className="flex flex-1 flex-col justify-center">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><CmmIcon icon={icon} />{label} <span className="font-normal">· {unit}</span></h3>
        <p className="mt-1 break-words text-3xl font-bold tabular-nums">
          {pending ? <span className="text-sm font-normal text-slate-600 dark:text-slate-300">{fr ? "En attente de saisie" : "Awaiting input"}</span>
            : value == null || !Number.isFinite(value) ? <span className="text-sm font-normal" aria-label={fr ? "Valeur indisponible (NA)" : "Value unavailable (NA)"}>NA</span> : <>
            {new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 6 }).format(value)} <span className="text-lg font-medium">{unit}</span>
          </>}
        </p>
        <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">{help}</p>
      </CmmCard>
    </div>)}
    {warning && <p role="note" className="text-sm text-amber-800 dark:text-amber-200">{warning}</p>}
  </section>;
}

/** Present the selected V2 position without deriving an additional equivalence. */
export function PersonalAiCollectionImpact({ position, statusLabel, isFrench, pending = false }: {
  position: Pick<Position, "buttsCount" | "wasteKg" | "requiredPersonHours"> | null;
  statusLabel: string;
  isFrench: boolean;
  pending?: boolean;
}) {
  const fr = isFrench;
  const rows = [
    [fr ? "Mégots" : "Cigarette butts", position?.buttsCount, fr ? "mégots" : "butts"],
    [fr ? "Déchets hors mégots" : "Waste excluding butts", position?.wasteKg, "kg"],
    [fr ? "Temps nécessaire" : "Required effort", position?.requiredPersonHours, fr ? "h-personne" : "person-hours"],
  ] as const;
  return <div>
    <div className="flex justify-center py-1 text-slate-500" aria-hidden="true"><CmmIcon icon={ArrowDown} /></div>
    <CmmCard as="section" tone="red" size="md" className="space-y-2" ariaLabel={fr ? "Équivalence en collecte de déchets" : "Waste collection equivalence"}>
    <h3 className="font-semibold">{fr ? "Équivalence en collecte de déchets" : "Waste collection equivalence"}</h3>
    <dl className="grid gap-2">{rows.map(([label, value, unit]) => <div key={label} className="flex flex-wrap items-baseline justify-between gap-2">
      <dt className="text-sm">{label} · {unit}</dt><dd className="text-xl font-bold tabular-nums">{pending
        ? <span className="text-sm font-normal">{fr ? "En attente" : "Awaiting input"}</span>
        : value == null || !Number.isFinite(value) ? "NA" : `${new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 6 }).format(value)} ${unit}`}</dd>
    </div>)}</dl>
    <p className="text-xs">{statusLabel}</p>
    <p className="text-xs">{fr ? "Cette comparaison ne constitue pas une compensation environnementale." : "This comparison is not an environmental offset."}</p>
    </CmmCard>
  </div>;
}
