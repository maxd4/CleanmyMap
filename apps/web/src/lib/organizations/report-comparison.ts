import { assessEnvironmentalComparison, type EnvironmentalComparisonAssessment } from "@/lib/reports/environmental-comparability";
import type { OrganizationReportScope } from "./contracts";
import type { summarizeOrganizationReport } from "./report-summary";

type OrganizationSummary = ReturnType<typeof summarizeOrganizationReport>;
type MetricKey = "massDeclaredKg" | "butts";
type MetricComparison = {
  assessment: EnvironmentalComparisonAssessment;
  current: number | null;
  previous: number | null;
  coverage: {
    current: { known: number; total: number };
    previous: { known: number; total: number };
  };
  provenance: { current: readonly string[]; previous: readonly string[] };
};

export type OrganizationReportComparison = {
  status: "comparable" | "unavailable";
  period: {
    current: { from: string; to: string; durationDays: number };
    previous: { from: string; to: string; durationDays: number };
  };
  scope: { current: OrganizationReportScope; previous: OrganizationReportScope };
  metrics: Record<MetricKey, MetricComparison>;
  interpretationLimits: readonly string[];
};

function durationDays(scope: OrganizationReportScope): number {
  return Math.round((Date.parse(`${scope.to}T00:00:00Z`) - Date.parse(`${scope.from}T00:00:00Z`)) / 86_400_000) + 1;
}

function provenanceKeys(summary: OrganizationSummary, metric: MetricKey): string[] {
  const source = metric === "massDeclaredKg" ? summary.provenance.massDeclaredKg.counts : summary.provenance.butts.counts;
  return Object.keys(source).sort();
}

function assessmentForMetric(input: {
  metric: MetricKey;
  currentScope: OrganizationReportScope;
  previousScope: OrganizationReportScope;
  currentSummary: OrganizationSummary;
  previousSummary: OrganizationSummary;
}) {
  const { metric, currentScope, previousScope, currentSummary, previousSummary } = input;
  const currentMetric = currentSummary[metric];
  const previousMetric = previousSummary[metric];
  const currentProvenance = provenanceKeys(currentSummary, metric);
  const previousProvenance = provenanceKeys(previousSummary, metric);
  const measurementStatus = (keys: readonly string[]) => metric === "massDeclaredKg"
    ? (keys.length === 1 ? keys[0] ?? "unknown" : "unknown")
    : "count";
  const periodGranularity = "calendar-day-window";
  const durationCurrent = durationDays(currentScope);
  const durationPrevious = durationDays(previousScope);
  const scopeKey = (scope: OrganizationReportScope) => `${scope.organizationId}:${scope.siteId ?? "all-sites"}:${scope.campaignId ?? "all-campaigns"}`;
  const common = {
    indicatorId: metric === "massDeclaredKg" ? "waste.mass-declared" : "cigarette-butts.count",
    unit: metric === "massDeclaredKg" ? "kg" : "count",
    methodVersion: "organization-report-summary-v1",
    periodGranularity,
    categoryKey: metric === "massDeclaredKg" ? "all-waste" : "cigarette-butts",
    aggregation: "sum",
  };
  const assessment = assessEnvironmentalComparison({
    ...common, measurementStatus: measurementStatus(currentProvenance), periodDurationDays: durationCurrent, scopeKey: scopeKey(currentScope),
    value: currentMetric.value, known: currentMetric.known, total: currentMetric.total, provenance: currentProvenance,
  }, {
    ...common, measurementStatus: measurementStatus(previousProvenance),
    periodDurationDays: durationPrevious, scopeKey: scopeKey(previousScope),
    value: previousMetric.value, known: previousMetric.known, total: previousMetric.total, provenance: previousProvenance,
  });
  return {
    assessment,
    current: assessment.status === "comparable" ? currentMetric.value : null,
    previous: assessment.status === "comparable" ? previousMetric.value : null,
    coverage: {
      current: { known: currentMetric.known, total: currentMetric.total },
      previous: { known: previousMetric.known, total: previousMetric.total },
    },
    provenance: { current: currentProvenance, previous: previousProvenance },
  } satisfies MetricComparison;
}

export function buildOrganizationReportComparison(
  currentScope: OrganizationReportScope,
  previousScope: OrganizationReportScope,
  currentSummary: OrganizationSummary,
  previousSummary: OrganizationSummary,
): OrganizationReportComparison {
  const metrics = {
    massDeclaredKg: assessmentForMetric({ metric: "massDeclaredKg", currentScope, previousScope, currentSummary, previousSummary }),
    butts: assessmentForMetric({ metric: "butts", currentScope, previousScope, currentSummary, previousSummary }),
  };
  return {
    status: Object.values(metrics).every((metric) => metric.assessment.status === "comparable") ? "comparable" : "unavailable",
    period: {
      current: { from: currentScope.from, to: currentScope.to, durationDays: durationDays(currentScope) },
      previous: { from: previousScope.from, to: previousScope.to, durationDays: durationDays(previousScope) },
    },
    scope: { current: currentScope, previous: previousScope },
    metrics,
    interpretationLimits: [
      "declared-actions-are-not-total-pollution-stock",
      "period-change-is-not-causal",
    ],
  };
}
