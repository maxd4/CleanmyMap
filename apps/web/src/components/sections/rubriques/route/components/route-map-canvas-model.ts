import type { RouteGeometry, RouteStop } from "@/lib/route/route-contract";
import type { RouteRecommendationOrigin, RouteResponseOrigin, RouteResponse, RouteMultiRouteDisplayMode, RouteStartZone } from "../route-types";
import type { RouteGuidedCoordinate, RouteTerritorialGuidedGroup } from "@/lib/route/route-planning-mode";
import type { MeetingPointProjection, RouteGroupRoute } from "@/lib/route/route-response-contract";
import type { RouteRiskHeatmap, RouteRiskHeatmapCategory } from "@/lib/route/route-risk-heatmap-contract";
import type { RouteEvacuationResolution } from "@/lib/route/route-evacuation-reference";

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

export function routeMapBoundsFromCoordinates(coordinates: [number, number][]): RouteMapViewportBounds | null {
  const firstCoordinate = coordinates[0];
  if (!firstCoordinate) return null;
  return coordinates.reduce<RouteMapViewportBounds>((bounds, [latitude, longitude]) => ({
    south: Math.min(bounds.south, latitude),
    west: Math.min(bounds.west, longitude),
    north: Math.max(bounds.north, latitude),
    east: Math.max(bounds.east, longitude),
  }), { south: firstCoordinate[0], west: firstCoordinate[1], north: firstCoordinate[0], east: firstCoordinate[1] });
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

export function uniqueRouteMapCoordinates(coordinates: [number, number][]): [number, number][] {
  const seen = new Set<string>();
  return coordinates.filter((coordinate) => {
    const key = `${coordinate[0]},${coordinate[1]}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type RouteMapProps = {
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
  evacuationReferences?: RouteEvacuationResolution;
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

function coordinatesForMap(props: Pick<RouteMapProps, "stops" | "routeGeometry" | "origin" | "startZone" | "comparison" | "evacuationReferences"> & {
  groupRoutes: RouteGroupRoute[];
  visibleGroupRoutes: RouteGroupRoute[];
  renderedGuidedGroups: RouteTerritorialGuidedGroup[];
}): [number, number][] {
  const { stops, routeGeometry, origin, startZone, comparison, evacuationReferences, groupRoutes, visibleGroupRoutes, renderedGuidedGroups } = props;
  const evacuationCoordinates = evacuationReferences?.references.map(({ latitude, longitude }) => [latitude, longitude] as [number, number]) ?? [];
  if (groupRoutes.length === 0) {
    return [
      ...buildRouteMapCoordinates(stops, routeGeometry, origin),
      ...evacuationCoordinates,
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
    ...evacuationCoordinates,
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

export function resolveRouteMapCanvasProps(props: RouteMapProps) {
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

export type RouteMapRenderProps = Omit<RouteMapProps, "groupRoutes" | "representationMode" | "selectedGroupIndex" | "selectedStopId" | "onSelectStop"> & {
  groupRoutes: RouteGroupRoute[];
  representationMode: RouteMultiRouteDisplayMode;
  selectedGroupIndex: number | null;
  selectedStopId: string | null;
  onSelectStop?: (stopId: string) => void;
};
