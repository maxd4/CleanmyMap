import type { ServiceStatusInfo } from "@/lib/dashboard/status";
import type {
  EnvironmentalImpactInfrastructureServiceEstimate,
  EnvironmentalImpactInfrastructureServiceKey,
} from "@/lib/environmental-impact-estimator/types";
import {
  buildPortfolioQuotaSummary,
  buildServiceQuotaSummary,
  buildServiceRiskRows,
  formatServiceQuotaStateLabel,
  formatServiceRiskBandLabel,
} from "@/lib/environmental-impact-estimator/service-risk";
import type { ServiceQuotaState } from "@/lib/environmental-impact-estimator/service-risk";

import { SERVICE_VISUALS, TOTAL_VISUAL } from "./free-plan-services-visual.meta";
export type FreePlanSelectionKey = "total" | EnvironmentalImpactInfrastructureServiceKey;

export type FreePlanMetricCard = {
  label: string;
  value: number | null;
  unit: "percent" | "kg";
  hint: string;
  tone: "sky" | "emerald" | "amber" | "rose" | "slate";
};

export type FreePlanChartEntry = {
  key: EnvironmentalImpactInfrastructureServiceKey;
  label: string;
  value: number;
  monthlyKgCo2eProxy: number | null;
  color: string;
  selected: boolean;
};

export type FreePlanDashboardState = {
  selectionKey: FreePlanSelectionKey;
  selectedLabel: string;
  selectedDescription: string;
  selectedBadge: string;
  selectedBand: string;
  selectedHealthState: ServiceStatusInfo["state"] | "total";
  selectedColor: string;
  selectedPrimaryQuotaLabel: string;
  selectedPrimaryQuotaState: string;
  selectedMonthlyKgCo2eProxy: number | null;
  selectedAnnualKgCo2eProxy: number | null;
  selectedDeltaKgCo2eProxy: number | null;
  totalMonthlyKgCo2eProxy: number | null;
  totalAnnualKgCo2eProxy: number | null;
  totalDeltaKgCo2eProxy: number | null;
  totalMonthlyCoverage: {
    knownServices: number;
    totalServices: number;
    status: "complete" | "partial" | "none";
  };
  serviceCount: number;
  quotaCards: FreePlanMetricCard[];
  impactCards: FreePlanMetricCard[];
};

type ServiceEstimate = EnvironmentalImpactInfrastructureServiceEstimate;
type ServiceKey = EnvironmentalImpactInfrastructureServiceKey;
type MonthlyAggregate = ReturnType<typeof getMonthlyAggregate>;
type RiskRow = ReturnType<typeof buildServiceRiskRows>[number];

type DashboardTotals = {
  current: MonthlyAggregate;
  riskByKey: Map<ServiceKey, RiskRow>;
  totalMonthly: number | null;
  totalAnnual: number | null;
  totalDelta: number | null;
  totalGrowth: number | null;
  confidence: number | null;
  thresholdProximity: number | null;
};

type DashboardSelection = {
  key: FreePlanSelectionKey;
  service: ServiceEstimate | null;
  risk: RiskRow | null;
  healthState: ServiceStatusInfo["state"] | "total";
  badge: string;
  label: string;
  description: string;
  band: string;
  color: string;
};

type SelectedMetrics = {
  monthly: number | null;
  annual: number | null;
  delta: number | null;
  thresholdProximity: number | null;
  growth: number | null;
  confidence: number | null;
  primaryQuotaLabel: string;
  primaryQuotaState: ServiceQuotaState;
  primaryQuotaPercent: number | null;
};

function getGrowthPercent(currentKgCo2eProxy: number, previousKgCo2eProxy: number): number {
  if (currentKgCo2eProxy <= 0) return 0;
  if (previousKgCo2eProxy <= 0) return 100;
  return Math.max(0, Math.min(100, ((currentKgCo2eProxy - previousKgCo2eProxy) / previousKgCo2eProxy) * 100));
}

function getWeightAverage(values: Array<{ value: number; weight: number }>): number | null {
  const totalWeight = values.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight <= 0) return null;
  return values.reduce((sum, item) => sum + item.value * item.weight, 0) / totalWeight;
}

function getMonthlyAggregate(services: ServiceEstimate[]) {
  const knownServices = services.filter((service) => service.monthlyKgCo2eProxy !== null);
  const value = knownServices.length === 0
    ? null
    : knownServices.reduce((sum, service) => sum + (service.monthlyKgCo2eProxy as number), 0);
  const status = knownServices.length === 0
    ? "none" as const
    : knownServices.length === services.length
      ? "complete" as const
      : "partial" as const;
  return {
    value,
    coverage: { knownServices: knownServices.length, totalServices: services.length, status },
  };
}

