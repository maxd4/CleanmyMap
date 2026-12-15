"use client";

import { ArrowDown, Droplets, Leaf, Zap } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmIcon } from "@/components/ui/cmm-icon";

export type AiImpactFlowTotals = Readonly<{
  facilityEnergyKwh?: number | null;
  operationalKgCo2e?: number | null;
  totalWaterLiters?: number | null;
}>;
type ImpactTone = "slate" | "emerald" | "sky";

/** Present the qualified outputs of one calculation without deriving new indicators. */
export function PersonalAiImpactFlow({ totals, methodLabel, isFrench, tone = "slate", warning }: {
  totals: AiImpactFlowTotals | null;
  methodLabel?: string;
  isFrench: boolean;
  tone?: ImpactTone;
  warning?: string | null;
}) {
  if (!totals) return null;
  const fr = isFrench;
  const metrics = [
    { label: fr ? "Électricité" : "Electricity", value: totals.facilityEnergyKwh, unit: "kWh", icon: Zap },
    { label: fr ? "Empreinte carbone" : "Carbon footprint", value: totals.operationalKgCo2e, unit: "kg CO₂e", icon: Leaf },
    { label: fr ? "Eau" : "Water", value: totals.totalWaterLiters, unit: "L", icon: Droplets },
  ];
  return <section aria-label={fr ? "Résultats environnementaux" : "Environmental results"} className="space-y-2" data-testid="personal-ai-result-summary">
    {methodLabel && <p className="text-sm text-slate-600 dark:text-slate-300">{methodLabel}</p>}
    {metrics.map(({ label, value, unit, icon }, index) => <div key={label}>
      {index > 0 && <div className="flex justify-center py-1 text-slate-500" aria-hidden="true"><CmmIcon icon={ArrowDown} /></div>}
      <CmmCard tone={tone} size="md">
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
