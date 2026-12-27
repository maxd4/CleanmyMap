import type { RouteGeometry, RouteStop } from "@/lib/route/route-contract";
import type { RouteGroupRoute, RouteResponse } from "@/lib/route/route-response-contract";
import type { RoutePlannedWaypoint } from "@/lib/route/route-planning-mode";
import { escapeHtml } from "@/lib/security/html-escape";
import {
  getRouteGroupPatternLabel,
  getRouteGroupVisualStyle,
  type RouteMultiRouteDisplayMode,
} from "./route-types";

const MAP_WIDTH = 1000;
const MAP_HEIGHT = 560;

type ExportRoute = {
  groupIndex: number;
  label?: string;
  volunteerCount: number;
  stops: RouteStop[];
  geometry: RouteGeometry;
  meetingPoint?: RouteGroupRoute["meetingPoint"];
  plannedWaypoints?: RoutePlannedWaypoint[];
};

export type RoutePdfStopCounts = {
  predictedTargets: number;
  validatedObservations: number;
  unspecifiedTargets: number;
  plannedPassages: number;
};

export function countRoutePdfStops(
  route: Pick<ExportRoute, "stops" | "plannedWaypoints">,
): RoutePdfStopCounts {
  return {
    predictedTargets: route.stops.filter((stop) => stop.evidence?.family === "predicted").length,
    validatedObservations: route.stops.filter((stop) => stop.evidence?.family === "observed").length,
    unspecifiedTargets: route.stops.filter((stop) => !stop.evidence?.family).length,
    plannedPassages: route.plannedWaypoints?.length ?? 0,
  };
}

type ProjectedPoint = {
  x: number;
  y: number;
};

function isLoopTopology(data: Pick<RouteResponse, "isLoop" | "routeTopology">): boolean {
  return (data.routeTopology ?? (data.isLoop ? "loop" : "open")) === "loop";
}

function formatNumber(value: number, maximumFractionDigits = 2): string {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits }).format(value);
}

function formatDistance(value: number | null): string {
  return value === null ? "Distance indisponible" : `${formatNumber(value)} km`;
}

function formatDuration(value: number | null): string {
  return value === null || !Number.isFinite(value)
    ? "Durée indisponible"
    : `${Math.max(0, Math.round(value))} min`;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date inconnue";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(date);
}