function getMonthlyAggregateState(currentServices: ServiceEstimate[], previousServices: ServiceEstimate[]) {
  const current = getMonthlyAggregate(currentServices);
  const previous = getMonthlyAggregate(previousServices);
  const hasCompleteValues = current.coverage.status === "complete" && previous.coverage.status === "complete";
  const delta = current.value === null || previous.value === null || !hasCompleteValues
    ? null
    : current.value - previous.value;
  return {
    current,
    delta,
    growthPercent: delta === null || current.value === null || previous.value === null
      ? null
      : getGrowthPercent(current.value, previous.value),
  };
}

function getMonthlyCoverageLabel(aggregate: MonthlyAggregate): string {
  const { knownServices, totalServices, status } = aggregate.coverage;
  const descriptions = {
    complete: "total complet",
    partial: "total partiel",
    none: "aucune mesure connue",
  } satisfies Record<MonthlyAggregate["coverage"]["status"], string>;
  return `${knownServices}/${totalServices} services mesurés · ${descriptions[status]}.`;
}

function getServiceVisualMeta(key: FreePlanSelectionKey) {
  return key === "total" ? TOTAL_VISUAL : SERVICE_VISUALS[key];
}

export function buildDashboardTotals(
  services: ServiceEstimate[],
  previousServices: ServiceEstimate[],
  weightedServices: ServiceEstimate[],
) : DashboardTotals {
  const monthly = getMonthlyAggregateState(services, previousServices);
  const riskByKey = new Map(buildServiceRiskRows(services, previousServices).map((row) => [row.key, row] as const));
  const hasAllAnnualValues = services.every((service) => service.annualKgCo2eProxy !== null && service.annualKgCo2eProxy !== undefined);
  const totalAnnual = hasAllAnnualValues
    ? services.reduce((sum, service) => sum + (service.annualKgCo2eProxy ?? 0), 0)
    : null;
  const confidence = getWeightAverage(weightedServices.map((service) => ({
    value: service.confidencePercent,
    weight: service.monthlyKgCo2eProxy ?? 0,
  })));
  const thresholdProximity = getWeightAverage(weightedServices.map((service) => ({
    value: riskByKey.get(service.key)?.thresholdProximityPercent ?? 0,
    weight: service.monthlyKgCo2eProxy ?? 0,
  })));
  return {
    current: monthly.current,
    riskByKey,
    totalMonthly: monthly.current.value,
    totalAnnual,
    totalDelta: monthly.delta,
    totalGrowth: monthly.growthPercent,
    confidence,
    thresholdProximity,
  };
}

export function resolveDashboardSelection(
  selectedKey: FreePlanSelectionKey,
  services: ServiceEstimate[],
  riskByKey: Map<ServiceKey, RiskRow>,
  serviceHealth: Record<string, ServiceStatusInfo>,
): DashboardSelection {
  const serviceByKey = new Map(services.map((service) => [service.key, service] as const));
  const key = resolveSelectionKey(selectedKey, serviceByKey);
  const service = getSelectedService(key, serviceByKey);
  const risk = getSelectedRisk(service, riskByKey);
  const healthState = getSelectedHealthState(service, serviceHealth);
  return {
    key,
    service,
    risk,
    healthState,
    badge: getSelectionBadge(healthState),
    label: service?.label ?? "Total",
    description: getSelectionDescription(key, service),
    band: getSelectionBand(key, risk),
    color: getServiceVisualMeta(key).color,
  };
}

function resolveSelectionKey(selectedKey: FreePlanSelectionKey, services: Map<ServiceKey, ServiceEstimate>) {
  if (selectedKey === "total" || services.has(selectedKey)) return selectedKey;
  return "total";
}

function getSelectedService(key: FreePlanSelectionKey, services: Map<ServiceKey, ServiceEstimate>) {
  if (key === "total") return null;
  return services.get(key) ?? null;
}

function getSelectedRisk(service: ServiceEstimate | null, risks: Map<ServiceKey, RiskRow>) {
  if (!service) return null;
  return risks.get(service.key) ?? null;
}

function getSelectedHealthState(
  service: ServiceEstimate | null,
  serviceHealth: Record<string, ServiceStatusInfo>,
): ServiceStatusInfo["state"] | "total" {
  if (!service) return "total";
  return serviceHealth[service.key]?.state ?? "missing";
}

function getSelectionBadge(state: ServiceStatusInfo["state"] | "total") {
  const badgeByState: Partial<Record<ServiceStatusInfo["state"] | "total", string>> = {
    total: "Vue globale",
    ready: "Configuré",
    external: "Externe",
    defer: "Différé",
    missing: "Manquant",
  };
  return badgeByState[state] ?? "Suivi";
}

function getSelectionDescription(key: FreePlanSelectionKey, service: ServiceEstimate | null) {
  if (service) return service.description ?? "Service sélectionné.";
  return key === "total" ? "Vue globale de tous les services web suivis." : "Service sélectionné.";
}

