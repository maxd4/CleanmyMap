import {
  formatServiceQuotaStateLabel,
} from "@/lib/environmental-impact-estimator/service-risk";
import { cn } from "@/lib/utils";

import type { FreePlanChartEntry, FreePlanDashboardState, FreePlanSelectionKey } from "./free-plan-services-visual.model";

type FreePlanServicesVisualComparisonChartProps = {
  chartEntries: FreePlanChartEntry[];
  activeKey: FreePlanSelectionKey;
  dashboardState: FreePlanDashboardState;
  formatPercent: (value: number | null | undefined) => string;
  onHover: (key: FreePlanSelectionKey | null) => void;
  onSelect: (key: FreePlanSelectionKey) => void;
};

export function FreePlanServicesVisualComparisonChart({
  chartEntries,
  activeKey,
  dashboardState,
  formatPercent,
  onHover,
  onSelect,
}: FreePlanServicesVisualComparisonChartProps) {
  return (
    <article className="relative overflow-hidden rounded-[2.5rem] border border-white/5 bg-slate-950/35 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-white/30">
            Plans et quotas
          </p>
          <h4 className="mt-1 text-2xl font-black text-white">Qui pèse le plus</h4>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
            La répartition est lisible uniquement ici, parce qu&apos;elle compare
            directement les services qui composent l&apos;ACV numérique de CleanMyMap.
          </p>
        </div>
        <div className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-black uppercase tracking-[0.18em] text-white/55">
          {dashboardState.selectionKey === "total" ? "Vue totale" : dashboardState.selectedLabel}
        </div>
      </div>

      <div className="mt-5 space-y-4">
        {chartEntries.length > 0 ? (
          <>
            <div className="overflow-hidden rounded-full border border-white/10 bg-white/5">
              <div className="flex h-14 overflow-hidden rounded-full">
                {chartEntries.map((entry) => {
                  const isActive = activeKey === entry.key;
                  const isSelected = dashboardState.selectionKey === "total" || entry.selected;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onMouseEnter={() => onHover(entry.key)}
                      onMouseLeave={() => onHover(null)}
                      onClick={() => onSelect(entry.key)}
                      className={cn(
                        "relative flex h-full min-w-0 items-center justify-center border-r border-black/20 last:border-r-0",
                        isActive ? "shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)]" : "opacity-80",
                      )}
                      style={{
                        width: `${Math.max(0, entry.value)}%`,
                        backgroundColor: entry.color,
                        opacity: isSelected ? 1 : 0.34,
                      }}
                      title={`${entry.label}: ${formatPercent(entry.value)}`}
                      aria-label={`${entry.label} ${formatPercent(entry.value)} du total`}
                    >
                      {entry.value >= 6 ? (
                        <span className="px-2 text-[10px] font-black uppercase tracking-[0.16em] text-slate-950 drop-shadow-[0_1px_0_rgba(255,255,255,0.4)]">
                          {formatPercent(entry.value)}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-[0.18em] text-white/30">
              <span>0%</span>
              <span>{formatPercent(100)}</span>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-black/10 p-3">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/30">
                  Quota principal
                </p>
                <p className="mt-1 text-lg font-black text-white">
                  {dashboardState.selectedPrimaryQuotaState === "NA"
                    ? "NA"
                    : `${dashboardState.selectedPrimaryQuotaLabel} · ${formatPercent(
                        dashboardState.quotaCards[0]?.value ?? null,
                      )}`}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/10 p-3">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/30">
                  État du quota
                </p>
                <p className="mt-1 text-lg font-black text-white">
                  {dashboardState.selectedPrimaryQuotaState === "NA"
                    ? "NA"
                    : formatServiceQuotaStateLabel(
                        dashboardState.selectedPrimaryQuotaState as
                          | "ok"
                          | "attention"
                          | "proche limite"
                          | "dépassé"
                          | "NA",
                      )}
                </p>
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-[180px] items-center justify-center rounded-[2rem] border border-dashed border-white/10 bg-black/20 text-sm text-white/35">
            Aucun service disponible pour le moment.
          </div>
        )}
      </div>
    </article>
  );
}
