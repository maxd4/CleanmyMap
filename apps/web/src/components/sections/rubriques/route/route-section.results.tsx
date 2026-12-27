import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import { RouteList } from "./components/route-list";
import { RoutePdfExport } from "./components/route-pdf-export";
import { RouteWeatherSummary } from "./components/route-weather-summary";
import type { RouteGeometry, RouteStop } from "@/lib/route/route-contract";
import type { RouteResponse, RouteOriginMode, RouteRecommendationOrigin, RouteStartZone } from "./route-types";
import type {
  MeetingPointProjection,
  RouteGroupRoute,
} from "@/lib/route/route-response-contract";
import type { RouteRiskHeatmapCategory } from "@/lib/route/route-risk-heatmap-contract";
import { resolveRouteEvacuationReferences } from "@/lib/route/route-evacuation-reference";
import type { RouteEvacuationResolution } from "@/lib/route/route-evacuation-reference";
import {
  getRouteGroupPatternLabel,
  getRouteGroupVisualStyle,
  type RouteMultiRouteDisplayMode,
} from "./route-types";
import { formatBusinessDurationRangeMinutes } from "@/lib/actions/time-contract";
import { EMPTY_ROUTE_GEOMETRY } from "./route-section.model";
import { CmmButton } from "@/components/ui/cmm-button";
import { RouteAlternativeComparison } from "./components/route-alternative-comparison";
import { RouteEvacuationNotice } from "./components/route-evacuation-notice";

const RouteMap = dynamic(
  () => import("./components/route-map").then((module) => module.RouteMap),
  { ssr: false },
);

type RouteResultDisplayProps = {
  fr: boolean;
  groupRoutes: RouteGroupRoute[];
  totalKm: number;
  totalMinutes: number;
  serviceMinutes: number | null;
  operationalTotalMinutes: number | null;
  actionDurationLabel: string;
  operationalTotalLabel: string;
  eventBudgetMinutes: number | null;
  actionBudgetMinutes: number | null;
  organizationMarginMinutes: number | null;
  onCreateAction?: () => void;
  onFindNearestRelevantRoute?: () => void;
  nearestRelevantSearch?: RouteResponse["nearestRelevantSearch"];
  alternativeData?: RouteResponse;
  comparisonData?: RouteResponse;
  isAlternativeLoading?: boolean;
  alternativeError?: Error;
  onAcceptAlternative?: () => void;
  onKeepCurrentRoute?: () => void;
};

function MeetingPointDetails({
  meetingPoint,
  fr,
}: {
  meetingPoint: MeetingPointProjection | null | undefined;
  fr: boolean;
}) {
  if (!meetingPoint) return null;
  const distance = meetingPoint.cumulativeDistanceKm === null
    ? null
    : `${meetingPoint.cumulativeDistanceKm.toFixed(2)} km`;
  const duration = meetingPoint.estimatedDurationMinutes === null
    ? null
    : `${Math.round(meetingPoint.estimatedDurationMinutes)} min`;
  const details = [
    `${meetingPoint.coordinates[0].toFixed(5)}, ${meetingPoint.coordinates[1].toFixed(5)}`,
    distance,
    duration,
  ].filter(Boolean).join(" · ");
  return (
    <div className="rounded-2xl border border-amber-300/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-50" data-meeting-point-state="available">
      <p className="font-black">{fr ? "Rendez-vous intermédiaire" : "Intermediate meeting point"}</p>
      <p className="mt-1 text-xs font-semibold text-amber-100/85">{details}</p>
    </div>
  );
}

