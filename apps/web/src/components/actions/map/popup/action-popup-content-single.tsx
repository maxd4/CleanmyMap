"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import type {
  CurrentPlaceState,
  CurrentPlaceStateMode,
} from "@/lib/actions/pollution/current-place-state";
import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import { DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD, type PollutionScoreDisplayMethod } from "../scores/pollution-score-scope";
import type { ActionMapItem } from "@/lib/actions/types";
import { formatActionSourceLabel } from "@/lib/actions/source-presentation";
import { ActionPopupContentBody } from "./action-popup-content-body";
import { ActionPopupContentHeader } from "./action-popup-content-header";
import { getPlaceTypeLabel } from "@/lib/actions/place-type-options";
import { useActionPopupScores } from "./use-action-popup-scores";
import {
  buildSingleActionPopupDetails,
  buildSingleActionPopupProjection,
  buildSingleActionPopupScoreContext,
  resolveSingleActionPopupScore,
} from "./action-popup-content-single.model";
import { isSignalementMapItem } from "./action-popup-content.helpers";
import { computeActionImpactKpis } from "@/lib/actions/impact-calculators";
import { ActionCollectionBalanceView } from "../../action-collection-balance";
import { buildLegalContentReportHref } from "@/lib/legal-content-report/context";

export type SingleActionPopupContentProps = {
  item: ActionMapItem;
  color: string;
  coords: { latitude: number | null; longitude: number | null };
  onViewGeometry?: () => void;
  displayMode?: CurrentPlaceStateMode;
  currentPlaceState?: CurrentPlaceState | null;
  scoreScope?: PollutionScoreScope;
  scoreMethod?: PollutionScoreDisplayMethod;
  compact?: boolean;
  wrap?: boolean;
};

