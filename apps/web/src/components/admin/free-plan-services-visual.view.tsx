"use client";

import { useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";

import type { ServiceStatusInfo } from "@/lib/dashboard/status";
import type { EnvironmentalImpactInfrastructureServiceEstimate } from "@/lib/environmental-impact-estimator/types";
import { isDevelopmentAiServiceKey } from "@/lib/environmental-impact-estimator/service-risk";
import { cn } from "@/lib/utils";

import {
  buildFreePlanChartEntries,
  buildFreePlanDashboardState,
} from "./free-plan-services-visual.model";
import type {
  FreePlanMetricCard,
  FreePlanSelectionKey,
} from "./free-plan-services-visual.model";
import { FreePlanServicesVisualComparisonChart } from "./free-plan-services-visual-comparison-chart";
import { FreePlanServicesVisualServiceLegend } from "./free-plan-services-visual-service-legend";
import { SERVICE_VISUALS, TOTAL_VISUAL } from "./free-plan-services-visual.meta";

function formatNumber(value: number | null | undefined, maximumFractionDigits = 1): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "NA";
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits }).format(value);
}

function formatPercent(value: number | null | undefined): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "NA";
  return `${formatNumber(value, 0)}%`;
}

function formatKg(value: number | null | undefined): string {
  if (typeof value !== "number" || Number.isNaN(value)) return "NA";
  return `${formatNumber(value, 2)} kg CO2e proxy`;
}

function MetricCard({ card }: { card: FreePlanMetricCard }) {
  return (
    <article
      className={cn(
        "rounded-3xl border p-4 shadow-sm",
        card.tone === "sky" && "border-sky-500/20 bg-sky-500/10 text-sky-100",
        card.tone === "emerald" && "border-emerald-500/20 bg-emerald-500/10 text-emerald-100",
        card.tone === "amber" && "border-amber-500/20 bg-amber-500/10 text-amber-100",
        card.tone === "rose" && "border-rose-500/20 bg-rose-500/10 text-rose-100",
        card.tone === "slate" && "border-white/5 bg-white/5 text-white",
      )}
    >
      <p className="text-[10px] font-black uppercase tracking-[0.24em] opacity-60">{card.label}</p>
      <p className="mt-2 text-3xl font-black text-white">
        {card.unit === "percent" ? formatPercent(card.value) : formatKg(card.value)}
      </p>
      <p className="mt-1 text-[10px] font-black uppercase tracking-[0.18em] opacity-70">{card.hint}</p>
    </article>
  );
}

function ServiceButton({
  label,
  icon: Icon,
  active,
  onClick,
  color,
  selectedKey,
}: {
  label: string;
  icon: LucideIcon;
  active: boolean;
  onClick: () => void;
  color: string;
  selectedKey: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex min-w-[5.75rem] shrink-0 flex-col items-center gap-2 rounded-2xl border px-3 py-2 text-center transition",
        active
          ? "border-white/20 bg-white/10 text-white shadow-lg"
          : "border-white/5 bg-white/5 text-white/60 hover:border-white/10 hover:bg-white/10 hover:text-white",
      )}
      style={{
        boxShadow: active ? `0 0 0 1px ${color}22, 0 14px 30px -18px ${color}` : undefined,
      }}
    >
      <span
        className={cn(
          "flex h-10 w-10 items-center justify-center rounded-2xl border",
          active ? "border-white/20 bg-white/10" : "border-white/10 bg-black/10",
        )}
        style={{ color, boxShadow: selectedKey ? `inset 0 0 0 1px ${color}22` : undefined }}
      >
        <Icon size={18} />
      </span>
      <span className="text-[10px] font-black uppercase tracking-[0.18em] leading-none">{label}</span>
    </button>
  );
}

function selectedHealthTone(state: ServiceStatusInfo["state"] | "total") {
  const toneByState: Partial<Record<ServiceStatusInfo["state"] | "total", string>> = {
    ready: "border-emerald-500/20 bg-emerald-500/10 text-emerald-100",
    external: "border-sky-500/20 bg-sky-500/10 text-sky-100",
    defer: "border-amber-500/20 bg-amber-500/10 text-amber-100",
    missing: "border-rose-500/20 bg-rose-500/10 text-rose-100",
  };
  return toneByState[state] ?? "border-amber-500/20 bg-amber-500/10 text-amber-100";
}

export function FreePlanServicesVisual({
  services,
  previousServices,
  serviceHealth,
}: {
  services: EnvironmentalImpactInfrastructureServiceEstimate[];
  previousServices: EnvironmentalImpactInfrastructureServiceEstimate[];
  serviceHealth: Record<string, ServiceStatusInfo>;
}) {
  const [selectedKey, setSelectedKey] = useState<FreePlanSelectionKey>("total");
  const [hoveredKey, setHoveredKey] = useState<FreePlanSelectionKey | null>(null);
  const visibleServices = services.filter((service) => !isDevelopmentAiServiceKey(service.key));
  const dashboardState = useMemo(
    () => buildFreePlanDashboardState({ services: visibleServices, previousServices, serviceHealth, selectedKey }),
    [visibleServices, previousServices, serviceHealth, selectedKey],
  );
  const activeKey = hoveredKey ?? dashboardState.selectionKey;
  const chartEntries = useMemo(
    () => buildFreePlanChartEntries({ services: visibleServices, selectedKey: activeKey }),
    [visibleServices, activeKey],
  );
  const handleSelect = (key: FreePlanSelectionKey) => {
    setSelectedKey(key);
    setHoveredKey(key);
  };

  return (
    <section className="rounded-[3rem] border border-white/5 bg-white/5 p-4 shadow-sm">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-white/30">Lecture centralisée</p>
            <h3 className="mt-1 text-2xl font-black text-white">Sélecteur des plans gratuits</h3>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-white/55">
              Clique sur un service ou sur <span className="font-semibold text-white">Total</span> pour
              mettre à jour automatiquement les cartes de quota et de pollution.
            </p>
          </div>
          <div
            className={cn(
              "rounded-full border px-3 py-2 text-[10px] font-black uppercase tracking-[0.18em]",
              selectedHealthTone(dashboardState.selectedHealthState),
            )}
          >
            {dashboardState.selectedBadge} · {dashboardState.selectedBand}
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          <ServiceButton
            label="Total"
            icon={TOTAL_VISUAL.icon}
            color={TOTAL_VISUAL.color}
            active={dashboardState.selectionKey === "total"}
            selectedKey={dashboardState.selectionKey === "total"}
            onClick={() => handleSelect("total")}
          />
          {visibleServices.map((service) => {
            const meta = SERVICE_VISUALS[service.key];
            const isActive = dashboardState.selectionKey === service.key;
            return (
              <ServiceButton
                key={service.key}
                label={service.label}
                icon={meta.icon}
                color={meta.color}
                active={isActive}
                selectedKey={isActive}
                onClick={() => handleSelect(service.key)}
              />
            );
          })}
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
          <FreePlanServicesVisualComparisonChart
            chartEntries={chartEntries}
            activeKey={activeKey}
            dashboardState={dashboardState}
            formatPercent={formatPercent}
            onHover={setHoveredKey}
            onSelect={handleSelect}
          />
          <FreePlanServicesVisualServiceLegend
            chartEntries={chartEntries}
            dashboardState={dashboardState}
            formatPercent={formatPercent}
          />
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {dashboardState.quotaCards.map((card) => <MetricCard key={card.label} card={card} />)}
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {dashboardState.impactCards.map((card) => <MetricCard key={card.label} card={card} />)}
        </div>
      </div>
    </section>
  );
}
