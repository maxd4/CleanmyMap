import type {
  EnvironmentalImpactInfrastructureServiceEstimate,
} from "@/lib/environmental-impact-estimator/types";
import type { ServiceStatusInfo } from "@/lib/dashboard/status";
import { isDevelopmentAiServiceKey } from "@/lib/environmental-impact-estimator/service-risk";

import { CHART_COLORS, SERVICE_VISUALS } from "./free-plan-services-visual.meta";
import {
  buildDashboardTotals,
  buildImpactCards,
  buildQuotaCards,
  getSelectedMetrics,
  resolveDashboardSelection,
} from "./free-plan-services-visual.dashboard-model";
import type {
  FreePlanDashboardState,
  FreePlanChartEntry,
  FreePlanSelectionKey,
} from "./free-plan-services-visual.dashboard-model";

export type {
  FreePlanDashboardState,
  FreePlanMetricCard,
  FreePlanSelectionKey,
  FreePlanChartEntry,
} from "./free-plan-services-visual.dashboard-model";

export function buildFreePlanChartEntries(params: {
  services: EnvironmentalImpactInfrastructureServiceEstimate[];
  selectedKey: FreePlanSelectionKey;
}): FreePlanChartEntry[] {
  const sortedServices = params.services
    .filter((service) => !isDevelopmentAiServiceKey(service.key))
    .slice()
    .sort((left, right) => {
      const byCharge = (right.monthlyKgCo2eProxy ?? 0) - (left.monthlyKgCo2eProxy ?? 0);
      return byCharge !== 0 ? byCharge : left.label.localeCompare(right.label, "fr");
    });

  return sortedServices.map((service, index) => {
    const meta = SERVICE_VISUALS[service.key];
    return {
      key: service.key,
      label: service.label,
      value: Math.max(0, service.sharePercent ?? 0),
      monthlyKgCo2eProxy: service.monthlyKgCo2eProxy,
      color: meta.color ?? CHART_COLORS[index % CHART_COLORS.length],
      selected: params.selectedKey === "total" || params.selectedKey === service.key,
    };
  });
}

export function buildFreePlanDashboardState(params: {
  services: EnvironmentalImpactInfrastructureServiceEstimate[];
  previousServices: EnvironmentalImpactInfrastructureServiceEstimate[];
  serviceHealth: Record<string, ServiceStatusInfo>;
  selectedKey: FreePlanSelectionKey;
}): FreePlanDashboardState {
  const services = params.services.filter((service) => !isDevelopmentAiServiceKey(service.key));
  const previousServices = params.previousServices.filter((service) => !isDevelopmentAiServiceKey(service.key));
  const totals = buildDashboardTotals(services, previousServices, params.services);
  const selection = resolveDashboardSelection(params.selectedKey, services, totals.riskByKey, params.serviceHealth);
  const metrics = getSelectedMetrics(selection, totals, services, previousServices);
  return {
    selectionKey: selection.key,
    selectedLabel: selection.label,
    selectedDescription: selection.description,
    selectedBadge: selection.badge,
    selectedBand: selection.band,
    selectedHealthState: selection.healthState,
    selectedColor: selection.color,
    selectedPrimaryQuotaLabel: metrics.primaryQuotaLabel,
    selectedPrimaryQuotaState: metrics.primaryQuotaState,
    selectedMonthlyKgCo2eProxy: metrics.monthly,
    selectedAnnualKgCo2eProxy: metrics.annual,
    selectedDeltaKgCo2eProxy: metrics.delta,
    totalMonthlyKgCo2eProxy: totals.totalMonthly,
    totalAnnualKgCo2eProxy: totals.totalAnnual,
    totalDeltaKgCo2eProxy: totals.totalDelta,
    totalMonthlyCoverage: totals.current.coverage,
    serviceCount: services.length,
    quotaCards: buildQuotaCards(selection, metrics),
    impactCards: buildImpactCards(selection, metrics, totals),
  };
}