function getSelectionBand(key: FreePlanSelectionKey, risk: RiskRow | null) {
  return key === "total" ? "Agrégé" : formatServiceRiskBandLabel(risk?.band ?? "faible");
}

function getSelectedImpactValues(
  selection: DashboardSelection,
  totals: DashboardTotals,
  previousServices: ServiceEstimate[],
): Pick<SelectedMetrics, "monthly" | "annual" | "delta"> {
  const service = selection.service;
  const total = selection.key === "total";
  const monthly = total ? totals.totalMonthly : service?.monthlyKgCo2eProxy ?? null;
  const previousMonthly = service
    ? previousServices.find((item) => item.key === service.key)?.monthlyKgCo2eProxy ?? null
    : null;
  const delta = total
    ? totals.totalDelta
    : previousMonthly === null || monthly === null
      ? null
      : monthly - previousMonthly;
  return {
    monthly,
    annual: total ? totals.totalAnnual : service?.annualKgCo2eProxy ?? null,
    delta,
  };
}

function getSelectedQuotaSummary(selection: DashboardSelection, services: ServiceEstimate[]) {
  if (selection.key === "total") return buildPortfolioQuotaSummary(services);
  return selection.service ? buildServiceQuotaSummary(selection.service) : null;
}

export function getSelectedMetrics(
  selection: DashboardSelection,
  totals: DashboardTotals,
  services: ServiceEstimate[],
  previousServices: ServiceEstimate[],
): SelectedMetrics {
  const impact = getSelectedImpactValues(selection, totals, previousServices);
  const quota = getSelectedQuotaSummary(selection, services);
  const primaryQuota = quota?.primaryMetric ?? null;
  const riskMetrics = getSelectedRiskMetrics(selection, totals);
  return {
    ...impact,
    ...riskMetrics,
    primaryQuotaLabel: primaryQuota?.label ?? "NA",
    primaryQuotaState: quota?.state ?? "NA",
    primaryQuotaPercent: primaryQuota?.consumedPercent ?? null,
  };
}

function getSelectedRiskMetrics(selection: DashboardSelection, totals: DashboardTotals) {
  if (selection.key === "total") {
    return {
      thresholdProximity: totals.thresholdProximity,
      growth: totals.totalGrowth,
      confidence: totals.confidence,
    };
  }
  return {
    thresholdProximity: selection.risk?.thresholdProximityPercent ?? null,
    growth: selection.risk?.growthPercent ?? null,
    confidence: selection.service?.confidencePercent ?? null,
  };
}

export function buildQuotaCards(selection: DashboardSelection, metrics: SelectedMetrics): FreePlanMetricCard[] {
  return [
    {
      label: "Quota principal",
      value: metrics.primaryQuotaPercent,
      unit: "percent",
      hint: metrics.primaryQuotaState === "NA"
        ? "NA"
        : `${metrics.primaryQuotaLabel} · ${formatServiceQuotaStateLabel(metrics.primaryQuotaState)}`,
      tone: "sky",
    },
    {
      label: "Proximité du seuil",
      value: metrics.thresholdProximity,
      unit: "percent",
      hint: selection.key === "total" ? "Moyenne pondérée des proxys de seuil." : "Lecture de la tension sur le quota alloué.",
      tone: "amber",
    },
    {
      label: "Croissance mensuelle",
      value: metrics.growth,
      unit: "percent",
      hint: selection.key === "total" ? "Variation du portefeuille total vs mois précédent." : "Signal de dérive du service sélectionné.",
      tone: "rose",
    },
    {
      label: "Confiance",
      value: metrics.confidence,
      unit: "percent",
      hint: selection.key === "total" ? "Moyenne pondérée par la charge mensuelle." : "Fiabilité de la lecture du service.",
      tone: "emerald",
    },
  ];
}
export function buildImpactCards(selection: DashboardSelection, metrics: SelectedMetrics, totals: DashboardTotals): FreePlanMetricCard[] {
  return [
    {
      label: "Pollution mensuelle",
      value: metrics.monthly,
      unit: "kg",
      hint: selection.key === "total" ? getMonthlyCoverageLabel(totals.current) : "Charge proxy du service sélectionné.",
      tone: "sky",
    },
    { label: "Pollution annuelle", value: metrics.annual, unit: "kg", hint: "Projection sur douze mois.", tone: "emerald" },
    {
      label: "Delta vs N-1",
      value: metrics.delta,
      unit: "kg",
      hint: selection.key === "total"
        ? "Écart du portefeuille total par rapport au snapshot précédent."
        : "Écart du service sélectionné par rapport au mois précédent.",
      tone: (metrics.delta ?? 0) >= 0 ? "rose" : "emerald",
    },
    {
      label: "Total portefeuille",
      value: totals.totalMonthly,
      unit: "kg",
      hint: `${totals.current.coverage.knownServices}/${totals.current.coverage.totalServices} services mesurés.`,
      tone: "amber",
    },
  ];
}
