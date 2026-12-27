"use client";

import { useState } from "react";
import Link from "next/link";
import { Droplet, Info, Minus, Trash2, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";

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

type QuantityGaugeVisualProps = {
  currentPerVolunteer?: number | null;
  benchmarkPerVolunteer?: number | null;
  benchmarkLabel?: string;
  icon: LucideIcon;
  colorClass: string;
  label: string;
  valueLabel: string;
  currentTotal?: number | null;
  currentUnitDenominator?: number | null;
  testId: string;
  tone: "emerald" | "blue";
  measurementAvailable: boolean;
  benchmarkSourceCount: number;
  referenceStatus: HarvestReferenceStatus;
  referenceUnitLabel: string;
  referenceLabel: string;
};

function QuantityGaugeVisual({
  currentPerVolunteer = null,
  benchmarkPerVolunteer = null,
  benchmarkLabel,
  icon: GaugeIcon,
  colorClass,
  label,
  valueLabel,
  currentTotal = null,
  currentUnitDenominator = null,
  testId,
  tone,
  measurementAvailable,
  benchmarkSourceCount,
  referenceStatus,
  referenceUnitLabel,
  referenceLabel,
}: QuantityGaugeVisualProps) {
  const [benchmarkHelpOpen, setBenchmarkHelpOpen] = useState(false);
  const {
    hasReference, hasPositiveReference, hasBenchmark, normalized, surfaceClass, dividerClass,
    statusLabel, hasComparisonStatus, helpId, currentReferenceLabel, sourceLabel, denominatorLabel, currentTotalLabel,
  } = resolveQuantityGaugeDisplay({
    currentPerVolunteer, benchmarkPerVolunteer, currentTotal, currentUnitDenominator, tone,
    measurementAvailable, benchmarkSourceCount, referenceStatus, testId,
  });
  return (
    <figure
      className={cn("flex min-h-[244px] min-w-0 flex-col items-center justify-center rounded-2xl border px-3 py-4 sm:px-5", surfaceClass)}
      data-testid={testId}
      aria-label={`${label} : ${valueLabel}. ${hasBenchmark && benchmarkLabel ? `${referenceLabel} : ${benchmarkLabel} / ${referenceUnitLabel}.` : statusLabel}`}
    >
      <GaugeArtwork icon={GaugeIcon} colorClass={colorClass} testId={testId} normalized={normalized} hasReference={hasReference} dividerClass={dividerClass} benchmarkLabel={benchmarkLabel} referenceLabel={referenceLabel} helpId={helpId} helpOpen={benchmarkHelpOpen} onHelpToggle={() => setBenchmarkHelpOpen((open) => !open)} />
      <GaugeReferenceStatus hasReference={hasReference} helpOpen={benchmarkHelpOpen} helpId={helpId} referenceLabel={referenceLabel} benchmarkLabel={benchmarkLabel} referenceUnitLabel={referenceUnitLabel} sourceLabel={sourceLabel} denominatorLabel={denominatorLabel} hasBenchmark={hasBenchmark} hasPositiveReference={hasPositiveReference} currentTotal={currentTotal} currentUnitDenominator={currentUnitDenominator} currentTotalLabel={currentTotalLabel} currentReferenceLabel={currentReferenceLabel} normalized={normalized} statusLabel={statusLabel} hasComparisonStatus={hasComparisonStatus} testId={testId} referenceStatus={referenceStatus} />
      <figcaption className="sr-only">Jauge indicative : elle ne change pas les valeurs acceptées dans les champs.</figcaption>
    </figure>
  );
}

function resolveQuantityGaugeDisplay({ currentPerVolunteer, benchmarkPerVolunteer, currentTotal, currentUnitDenominator, tone, measurementAvailable, benchmarkSourceCount, referenceStatus, testId }: Pick<QuantityGaugeVisualProps, "currentPerVolunteer" | "benchmarkPerVolunteer" | "currentTotal" | "currentUnitDenominator" | "tone" | "measurementAvailable" | "benchmarkSourceCount" | "referenceStatus" | "testId">) {
  const currentValue = currentPerVolunteer ?? null;
  const referenceValue = benchmarkPerVolunteer ?? null;
  const hasReference = referenceStatus === "available" &&
    referenceValue !== null && Number.isFinite(referenceValue) && referenceValue >= 0;
  const hasCurrent = currentValue !== null && Number.isFinite(currentValue) && currentValue >= 0;
  const validReference = hasReference ? referenceValue : null;
  const validCurrent = hasCurrent ? currentValue : null;
  const hasPositiveReference = validReference !== null && validReference > 0;
  const hasBenchmark = hasPositiveReference && hasCurrent;
  const normalized = validCurrent === null || validReference === null || validReference <= 0
    ? 0
    : clamp(validCurrent / (2 * validReference), 0, 1);
  const surfaceClass = tone === "emerald"
    ? "border-emerald-100 bg-emerald-50/65"
    : "border-blue-100 bg-blue-50/65";
  const dividerClass = tone === "emerald" ? "bg-emerald-300/60" : "bg-blue-300/60";
  const statusLabel = resolveGaugeStatusLabel({ referenceStatus, hasReference, hasPositiveReference, hasCurrent, measurementAvailable });
  const hasComparisonStatus = statusLabel.length > 0 && !hasBenchmark;
  const helpId = `${testId}-benchmark-help`;
  const currentReferenceLabel = formatGaugeMeasurement(currentPerVolunteer ?? null, tone);
  const sourceLabel = benchmarkSourceCount > 0
    ? `${benchmarkSourceCount} action(s) source`
    : "effectif source non renseigné";
  const denominator = currentUnitDenominator ?? null;
  const denominatorLabel = denominator !== null &&
    Number.isFinite(denominator) && denominator > 0
    ? new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(denominator)
    : "non renseigné";
  const currentTotalLabel = formatGaugeMeasurement(currentTotal ?? null, tone);
  return { hasReference, hasPositiveReference, hasBenchmark, normalized, surfaceClass, dividerClass, statusLabel, hasComparisonStatus, helpId, currentReferenceLabel, sourceLabel, denominatorLabel, currentTotalLabel };
}

function GaugeArtwork({ icon: GaugeIcon, colorClass, testId, normalized, hasReference, dividerClass, benchmarkLabel, referenceLabel, helpId, helpOpen, onHelpToggle }: {
  icon: LucideIcon; colorClass: string; testId: string; normalized: number; hasReference: boolean; dividerClass: string;
  benchmarkLabel?: string; referenceLabel: string; helpId: string; helpOpen: boolean; onHelpToggle: () => void;
}) {
  return <div className="relative size-[clamp(9rem,18vw,13rem)] max-w-full shrink-0" data-testid={`${testId}-icon`} data-fill-percent={Math.round(normalized * 100)}>
    <GaugeIcon size={208} strokeWidth={1.35} className="absolute inset-0 h-full w-full text-slate-600/80" aria-hidden="true" />
    <div className="absolute inset-0 overflow-hidden transition-[clip-path] duration-500 ease-out motion-reduce:transition-none" style={{ clipPath: `inset(${100 - normalized * 100}% 0 0 0)` }} aria-hidden="true">
      <GaugeIcon size={208} strokeWidth={1.35} className={cn(colorClass, "h-full w-full fill-current")} />
    </div>
    {hasReference ? <div className="absolute inset-x-1 top-1/2 -translate-y-1/2">
      <div className={cn("h-1 rounded-full bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.22)]", dividerClass)} aria-hidden="true" />
      <button type="button" aria-expanded={helpOpen} aria-controls={helpId} aria-label={`Expliquer ${referenceLabel}`} onClick={onHelpToggle} className="absolute left-1/2 top-1/2 flex max-w-[96%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white px-2 py-1 text-xs font-black leading-3 text-slate-800 shadow-sm outline-none transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2">Moyenne · {benchmarkLabel}</button>
    </div> : null}
  </div>;
}

type GaugeReferenceStatusProps = {
  hasReference: boolean; helpOpen: boolean; helpId: string; referenceLabel: string; benchmarkLabel?: string; referenceUnitLabel: string;
  sourceLabel: string; denominatorLabel: string; hasBenchmark: boolean; hasPositiveReference: boolean; currentTotal: number | null;
  currentUnitDenominator: number | null; currentTotalLabel: string; currentReferenceLabel: string; normalized: number;
  statusLabel: string; hasComparisonStatus: boolean; testId: string; referenceStatus: HarvestReferenceStatus;
};

function GaugeReferenceStatus(props: GaugeReferenceStatusProps) {
  if (!props.hasReference) return <p data-testid={`${props.testId}-reference-status`} className="mt-3 text-center text-xs font-semibold text-slate-600" role={props.referenceStatus === "loading" ? "status" : undefined}>{props.statusLabel}</p>;
  return <div className="mt-3 max-w-full text-center">
    {props.helpOpen ? <GaugeHelpDetails {...props} /> : null}
    {props.hasComparisonStatus ? <p data-testid={`${props.testId}-comparison-status`} className="mt-1 text-xs font-semibold text-slate-600" role="status" aria-live="polite">{props.statusLabel}</p> : null}
  </div>;
}

function GaugeHelpDetails(props: Pick<GaugeReferenceStatusProps, "helpId" | "referenceLabel" | "benchmarkLabel" | "referenceUnitLabel" | "sourceLabel" | "denominatorLabel" | "hasBenchmark" | "hasReference" | "hasPositiveReference" | "currentTotal" | "currentUnitDenominator" | "currentTotalLabel" | "currentReferenceLabel" | "normalized">) {
  return <div id={props.helpId} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs leading-4 text-slate-600 shadow-sm" role="note">
    <p className="font-bold text-slate-800">{props.referenceLabel} : {props.benchmarkLabel} / {props.referenceUnitLabel}</p>
    <p>{props.sourceLabel}.</p>
    <p>Dénominateur de cette action : {props.denominatorLabel} {props.referenceUnitLabel}.</p>
    <p className="mt-1">{getGaugeCalculationExplanation(props)}</p>
    <Link href="/methodologie#methodologie-collecte" aria-label="Ouvrir la méthodologie des références de collecte" className="mt-1 inline-flex items-center gap-1 font-bold text-blue-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"><Info size={13} aria-hidden="true" />Méthodologie</Link>
  </div>;
}

function resolveGaugeStatusLabel({ referenceStatus, hasReference, hasPositiveReference, hasCurrent, measurementAvailable }: {
  referenceStatus: HarvestReferenceStatus;
  hasReference: boolean;
  hasPositiveReference: boolean;
  hasCurrent: boolean;
  measurementAvailable: boolean;
}) {
  if (referenceStatus === "loading") return "Chargement de la moyenne…";
  if (referenceStatus === "insufficient") return "Référence insuffisante.";
  if (referenceStatus === "unavailable" || !hasReference) return "Moyenne indisponible.";
  if (!hasPositiveReference) return "Ratio indisponible lorsque la moyenne vaut zéro.";
  if (hasCurrent) return "";
  return measurementAvailable ? "Participants insuffisamment renseignés." : "Mesure à saisir pour comparer.";
}

function formatGaugeMeasurement(value: number | null, tone: QuantityGaugeVisualProps["tone"]) {
  if (value === null) return "mesure absente";
  return tone === "emerald" ? `${formatKg(value)} kg` : `${formatCount(value)} mégots`;
}

function getGaugeCalculationExplanation({ hasBenchmark, hasReference, hasPositiveReference, currentTotal, currentUnitDenominator, currentTotalLabel, denominatorLabel, currentReferenceLabel, benchmarkLabel, normalized }: {
  hasBenchmark: boolean;
  hasReference: boolean;
  hasPositiveReference: boolean;
  currentTotal: number | null;
  currentUnitDenominator: number | null;
  currentTotalLabel: string;
  denominatorLabel: string;
  currentReferenceLabel: string;
  benchmarkLabel?: string;
  normalized: number;
}) {
  if (hasBenchmark) {
    const totalCalculation = currentTotal !== null && currentUnitDenominator !== null
      ? `${currentTotalLabel} / ${denominatorLabel} = ${currentReferenceLabel}`
      : currentReferenceLabel;
    return `Calcul : ${totalCalculation} ; ${currentReferenceLabel} / (2 × ${benchmarkLabel}) = ${Math.round(normalized * 100)} %.`;
  }
  if (hasReference && !hasPositiveReference) return "Ratio non calculé : la moyenne de référence vaut zéro.";
  return "Ratio calculé dès qu’une mesure et un dénominateur valides sont disponibles.";
}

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