export function SingleActionPopupContent({
  item,
  color,
  coords,
  onViewGeometry,
  displayMode,
  currentPlaceState = null,
  scoreScope = "global",
  scoreMethod = DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD,
  compact = false,
  wrap = true,
}: SingleActionPopupContentProps) {
  const details = buildSingleActionPopupDetails(item, coords);
  const scoreContext = buildSingleActionPopupScoreContext(
    item,
    details.identity.isAction,
    currentPlaceState,
  );
  const scores = useActionPopupScores({
    item,
    hasPollution: details.metrics.hasPollution,
    wasteKg: details.metrics.wasteKg ?? 0,
    cigaretteButts: details.metrics.butts,
    volunteersCount: details.metrics.volunteers,
    scoreScope,
    scoreMethod,
    displayMode,
    currentPlaceState,
  });
  const popupScore = resolveSingleActionPopupScore(
    item,
    scores.score,
    details.identity.isAction,
  );
  const actionProjection = buildSingleActionPopupProjection({
    item,
    isAction: details.identity.isAction && scoreMethod === "maximum" && displayMode === "projected_today",
    scoreScope,
    historicalScore: scores.historicalScore,
    geometryConfidence: details.geometry.geometryView.confidence,
  });
  const impact = details.identity.isAction ? computeActionImpactKpis(item.contract ?? {
    metadata: { wasteKg: item.waste_kg, cigaretteButts: item.cigarette_butts,
      wasteBreakdown: item.waste_breakdown, durationMinutes: item.duration_minutes },
  }) : null;

  return (
    <ActionPopupFrame wrap={wrap}>
      <SingleActionPopupView
        details={details}
        scores={scores}
        color={color}
        compact={compact}
        actionProjection={actionProjection}
        popupScore={popupScore}
        scoreScope={scoreScope}
        scoreMethod={scoreMethod}
        displayMode={displayMode}
        currentPlaceState={currentPlaceState}
        hasQuantifiedPollutionScore={scoreContext.hasQuantifiedPollutionScore}
        onViewGeometry={onViewGeometry}
        signalementId={isSignalementMapItem(item) ? item.id : null}
      />
      {impact?.collectionBalance && <details className="p-2">
        <summary>Bilan de collecte</summary>
        <ActionCollectionBalanceView balance={impact.collectionBalance}
          savings={impact.wasteKnown && item.duration_minutes != null ? impact.streetCleaningSavings : null} />
      </details>}
    </ActionPopupFrame>
  );
}
function SingleActionPopupView({
  details,
  scores,
  color,
  compact,
  actionProjection,
  popupScore,
  scoreScope,
  scoreMethod,
  displayMode,
  currentPlaceState,
  hasQuantifiedPollutionScore,
  onViewGeometry,
  signalementId,
}: {
  details: ReturnType<typeof buildSingleActionPopupDetails>;
  scores: ReturnType<typeof useActionPopupScores>;
  color: string;
  compact: boolean;
  actionProjection: ReturnType<typeof buildSingleActionPopupProjection>;
  popupScore: number;
  scoreScope: PollutionScoreScope;
  scoreMethod: PollutionScoreDisplayMethod;
  displayMode?: CurrentPlaceStateMode;
  currentPlaceState: CurrentPlaceState | null;
  hasQuantifiedPollutionScore: boolean;
  onViewGeometry?: () => void;
  signalementId: string | null;
}) {
  const { contract, metrics, context, identity, geometry, links } = details;

  return (
    <>
      <ActionPopupContentHeader
        recordTypeLabel={identity.recordTypeLabel}
        locationLabel={identity.locationLabel}
        actionTitle={identity.actionTitle}
        isAction={identity.isAction}
        color={color}
        score={popupScore}
        scoreLoading={scores.scoreLoading}
        scoreReading={scores.scoreReading}
        scoreSourceLabel={scores.scoreSourceLabel}
        wasteScore={scores.wasteScore}
        buttsScore={scores.buttsScore}
        statusLabel={identity.statusLabel}
        placeType={getPlaceTypeLabel(contract?.metadata.placeType) ?? null}
        quality={identity.quality}
        geometryLabel={geometry.geometry.label}
        geometryModeLabel={geometry.geometryModeLabel}
        geometryKind={geometry.geometryView.kind}
        geometryPointLabel={geometry.geometryPointLabel}
        geometryConfidenceLabel={geometry.geometryConfidenceLabel}
        geometryMetricLabel={geometry.geometryMetricLabel}
        geometryReality={geometry.geometry.reality}
        observedAt={identity.observedAt}
        wasteKg={metrics.wasteKg}
        wasteMeasurement={{ massKnown: metrics.wasteMassKnown, method: metrics.wasteMeasurementMethod ?? null }}
        butts={metrics.butts}
        actionProjection={actionProjection}
        displayMode={displayMode}
        currentPlaceState={currentPlaceState}
        scoreScope={scoreScope}
        scoreMethod={scoreMethod}
        scoreUnavailable={scores.scoreUnavailable}
        scoreUnavailableReason={scores.scoreUnavailableReason}
        globalScore={scores.globalScore}
        departmentScore={scores.departmentScore}
        departmentName={contract?.location.departmentName ?? null}
        hasQuantifiedPollutionScore={hasQuantifiedPollutionScore}
        compact={compact}
      />
      {contract?.metadata.preparationData?.plogging === true ? (
        <p className="mx-3 mb-2 inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900" data-testid="plogging-action-badge">
          Plogging
        </p>
      ) : null}
      <ActionPopupContentBody
        wasteKg={metrics.wasteKg}
        butts={metrics.butts}
        volunteers={metrics.volunteers}
        durationMinutes={metrics.durationMinutes}
        operationalEngagementHours={context.operationalEngagementHours}
        associationName={context.associationName}
        actionContextLabel={context.actionContextLabel}
        actionContextGlyph={context.actionContextGlyph}
        departure={context.departure}
        arrival={context.arrival}
        notes={context.notes}
        observedAt={identity.observedAt}
        sourceLabel={`Source: ${formatActionSourceLabel(details.source, "fr")}`}
        updateHref={links.updateHref}
        joinHref={links.joinHref}
        joinStatusLabel={links.joinStatusLabel}
        navigationLinks={links.navigationLinks}
        hasPollution={metrics.hasPollution}
        isAction={identity.isAction}
        actionId={identity.isAction ? details.itemId : null}
        signalementId={signalementId}
        onViewGeometry={onViewGeometry}
        geometryKind={geometry.geometryView.kind}
        compact={compact}
      />
      <Link
        href={buildLegalContentReportHref({
          contentPath: "/actions/map",
          contentType: identity.isAction ? "Action publique" : "Signalement public",
          contentId: details.itemId,
        })}
        className="mx-3 mb-3 inline-flex min-h-9 items-center rounded-md text-xs font-semibold text-slate-600 underline decoration-slate-400 underline-offset-2 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
      >
        Signaler ce contenu
      </Link>
    </>
  );
}

function ActionPopupFrame({
  children,
  wrap,
}: {
  children: ReactNode;
  wrap: boolean;
}) {
  return wrap ? (
    <div className="min-w-[300px] max-w-[340px] overflow-hidden rounded-3xl border border-slate-200/70 bg-white/95 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.35)] backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/95">
      {children}
    </div>
  ) : (
    children
  );
}
