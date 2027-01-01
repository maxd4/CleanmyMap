import { formatObservedDate } from "../popup/action-popup-content.helpers";
import { CmmBadge } from "@/components/ui/cmm-badge";
import { formatScorePercent } from "@/lib/formatters/score";
import type { ActionPollutionScoreAvailability } from "../scores/pollution-score-scope";

export type GeometryTooltipReading = {
  scoreScope?: "global" | "region";
  historicalScore: number;
  projectedScore: number;
  globalScore?: number | null;
  globalWasteScore?: number | null;
  globalButtsScore?: number | null;
  regionScore?: number | null;
  regionWasteScore?: number | null;
  regionButtsScore?: number | null;
  regionName?: string | null;
  regionUnavailable?: boolean;
  regionAvailability?: ActionPollutionScoreAvailability;
  elapsedDays: number;
  isEstimate: boolean;
  projectionConfidenceLabel: string;
  displayMode?: "observed" | "projected_today";
  displaySource?: "observed" | "projected" | "historical";
  displayedScore?: number | null;
  displayedScoreKind?: "measured" | "projected" | "unavailable" | "loading";
  displayedStateLabel?: string;
  displayedDate?: string;
};

type GeometryTooltipContentProps = {
  title: string;
  geometryModeLabel: string;
  geometryPointsLabel: string;
  geometryMetricLabel: string | null;
  color: string;
  actionReading?: GeometryTooltipReading;
};

function CurrentDisplaySummary({ reading }: { reading: GeometryTooltipReading }) {
  const date = reading.displayedDate ? formatObservedDate(reading.displayedDate) : "date inconnue";
  const dateLabel = reading.displaySource === "projected"
    ? "Projeté aujourd’hui · dernière observation le " + date
    : "Observé le " + date;
  const scoreLabel = reading.displayedScoreKind === "unavailable" || reading.displayedScoreKind === "loading"
    ? reading.displayedStateLabel ?? "Niveau non quantifié"
    : (reading.displayedStateLabel ?? "Pollution observée") + " : " + formatScorePercent(Math.round(reading.displayedScore ?? 0));

  return <>
    <p>{dateLabel}</p>
    <p>{scoreLabel}</p>
    {reading.displaySource === "projected" ? <>
      <p>Temps depuis la dernière action : {reading.elapsedDays} j</p>
      <p>{reading.projectionConfidenceLabel}</p>
      <p className="pt-1 cmm-text-caption font-bold uppercase tracking-[0.12em] text-amber-700 dark:text-amber-300">Estimation · pas une mesure en temps réel</p>
    </> : null}
  </>;
}

function RegionScoreSummary({ reading }: { reading: GeometryTooltipReading }) {
  if (reading.regionUnavailable) {
    return <>
      <p>Comparaison régionale indisponible</p>
      <p>Aucune référence régionale disponible.</p>
    </>;
  }
  return <>
    <p>Score relatif : {formatScorePercent(Math.round(reading.regionScore ?? 0))}</p>
    <p>Déchets : {formatScorePercent(Math.round(reading.regionWasteScore ?? 0))}</p>
    <p>Mégots : {formatScorePercent(Math.round(reading.regionButtsScore ?? 0))}</p>
    <p>Région : {reading.regionName ?? "non renseigné"}</p>
    <p>Comparaison au maximum régional</p>
  </>;
}

function GlobalScoreSummary({ reading }: { reading: GeometryTooltipReading }) {
  return <>
    <p>Score global : {formatScorePercent(Math.round(reading.globalScore ?? reading.historicalScore))}</p>
    <p>Déchets : {formatScorePercent(Math.round(reading.globalWasteScore ?? 0))}</p>
    <p>Mégots : {formatScorePercent(Math.round(reading.globalButtsScore ?? 0))}</p>
    {reading.displayMode
      ? <CurrentDisplaySummary reading={reading} />
      : <>
          <p>Pollution projetée : {formatScorePercent(Math.round(reading.projectedScore))}</p>
          <p>Temps depuis la dernière action : {reading.elapsedDays} j</p>
        </>}
  </>;
}

function HistoricalScoreSummary({ reading }: { reading: GeometryTooltipReading }) {
  return <>
    <p>Pollution constatée avant l&apos;action : {formatScorePercent(Math.round(reading.historicalScore))}</p>
    <p>Pollution projetée : {formatScorePercent(Math.round(reading.projectedScore))}</p>
    <p>Temps depuis la dernière action : {reading.elapsedDays} j</p>
    <p>{reading.projectionConfidenceLabel}</p>
    {reading.isEstimate ? <p className="pt-1 cmm-text-caption font-bold uppercase tracking-[0.12em] text-amber-700 dark:text-amber-300">Estimation · pas une mesure en temps réel</p> : null}
  </>;
}

function GeometryTooltipReadingSummary({ reading }: { reading: GeometryTooltipReading }) {
  if (reading.scoreScope === "region") return <RegionScoreSummary reading={reading} />;
  if (reading.scoreScope === "global") return <GlobalScoreSummary reading={reading} />;
  if (reading.displayMode) return <CurrentDisplaySummary reading={reading} />;
  return <HistoricalScoreSummary reading={reading} />;
}

export function GeometryTooltipContent({
  title,
  geometryModeLabel,
  geometryPointsLabel,
  geometryMetricLabel,
  color,
  actionReading,
}: GeometryTooltipContentProps) {
  return (
    <div className="min-w-[150px] rounded-2xl border border-slate-200/80 bg-white/95 px-3 py-2.5 shadow-[0_12px_30px_-18px_rgba(15,23,42,0.5)] backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-950/95">
      <div className="flex items-center justify-between gap-2">
        <span className="cmm-text-caption font-black uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
          {geometryModeLabel}
        </span>
        <CmmBadge tone="slate" size="sm" shape="pill">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
          {geometryPointsLabel}
        </CmmBadge>
      </div>

      <p className="mt-1 cmm-text-small font-bold leading-tight text-slate-900 dark:text-slate-50">
        {title}
      </p>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {geometryMetricLabel && (
          <CmmBadge tone="slate" size="sm" shape="pill">
            {geometryMetricLabel}
          </CmmBadge>
        )}
      </div>

      {actionReading ? (
        <div className="mt-2 space-y-0.5 border-t border-slate-200/80 pt-2 cmm-text-small font-semibold text-slate-600 dark:border-slate-700/80 dark:text-slate-300">
          <GeometryTooltipReadingSummary reading={actionReading} />
        </div>
      ) : null}
    </div>
  );
}