function formatDate(value: string | null): string {
  if (value === null) return "Date inconnue";
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

function isValidCoordinate(coordinate: [number, number]): boolean {
  return coordinate.every((value) => Number.isFinite(value));
}

function originCoordinate(data: RouteResponse, route: ExportRoute): [number, number] {
  if (route.geometry.origin && isValidCoordinate(route.geometry.origin)) {
    return route.geometry.origin;
  }
  return [data.origin.latitude, data.origin.longitude];
}

function meetingPointCoordinate(data: RouteResponse, route?: ExportRoute): [number, number] {
  const coordinates = route?.meetingPoint?.coordinates ?? data.meetingPoint?.coordinates;
  return coordinates && isValidCoordinate(coordinates)
    ? coordinates
    : [data.origin.latitude, data.origin.longitude];
}

function displayCoordinates(
  data: RouteResponse,
  route: ExportRoute,
): [number, number][] {
  const origin = originCoordinate(data, route);
  if (route.geometry.coordinates.length >= 2) {
    return route.geometry.coordinates.filter(isValidCoordinate);
  }

  return [
    origin,
    ...route.stops
      .map((stop) => [stop.latitude, stop.longitude] as [number, number])
      .filter(isValidCoordinate),
    ...(isLoopTopology(data) ? [origin] : []),
  ];
}

function exportRoute(route: RouteGroupRoute): ExportRoute {
  return {
    groupIndex: route.groupIndex,
    label: route.label,
    volunteerCount: route.volunteerCount,
    stops: route.stops,
    geometry: route.routeGeometry,
    meetingPoint: route.meetingPoint,
    plannedWaypoints: route.plannedWaypoints,
  };
}

function getExportRoutes(data: RouteResponse): ExportRoute[] {
  if (data.groupRoutes.length > 1) {
    return [...data.groupRoutes]
      .sort((left, right) => left.groupIndex - right.groupIndex)
      .map(exportRoute);
  }

  const singleGroup = data.groupRoutes[0];
  return [
    singleGroup
      ? {
          groupIndex: singleGroup.groupIndex,
          label: singleGroup.label,
          volunteerCount: singleGroup.volunteerCount,
          stops: singleGroup.stops,
          geometry: singleGroup.routeGeometry,
          meetingPoint: singleGroup.meetingPoint,
          plannedWaypoints: singleGroup.plannedWaypoints,
        }
      : {
          groupIndex: 1,
          volunteerCount: data.volunteers,
          stops: data.stops,
          geometry: data.routeGeometry,
          meetingPoint: data.meetingPoint,
        },
  ];
}

function projectCoordinates(coordinates: [number, number][]): Map<string, ProjectedPoint> {
  const validCoordinates = coordinates.filter(isValidCoordinate);
  const longitudes = validCoordinates.map(([, longitude]) => longitude);
  const latitudes = validCoordinates.map(([latitude]) => latitude);
  const rawLongitudeSpan = Math.max(...longitudes) - Math.min(...longitudes);
  const rawLatitudeSpan = Math.max(...latitudes) - Math.min(...latitudes);
  const longitudeSpan = Math.max(rawLongitudeSpan, 0.01);
  const latitudeSpan = Math.max(rawLatitudeSpan, 0.01);
  const targetRatio = MAP_WIDTH / MAP_HEIGHT;
  let adjustedLongitudeSpan = longitudeSpan;
  let adjustedLatitudeSpan = latitudeSpan;

  if (adjustedLongitudeSpan / adjustedLatitudeSpan > targetRatio) {
    adjustedLatitudeSpan = adjustedLongitudeSpan / targetRatio;
  } else {
    adjustedLongitudeSpan = adjustedLatitudeSpan * targetRatio;
  }

  const centerLongitude = (Math.min(...longitudes) + Math.max(...longitudes)) / 2;
  const centerLatitude = (Math.min(...latitudes) + Math.max(...latitudes)) / 2;
  const minLongitude = centerLongitude - adjustedLongitudeSpan / 2;
  const minLatitude = centerLatitude - adjustedLatitudeSpan / 2;
  const coordinatesByKey = new Map<string, ProjectedPoint>();

  for (const [latitude, longitude] of validCoordinates) {
    coordinatesByKey.set(`${latitude},${longitude}`, {
      x: 40 + ((longitude - minLongitude) / adjustedLongitudeSpan) * (MAP_WIDTH - 80),
      y: MAP_HEIGHT - 40 - ((latitude - minLatitude) / adjustedLatitudeSpan) * (MAP_HEIGHT - 80),
    });
  }

  return coordinatesByKey;
}

function projectedPoint(
  point: [number, number],
  coordinatesByKey: Map<string, ProjectedPoint>,
): ProjectedPoint | null {
  return coordinatesByKey.get(`${point[0]},${point[1]}`) ?? null;
}

function renderSvgMap(
  data: RouteResponse,
  routes: ExportRoute[],
  displayMode: RouteMultiRouteDisplayMode,
  title: string,
): string {
  const isLoop = isLoopTopology(data);
  const origin: [number, number] = [data.origin.latitude, data.origin.longitude];
  const allCoordinates = routes.flatMap((route) => [
    originCoordinate(data, route),
    ...displayCoordinates(data, route),
    ...route.stops.map((stop) => [stop.latitude, stop.longitude] as [number, number]),
    ...(route.plannedWaypoints ?? []).map((waypoint) => [waypoint.latitude, waypoint.longitude] as [number, number]),
  ]);
  const coordinatesByKey = projectCoordinates(allCoordinates);
  const originPoint = projectedPoint(origin, coordinatesByKey) ?? { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 };
  const routeLines = routes
    .map((route) => {
      const style = getRouteGroupVisualStyle(route.groupIndex, displayMode);
      const points = displayCoordinates(data, route)
        .map((coordinate) => projectedPoint(coordinate, coordinatesByKey))
        .filter((point): point is ProjectedPoint => point !== null)
        .map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`)
        .join(" ");
      if (points.length === 0) return "";
      return `<polyline data-route-group="${route.groupIndex}" points="${points}" fill="none" stroke="${style.color}" stroke-width="${routes.length > 1 ? 7 : 8}" stroke-linecap="round" stroke-linejoin="round"${style.dashArray ? ` stroke-dasharray="${style.dashArray}"` : ""} />`;
    })
    .join("");
  const stopMarkers = routes
    .flatMap((route) => route.stops.map((stop, index) => ({ route, stop, index })))
    .map(({ route, stop, index }) => {
      const point = projectedPoint([stop.latitude, stop.longitude], coordinatesByKey);
      if (!point) return "";
      const style = getRouteGroupVisualStyle(route.groupIndex, displayMode);
      const markerLabel = routes.length > 1 ? `G${route.groupIndex}-${index + 1}` : `${index + 1}`;
      return `<g data-route-stop="${escapeHtml(stop.id)}"><circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="13" fill="#ffffff" stroke="${style.color}" stroke-width="4" /><text x="${point.x.toFixed(1)}" y="${(point.y + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${escapeHtml(markerLabel)}</text><text x="${(point.x + 18).toFixed(1)}" y="${(point.y - 14).toFixed(1)}" font-size="12" font-weight="600" fill="#0f172a">${escapeHtml(stop.label)}</text></g>`;
    })
    .join("");
  const plannedMarkers = routes
    .flatMap((route) => (route.plannedWaypoints ?? []).map((waypoint) => ({ route, waypoint })))
    .map(({ route, waypoint }) => {
      const point = projectedPoint([waypoint.latitude, waypoint.longitude], coordinatesByKey);
      if (!point) return "";
      const style = getRouteGroupVisualStyle(route.groupIndex, displayMode);
      const markerLabel = routes.length > 1 ? `G${route.groupIndex}-${waypoint.order + 1}` : `${waypoint.order + 1}`;
      return `<g data-route-planned-waypoint="${escapeHtml(waypoint.id)}"><circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="11" fill="${style.color}" stroke="#ffffff" stroke-width="3" /><text x="${point.x.toFixed(1)}" y="${(point.y + 4).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="#ffffff">${escapeHtml(markerLabel)}</text><text x="${(point.x + 16).toFixed(1)}" y="${(point.y + 18).toFixed(1)}" font-size="11" font-weight="700" fill="#0f172a">${escapeHtml(waypoint.label)} · planifié</text></g>`;
    })
    .join("");

  const endpoint = routes[0]?.geometry.coordinates.at(-1);
  const endpointPoint = endpoint ? projectedPoint(endpoint, coordinatesByKey) : null;
  const endpointMarker = !isLoop && endpointPoint
    ? `<circle cx="${endpointPoint.x.toFixed(1)}" cy="${endpointPoint.y.toFixed(1)}" r="18" fill="#0f172a" stroke="#ffffff" stroke-width="5" /><text x="${endpointPoint.x.toFixed(1)}" y="${(endpointPoint.y + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff">A</text><text x="${(endpointPoint.x + 24).toFixed(1)}" y="${(endpointPoint.y - 16).toFixed(1)}" font-size="13" font-weight="800" fill="#0f172a">Arrivée</text>`
    : "";
  return `<svg class="route-pdf-map" viewBox="0 0 ${MAP_WIDTH} ${MAP_HEIGHT}" role="img" aria-label="${escapeHtml(title)}" xmlns="http://www.w3.org/2000/svg"><rect width="${MAP_WIDTH}" height="${MAP_HEIGHT}" fill="#f8fafc" /><path d="M40 140H960 M40 280H960 M40 420H960 M220 40V520 M460 40V520 M700 40V520" stroke="#dbe4ec" stroke-width="2" stroke-dasharray="3 9" /><circle cx="${originPoint.x.toFixed(1)}" cy="${originPoint.y.toFixed(1)}" r="18" fill="#0f172a" stroke="#ffffff" stroke-width="5" /><text x="${originPoint.x.toFixed(1)}" y="${(originPoint.y + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff">${isLoop ? "D/A" : "D"}</text><text x="${(originPoint.x + 24).toFixed(1)}" y="${(originPoint.y - 16).toFixed(1)}" font-size="13" font-weight="800" fill="#0f172a">${isLoop ? "Départ / arrivée" : "Départ"}</text>${endpointMarker}${routeLines}${plannedMarkers}${stopMarkers}</svg>`;
}

function renderLegend(
  routes: ExportRoute[],
  displayMode: RouteMultiRouteDisplayMode,
): string {
  return `<ul class="route-pdf-legend">${routes
    .map((route) => {
      const style = getRouteGroupVisualStyle(route.groupIndex, displayMode);
      const label = `${route.label || `Groupe ${route.groupIndex}`} — ${route.volunteerCount} bénévoles`;
      const pattern = getRouteGroupPatternLabel(route.groupIndex, true);
      return `<li><svg width="54" height="12" viewBox="0 0 54 12" aria-hidden="true"><line x1="2" y1="6" x2="52" y2="6" stroke="${style.color}" stroke-width="4" stroke-linecap="round"${style.dashArray ? ` stroke-dasharray="${style.dashArray}"` : ""} /></svg><span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(displayMode === "patterns" ? `Trait ${pattern}` : "Ligne couleur dédiée")}</small></span></li>`;
    })
    .join("")}</ul>`;
}

