import { haversineDistanceKm } from "@/lib/geo/geodesic-distance";

export const ROUTE_TERRITORIAL_GUIDED_LEGACY_VERSION =
  "route-territorial-guided-v1" as const;
export const ROUTE_TERRITORIAL_GUIDED_VERSION =
  "route-territorial-guided-v2" as const;
export const MAX_ROUTE_GUIDED_SECTOR_RADIUS_KM = 5;
export const MAX_ROUTE_GUIDED_WAYPOINTS_PER_GROUP = 12;
export const MAX_ROUTE_GUIDED_TOTAL_BUDGET_MINUTES = 24 * 60;
export const MAX_ROUTE_GUIDED_VOLUNTEERS = 100;
export const MAX_ROUTE_GUIDED_GROUP_COUNT = 12;
export const MAX_ROUTE_GUIDED_GROUP_LABEL_LENGTH = 80;
export const MAX_ROUTE_GUIDED_WAYPOINT_ID_LENGTH = 80;
export const MAX_ROUTE_GUIDED_WAYPOINT_LABEL_LENGTH = 120;

export type RouteGuidedCoordinate = {
  latitude: number;
  longitude: number;
};

export type RouteGuidedSector = {
  center: RouteGuidedCoordinate;
  radiusKm: number;
};

export type RouteGuidedBudget = {
  totalMinutes: number;
  organizationMarginMinutes: number;
  minimumCollectionMinutes: number;
  travelMaxMinutes: number;
};

/** Ordered by array position; the server assigns the trace order. */
export type RouteGuidedWaypoint = RouteGuidedCoordinate & {
  id: string;
  label: string;
};

export type RoutePlannedWaypoint = RouteGuidedWaypoint & {
  order: number;
};

