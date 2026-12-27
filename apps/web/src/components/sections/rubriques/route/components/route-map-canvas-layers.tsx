"use client";

import { useEffect } from "react";
import { CircleMarker, Circle, Marker, Polyline, Popup, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { divIcon } from "leaflet";
import type { RouteGuidedCoordinate } from "@/lib/route/route-planning-mode";
import type { RouteMapRenderProps } from "./route-map-canvas-model";
import { uniqueRouteMapCoordinates } from "./route-map-canvas-model";
import type { RouteRecommendationOrigin } from "../route-types";
import { getRouteGroupVisualStyle } from "../route-types";
import type { RouteGroupRoute } from "@/lib/route/route-response-contract";
import { RouteRiskHeatmapLayer } from "./route-map-risk-layer";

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

function RouteMapAnchors({ groupRoutes, visibleGroupRoutes, stops, selectedStopId }: Pick<RouteMapRenderProps, "groupRoutes" | "stops" | "selectedStopId"> & { visibleGroupRoutes: RouteGroupRoute[] }) {
  const anchors = groupRoutes.length > 1
    ? visibleGroupRoutes.flatMap((group) => group.stops.map((stop) => ({ group, stop })))
    : stops.map((stop) => ({ group: null, stop }));
  return (
    <>
      {anchors.map(({ group, stop }) => (
        <CircleMarker
          key={`anchor-${group?.groupIndex ?? "route"}-${stop.id}`}
          center={[stop.latitude, stop.longitude]}
          radius={selectedStopId === stop.id ? 13 : 9}
          pathOptions={{
            color: "#064e3b",
            fillColor: "#6ee7b7",
            fillOpacity: selectedStopId === stop.id ? 0.25 : 0.12,
            weight: 2,
          }}
          interactive={false}
        />
      ))}
    </>
  );
}

function RouteEvacuationMarkers({ resolution, fr }: { resolution: RouteMapRenderProps["evacuationReferences"]; fr: boolean }) {
  if (!resolution || resolution.status !== "available") return null;
  return <>
    {resolution.references.map((reference) => <CircleMarker
      key={`route-evacuation-${reference.id}`}
      center={[reference.latitude, reference.longitude]}
      radius={8}
      pathOptions={{ color: "#075985", fillColor: "#7dd3fc", fillOpacity: 0.95, weight: 3 }}
    >
      <Tooltip direction="top">{reference.label} · {Math.round(reference.distanceMeters)} m</Tooltip>
      <Popup>
        <strong>{reference.label}</strong>
        <br />{Math.round(reference.distanceMeters)} m {fr ? "de l’arrivée" : "from arrival"}
        <br />{reference.provenance.label}
        <br />{fr ? "Repère informatif hors tracé" : "Informational reference outside the route"}
      </Popup>
    </CircleMarker>)}
  </>;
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

export function RouteMapLayers({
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
  evacuationReferences,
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
      <RouteEvacuationMarkers resolution={evacuationReferences} fr={fr} />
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