function RouteResultSummary({
  data,
  fr,
  groupRoutes,
  totalKm,
  totalMinutes,
  serviceMinutes,
  operationalTotalMinutes,
  actionDurationLabel,
  operationalTotalLabel,
  onCreateAction,
  evacuationReferences,
}: RouteResultDisplayProps & {
  data: RouteResponse;
  evacuationReferences: RouteEvacuationResolution;
}) {
  const isLoop = (data.routeTopology ?? (data.isLoop ? "loop" : "open")) === "loop";
  return (
    <div className="relative overflow-hidden rounded-2xl border border-emerald-300/20 bg-slate-950/90 p-4 shadow-[0_24px_56px_-32px_rgba(52,211,153,0.28)] sm:p-5">
      <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-4xl font-black tracking-tighter text-white sm:text-5xl">{totalKm.toFixed(2)}</span>
            <span className="text-sm font-black uppercase tracking-widest text-emerald-200">km</span>
            <span className="mx-1 text-2xl font-black text-white/25">/</span>
            <span className="text-4xl font-black tracking-tighter text-white sm:text-5xl">{totalMinutes}</span>
            <span className="text-sm font-black uppercase tracking-widest text-emerald-200">{fr ? "min marche" : "min walk"}</span>
          </div>
          {serviceMinutes !== null && operationalTotalMinutes !== null ? (
            <p className="text-xs font-semibold text-slate-300" data-route-operational-budget>
              Action : {actionDurationLabel} · Total : {operationalTotalLabel}
            </p>
          ) : null}
          <p className="text-sm font-semibold text-emerald-100/80">
            {groupRoutes.length > 1
              ? `${data.volunteers} ${fr ? "bénévoles" : "volunteers"} · ${data.groupCount} ${fr ? "groupes" : "groups"} · ${data.multiRoute.totalDistanceKm.toFixed(2)} km`
              : isLoop
                ? (fr ? `Boucle de ${totalKm.toFixed(2)} km` : `${totalKm.toFixed(2)} km loop`)
                : (fr ? `Trajet ouvert de ${totalKm.toFixed(2)} km` : `${totalKm.toFixed(2)} km open route`)}
          </p>
          {groupRoutes.length <= 1 ? <MeetingPointDetails meetingPoint={data.meetingPoint} fr={fr} /> : null}
          <RouteEvacuationNotice resolution={evacuationReferences} fr={fr} />
        </div>
        {onCreateAction ? (
          <div className="shrink-0 lg:min-w-48">
            <CmmButton type="button" tone="primary" size="sm" onClick={onCreateAction} className="w-full justify-center text-center font-black uppercase tracking-[0.1em]">
              {fr ? "Créer une action avec cet itinéraire" : "Create an action with this route"}
            </CmmButton>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function RouteGroupSelection({
  data,
  fr,
  groupRoutes,
  selectedGroupIndex,
  setSelectedGroupIndex,
  multiRouteDisplayMode,
  setMultiRouteDisplayMode,
}: {
  data: RouteResponse;
  fr: boolean;
  groupRoutes: RouteGroupRoute[];
  selectedGroupIndex: number | null;
  setSelectedGroupIndex: (index: number | null) => void;
  multiRouteDisplayMode: RouteMultiRouteDisplayMode;
  setMultiRouteDisplayMode: (mode: RouteMultiRouteDisplayMode) => void;
}) {
  if (groupRoutes.length <= 1) return null;
  const isLoop = (data.routeTopology ?? (data.isLoop ? "loop" : "open")) === "loop";
  return (
    <section aria-label={fr ? "Sélection des groupes" : "Group selection"} className="rounded-[2rem] border border-emerald-300/18 bg-[rgba(11,39,30,0.88)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="cmm-text-caption font-black uppercase tracking-[0.28em] text-emerald-100/68">
            {fr ? (isLoop ? "Boucles coordonnées" : "Trajets ouverts coordonnés") : (isLoop ? "Coordinated loops" : "Coordinated open routes")}
          </p>
        </div>
        <fieldset className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2" aria-label={fr ? "Différencier les itinéraires par" : "Differentiate routes by"}>
          <legend className="px-1 cmm-text-caption font-black uppercase tracking-[0.18em] text-emerald-100/70">{fr ? "Différencier les itinéraires par" : "Differentiate routes by"}</legend>
          <div className="mt-1 flex flex-wrap gap-3 text-xs font-semibold text-white" role="radiogroup">
            <label className="flex items-center gap-2"><input type="radio" name="route-multi-display-mode" value="colors" checked={multiRouteDisplayMode === "colors"} onChange={() => setMultiRouteDisplayMode("colors")} className="accent-emerald-300" />{fr ? "Couleurs différentes" : "Different colors"}</label>
            <label className="flex items-center gap-2"><input type="radio" name="route-multi-display-mode" value="patterns" checked={multiRouteDisplayMode === "patterns"} onChange={() => setMultiRouteDisplayMode("patterns")} className="accent-emerald-300" />{fr ? "Formes différentes" : "Different patterns"}</label>
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2" role="tablist">
          <button type="button" role="tab" aria-selected={selectedGroupIndex === null} onClick={() => setSelectedGroupIndex(null)} className="rounded-full border border-white/15 px-3 py-2 text-xs font-bold text-white transition hover:border-emerald-300/50">{fr ? "Tous les groupes" : "All groups"}</button>
          {groupRoutes.map((group) => <button key={group.groupIndex} type="button" role="tab" aria-selected={selectedGroupIndex === group.groupIndex} onClick={() => setSelectedGroupIndex(group.groupIndex)} className="rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-2 text-xs font-bold text-emerald-50 transition hover:border-emerald-300/60">{group.label || (fr ? `Groupe ${group.groupIndex}` : `Group ${group.groupIndex}`)}</button>)}
        </div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3" role="list" aria-label={fr ? (isLoop ? "Légende des boucles" : "Légende des trajets ouverts") : (isLoop ? "Loop legend" : "Open route legend")}>
        {groupRoutes.map((group) => {
          const visualStyle = getRouteGroupVisualStyle(group.groupIndex, multiRouteDisplayMode);
          const groupName = group.label || (fr ? `Groupe ${group.groupIndex}` : `Group ${group.groupIndex}`);
          const groupLabel = `${groupName} — ${group.volunteerCount} ${fr ? "bénévoles" : "volunteers"}`;
          return <div key={`summary-${group.groupIndex}`} role="listitem">
            <button type="button" onClick={() => setSelectedGroupIndex(group.groupIndex)} aria-label={groupLabel} className="w-full rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-left transition hover:border-emerald-300/40">
              <span className="flex items-center gap-3"><span aria-hidden="true" className="h-1.5 w-10 rounded-full" style={{ backgroundColor: visualStyle.color, backgroundImage: multiRouteDisplayMode === "patterns" ? `repeating-linear-gradient(90deg, ${visualStyle.color} 0 8px, transparent 8px 14px)` : undefined }} /><span className="font-black text-white">{groupLabel}</span></span>
              <p className="mt-2 text-xs text-slate-300">{group.travelDistanceKm.toFixed(2)} km · {group.travelMinutes} min{group.operationalBudget?.actionMinutes !== null && group.operationalBudget?.actionMinutes !== undefined ? ` · action ${formatBusinessDurationRangeMinutes(group.operationalBudget.actionMinutes)}` : ""}</p>
              {group.plannedWaypoints && group.plannedWaypoints.length > 0 ? <div className="mt-2 text-xs text-sky-100/80"><p className="font-black">{fr ? "Passages (ordre)" : "Waypoints (order)"}</p><ol className="mt-1 list-decimal space-y-0.5 pl-5">{group.plannedWaypoints.map((waypoint) => <li key={waypoint.id}>{waypoint.label}</li>)}</ol></div> : null}
              <div className="mt-3"><MeetingPointDetails meetingPoint={group.meetingPoint} fr={fr} /></div>
              {multiRouteDisplayMode === "patterns" ? <p className="mt-1 cmm-text-small font-semibold text-emerald-100/70">{fr ? "Trait : " : "Line: "}{getRouteGroupPatternLabel(group.groupIndex, fr)}</p> : null}
            </button>
          </div>;
        })}
      </div>
    </section>
  );
}

export function RouteResults({
  data,
  fr,
  hasRoute,
  originMode,
  mapOrigin,
  setMapOrigin,
  clearMapOrigin,
  startZone,
  onSelectZoneCenter,
  selectedStopId,
  setSelectedStopId,
  selectedGroupIndex,
  setSelectedGroupIndex,
  multiRouteDisplayMode,
  setMultiRouteDisplayMode,
  riskHeatmapCategory,
  setRiskHeatmapCategory,
  groupRoutes,
  visibleStops,
  visibleGeometry,
  totalKm,
  totalMinutes,
  serviceMinutes,
  operationalTotalMinutes,
  actionDurationLabel,
  operationalTotalLabel,
  eventBudgetMinutes,
  actionBudgetMinutes,
  organizationMarginMinutes,
  onCreateAction,
  onFindNearestRelevantRoute,
  nearestRelevantSearch,
  alternativeData,
  comparisonData,
  isAlternativeLoading = false,
  alternativeError,
  onAcceptAlternative,
  onKeepCurrentRoute,
}: RouteResultDisplayProps & {
  data?: RouteResponse;
  hasData: boolean;
  hasRoute: boolean;
  originMode: RouteOriginMode;
  mapOrigin: RouteRecommendationOrigin | null;
  setMapOrigin: (origin: RouteRecommendationOrigin) => void;
  clearMapOrigin: () => void;
  startZone?: RouteStartZone | null;
  onSelectZoneCenter?: (coordinate: { latitude: number; longitude: number }) => void;
  selectedStopId: string | null;
  setSelectedStopId: (id: string | null) => void;
  selectedGroupIndex: number | null;
  setSelectedGroupIndex: (index: number | null) => void;
  multiRouteDisplayMode: RouteMultiRouteDisplayMode;
  setMultiRouteDisplayMode: (mode: RouteMultiRouteDisplayMode) => void;
  riskHeatmapCategory: RouteRiskHeatmapCategory;
  setRiskHeatmapCategory: (category: RouteRiskHeatmapCategory) => void;
  visibleStops: RouteStop[];
  visibleGeometry: RouteGeometry;
}) {
  const arrivalCoordinates = visibleGeometry.coordinates.at(-1);
  const evacuationReferences = resolveRouteEvacuationReferences(
    arrivalCoordinates ? { latitude: arrivalCoordinates[0], longitude: arrivalCoordinates[1] } : null,
    [],
  );
  return <>
    {!hasRoute && (originMode === "map" || startZone) ? <RouteMap stops={[]} routeGeometry={EMPTY_ROUTE_GEOMETRY} origin={mapOrigin} onSelectOrigin={originMode === "map" ? setMapOrigin : undefined} onClearOrigin={originMode === "map" ? clearMapOrigin : undefined} startZone={startZone} onSelectZoneCenter={startZone ? onSelectZoneCenter : undefined} riskHeatmap={data?.riskHeatmap} riskHeatmapCategory={riskHeatmapCategory} onRiskHeatmapCategoryChange={setRiskHeatmapCategory} evacuationReferences={evacuationReferences} fr={fr} /> : null}
    {data?.weatherContext ? <RouteWeatherSummary context={data.weatherContext} fr={fr} /> : null}
    <AnimatePresence mode="wait">
      {hasRoute && data ? <motion.div initial={{ opacity: 1, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
        {(alternativeData || isAlternativeLoading || alternativeError) && onAcceptAlternative && onKeepCurrentRoute ? <RouteAlternativeComparison current={data} alternative={alternativeData} isLoading={isAlternativeLoading} error={alternativeError} onAccept={onAcceptAlternative} onKeep={onKeepCurrentRoute} /> : null}
        <RouteResultSummary data={data} fr={fr} groupRoutes={groupRoutes} totalKm={totalKm} totalMinutes={totalMinutes} serviceMinutes={serviceMinutes} operationalTotalMinutes={operationalTotalMinutes} actionDurationLabel={actionDurationLabel} operationalTotalLabel={operationalTotalLabel} eventBudgetMinutes={eventBudgetMinutes} actionBudgetMinutes={actionBudgetMinutes} organizationMarginMinutes={organizationMarginMinutes} onCreateAction={onCreateAction} onFindNearestRelevantRoute={onFindNearestRelevantRoute} nearestRelevantSearch={nearestRelevantSearch ?? data.nearestRelevantSearch} evacuationReferences={evacuationReferences} />
        <RouteMap stops={visibleStops} routeGeometry={visibleGeometry} meetingPoint={data.meetingPoint} groupRoutes={groupRoutes} selectedGroupIndex={selectedGroupIndex} representationMode={multiRouteDisplayMode} origin={data.origin} onSelectOrigin={originMode === "map" ? setMapOrigin : undefined} onClearOrigin={originMode === "map" ? clearMapOrigin : undefined} startZone={startZone} onSelectZoneCenter={startZone ? onSelectZoneCenter : undefined} selectedStopId={selectedStopId} onSelectStop={setSelectedStopId} riskHeatmap={data.riskHeatmap} riskHeatmapCategory={riskHeatmapCategory} onRiskHeatmapCategoryChange={setRiskHeatmapCategory} evacuationReferences={evacuationReferences} comparison={comparisonData ? { current: data, alternative: comparisonData } : undefined} fr={fr} />
        <RouteGroupSelection data={data} fr={fr} groupRoutes={groupRoutes} selectedGroupIndex={selectedGroupIndex} setSelectedGroupIndex={setSelectedGroupIndex} multiRouteDisplayMode={multiRouteDisplayMode} setMultiRouteDisplayMode={setMultiRouteDisplayMode} />
        <RouteList hasRoute={hasRoute} picks={visibleStops} fr={fr} selectedStopId={selectedStopId} onSelectStop={setSelectedStopId} />
        <RoutePdfExport data={data} displayMode={multiRouteDisplayMode} onUsePatterns={() => setMultiRouteDisplayMode("patterns")} />
      </motion.div> : null}
    </AnimatePresence>
  </>;
}