export function isRouteGuidedSector(value: unknown): value is RouteGuidedSector {
  if (!value || typeof value !== "object") return false;
  const sector = value as { center?: { latitude?: unknown; longitude?: unknown }; radiusKm?: unknown };
  const latitude = sector.center?.latitude;
  const longitude = sector.center?.longitude;
  const radiusKm = sector.radiusKm;
  return Boolean(
    typeof latitude === "number" &&
      Number.isFinite(latitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      typeof longitude === "number" &&
      Number.isFinite(longitude) &&
      longitude >= -180 &&
      longitude <= 180 &&
      typeof radiusKm === "number" &&
      Number.isFinite(radiusKm) &&
      radiusKm > 0 &&
      radiusKm <= MAX_ROUTE_GUIDED_SECTOR_RADIUS_KM,
  );
}

export function isRouteGuidedBudget(value: unknown): value is RouteGuidedBudget {
  if (!value || typeof value !== "object") return false;
  const budget = value as Record<string, unknown>;
  const totalMinutes = budget.totalMinutes;
  const organizationMarginMinutes = budget.organizationMarginMinutes;
  const minimumCollectionMinutes = budget.minimumCollectionMinutes;
  const travelMaxMinutes = budget.travelMaxMinutes;
  if (
    typeof totalMinutes !== "number" ||
    !Number.isFinite(totalMinutes) ||
    totalMinutes <= 0 ||
    totalMinutes > MAX_ROUTE_GUIDED_TOTAL_BUDGET_MINUTES ||
    typeof organizationMarginMinutes !== "number" ||
    !Number.isFinite(organizationMarginMinutes) ||
    organizationMarginMinutes < 0 ||
    typeof minimumCollectionMinutes !== "number" ||
    !Number.isFinite(minimumCollectionMinutes) ||
    minimumCollectionMinutes < 0 ||
    minimumCollectionMinutes > MAX_ROUTE_GUIDED_TOTAL_BUDGET_MINUTES ||
    typeof travelMaxMinutes !== "number" ||
    !Number.isFinite(travelMaxMinutes) ||
    travelMaxMinutes <= 0 ||
    travelMaxMinutes > MAX_ROUTE_GUIDED_TOTAL_BUDGET_MINUTES
  ) {
    return false;
  }
  return Math.abs(
    totalMinutes - organizationMarginMinutes - minimumCollectionMinutes - travelMaxMinutes,
  ) <= Number.EPSILON * Math.max(1, Math.abs(totalMinutes));
}

export function isRoutePlannedWaypoint(value: unknown): value is RoutePlannedWaypoint {
  if (!value || typeof value !== "object") return false;
  const waypoint = value as Record<string, unknown>;
  const latitude = waypoint.latitude;
  const longitude = waypoint.longitude;
  const order = waypoint.order;
  return Boolean(
    typeof waypoint.id === "string" &&
      waypoint.id.length > 0 &&
      typeof waypoint.label === "string" &&
      typeof latitude === "number" &&
      Number.isFinite(latitude) &&
      latitude >= -90 &&
      latitude <= 90 &&
      typeof longitude === "number" &&
      Number.isFinite(longitude) &&
      longitude >= -180 &&
      longitude <= 180 &&
      typeof order === "number" &&
      Number.isInteger(order) &&
      order >= 0 &&
      order < MAX_ROUTE_GUIDED_WAYPOINTS_PER_GROUP,
  );
}

export type RouteTerritorialGuidedGroup = {
  sector: RouteGuidedSector;
  waypoints: RouteGuidedWaypoint[];
  label?: string;
  volunteerCount?: number;
};

export type RouteTerritorialGuidedMode = {
  type: "territorial-guided";
  version: typeof ROUTE_TERRITORIAL_GUIDED_VERSION;
  groups: RouteTerritorialGuidedGroup[];
  budget: RouteGuidedBudget;
};

type RouteTerritorialGuidedLegacyMode = {
  type: "territorial-guided";
  version: typeof ROUTE_TERRITORIAL_GUIDED_LEGACY_VERSION;
  groups: RouteTerritorialGuidedGroup[];
};

export type RoutePlanningMode =
  | { type: "free" }
  | { type: "event-centered"; eventId: string }
  | RouteTerritorialGuidedMode
  | RouteTerritorialGuidedLegacyMode;

export function routeGuidedBudgetForMode(
  mode: RoutePlanningMode,
  fallbackTotalMinutes: number,
): RouteGuidedBudget | null {
  if (mode.type !== "territorial-guided") return null;
  if (mode.version === ROUTE_TERRITORIAL_GUIDED_VERSION) return { ...mode.budget };
  return {
    totalMinutes: fallbackTotalMinutes,
    organizationMarginMinutes: 0,
    minimumCollectionMinutes: 0,
    travelMaxMinutes: fallbackTotalMinutes,
  };
}

export function routeTerritorialGuidedModeValidationError(
  mode: RoutePlanningMode,
): string | null {
  if (mode.type !== "territorial-guided") {
    return null;
  }
  if (mode.groups.length < 1 || mode.groups.length > MAX_ROUTE_GUIDED_GROUP_COUNT) {
    return "Le nombre de groupes guidés est hors limites.";
  }
  const counts = mode.groups.map(({ volunteerCount }) => volunteerCount);
  const hasExplicitVolunteerCounts = counts.some((count) => count !== undefined);
  if (hasExplicitVolunteerCounts && counts.some((count) => count === undefined)) {
    return "Les groupes guidés doivent tous déclarer un effectif, ou aucun.";
  }
  if (hasExplicitVolunteerCounts && counts.some((count) =>
    !Number.isInteger(count) || count === undefined || count < 1 || count > MAX_ROUTE_GUIDED_VOLUNTEERS,
  )) {
    return "Chaque groupe guidé doit avoir un effectif entier compris entre 1 et 100.";
  }
  if (hasExplicitVolunteerCounts) {
    const totalVolunteers = counts.reduce<number>(
      (total, count) => total + (count ?? 0),
      0,
    );
    if (totalVolunteers < 1 || totalVolunteers > MAX_ROUTE_GUIDED_VOLUNTEERS) {
      return "L’effectif guidé total doit rester compris entre 1 et 100 bénévoles.";
    }
    if (mode.groups.length > totalVolunteers) {
      return "Les groupes guidés doivent conserver un effectif non nul et cohérent.";
    }
  }
  if (mode.version === ROUTE_TERRITORIAL_GUIDED_VERSION &&
    (!isRouteGuidedBudget(mode.budget) || mode.budget.minimumCollectionMinutes <= 0)) {
    return "Le budget guidé doit répartir exactement le créneau total.";
  }
  const waypointIds = new Set<string>();
  for (const [groupIndex, group] of mode.groups.entries()) {
    if (group.label !== undefined &&
      (!group.label.trim() || group.label.trim().length > MAX_ROUTE_GUIDED_GROUP_LABEL_LENGTH)) {
      return `Le nom du groupe ${groupIndex + 1} doit contenir entre 1 et ${MAX_ROUTE_GUIDED_GROUP_LABEL_LENGTH} caractères.`;
    }
    if (!isRouteGuidedSector(group.sector)) {
      return "Chaque secteur guidé doit respecter les bornes géographiques du contrat.";
    }
    if (group.waypoints.length < 1 || group.waypoints.length > MAX_ROUTE_GUIDED_WAYPOINTS_PER_GROUP) {
      return "Chaque groupe guidé doit conserver entre 1 et 12 passages.";
    }
    for (const [waypointIndex, waypoint] of group.waypoints.entries()) {
      const waypointId = typeof waypoint.id === "string" ? waypoint.id.trim() : "";
      const waypointLabel = typeof waypoint.label === "string" ? waypoint.label.trim() : "";
      if (!waypointId) {
        return "Chaque passage guidé doit avoir un identifiant non vide.";
      }
      if (waypointId.length > MAX_ROUTE_GUIDED_WAYPOINT_ID_LENGTH) {
        return `L’identifiant d’un passage guidé ne peut pas dépasser ${MAX_ROUTE_GUIDED_WAYPOINT_ID_LENGTH} caractères.`;
      }
      if (waypointIds.has(waypointId)) {
        return "Les identifiants des passages guidés doivent être uniques.";
      }
      waypointIds.add(waypointId);
      if (!Number.isFinite(waypoint.latitude) || !Number.isFinite(waypoint.longitude) ||
        waypoint.latitude < -90 || waypoint.latitude > 90 ||
        waypoint.longitude < -180 || waypoint.longitude > 180 ||
        !waypointLabel) {
        return "Chaque passage guidé doit avoir un nom et des coordonnées valides.";
      }
      if (waypointLabel.length > MAX_ROUTE_GUIDED_WAYPOINT_LABEL_LENGTH) {
        return `Le nom d’un passage guidé ne peut pas dépasser ${MAX_ROUTE_GUIDED_WAYPOINT_LABEL_LENGTH} caractères.`;
      }
      const distanceFromSectorCenter = haversineDistanceKm(
        [group.sector.center.latitude, group.sector.center.longitude],
        [waypoint.latitude, waypoint.longitude],
      );
      if (distanceFromSectorCenter > group.sector.radiusKm) {
        const groupLabel = group.label?.trim() || `n°${groupIndex + 1}`;
        return `Le passage « ${waypointLabel} » (n°${waypointIndex + 1}) du groupe « ${groupLabel} » est hors de son secteur.`;
      }
    }
  }
  return null;
}

export function createDefaultRouteTerritorialGuidedMode(
  volunteers = 10,
  groupCount = 2,
): RouteTerritorialGuidedMode {
  const normalizedVolunteers = Number.isFinite(volunteers)
    ? Math.min(MAX_ROUTE_GUIDED_VOLUNTEERS, Math.max(1, Math.trunc(volunteers)))
    : 10;
  const requestedGroupCount = Number.isFinite(groupCount)
    ? Math.trunc(groupCount)
    : 2;
  const normalizedGroupCount = Math.min(
    MAX_ROUTE_GUIDED_GROUP_COUNT,
    normalizedVolunteers,
    Math.max(1, requestedGroupCount),
  );
  const volunteersPerGroup = Math.floor(normalizedVolunteers / normalizedGroupCount);
  const groupsWithExtraVolunteer = normalizedVolunteers % normalizedGroupCount;
  const sector = { center: { latitude: 48.8566, longitude: 2.3522 }, radiusKm: 1 };
  return {
    type: "territorial-guided",
    version: ROUTE_TERRITORIAL_GUIDED_VERSION,
    budget: {
      totalMinutes: 90,
      organizationMarginMinutes: 15,
      minimumCollectionMinutes: 45,
      travelMaxMinutes: 30,
    },
    groups: Array.from({ length: normalizedGroupCount }, (_, index) => ({
      label: `Groupe ${index + 1}`,
      volunteerCount: volunteersPerGroup + (index < groupsWithExtraVolunteer ? 1 : 0),
      sector: { ...sector, center: { ...sector.center } },
      waypoints: [{
        id: `group-${index + 1}-waypoint-1`,
        label: `Passage ${index + 1}.1`,
        latitude: sector.center.latitude + (index === 0 ? 0.0004 : -0.0004),
        longitude: sector.center.longitude,
      }],
    })),
  };
}

export function plannedWaypointsForGroup(
  group: RouteTerritorialGuidedGroup,
): RoutePlannedWaypoint[] {
  return group.waypoints.map((waypoint, order) => ({ ...waypoint, order }));
}

export type RouteEventTemporalStatus = "past" | "today" | "future" | "date_unknown";

export function parseRouteEventCalendarDate(eventDate: string | null): number | null {
  if (!eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return null;
  const parsed = Date.parse(`${eventDate}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === eventDate
    ? parsed
    : null;
}

export function routeEventTemporalStatus(
  eventDate: string | null,
  now = new Date(),
): RouteEventTemporalStatus {
  const eventTime = parseRouteEventCalendarDate(eventDate);
  if (eventTime === null) return "date_unknown";
  const today = now.toISOString().slice(0, 10);
  const eventDay = new Date(eventTime).toISOString().slice(0, 10);
  if (eventDay < today) return "past";
  if (eventDay === today) return "today";
  return "future";
}
export function routeEventAgeDays(
  eventDate: string | null,
  now = new Date(),
): number | null {
  const eventTime = parseRouteEventCalendarDate(eventDate);
  if (eventTime === null) return null;
  const ageDays = (now.getTime() - eventTime) / 86_400_000;
 return ageDays >= 0 ? ageDays : null;
}
