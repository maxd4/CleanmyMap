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
export function PersonalAiImpactFlow({ totals, methodLabel, isFrench, tone = "slate", sectionTones, warning }: {
  totals: AiImpactFlowTotals | null;
  methodLabel?: string;
  isFrench: boolean;
  tone?: ImpactTone;
  sectionTones?: Partial<Record<"electricity" | "carbon" | "water", ImpactTone>>;
  warning?: string | null;
}) {
  if (!totals) return null;
  const fr = isFrench;
  const metrics = [
    { key: "electricity", label: fr ? "Électricité" : "Electricity", value: totals.facilityEnergyKwh, unit: "kWh", icon: Zap },
    { key: "carbon", label: fr ? "Empreinte carbone" : "Carbon footprint", value: totals.operationalKgCo2e, unit: "kg CO₂e", icon: Leaf },
    { key: "water", label: fr ? "Eau" : "Water", value: totals.totalWaterLiters, unit: "L", icon: Droplets },
  ] as const;
  return <section aria-label={fr ? "Résultats environnementaux" : "Environmental results"} className="space-y-2" data-testid="personal-ai-result-summary">
    {methodLabel && <p className="text-sm text-slate-600 dark:text-slate-300">{methodLabel}</p>}
    {metrics.map(({ key, label, value, unit, icon }, index) => <div key={label}>
      {index > 0 && <div className="flex justify-center py-1 text-slate-500" aria-hidden="true"><CmmIcon icon={ArrowDown} /></div>}
      <CmmCard tone={sectionTones?.[key] ?? tone} size="md">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><CmmIcon icon={icon} />{label}</h3>
        <p className="mt-1 break-words text-3xl font-bold tabular-nums">
          {value == null || !Number.isFinite(value) ? <span aria-label={fr ? "Indisponible" : "Unavailable"}>NA</span> : <>
            {new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 6 }).format(value)} <span className="text-lg font-medium">{unit}</span>
          </>}
        </p>
      </CmmCard>
    </div>)}
    {warning && <p role="note" className="text-sm text-amber-800 dark:text-amber-200">{warning}</p>}
  </section>;
}

/** Present the selected V2 position without deriving an additional equivalence. */
export function PersonalAiCollectionImpact({ position, statusLabel, isFrench }: {
  position: Pick<Position, "buttsCount" | "wasteKg" | "requiredPersonHours"> | null;
  statusLabel: string;
  isFrench: boolean;
}) {
  const fr = isFrench;
  const rows = [
    [fr ? "Mégots" : "Cigarette butts", position?.buttsCount, fr ? "mégots" : "butts"],
    [fr ? "Déchets hors mégots" : "Waste excluding butts", position?.wasteKg, "kg"],
    [fr ? "Temps nécessaire" : "Required effort", position?.requiredPersonHours, fr ? "h-personne" : "person-hours"],
  ] as const;
  return <CmmCard as="section" tone="red" size="md" className="space-y-2" ariaLabel={fr ? "Équivalence en collecte de déchets" : "Waste collection equivalence"}>
    <h3 className="font-semibold">{fr ? "Équivalence en collecte de déchets" : "Waste collection equivalence"}</h3>
    <dl className="grid gap-2">{rows.map(([label, value, unit]) => <div key={label} className="flex flex-wrap items-baseline justify-between gap-2">
      <dt className="text-sm">{label}</dt><dd className="text-xl font-bold tabular-nums">{value == null || !Number.isFinite(value) ? "NA" : `${new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumSignificantDigits: 6 }).format(value)} ${unit}`}</dd>
    </div>)}</dl>
    <p className="text-xs">{statusLabel}</p>
    <p className="text-xs">{fr ? "Cette comparaison ne constitue pas une compensation environnementale." : "This comparison is not an environmental offset."}</p>
  </CmmCard>;
}
