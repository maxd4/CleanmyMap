import { loadEnvironmentalImpactDashboardSnapshotOnly } from "@/lib/environmental-impact-estimator/dashboard-capture";

export async function loadReportsQuotaProjection() {
  const dashboard = await loadEnvironmentalImpactDashboardSnapshotOnly({ historyLimit: 24 }).catch(() => null);
  return {
    available: dashboard !== null,
    services: dashboard?.model.infrastructure.services ?? [],
    impactTotals: {
      monthlyKgCo2eProxy: dashboard?.model.infrastructure.monthlyKgCo2eProxy ?? null,
      annualKgCo2eProxy: dashboard?.model.infrastructure.annualKgCo2eProxy ?? null,
      totalKgCo2eProxy: dashboard?.model.infrastructure.totalKgCo2eProxy ?? null,
      generatedAt: dashboard?.model.infrastructure.generatedAt ?? null,
    },
  };
}
