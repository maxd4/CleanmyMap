import { getServicePlanInfo } from "@/lib/environmental-impact-estimator/service-plan";

import type { FreePlanChartEntry, FreePlanDashboardState } from "./free-plan-services-visual.model";
import { SERVICE_VISUALS } from "./free-plan-services-visual.meta";

type FreePlanServicesVisualServiceLegendProps = {
  chartEntries: FreePlanChartEntry[];
  dashboardState: FreePlanDashboardState;
  formatPercent: (value: number | null | undefined) => string;
};

export function FreePlanServicesVisualServiceLegend({
  chartEntries,
  dashboardState,
  formatPercent,
}: FreePlanServicesVisualServiceLegendProps) {
  const selectedPlanInfo = dashboardState.selectionKey === "total"
    ? null
    : getServicePlanInfo(dashboardState.selectionKey);
  const selectedDescription = dashboardState.selectionKey === "total"
    ? "La vue Total agrège tous les services du graphique de comparaison."
    : dashboardState.selectedDescription;

  return (
    <aside className="space-y-3 rounded-[2.5rem] border border-white/5 bg-white/5 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-white/30">Légende</p>
          <h4 className="mt-1 text-xl font-black text-white">Services principaux</h4>
          <p className="mt-2 text-sm leading-relaxed text-white/55">
            Les services les plus lourds sont listés en premier, puis le bloc
            autres rassemble le reste de la répartition.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        {chartEntries.length > 0 ? (
          <>
            {chartEntries.slice(0, 5).map((entry) => {
              const meta = SERVICE_VISUALS[entry.key];
              const Icon = meta.icon;
              return (
                <div
                  key={entry.key}
                  className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/10 px-3 py-3"
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/20"
                    style={{ color: meta.color, boxShadow: `inset 0 0 0 1px ${meta.color}22` }}
                  >
                    <Icon size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{entry.label}</p>
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/32">
                      Part de l&apos;impact numérique estimé
                    </p>
                  </div>
                  <p className="text-sm font-black text-white">{formatPercent(entry.value)}</p>
                </div>
              );
            })}

            {chartEntries.length > 5 ? (
              <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/10 px-3 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/20 text-white/60">
                  ...
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">
                    Autres ({chartEntries.length - 5})
                  </p>
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/32">
                    Reste du portefeuille
                  </p>
                </div>
                <p className="text-sm font-black text-white">
                  {formatPercent(chartEntries.slice(5).reduce((sum, item) => sum + (item.value ?? 0), 0))}
                </p>
              </div>
            ) : null}
          </>
        ) : (
          <div className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-white/40">
            NA
          </div>
        )}
      </div>

      <div className="rounded-[1.75rem] border border-white/10 bg-black/10 p-4">
        <p className="text-[10px] font-black uppercase tracking-[0.22em] text-white/30">
          Vue sélectionnée
        </p>
        <h5 className="mt-1 text-lg font-black text-white">{dashboardState.selectedLabel}</h5>
        <p className="mt-2 text-sm leading-relaxed text-white/55">{dashboardState.selectedDescription}</p>
        {selectedPlanInfo ? (
          <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-white/55">
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
              Plan {selectedPlanInfo.type}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
              Prix {selectedPlanInfo.price}
            </span>
          </div>
        ) : null}
      </div>

      <div className="rounded-[1.75rem] border border-white/10 bg-black/10 p-4 text-xs leading-relaxed text-white/55">
        {selectedDescription}
      </div>
    </aside>
  );
}
