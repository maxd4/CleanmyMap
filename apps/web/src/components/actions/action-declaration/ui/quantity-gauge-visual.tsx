"use client";
import { useState } from "react";
import Link from "next/link";
import { Info, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { clamp, formatCount, formatKg, type HarvestReferenceStatus } from "../utils/harvest-utils";
import { GaugeArtwork } from "./harvest-gauge-artwork";

export type QuantityGaugeVisualProps = {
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

export function QuantityGaugeVisual({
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
      <GaugeArtwork
        icon={GaugeIcon}
        colorClass={colorClass}
        testId={testId}
        normalized={normalized}
        hasReference={hasReference}
        dividerClass={dividerClass}
        benchmarkLabel={benchmarkLabel}
        referenceLabel={referenceLabel}
        helpId={helpId}
        helpOpen={benchmarkHelpOpen}
        onHelpToggle={() => setBenchmarkHelpOpen((open) => !open)}
      />
      <GaugeReferenceStatus
        hasReference={hasReference}
        helpOpen={benchmarkHelpOpen}
        helpId={helpId}
        referenceLabel={referenceLabel}
        benchmarkLabel={benchmarkLabel}
        referenceUnitLabel={referenceUnitLabel}
        sourceLabel={sourceLabel}
        denominatorLabel={denominatorLabel}
        hasBenchmark={hasBenchmark}
        hasPositiveReference={hasPositiveReference}
        currentTotal={currentTotal}
        currentUnitDenominator={currentUnitDenominator}
        currentTotalLabel={currentTotalLabel}
        currentReferenceLabel={currentReferenceLabel}
        normalized={normalized}
        statusLabel={statusLabel}
        hasComparisonStatus={hasComparisonStatus}
        testId={testId}
        referenceStatus={referenceStatus}
      />
      <figcaption className="sr-only">Jauge indicative : elle ne change pas les valeurs acceptées dans les champs.</figcaption>
    </figure>
  );
}

type QuantityGaugeDisplayInput = Pick<
  QuantityGaugeVisualProps,
  | "currentPerVolunteer"
  | "benchmarkPerVolunteer"
  | "currentTotal"
  | "currentUnitDenominator"
  | "tone"
  | "measurementAvailable"
  | "benchmarkSourceCount"
  | "referenceStatus"
  | "testId"
>;

const GAUGE_TONE_CLASSES: Record<QuantityGaugeVisualProps["tone"], { surface: string; divider: string }> = {
  emerald: { surface: "border-emerald-100 bg-emerald-50/65", divider: "bg-emerald-300/60" },
  blue: { surface: "border-blue-100 bg-blue-50/65", divider: "bg-blue-300/60" },
};

function isNonNegativeMeasurement(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0;
}

function formatGaugeDenominator(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) return "non renseigné";
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value);
}

function formatBenchmarkSourceCount(count: number): string {
  return count > 0 ? `${count} action(s) source` : "effectif source non renseigné";
}

function resolveQuantityGaugeDisplay({
  currentPerVolunteer,
  benchmarkPerVolunteer,
  currentTotal,
  currentUnitDenominator,
  tone,
  measurementAvailable,
  benchmarkSourceCount,
  referenceStatus,
  testId,
}: QuantityGaugeDisplayInput) {
  const currentValue = currentPerVolunteer ?? null;
  const referenceValue = benchmarkPerVolunteer ?? null;
  const hasReference = referenceStatus === "available" && isNonNegativeMeasurement(referenceValue);
  const hasCurrent = isNonNegativeMeasurement(currentValue);
  const validReference = hasReference ? referenceValue : null;
  const hasPositiveReference = validReference !== null && validReference > 0;
  const hasBenchmark = hasPositiveReference && hasCurrent;
  const normalized = isNonNegativeMeasurement(currentValue) && hasPositiveReference
    ? clamp(currentValue / (2 * validReference!), 0, 1)
    : 0;
  const toneClasses = GAUGE_TONE_CLASSES[tone];
  const statusLabel = resolveGaugeStatusLabel({ referenceStatus, hasReference, hasPositiveReference, hasCurrent, measurementAvailable });
  const hasComparisonStatus = statusLabel.length > 0 && !hasBenchmark;
  const helpId = `${testId}-benchmark-help`;
  const currentReferenceLabel = formatGaugeMeasurement(currentPerVolunteer ?? null, tone);
  const sourceLabel = formatBenchmarkSourceCount(benchmarkSourceCount);
  const denominatorLabel = formatGaugeDenominator(currentUnitDenominator ?? null);
  const currentTotalLabel = formatGaugeMeasurement(currentTotal ?? null, tone);
  return {
    hasReference,
    hasPositiveReference,
    hasBenchmark,
    normalized,
    surfaceClass: toneClasses.surface,
    dividerClass: toneClasses.divider,
    statusLabel,
    hasComparisonStatus,
    helpId,
    currentReferenceLabel,
    sourceLabel,
    denominatorLabel,
    currentTotalLabel,
  };
}

type GaugeReferenceStatusProps = {
  hasReference: boolean; helpOpen: boolean; helpId: string; referenceLabel: string; benchmarkLabel?: string; referenceUnitLabel: string;
  sourceLabel: string; denominatorLabel: string; hasBenchmark: boolean; hasPositiveReference: boolean; currentTotal: number | null;
  currentUnitDenominator: number | null; currentTotalLabel: string; currentReferenceLabel: string; normalized: number;
  statusLabel: string; hasComparisonStatus: boolean; testId: string; referenceStatus: HarvestReferenceStatus;
};

function GaugeReferenceStatus(props: GaugeReferenceStatusProps) {
  if (!props.hasReference) {
    return (
      <p
        data-testid={`${props.testId}-reference-status`}
        className="mt-3 text-center text-xs font-semibold text-slate-600"
        role={props.referenceStatus === "loading" ? "status" : undefined}
      >
        {props.statusLabel}
      </p>
    );
  }
  return <div className="mt-3 max-w-full text-center">
    {props.helpOpen ? <GaugeHelpDetails {...props} /> : null}
    {props.hasComparisonStatus ? <p data-testid={`${props.testId}-comparison-status`} className="mt-1 text-xs font-semibold text-slate-600" role="status" aria-live="polite">{props.statusLabel}</p> : null}
  </div>;
}

type GaugeHelpDetailsProps = Pick<
  GaugeReferenceStatusProps,
  | "helpId"
  | "referenceLabel"
  | "benchmarkLabel"
  | "referenceUnitLabel"
  | "sourceLabel"
  | "denominatorLabel"
  | "hasBenchmark"
  | "hasReference"
  | "hasPositiveReference"
  | "currentTotal"
  | "currentUnitDenominator"
  | "currentTotalLabel"
  | "currentReferenceLabel"
  | "normalized"
>;

function GaugeHelpDetails(props: GaugeHelpDetailsProps) {
  return <div id={props.helpId} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs leading-4 text-slate-600 shadow-sm" role="note">
    <p className="font-bold text-slate-800">{props.referenceLabel} : {props.benchmarkLabel} / {props.referenceUnitLabel}</p>
    <p>{props.sourceLabel}.</p>
    <p>Dénominateur de cette action : {props.denominatorLabel} {props.referenceUnitLabel}.</p>
    <p className="mt-1">{getGaugeCalculationExplanation(props)}</p>
    <Link
      href="/methodologie#methodologie-collecte"
      aria-label="Ouvrir la méthodologie des références de collecte"
      className="mt-1 inline-flex items-center gap-1 font-bold text-blue-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <Info size={13} aria-hidden="true" />
      Méthodologie
    </Link>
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