function renderMetrics(data: RouteResponse, routes: ExportRoute[], multi: boolean): string {
  const distance = multi
    ? data.multiRoute.totalDistanceKm
    : routes[0]?.geometry.distanceKm ?? data.travelDistanceKm;
  const duration = multi
    ? data.multiRoute.totalDurationMinutes
    : routes[0]?.geometry.durationMinutes ?? data.travelMinutes;
  return `<dl class="route-pdf-metrics"><div><dt>Distance</dt><dd>${escapeHtml(formatDistance(distance))}</dd></div><div><dt>Durée</dt><dd>${escapeHtml(formatDuration(duration))}</dd></div></dl>`;
}

function formatCoordinates(latitude: number, longitude: number): string {
  return isValidCoordinate([latitude, longitude])
    ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
    : "Coordonnées indisponibles";
}

function renderGpsLink(latitude: number, longitude: number): string {
  if (!isValidCoordinate([latitude, longitude])) return "";
  const query = encodeURIComponent(`${latitude},${longitude}`);
  return `<a href="https://www.google.com/maps/search/?api=1&amp;query=${query}" target="_blank" rel="noopener noreferrer">Ouvrir GPS (nouvel onglet)</a>`;
}

function renderStops(routes: ExportRoute[]): string {
  return routes.map((route) => {
    const planned = [...(route.plannedWaypoints ?? [])].sort((left, right) => left.order - right.order);
    const plannedSteps = planned.length > 0
      ? `<h4>Passages prévus</h4><ol>${planned.map((waypoint) => `<li><strong>${escapeHtml(waypoint.label)}</strong><span>${escapeHtml(formatCoordinates(waypoint.latitude, waypoint.longitude))} · ${renderGpsLink(waypoint.latitude, waypoint.longitude)}</span></li>`).join("")}</ol>`
      : "";
    const stops = route.stops.length > 0
      ? `<h4>Étapes de collecte</h4><ol>${route.stops.map((stop, index) => `<li><strong>${index + 1}. ${escapeHtml(stop.label)}</strong><span>${escapeHtml(formatDistance(stop.segmentKm))} · ${escapeHtml(formatDuration(stop.estimatedMinutes))} · ${escapeHtml(formatCoordinates(stop.latitude, stop.longitude))}</span>${renderGpsLink(stop.latitude, stop.longitude)}</li>`).join("")}</ol>`
      : "";
    return `<section class="route-pdf-stops"><h3>${escapeHtml(route.label || `Groupe ${route.groupIndex}`)}</h3>${plannedSteps}${stops}</section>`;
  }).join("");
}

