"use client";
import { useEffect, useMemo, useState } from "react";
import {
  CircleMarker,
  Circle,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { divIcon } from "leaflet";
import type { RouteGeometry, RouteStop } from "@/lib/route/route-contract";
import type {
  RouteRecommendationOrigin,
  RouteResponseOrigin,
  RouteResponse,
  RouteMultiRouteDisplayMode,
  RouteStartZone,
} from "../route-types";
import type { RouteGuidedCoordinate, RouteTerritorialGuidedGroup } from "@/lib/route/route-planning-mode";
import { getRouteGroupVisualStyle } from "../route-types";
import type { MeetingPointProjection, RouteGroupRoute } from "@/lib/route/route-response-contract";
import type {
  RouteRiskHeatmap,
  RouteRiskHeatmapCategory,
} from "@/lib/route/route-risk-heatmap-contract";
import { CARTO_BASEMAPS } from "@/components/maps/basemaps";
import { CMM_LEAFLET_MAP_OPTIONS } from "@/components/maps/leaflet-config";
import { RouteRiskHeatmapControls, RouteRiskHeatmapLayer } from "./route-map-risk-layer";

const EMPTY_CENTER: [number, number] = [48.8566, 2.3522];

export function buildRouteMapCoordinates(
  stops: RouteStop[],
  routeGeometry: RouteGeometry,
  origin?: RouteResponseOrigin | null,
): [number, number][] {
  const originCoordinates = origin
    ? ([[origin.latitude, origin.longitude]] as [number, number][])
    : [];
  const stopCoordinates = stops.map(
    (stop) => [stop.latitude, stop.longitude] as [number, number],
  );
  return [...originCoordinates, ...routeGeometry.coordinates, ...stopCoordinates];
}

export type RouteMapViewportBounds = { south: number; west: number; north: number; east: number };

export function uniqueRouteMapCoordinates(coordinates: [number, number][]): [number, number][] {
  const seen = new Set<string>();
  return coordinates.filter((coordinate) => {
    const key = `${coordinate[0]},${coordinate[1]}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function routeMapBoundsFromCoordinates(coordinates: [number, number][]): RouteMapViewportBounds | null {
  if (coordinates.length === 0) return null;
  return coordinates.reduce<RouteMapViewportBounds>((bounds, [latitude, longitude]) => ({
    south: Math.min(bounds.south, latitude),
    west: Math.min(bounds.west, longitude),
    north: Math.max(bounds.north, latitude),
    east: Math.max(bounds.east, longitude),
  }), { south: coordinates[0]![0], west: coordinates[0]![1], north: coordinates[0]![0], east: coordinates[0]![1] });
}

export function selectVisibleHeatmapSegments(
  segments: RouteRiskHeatmap["segments"],
  bounds: RouteMapViewportBounds | null,
): RouteRiskHeatmap["segments"] {
  if (!bounds) return [];
  return segments.filter((segment) => segment.coordinates.some(([latitude, longitude]) =>
    latitude >= bounds.south && latitude <= bounds.north && longitude >= bounds.west && longitude <= bounds.east,
  ));
}

function RouteMapViewport({ coordinates }: { coordinates: [number, number][] }) {
  const map = useMap();

  useEffect(() => {
    const uniqueCoordinates = uniqueRouteMapCoordinates(coordinates);
    if (uniqueCoordinates.length >= 2) {
      map.fitBounds(uniqueCoordinates, {
        padding: [32, 32],
        maxZoom: 16,
        animate: false,
      });
    }
  }, [coordinates, map]);

  return null;
}

function buildStopIcon(index: number, selected: boolean) {
  return divIcon({
    className: "cmm-route-stop-icon",
    html: `<span class="cmm-route-stop-icon__body${selected ? " cmm-route-stop-icon__body--selected" : ""}">${index + 1}</span>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

function buildOriginIcon() {
  return divIcon({
    className: "cmm-route-origin-icon",
    html: '<span class="cmm-route-origin-icon__body">Départ</span>',
    iconSize: [76, 28],
    iconAnchor: [38, 14],
  });
}

function buildGuidedWaypointIcon(groupIndex: number, order: number) {
  const visualStyle = getRouteGroupVisualStyle(groupIndex, "colors");
  return divIcon({
    className: "cmm-route-guided-waypoint-icon",
    html: `<span class="cmm-route-guided-waypoint-icon__body" style="background:${visualStyle.color}">${order}</span>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

function RouteOriginPicker({
  onSelectOrigin,
}: {
  onSelectOrigin: (origin: RouteRecommendationOrigin) => void;
}) {
  useMapEvents({
    click: ({ latlng }) => {
      onSelectOrigin({
        latitude: latlng.lat,
        longitude: latlng.lng,
        source: "map",
      });
    },
  });

  return null;
}

function RouteGuidedPointPicker({
  onSelectGuidedPoint,
}: {
  onSelectGuidedPoint: (coordinate: RouteGuidedCoordinate) => void;
}) {
  useMapEvents({
    click: ({ latlng }) => onSelectGuidedPoint({ latitude: latlng.lat, longitude: latlng.lng }),
  });
  return null;
}

function RouteZoneCenterPicker({
  onSelectZoneCenter,
}: {
  onSelectZoneCenter: (coordinate: { latitude: number; longitude: number }) => void;
}) {
  useMapEvents({
    click: ({ latlng }) => onSelectZoneCenter({ latitude: latlng.lat, longitude: latlng.lng }),
  });
  return null;
}

type RouteMapProps = {
  stops: RouteStop[];
  routeGeometry: RouteGeometry;
  meetingPoint?: MeetingPointProjection | null;
  groupRoutes?: RouteGroupRoute[];
  representationMode?: RouteMultiRouteDisplayMode;
  selectedGroupIndex?: number | null;
  selectedStopId?: string | null;
  onSelectStop?: (stopId: string) => void;
  origin?: RouteResponseOrigin | null;
  onSelectOrigin?: (origin: RouteRecommendationOrigin) => void;
  onClearOrigin?: () => void;
  startZone?: RouteStartZone | null;
  onSelectZoneCenter?: (coordinate: { latitude: number; longitude: number }) => void;
  guidedGroups?: RouteTerritorialGuidedGroup[];
  guidedActiveGroupIndex?: number | null;
  onSelectGuidedPoint?: (coordinate: RouteGuidedCoordinate) => void;
  riskHeatmap?: RouteRiskHeatmap;
  riskHeatmapCategory?: RouteRiskHeatmapCategory;
  onRiskHeatmapCategoryChange?: (category: RouteRiskHeatmapCategory) => void;
  comparison?: {
    current: Pick<RouteResponse, "origin" | "routeGeometry" | "groupRoutes">;
    alternative: Pick<RouteResponse, "origin" | "routeGeometry" | "groupRoutes">;
  };
  fr: boolean;
};

function visibleRoutesForSelection(
  routes: RouteGroupRoute[],
  selectedGroupIndex: number | null,
): RouteGroupRoute[] {
  return selectedGroupIndex === null
    ? routes
    : routes.filter(({ groupIndex }) => groupIndex === selectedGroupIndex);
}

function guidedGroupsForSelection(
  guidedGroups: RouteTerritorialGuidedGroup[],
  groupRoutes: RouteGroupRoute[],
  visibleGroupRoutes: RouteGroupRoute[],
  selectedGroupIndex: number | null,
): RouteTerritorialGuidedGroup[] {
  if (guidedGroups.length > 0) {
    return groupRoutes.length > 1 && selectedGroupIndex !== null
      ? guidedGroups.filter((_, index) => index + 1 === selectedGroupIndex)
      : guidedGroups;
  }

  return visibleGroupRoutes.flatMap((group) => {
    const sector = group.plannedSector;
    const plannedWaypoints = group.plannedWaypoints;
    if (!sector || !plannedWaypoints?.length) return [];

    return [{
      label: group.label,
      sector,
      waypoints: plannedWaypoints.map(({ id, label, latitude, longitude }) => ({ id, label, latitude, longitude })),
    }];
  });
}

function coordinatesForMap(props: Pick<RouteMapProps, "stops" | "routeGeometry" | "origin" | "startZone" | "comparison"> & {
  groupRoutes: RouteGroupRoute[];
  visibleGroupRoutes: RouteGroupRoute[];
  renderedGuidedGroups: RouteTerritorialGuidedGroup[];
}): [number, number][] {
  const { stops, routeGeometry, origin, startZone, comparison, groupRoutes, visibleGroupRoutes, renderedGuidedGroups } = props;
  if (groupRoutes.length === 0) {
    return [
      ...buildRouteMapCoordinates(stops, routeGeometry, origin),
      ...(startZone ? [[startZone.center.latitude, startZone.center.longitude] as [number, number]] : []),
      ...(comparison ? [
        [comparison.current.origin.latitude, comparison.current.origin.longitude] as [number, number],
        [comparison.alternative.origin.latitude, comparison.alternative.origin.longitude] as [number, number],
        ...comparison.current.routeGeometry.coordinates,
        ...comparison.alternative.routeGeometry.coordinates,
      ] : []),
    ];
  }

  return [
    ...(origin ? [[origin.latitude, origin.longitude] as [number, number]] : []),
    ...(startZone ? [[startZone.center.latitude, startZone.center.longitude] as [number, number]] : []),
    ...renderedGuidedGroups.flatMap((group) => [
      [group.sector.center.latitude, group.sector.center.longitude] as [number, number],
      ...group.waypoints.map(({ latitude, longitude }) => [latitude, longitude] as [number, number]),
    ]),
    ...visibleGroupRoutes.flatMap(({ routeGeometry: geometry, stops: groupStops }) => [
      ...geometry.coordinates,
      ...groupStops.map((stop) => [stop.latitude, stop.longitude] as [number, number]),
    ]),
    ...(comparison ? [
      [comparison.current.origin.latitude, comparison.current.origin.longitude] as [number, number],
      [comparison.alternative.origin.latitude, comparison.alternative.origin.longitude] as [number, number],
      ...comparison.current.routeGeometry.coordinates,
      ...comparison.alternative.routeGeometry.coordinates,
      ...comparison.current.groupRoutes.flatMap((group) => group.routeGeometry.coordinates),
      ...comparison.alternative.groupRoutes.flatMap((group) => group.routeGeometry.coordinates),
    ] : []),
  ];
}

function routeLineCoordinates(
  routeGeometry: RouteGeometry,
  origin: RouteResponseOrigin | null,
  stops: RouteStop[],
): [number, number][] {
  if (routeGeometry.coordinates.length >= 2) return routeGeometry.coordinates;
  if (!origin || stops.length === 0) return [];

  return [
    [origin.latitude, origin.longitude],
    ...stops.map((stop) => [stop.latitude, stop.longitude] as [number, number]),
    ...(routeGeometry.isLoop ? [[origin.latitude, origin.longitude] as [number, number]] : []),
  ];
}

function resolveRouteMapCanvasProps(props: RouteMapProps) {
  const groupRoutes = props.groupRoutes ?? [];
  const selectedGroupIndex = props.selectedGroupIndex ?? null;
  const guidedGroups = props.guidedGroups ?? [];
  const visibleGroupRoutes = visibleRoutesForSelection(groupRoutes, selectedGroupIndex);
  const renderedGuidedGroups = guidedGroupsForSelection(
    guidedGroups,
    groupRoutes,
    visibleGroupRoutes,
    selectedGroupIndex,
  );
  const mapCoordinates = coordinatesForMap({ ...props, groupRoutes, visibleGroupRoutes, renderedGuidedGroups });
  const routeCoordinates = routeLineCoordinates(props.routeGeometry, props.origin ?? null, props.stops);
  const center: [number, number] = props.origin
    ? [props.origin.latitude, props.origin.longitude]
    : routeCoordinates[0] ?? EMPTY_CENTER;

  return {
    ...props,
    groupRoutes,
    representationMode: props.representationMode ?? "colors",
    selectedGroupIndex,
    selectedStopId: props.selectedStopId ?? null,
    guidedGroups: renderedGuidedGroups,
    riskHeatmapCategory: props.riskHeatmapCategory ?? "mixed",
    visibleGroupRoutes,
    mapCoordinates,
    routeCoordinates,
    center,
  };
}

type RouteMapRenderProps = Omit<RouteMapProps, "groupRoutes" | "representationMode" | "selectedGroupIndex" | "selectedStopId" | "onSelectStop"> & {
  groupRoutes: RouteGroupRoute[];
  representationMode: RouteMultiRouteDisplayMode;
  selectedGroupIndex: number | null;
  selectedStopId: string | null;
  onSelectStop?: (stopId: string) => void;
};

function RouteMapAnchors({ groupRoutes, visibleGroupRoutes, stops, selectedStopId }: Pick<RouteMapRenderProps, "groupRoutes" | "stops" | "selectedStopId"> & { visibleGroupRoutes: RouteGroupRoute[] }) {
  return <>{(groupRoutes.length > 1 ? visibleGroupRoutes.flatMap((group) => group.stops.map((stop) => ({ group, stop }))) : stops.map((stop) => ({ group: null, stop }))).map(({ group, stop }) => <CircleMarker key={`anchor-${group?.groupIndex ?? "route"}-${stop.id}`} center={[stop.latitude, stop.longitude]} radius={selectedStopId === stop.id ? 13 : 9} pathOptions={{ color: "#064e3b", fillColor: "#6ee7b7", fillOpacity: selectedStopId === stop.id ? 0.25 : 0.12, weight: 2 }} interactive={false} />)}</>;
}

function RouteMapOrigin({ origin, fr, onClearOrigin }: Pick<RouteMapRenderProps, "origin" | "fr" | "onClearOrigin">) {
  if (!origin) return null;
  const label = origin.source === "map"
    ? (fr ? "Point choisi sur la carte" : "Point chosen on the map")
    : (fr ? "Point de départ utilisé" : "Starting point used");
  return <Marker position={[origin.latitude, origin.longitude]} icon={buildOriginIcon()}>
    <Tooltip direction="top" offset={[0, -12]}>{label}</Tooltip>
    <Popup>
      {label}
      {onClearOrigin ? <button type="button" onClick={onClearOrigin}>{fr ? "Réinitialiser" : "Reset"}</button> : null}
    </Popup>
  </Marker>;
}

function RouteComparisonLayer({
  comparison,
  selectedGroupIndex,
  fr,
}: Pick<RouteMapRenderProps, "comparison" | "selectedGroupIndex" | "fr">) {
  if (!comparison) return null;
  const routes = [
    { kind: "current" as const, data: comparison.current, color: "#cbd5e1", dashArray: "6 8" },
    { kind: "alternative" as const, data: comparison.alternative, color: "#fbbf24", dashArray: undefined },
  ];
  return <>
    <Marker position={[comparison.alternative.origin.latitude, comparison.alternative.origin.longitude]} icon={buildOriginIcon()}>
      <Tooltip direction="top" offset={[0, -12]}>{fr ? "Nouveau départ proposé" : "Proposed new departure"}</Tooltip>
      <Popup>{fr ? "Nouveau départ proposé" : "Proposed new departure"}</Popup>
    </Marker>
    {routes.flatMap(({ kind, data, color, dashArray }) => {
      const visibleGroups = selectedGroupIndex === null
        ? data.groupRoutes
        : data.groupRoutes.filter((group) => group.groupIndex === selectedGroupIndex);
      const geometries = data.groupRoutes.length > 1
        ? visibleGroups.map((group) => ({ key: `group-${group.groupIndex}`, geometry: group.routeGeometry }))
        : [{ key: "route", geometry: data.routeGeometry }];
      return geometries.map(({ key, geometry }) => geometry.coordinates.length >= 2 ? (
        <Polyline
          key={`comparison-${kind}-${key}`}
          positions={geometry.coordinates}
          pathOptions={{
            color,
            weight: kind === "alternative" ? 7 : 5,
            opacity: kind === "alternative" ? 0.95 : 0.8,
            dashArray,
          }}
        >
          <Tooltip sticky>{kind === "current"
            ? (fr ? "Ancien tracé conservé" : "Current route kept")
            : (fr ? "Alternative recommandée" : "Recommended alternative")}</Tooltip>
        </Polyline>
      ) : null);
    })}
  </>;
}

function RouteMapLayers({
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
  guidedGroups = [],
  guidedActiveGroupIndex,
  onSelectGuidedPoint,
  fr,
  riskHeatmap,
  riskHeatmapCategory,
  comparison,
  visibleGroupRoutes,
  mapCoordinates,
  routeCoordinates,
}: RouteMapRenderProps & {
  visibleGroupRoutes: RouteGroupRoute[];
  mapCoordinates: [number, number][];
  routeCoordinates: [number, number][];
}) {
  return (
    <>
      <RouteMapViewport coordinates={mapCoordinates} />
      {riskHeatmap ? <RouteRiskHeatmapLayer key={mapCoordinates.map((coordinate) => coordinate.join(",")).join("|")} heatmap={riskHeatmap} category={riskHeatmapCategory ?? "mixed"} fr={fr} initialViewportCoordinates={mapCoordinates} /> : null}
      <RouteComparisonLayer comparison={comparison} selectedGroupIndex={selectedGroupIndex} fr={fr} />
      {onSelectOrigin ? <RouteOriginPicker onSelectOrigin={onSelectOrigin} /> : null}
      {onSelectZoneCenter ? <RouteZoneCenterPicker onSelectZoneCenter={onSelectZoneCenter} /> : null}
      {onSelectGuidedPoint ? <RouteGuidedPointPicker onSelectGuidedPoint={onSelectGuidedPoint} /> : null}
      <RouteMapOrigin origin={origin} fr={fr} onClearOrigin={onClearOrigin} />
      {startZone ? <Circle center={[startZone.center.latitude, startZone.center.longitude]} radius={startZone.radiusKm * 1000} pathOptions={{ color: "#38bdf8", fillColor: "#38bdf8", fillOpacity: 0.08, weight: 2, dashArray: "8 6" }} /> : null}
      {guidedGroups.map((group, index) => {
        const groupIndex = index + 1;
        const active = guidedActiveGroupIndex === null || guidedActiveGroupIndex === undefined || guidedActiveGroupIndex === groupIndex;
        return (
          <Circle
            key={`guided-sector-${groupIndex}`}
            center={[group.sector.center.latitude, group.sector.center.longitude]}
            radius={group.sector.radiusKm * 1000}
            pathOptions={{ color: getRouteGroupVisualStyle(groupIndex, "colors").color, fillOpacity: active ? 0.1 : 0.04, opacity: active ? 0.85 : 0.25, weight: active ? 2 : 1, dashArray: "6 6" }}
          />
        );
      })}
      {guidedGroups.flatMap((group, index) => group.waypoints.map((waypoint, waypointIndex) => ({ group, groupIndex: index + 1, waypoint, waypointIndex }))).map(({ group, groupIndex, waypoint, waypointIndex }) => {
        const active = guidedActiveGroupIndex === null || guidedActiveGroupIndex === undefined || guidedActiveGroupIndex === groupIndex;
        return (
          <Marker
            key={`guided-waypoint-${waypoint.id}`}
            position={[waypoint.latitude, waypoint.longitude]}
            icon={buildGuidedWaypointIcon(groupIndex, waypointIndex + 1)}
            opacity={active ? 1 : 0.35}
          >
            <Tooltip direction="top" offset={[0, -10]}>{`G${groupIndex} · ${waypointIndex + 1}. ${waypoint.label}`}</Tooltip>
            <Popup>
              <strong>{group.label ?? `${fr ? "Groupe" : "Group"} ${groupIndex}`} · {waypointIndex + 1}. {waypoint.label}</strong>
              <br />
              {fr ? "Passage planifié · aucune observation" : "Planned waypoint · not an observation"}
            </Popup>
          </Marker>
        );
      })}
      {(groupRoutes.length > 1
        ? visibleGroupRoutes.flatMap((group) => group.meetingPoint ? [{ groupIndex: group.groupIndex, meetingPoint: group.meetingPoint }] : [])
        : meetingPoint ? [{ groupIndex: null, meetingPoint }] : []
      ).map(({ groupIndex, meetingPoint: point }) => (
        <CircleMarker
          key={`meeting-point-${groupIndex ?? "route"}`}
          center={point.coordinates}
          radius={8}
          pathOptions={{ color: "#78350f", fillColor: "#fbbf24", fillOpacity: 0.95, weight: 3 }}
        >
          <Tooltip direction="top" offset={[0, -8]}>
            {fr ? "Rendez-vous intermédiaire" : "Intermediate meeting point"}
          </Tooltip>
          <Popup>
            <strong>{fr ? "Rendez-vous intermédiaire" : "Intermediate meeting point"}</strong>
            <br />
            {point.cumulativeDistanceKm === null ? (fr ? "Distance relative indisponible" : "Relative distance unavailable") : `${point.cumulativeDistanceKm.toFixed(2)} km ${fr ? "depuis le départ" : "from start"}`}
            <br />
            {point.estimatedDurationMinutes === null ? (fr ? "Temps relatif indisponible" : "Relative time unavailable") : `${Math.round(point.estimatedDurationMinutes)} min ${fr ? "depuis le départ" : "from start"}`}
          </Popup>
        </CircleMarker>
      ))}
      {!comparison && (groupRoutes.length > 1
        ? visibleGroupRoutes.map((group) => {
            const visualStyle = getRouteGroupVisualStyle(group.groupIndex, representationMode);
            return group.routeGeometry.coordinates.length >= 2 ? (
              <Polyline
                key={`group-route-${group.groupIndex}`}
                positions={group.routeGeometry.coordinates}
                pathOptions={{
                  ...visualStyle,
                  weight: selectedGroupIndex === group.groupIndex ? 7 : 5,
                  opacity: selectedGroupIndex === null ? 0.82 : selectedGroupIndex === group.groupIndex ? 0.95 : 0.2,
                  dashArray: group.routeGeometry.mode === "fallback"
                    ? visualStyle.dashArray ?? "10 10"
                    : visualStyle.dashArray,
                }}
              >
                <Tooltip sticky>
                  {fr ? `Groupe ${group.groupIndex} · ${group.travelDistanceKm.toFixed(2)} km · ${group.travelMinutes} min` : `Group ${group.groupIndex} · ${group.travelDistanceKm.toFixed(2)} km · ${group.travelMinutes} min`}
                </Tooltip>
              </Polyline>
            ) : null;
          })
        : routeCoordinates.length >= 2 ? (
        <Polyline
          positions={routeCoordinates}
          pathOptions={
            routeGeometry.mode === "network"
              ? { color: "#34d399", weight: 5, opacity: 0.9 }
              : {
                  color: "#fbbf24",
                  weight: 5,
                  opacity: 0.95,
                  dashArray: "10 10",
                }
          }
        >
          <Tooltip sticky>
            {routeGeometry.mode === "network"
              ? fr
                ? "Tracé suivant le réseau routable"
                : "Network route"
              : fr
                ? "Tracé estimé entre les arrêts"
                : "Estimated line between stops"}
          </Tooltip>
        </Polyline>
      ) : null)}
      {(groupRoutes.length > 1
        ? visibleGroupRoutes.flatMap((group) => group.stops.map((stop, index) => ({ group, stop, index })))
        : stops.map((stop, index) => ({ group: null, stop, index }))).map(({ group, stop, index }) => {
        const selected = selectedStopId === stop.id;
        return (
          <Marker
            key={`${group?.groupIndex ?? "route"}-${stop.id}`}
            position={[stop.latitude, stop.longitude]}
            icon={buildStopIcon(index, selected)}
            eventHandlers={{
              click: () => onSelectStop?.(stop.id),
            }}
          >
            <Tooltip direction="top" offset={[0, -12]}>
              {`${group ? `G${group.groupIndex} · ` : ""}${index + 1}. ${stop.label}`}
            </Tooltip>
            <Popup>
              <strong>{index + 1}. {stop.label}</strong>
              <br />
              {stop.segmentKm.toFixed(2)} km · {stop.estimatedMinutes} min
            </Popup>
          </Marker>
        );
      })}
        <RouteMapAnchors groupRoutes={groupRoutes} visibleGroupRoutes={visibleGroupRoutes} stops={stops} selectedStopId={selectedStopId} />
    </>
  );
}


function RouteMapModeLabel({ groupRoutes, visibleGroupRoutes, routeGeometry, fr }: { groupRoutes: RouteGroupRoute[]; visibleGroupRoutes: RouteGroupRoute[]; routeGeometry: RouteGeometry; fr: boolean }) {
  return <div className="absolute left-4 top-4 z-[1000] rounded-full border border-white/15 bg-slate-950/80 px-3 py-2 cmm-text-caption font-black uppercase tracking-[0.18em] text-white backdrop-blur-xl">
    {groupRoutes.length > 1 ? `${visibleGroupRoutes.every(({ routeGeometry: geometry }) => geometry.isLoop) ? (fr ? "Boucles coordonnées" : "Coordinated loops") : (fr ? "Trajets ouverts coordonnés" : "Coordinated open routes")} · ${visibleGroupRoutes.every(({ routeGeometry: geometry }) => geometry.mode === "network") ? (fr ? "réseau" : "network") : visibleGroupRoutes.some(({ routeGeometry: geometry }) => geometry.mode === "network") ? (fr ? "réseau + estimation" : "network + estimated") : (fr ? "estimées" : "estimated")}` : routeGeometry.mode === "network" ? `${fr ? "Réseau" : "Network"} · ${routeGeometry.provider.toUpperCase()} · ${fr ? "profil configuré" : "configured profile"}: ${routeGeometry.profile ?? "n/a"}` : fr ? "Itinéraire estimé · réseau indisponible" : "Estimated route · network unavailable"}
  </div>;
}

function RouteMapProviderNotice({ routeGeometry }: { routeGeometry: RouteGeometry }) {
  if (routeGeometry.mode !== "network" || routeGeometry.provider !== "fossgis-osrm") return null;
  return <p className="border-t border-white/10 bg-slate-950/70 px-4 py-3 text-xs text-slate-200">Routage piéton FOSSGIS / <a className="underline decoration-emerald-300 underline-offset-2" href="https://www.openstreetmap.org" rel="noopener noreferrer" target="_blank" aria-describedby="cmm-new-tab-hint">OpenStreetMap</a> · <a className="underline decoration-emerald-300 underline-offset-2" href="https://www.openstreetmap.org/fixthemap" rel="noopener noreferrer" target="_blank" aria-describedby="cmm-new-tab-hint">Corriger la carte</a></p>;
}

function RouteMapCanvas({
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
      {comparison ? <div className="pointer-events-none absolute right-4 top-4 z-[1000] rounded-xl border border-white/15 bg-slate-950/85 px-3 py-2 text-xs font-bold text-white backdrop-blur-xl" aria-label={fr ? "Légende de comparaison des itinéraires" : "Route comparison legend"}><span className="mr-3 inline-flex items-center gap-1.5"><i aria-hidden="true" className="h-1 w-6 border-t-2 border-dashed border-slate-300" />{fr ? "ancien" : "current"}</span><span className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="h-1 w-6 border-t-2 border-amber-300" />{fr ? "proposé" : "proposed"}</span></div> : null}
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
          riskHeatmapCategory={riskHeatmapCategory}
          onRiskHeatmapCategoryChange={onRiskHeatmapCategoryChange}
          comparison={comparison}
          visibleGroupRoutes={visibleGroupRoutes}
          mapCoordinates={mapCoordinates}
          routeCoordinates={routeCoordinates}
        />
      </MapContainer>
      {riskHeatmap ? <RouteRiskHeatmapControls heatmap={riskHeatmap} category={riskHeatmapCategory ?? "mixed"} onChange={onRiskHeatmapCategoryChange} visible={riskHeatmapVisible} onToggleVisibility={() => setRiskHeatmapVisible((visible) => !visible)} fr={fr} /> : null}
      <RouteMapProviderNotice routeGeometry={routeGeometry} />
    </section>
  );
}
export function RouteMap(props: RouteMapProps) {
  const canvasProps = useMemo(
    () => resolveRouteMapCanvasProps(props),
    [props],
  );
  return <RouteMapCanvas {...canvasProps} />;
}
