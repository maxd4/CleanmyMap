import { Fragment, type ReactNode } from "react";
import type { PilotageComparisonResult } from "@/lib/pilotage/metrics";
import { KpiComparisonCard } from "./kpi-comparison-card";
import { formatScorePercent } from "@/lib/formatters/score";

type KpiCardKey =
  | "actions"
  | "volume"
  | "coverage"
  | "mobilization"
  | "quality"
  | "moderationDelay";

type KpiLabels = Record<KpiCardKey, string>;

type KpiComparisonGridProps = {
  comparison: PilotageComparisonResult;
  labels?: Partial<KpiLabels>;
  order?: KpiCardKey[];
  className?: string;
};

const DEFAULT_LABELS: KpiLabels = {
  actions: "Actions approuvees",
  volume: "Volume collecte",
  coverage: "Geo-couverture",
  mobilization: "Mobilisation",
  quality: "Qualite data",
  moderationDelay: "Delai moderation",
};

const DEFAULT_ORDER: KpiCardKey[] = [
  "actions",
  "volume",
  "quality",
  "coverage",
  "moderationDelay",
  "mobilization",
];

function signed(value: number, suffix = ""): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}${suffix}`;
}

function signedPercent(value: number | null): string {
  return value === null ? "Variation indisponible" : signed(value, "%");
}

function formatVolumeValue(
  approvedActions: number,
  wasteKnownActions: number,
  impactVolumeKg: number,
  wasteCoverageRate: number,
): string {
  if (approvedActions === 0) return "Non renseigné (aucune action)";
  if (wasteKnownActions === 0) return "Non renseigné (0% renseigné)";
  return `${impactVolumeKg.toFixed(1)} kg (${wasteCoverageRate.toFixed(0)}% renseigné)`;
}

export function KpiComparisonGrid({
  comparison,
  labels,
  order = DEFAULT_ORDER,
  className = "grid gap-3 md:grid-cols-2 lg:grid-cols-3",
}: KpiComparisonGridProps) {
  const mergedLabels = { ...DEFAULT_LABELS, ...labels };
  const cards: Record<KpiCardKey, ReactNode> = {
    actions: (
      <KpiComparisonCard
        label={mergedLabels.actions}
        value={`${comparison.current.approvedActions}`}
        previousValue={`${comparison.previous.approvedActions}`}
        deltaAbsolute={signed(comparison.metrics.approvedActions.deltaAbsolute)}
        deltaPercent={signedPercent(comparison.metrics.approvedActions.deltaPercent)}
        interpretation={comparison.metrics.approvedActions.interpretation}
      />
    ),
    volume: <VolumeCard comparison={comparison} label={mergedLabels.volume} />,
    coverage: <CoverageCard comparison={comparison} label={mergedLabels.coverage} />,
    mobilization: (
      <KpiComparisonCard
        label={mergedLabels.mobilization}
        value={`${comparison.current.mobilizationCount}`}
        previousValue={`${comparison.previous.mobilizationCount}`}
        deltaAbsolute={signed(comparison.metrics.mobilizationCount.deltaAbsolute)}
        deltaPercent={signedPercent(comparison.metrics.mobilizationCount.deltaPercent)}
        interpretation={comparison.metrics.mobilizationCount.interpretation}
      />
    ),
    quality: <QualityCard comparison={comparison} label={mergedLabels.quality} />,
    moderationDelay: <ModerationDelayCard comparison={comparison} label={mergedLabels.moderationDelay} />,
  };

  return (
    <div className={className}>
      {order.map((key) => (
        <Fragment key={key}>{cards[key]}</Fragment>
      ))}
    </div>
  );
}

type CardProps = { comparison: PilotageComparisonResult; label: string };

function VolumeCard({ comparison, label }: CardProps) {
  const comparable = comparison.current.approvedActions > 0
    && comparison.previous.approvedActions > 0
    && comparison.current.wasteCoverageRate === 100
    && comparison.previous.wasteCoverageRate === 100;
  const metric = comparison.metrics.impactVolumeKg;

  return (
    <KpiComparisonCard
      label={label}
      value={formatVolumeValue(
        comparison.current.approvedActions,
        comparison.current.wasteKnownActions,
        comparison.current.impactVolumeKg,
        comparison.current.wasteCoverageRate,
      )}
      previousValue={formatVolumeValue(
        comparison.previous.approvedActions,
        comparison.previous.wasteKnownActions,
        comparison.previous.impactVolumeKg,
        comparison.previous.wasteCoverageRate,
      )}
      deltaAbsolute={comparable ? signed(metric.deltaAbsolute, " kg") : "Non comparable"}
      deltaPercent={comparable && metric.deltaPercent !== null
        ? signed(metric.deltaPercent, "%")
        : "Non comparable"}
      interpretation={comparable ? metric.interpretation : "neutral"}
    />
  );
}

function CoverageCard({ comparison, label }: CardProps) {
  const current = comparison.current.approvedActions > 0;
  const previous = comparison.previous.approvedActions > 0;
  const comparable = current && previous;
  const metric = comparison.metrics.coverageRate;

  return (
    <KpiComparisonCard
      label={label}
      value={current ? `${comparison.current.coverageRate.toFixed(1)}%` : "Indisponible"}
      previousValue={previous ? `${comparison.previous.coverageRate.toFixed(1)}%` : "Indisponible"}
      deltaAbsolute={comparable ? signed(metric.deltaAbsolute, " pt") : "Non comparable"}
      deltaPercent={comparable ? signedPercent(metric.deltaPercent) : "Non comparable"}
      interpretation={comparable ? metric.interpretation : "neutral"}
    />
  );
}

function QualityCard({ comparison, label }: CardProps) {
  const current = comparison.current.approvedActions > 0;
  const previous = comparison.previous.approvedActions > 0;
  const comparable = current && previous;
  const metric = comparison.metrics.qualityScore;

  return (
    <KpiComparisonCard
      label={label}
      value={current ? formatScorePercent(comparison.current.qualityScore, 1) : "Indisponible"}
      previousValue={previous ? formatScorePercent(comparison.previous.qualityScore, 1) : "Indisponible"}
      deltaAbsolute={comparable ? signed(metric.deltaAbsolute) : "Non comparable"}
      deltaPercent={comparable ? signedPercent(metric.deltaPercent) : "Non comparable"}
      interpretation={comparable ? metric.interpretation : "neutral"}
    />
  );
}

function ModerationDelayCard({ comparison, label }: CardProps) {
  const metric = comparison.metrics.moderationDelayDays;
  const currentValue = comparison.current.moderationDelayDays;
  const previousValue = comparison.previous.moderationDelayDays;

  return (
    <KpiComparisonCard
      label={label}
      value={currentValue === null ? "Indisponible" : `${currentValue.toFixed(1)} j`}
      previousValue={previousValue === null ? "Indisponible" : `${previousValue.toFixed(1)} j`}
      deltaAbsolute={metric === null ? "Indisponible" : signed(metric.deltaAbsolute, " j")}
      deltaPercent={metric === null ? "Indisponible" : signedPercent(metric.deltaPercent)}
      interpretation={metric?.interpretation ?? "neutral"}
    />
  );
}