function renderGroupPage(
  data: RouteResponse,
  route: ExportRoute,
  displayMode: RouteMultiRouteDisplayMode,
): string {
  const label = route.label || `Groupe ${route.groupIndex}`;
  const topology = isLoopTopology(data) ? "Boucle" : "Trajet ouvert";
  const rendezVous = formatCoordinates(...meetingPointCoordinate(data, route));
  const rendezVousLabel = route.meetingPoint || data.meetingPoint
    ? "Point de rendez-vous"
    : "Départ";
  return `<section class="route-pdf-page"><header><p class="route-pdf-eyebrow">Fiche terrain · Groupe ${route.groupIndex}</p><h1>${escapeHtml(label)}</h1><p>${topology} · ${route.volunteerCount} bénévoles</p><p class="route-pdf-meta"><strong>${rendezVousLabel} :</strong> ${escapeHtml(rendezVous)}</p></header><div class="route-pdf-map-shell">${renderSvgMap(data, [route], displayMode, label)}</div>${renderLegend([route], displayMode)}${renderMetrics(data, [route], false)}${renderStops([route])}</section>`;
}

export function buildRoutePdfCss(routeCount: number): string {
  return `
@page { size: A4 landscape; margin: 10mm; }
* { box-sizing: border-box; }
body { margin: 0; background: #ffffff; color: #0f172a; font-family: Arial, Helvetica, sans-serif; font-size: 11pt; }
.route-pdf-page { min-height: 185mm; break-after: page; page-break-after: always; padding: 2mm; }
.route-pdf-page:last-child { break-after: auto; page-break-after: auto; }
header { border-bottom: 2px solid #0f766e; margin-bottom: 8mm; padding-bottom: 4mm; }
h1 { margin: 0 0 2mm; font-size: 24pt; line-height: 1.1; }
h3 { margin: 0 0 2mm; font-size: 12pt; }
h4 { margin: 3mm 0 1mm; font-size: 10pt; }
p { margin: 1.5mm 0; }
.route-pdf-eyebrow { color: #0f766e; font-size: 9pt; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
.route-pdf-meta { color: #475569; }
.route-pdf-summary { display: flex; flex-wrap: wrap; gap: 8mm; margin-bottom: 4mm; }
.route-pdf-map-shell { border: 1px solid #cbd5e1; margin: 3mm 0 4mm; padding: 2mm; }
.route-pdf-map { display: block; width: 100%; height: auto; max-height: 78mm; }
.route-pdf-legend { display: grid; grid-template-columns: repeat(${Math.min(routeCount, 4)}, minmax(0, 1fr)); gap: 3mm 6mm; list-style: none; margin: 3mm 0 5mm; padding: 0; }
.route-pdf-legend li { display: flex; align-items: center; gap: 2mm; }
.route-pdf-legend svg { flex: 0 0 auto; }
.route-pdf-legend span { display: flex; flex-direction: column; gap: 1mm; }
.route-pdf-legend small { color: #475569; }
.route-pdf-metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3mm; margin: 4mm 0; }
.route-pdf-metrics div { border: 1px solid #cbd5e1; border-radius: 2mm; padding: 3mm; }
.route-pdf-metrics dt { color: #475569; font-size: 8.5pt; }
.route-pdf-metrics dd { margin: 1mm 0 0; font-weight: 700; }
.route-pdf-stops { margin-top: 4mm; }
.route-pdf-map-shell, .route-pdf-legend, .route-pdf-metrics { break-inside: avoid; page-break-inside: avoid; }
.route-pdf-stops ol { margin: 0; padding-left: 7mm; }
.route-pdf-stops li { break-inside: avoid; margin: 1.5mm 0; padding-left: 1mm; }
.route-pdf-stops li span { color: #334155; display: block; font-size: 9pt; margin-top: .5mm; }
.route-pdf-stops a { color: #075985; font-size: 9pt; font-weight: 700; }
@media print { a { color: #075985; text-decoration: underline; } }
@media screen { body { background: #e2e8f0; padding: 12mm; } .route-pdf-page { background: white; margin: 0 auto 12mm; max-width: 1120px; padding: 10mm; box-shadow: 0 8px 30px rgba(15,23,42,.14); } }
@media print { .route-pdf-page { min-height: auto; } }
`;
}

