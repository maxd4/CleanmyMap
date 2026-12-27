"use client";

import { Droplet, Minus, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { QuantityGaugeVisual } from "./quantity-gauge-visual";

import { cn } from "@/lib/utils";

import {
  clamp,
  deriveGaugeMax,
  formatCount,
  formatKg,
  formatSignedPercent,
  HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT,
  type HarvestReferenceStatus,
  type WasteComparisonTone,
} from "../utils/harvest-utils";

export function TrashBinGauge({
  value,
  currentPerVolunteer,
  benchmarkPerVolunteer,
  benchmarkSourceCount = 0,
  referenceStatus,
  currentTotal,
  currentUnitDenominator,
  referenceUnitLabel = "participant",
  referenceLabel = "Moyenne historique par participant",
}: {
  value: number | null;
  currentPerVolunteer?: number | null;
  benchmarkPerVolunteer?: number | null;
  benchmarkSourceCount?: number;
  referenceStatus?: HarvestReferenceStatus;
  currentTotal?: number | null;
  currentUnitDenominator?: number | null;
  referenceUnitLabel?: string;
  referenceLabel?: string;
}) {
  const resolvedReferenceStatus = referenceStatus ?? (
    benchmarkPerVolunteer !== null && benchmarkPerVolunteer !== undefined ? "available" : "unavailable"
  );
  return (
    <QuantityGaugeVisual
      currentPerVolunteer={currentPerVolunteer}
      benchmarkPerVolunteer={benchmarkPerVolunteer}
      benchmarkLabel={benchmarkPerVolunteer === null || benchmarkPerVolunteer === undefined ? undefined : `${formatKg(benchmarkPerVolunteer)} kg`}
      currentTotal={currentTotal ?? value}
      currentUnitDenominator={currentUnitDenominator}
      icon={Trash2}
      colorClass="text-emerald-400"
      label="Quantité de déchets hors mégots"
      valueLabel={value === null ? "Non renseigné" : `${formatKg(value)} kg`}
      testId="waste-measurement-visual"
      tone="emerald"
      measurementAvailable={value !== null}
      benchmarkSourceCount={benchmarkSourceCount}
      referenceStatus={resolvedReferenceStatus}
      referenceUnitLabel={referenceUnitLabel}
      referenceLabel={referenceLabel}
    />
  );
}

export function DropletGauge({
  value,
  currentPerVolunteer,
  benchmarkPerVolunteer,
  benchmarkLabel,
  benchmarkSourceCount = 0,
  referenceStatus,
  currentTotal,
  currentUnitDenominator,
  referenceUnitLabel = "participant",
  referenceLabel = "Moyenne historique par participant",
}: {
  value: number | null;
  currentPerVolunteer?: number | null;
  benchmarkPerVolunteer?: number | null;
  benchmarkLabel?: string;
  benchmarkSourceCount?: number;
  referenceStatus?: HarvestReferenceStatus;
  currentTotal?: number | null;
  currentUnitDenominator?: number | null;
  referenceUnitLabel?: string;
  referenceLabel?: string;
}) {
  const resolvedReferenceStatus = referenceStatus ?? (
    benchmarkPerVolunteer !== null && benchmarkPerVolunteer !== undefined ? "available" : "unavailable"
  );
  return (
    <QuantityGaugeVisual
      currentPerVolunteer={currentPerVolunteer}
      benchmarkPerVolunteer={benchmarkPerVolunteer}
      benchmarkLabel={benchmarkLabel ?? (benchmarkPerVolunteer === null || benchmarkPerVolunteer === undefined ? undefined : `${formatCount(benchmarkPerVolunteer)} mégots`)}
      icon={Droplet}
      colorClass="text-blue-400"
      label="Quantité de mégots retenue"
      valueLabel={value === null ? "Non renseigné" : `${formatCount(value)} mégots`}
      currentTotal={currentTotal ?? value}
      currentUnitDenominator={currentUnitDenominator}
      testId="butts-measurement-visual"
      tone="blue"
      measurementAvailable={value !== null}
      benchmarkSourceCount={benchmarkSourceCount}
      referenceStatus={resolvedReferenceStatus}
      referenceUnitLabel={referenceUnitLabel}
      referenceLabel={referenceLabel}
    />
  );
}

export function HarvestComparisonTrend({
  currentPerVolunteer,
  benchmarkPerVolunteer,
  deltaPercent,
  benchmarkSourceCount,
  testId,
  unitLabel,
  comparisonLabel = "moyenne",
}: {
  currentPerVolunteer: number | null;
  benchmarkPerVolunteer: number | null;
  deltaPercent: number | null;
  benchmarkSourceCount: number;
  testId: string;
  unitLabel: string;
  comparisonLabel?: string;
}) {
  if (
    benchmarkSourceCount < 2 ||
    currentPerVolunteer === null ||
    benchmarkPerVolunteer === null ||
    deltaPercent === null ||
    !Number.isFinite(currentPerVolunteer) ||
    !Number.isFinite(benchmarkPerVolunteer) ||
    !Number.isFinite(deltaPercent) ||
    currentPerVolunteer < 0 ||
    benchmarkPerVolunteer <= 0
  ) {
    return null;
  }

  const isAboveThreshold = deltaPercent > HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT;
  const isBelowThreshold = deltaPercent < -HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT;
  const TrendIcon = isAboveThreshold ? TrendingUp : isBelowThreshold ? TrendingDown : Minus;
  const toneClass = isAboveThreshold
    ? "text-emerald-700"
    : isBelowThreshold
      ? "text-rose-700"
      : "text-slate-600";
  const direction = isAboveThreshold ? "montante" : isBelowThreshold ? "descendante" : "neutre";

  return (
    <p
      className={cn("flex flex-wrap items-center justify-center gap-1.5 text-center text-xs font-bold", toneClass)}
      data-testid={testId}
      data-trend={isAboveThreshold ? "up" : isBelowThreshold ? "down" : "neutral"}
      aria-label={`Tendance ${direction} : ${formatSignedPercent(deltaPercent)} par rapport à la ${comparisonLabel} ${unitLabel}`}
    >
      <TrendIcon size={15} aria-hidden="true" />
      <span>{formatSignedPercent(deltaPercent)}</span>
      <span className="text-slate-500">vs {comparisonLabel}</span>
      <span className="sr-only">par rapport à la {comparisonLabel} {unitLabel}</span>
    </p>
  );
}

type ComparisonVisualProps = {
  currentPerVolunteer: number | null;
  benchmarkPerVolunteer: number | null;
  deltaPercent: number | null;
  comparisonTone: WasteComparisonTone;
  title: string;
  contextLabel: string;
  currentLabel: string;
  benchmarkLabel: string;
  benchmarkSourceCount: number;
  testId: string;
};

function getWasteComparisonColors(deltaPercent: number) {
  if (deltaPercent > HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT) {
    return {
      accent: "text-emerald-600",
      soft: "bg-emerald-100 text-emerald-700",
      fill: "text-emerald-400",
      bar: "bg-emerald-400",
    };
  }
  if (deltaPercent < -HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT) {
    return {
      accent: "text-rose-600",
      soft: "bg-rose-100 text-rose-700",
      fill: "text-rose-400",
      bar: "bg-rose-400",
    };
  }
  return {
    accent: "text-slate-600",
    soft: "bg-slate-100 text-slate-600",
    fill: "text-slate-600",
    bar: "bg-slate-400",
  };
}

function ComparisonVisual({
  currentPerVolunteer,
  benchmarkPerVolunteer,
  deltaPercent,
  title,
  contextLabel,
  currentLabel,
  benchmarkLabel,
  testId,
  benchmarkSourceCount,
}: ComparisonVisualProps) {
  if (benchmarkSourceCount < 2) return null;
  if (
    currentPerVolunteer === null ||
    benchmarkPerVolunteer === null ||
    !Number.isFinite(currentPerVolunteer) ||
    !Number.isFinite(benchmarkPerVolunteer) ||
    currentPerVolunteer < 0 ||
    benchmarkPerVolunteer < 0
  ) {
    return null;
  }

  if (benchmarkPerVolunteer <= 0) return null;

  if (
    deltaPercent === null ||
    !Number.isFinite(deltaPercent)
  ) {
    return null;
  }

  const colors = getWasteComparisonColors(deltaPercent);
  const maxValue = deriveGaugeMax([currentPerVolunteer, benchmarkPerVolunteer], 1);
  const currentBarWidth = `${clamp((currentPerVolunteer / maxValue) * 100, 0, 100)}%`;
  const benchmarkMarkerLeft = `${clamp((benchmarkPerVolunteer / maxValue) * 100, 0, 100)}%`;
  const TrendIcon =
    deltaPercent > HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT
      ? TrendingUp
      : deltaPercent < -HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT
        ? TrendingDown
        : Minus;
  const trendLabel =
    deltaPercent > HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT
      ? "Au-dessus de la moyenne"
      : deltaPercent < -HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT
        ? "En dessous de la moyenne"
        : "Proche de la moyenne";

  return (
    <div
      className="rounded-2xl border border-slate-100 bg-slate-50/80 px-3 py-3"
      data-trend={deltaPercent > HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT ? "up" : deltaPercent < -HARVEST_COMPARISON_NEUTRAL_THRESHOLD_PERCENT ? "down" : "neutral"}
      data-testid={testId}
    >
      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <div className={cn("flex h-8 w-8 items-center justify-center rounded-full", colors.soft)}>
          <TrendIcon size={19} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className={cn("truncate text-sm font-bold", colors.accent)}>{trendLabel}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">{contextLabel}</p>
        </div>
        <div className={cn("text-right text-lg font-black", colors.accent)}>
          <span>{formatSignedPercent(deltaPercent)}</span>
          <span className="sr-only">{title}</span>
        </div>
      </div>

      <div className="mt-2">
        <div className="relative h-2 rounded-full bg-slate-200" aria-hidden="true">
          <div className={cn("absolute inset-y-0 left-0 rounded-full", colors.bar)} style={{ width: currentBarWidth }} />
          <div
            className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded-full bg-slate-900/70"
            style={{ left: benchmarkMarkerLeft }}
          />
        </div>
        <div className="mt-1 flex items-center justify-between text-xs text-slate-600">
          <span>{currentLabel}</span>
          <span>{benchmarkLabel}</span>
        </div>
      </div>
      <p className="mt-2 text-xs leading-4 text-slate-500">
        Couleur : quantité relative collectée uniquement, pas qualité ni efficacité environnementale.
      </p>
    </div>
  );
}

export function WasteComparisonVisual({
  currentPerVolunteer,
  benchmarkPerVolunteer,
  deltaPercent,
  comparisonTone,
  benchmarkSourceCount,
}: Omit<ComparisonVisualProps, "title" | "contextLabel" | "currentLabel" | "benchmarkLabel" | "testId">) {
  return (
    <ComparisonVisual
      currentPerVolunteer={currentPerVolunteer}
      benchmarkPerVolunteer={benchmarkPerVolunteer}
      deltaPercent={deltaPercent}
      comparisonTone={comparisonTone}
      title="Comparaison visuelle"
      contextLabel={`Moyenne par participant estimée · ${benchmarkSourceCount} action(s)`}
      currentLabel={`${formatKg(currentPerVolunteer ?? 0)} kg / participant`}
      benchmarkLabel={`moyenne : ${formatKg(benchmarkPerVolunteer ?? 0)} kg / participant`}
      benchmarkSourceCount={benchmarkSourceCount}
      testId="waste-comparison-visual"
    />
  );
}

export function ButtsComparisonVisual({
  currentPerVolunteer,
  benchmarkPerVolunteer,
  deltaPercent,
  comparisonTone,
  benchmarkSourceCount,
}: Omit<ComparisonVisualProps, "title" | "contextLabel" | "currentLabel" | "benchmarkLabel" | "testId">) {
  return (
    <ComparisonVisual
      currentPerVolunteer={currentPerVolunteer}
      benchmarkPerVolunteer={benchmarkPerVolunteer}
      deltaPercent={deltaPercent}
      comparisonTone={comparisonTone}
      title="Comparaison visuelle des mégots"
      contextLabel={`Moyenne par participant estimée · ${benchmarkSourceCount} action(s)`}
      currentLabel={`${formatCount(currentPerVolunteer ?? 0)} mégots / participant`}
      benchmarkLabel={`moyenne : ${formatCount(benchmarkPerVolunteer ?? 0)} mégots / participant`}
      benchmarkSourceCount={benchmarkSourceCount}
      testId="butts-comparison-visual"
    />
  );
}
