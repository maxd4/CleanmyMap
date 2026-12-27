"use client";
import { useState } from "react";
import { MapContainer, TileLayer } from "react-leaflet";
import type { RouteGeometry } from "@/lib/route/route-contract";
import type { RouteGroupRoute } from "@/lib/route/route-response-contract";
import { CARTO_BASEMAPS } from "@/components/maps/basemaps";
import { CMM_LEAFLET_MAP_OPTIONS } from "@/components/maps/leaflet-config";
import { RouteRiskHeatmapControls } from "./route-map-risk-layer";
import { RouteMapProviderNotice } from "./route-map-provider-notice";
export { buildRouteMapCoordinates, resolveRouteMapCanvasProps, uniqueRouteMapCoordinates } from "./route-map-canvas-model";
export type { RouteMapProps, RouteMapRenderProps, RouteMapViewportBounds } from "./route-map-canvas-model";
import type { RouteMapRenderProps } from "./route-map-canvas-model";
import { RouteMapLayers } from "./route-map-canvas-layers";
import { RouteEvacuationNotice } from "./route-evacuation-notice";

function RouteMapModeLabel({ groupRoutes, visibleGroupRoutes, routeGeometry, fr }: { groupRoutes: RouteGroupRoute[]; visibleGroupRoutes: RouteGroupRoute[]; routeGeometry: RouteGeometry; fr: boolean }) {
  return <div className="absolute left-4 top-4 z-[1000] rounded-full border border-white/15 bg-slate-950/80 px-3 py-2 cmm-text-caption font-black uppercase tracking-[0.18em] text-white backdrop-blur-xl">
    {groupRoutes.length > 1
      ? `${visibleGroupRoutes.every(({ routeGeometry: geometry }) => geometry.isLoop)
          ? fr ? "Boucles coordonnées" : "Coordinated loops"
          : fr ? "Trajets ouverts coordonnés" : "Coordinated open routes"} · ${visibleGroupRoutes.every(({ routeGeometry: geometry }) => geometry.mode === "network")
          ? fr ? "réseau" : "network"
          : visibleGroupRoutes.some(({ routeGeometry: geometry }) => geometry.mode === "network")
            ? fr ? "réseau + estimation" : "network + estimated"
            : fr ? "estimées" : "estimated"}`
      : routeGeometry.mode === "network"
        ? `${fr ? "Réseau" : "Network"} · ${routeGeometry.provider.toUpperCase()} · ${fr ? "profil configuré" : "configured profile"}: ${routeGeometry.profile ?? "n/a"}`
        : fr ? "Itinéraire estimé · réseau indisponible" : "Estimated route · network unavailable"}
  </div>;
}

export function RouteMapCanvas({
  stops,
  routeGeometry,
  meetingPoint,
  groupRoutes,
  representationMode,
  selectedGroupIndex,
  selectedStopId,
  onSelectStop,
  origin,
  onSelectOrigin,
  onClearOrigin,
  startZone,
  onSelectZoneCenter,
  guidedGroups,
  guidedActiveGroupIndex,
  onSelectGuidedPoint,
  fr,
  riskHeatmap,
  evacuationReferences,
  riskHeatmapCategory,
  onRiskHeatmapCategoryChange,
  comparison,
  visibleGroupRoutes,
  mapCoordinates,
  routeCoordinates,
  center,
}: RouteMapRenderProps & {
  visibleGroupRoutes: RouteGroupRoute[];
  mapCoordinates: [number, number][];
  routeCoordinates: [number, number][];
  center: [number, number];
}) {
  const [riskHeatmapVisible, setRiskHeatmapVisible] = useState(true);
  return (
    <section className="relative overflow-hidden rounded-[2rem] border border-emerald-300/18 bg-[rgba(10,31,50,0.98)] shadow-[0_24px_56px_-32px_rgba(52,211,153,0.28)]">
      <RouteMapModeLabel groupRoutes={groupRoutes} visibleGroupRoutes={visibleGroupRoutes} routeGeometry={routeGeometry} fr={fr} />
      {comparison ? (
        <div
          className="pointer-events-none absolute right-4 top-4 z-[1000] rounded-xl border border-white/15 bg-slate-950/85 px-3 py-2 text-xs font-bold text-white backdrop-blur-xl"
          aria-label={fr ? "Légende de comparaison des itinéraires" : "Route comparison legend"}
        >
          <span className="mr-3 inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="h-1 w-6 border-t-2 border-dashed border-slate-300" />
            {fr ? "ancien" : "current"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="h-1 w-6 border-t-2 border-amber-300" />
            {fr ? "proposé" : "proposed"}
          </span>
        </div>
      ) : null}
      <MapContainer
        {...CMM_LEAFLET_MAP_OPTIONS}
        center={center}
        zoom={13}
        scrollWheelZoom={false}
        className="h-[430px] w-full"
      >
        <TileLayer
          attribution={CARTO_BASEMAPS.light.attribution}
          url={CARTO_BASEMAPS.light.url}
          crossOrigin="anonymous"
        />
        <RouteMapLayers
          stops={stops}
          routeGeometry={routeGeometry}
          meetingPoint={meetingPoint}
          groupRoutes={groupRoutes}
          representationMode={representationMode}
          selectedGroupIndex={selectedGroupIndex}
          selectedStopId={selectedStopId}
          onSelectStop={onSelectStop}
          origin={origin}
          onSelectOrigin={onSelectOrigin}
          onClearOrigin={onClearOrigin}
          startZone={startZone}
          onSelectZoneCenter={onSelectZoneCenter}
          guidedGroups={guidedGroups}
          guidedActiveGroupIndex={guidedActiveGroupIndex}
          onSelectGuidedPoint={onSelectGuidedPoint}
          fr={fr}
          riskHeatmap={riskHeatmapVisible ? riskHeatmap : undefined}
          evacuationReferences={evacuationReferences}
          riskHeatmapCategory={riskHeatmapCategory}
          onRiskHeatmapCategoryChange={onRiskHeatmapCategoryChange}
          comparison={comparison}
          visibleGroupRoutes={visibleGroupRoutes}
          mapCoordinates={mapCoordinates}
          routeCoordinates={routeCoordinates}
        />
      </MapContainer>
      {riskHeatmap ? (
        <RouteRiskHeatmapControls
          heatmap={riskHeatmap}
          category={riskHeatmapCategory ?? "mixed"}
          onChange={onRiskHeatmapCategoryChange}
          visible={riskHeatmapVisible}
          onToggleVisibility={() => setRiskHeatmapVisible((visible) => !visible)}
          fr={fr}
        />
      ) : null}
      {evacuationReferences ? <div className="absolute bottom-4 left-4 z-[1000] max-w-[min(26rem,calc(100%-2rem))]">
        <RouteEvacuationNotice resolution={evacuationReferences} fr={fr} compact />
      </div> : null}
      <RouteMapProviderNotice routeGeometry={routeGeometry} />
    </section>
  );
}