export function buildRoutePdfHtml(
  data: RouteResponse,
  displayMode: RouteMultiRouteDisplayMode,
  generatedAt = data.generatedAt,
): string {
  const routes = getExportRoutes(data);
  if (!routes.some((route) => route.stops.length > 0 || (route.plannedWaypoints?.length ?? 0) > 0)) {
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Itinéraire CleanMyMap</title></head><body><main><h1>Itinéraire CleanMyMap</h1><p>Aucune étape disponible à exporter.</p></main></body></html>`;
  }
  const multi = routes.length > 1;
  const event = data.trace.eventCentered?.event;
  const title = event ? `Itinéraire CleanMyMap — ${event.title}` : "Itinéraire CleanMyMap";
  const overviewTitle = multi ? `Vue générale — ${routes.length} groupes` : isLoopTopology(data) ? "Vue générale — 1 boucle" : "Vue générale — 1 trajet ouvert";
  const rendezVous = formatCoordinates(...meetingPointCoordinate(data));
  const rendezVousLabel = data.meetingPoint ? "Point de rendez-vous" : "Départ";
  const overviewSteps = multi ? "" : renderStops(routes);
  const overview = `<section class="route-pdf-page"><header><p class="route-pdf-eyebrow">CleanMyMap · feuille de route</p><h1>${escapeHtml(title)}</h1><p>${escapeHtml(overviewTitle)}</p><p class="route-pdf-meta">Préparée le ${escapeHtml(formatDateTime(generatedAt))}${event ? ` · Événement : ${escapeHtml(event.title)} · ${escapeHtml(formatDate(event.eventDate))}` : ""}</p></header><div class="route-pdf-summary"><p><strong>${rendezVousLabel} :</strong> ${escapeHtml(rendezVous)}</p><p><strong>Bénévoles :</strong> ${data.volunteers} · <strong>Groupes :</strong> ${routes.length}</p></div><div class="route-pdf-map-shell">${renderSvgMap(data, routes, displayMode, overviewTitle)}</div>${renderLegend(routes, displayMode)}${renderMetrics(data, routes, multi)}${overviewSteps}</section>`;
  const groupPages = multi ? routes.map((route) => renderGroupPage(data, route, displayMode)).join("") : "";

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${escapeHtml(title)}</title><style>${buildRoutePdfCss(routes.length)}</style></head><body>${overview}${groupPages}<script>window.addEventListener("afterprint", () => window.close()); window.addEventListener("load", () => setTimeout(() => window.print(), 250));</script></body></html>`;
}
