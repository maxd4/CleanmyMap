import { createActionInterventionMode, isRouteInterventionMode } from "@/lib/actions/intervention-mode";
import { normalizeClockTime } from "@/lib/actions/time-contract";
import { isOperationalRoute, type PlannerActionHandoff } from "@/lib/route/route-operational";
import { isRoutePlannerProofShape } from "@/lib/route/route-planner-proof-contract";
import { isRouteCalibrationContext } from "@/lib/route/route-calibration";
import { operationalRouteMatchesPlannerSnapshot } from "@/lib/route/route-provenance";
import type { RouteOptions, RouteRecommendationOrigin } from "@/lib/route/route-response-contract";
import type { FormState } from "../model";

function explicitCoordinate(latitude: string, longitude: string): RouteRecommendationOrigin | undefined {
  if (!latitude.trim() || !longitude.trim()) return undefined;
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return undefined;
  // GPS is the existing explicit-coordinate input mode, not a claim of a measured track.
  return { latitude: lat, longitude: lon, source: "gps" };
}

/** Prefill from the form, without treating its service duration as travel time. */
export function buildFormPlannerOptions(form: FormState): Partial<RouteOptions> {
  const origin = explicitCoordinate(form.latitude, form.longitude);
  const arrival = form.arrivalCoordinates
    ? explicitCoordinate(String(form.arrivalCoordinates.latitude), String(form.arrivalCoordinates.longitude))
    : undefined;
  const volunteers = Number(form.volunteersCount);
  const validVolunteers = Number.isInteger(volunteers) && volunteers >= 1 && volunteers <= 100;
  const groupCount = form.organizationalRelations?.expectedTeamCount ?? form.operationalRoute?.plannerGroupCount;
  const start = normalizeClockTime(form.departureTime);
  const end = normalizeClockTime(form.eventEndTime);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(form.actionDate) ? form.actionDate : null;
  const routeTopology = form.routeTopology === "point_to_point" ? "open" : "loop";
  const inheritedOptions = { ...form.routePlannerOptions };
  if (!origin) delete inheritedOptions.startLocation;
  if (routeTopology !== "open" || !arrival) delete inheritedOptions.arrival;
  if (!date || !start) delete inheritedOptions.scheduledStartAt;
  if (!date || !start || !end || end <= start) delete inheritedOptions.scheduledEndAt;
  if (form.organizationalRelations?.expectedTeamCount !== undefined) {
    if (validVolunteers && groupCount && groupCount <= 12 && groupCount <= volunteers) {
      inheritedOptions.groupCount = groupCount;
    } else {
      delete inheritedOptions.groupCount;
    }
  }
  return {
    ...inheritedOptions,
    routeTopology,
    ...(origin ? { startLocation: { mode: "precise", label: form.departureLocationLabel.trim() || form.locationLabel.trim() || "Coordonnées du formulaire", origin } } : {}),
    ...(routeTopology === "open" && arrival ? { arrival } : {}),
    ...(validVolunteers ? { volunteers } : {}),
    ...(validVolunteers && groupCount && groupCount <= 12 && groupCount <= volunteers ? { groupCount } : {}),
    ...(date && start ? { scheduledStartAt: `${date}T${start}` } : {}),
    // Without an explicit next-day date, an earlier end must not be reinterpreted.
    ...(date && start && end && end > start ? { scheduledEndAt: `${date}T${end}` } : {}),
    ...(form.plannedObjective === "collecte_mégots" ? { pickupPreference: "cigarette_butts" as const }
      : form.plannedObjective === "action_mixte" ? { pickupPreference: "balanced" as const } : {}),
  };
}

function coordinateLabel(coordinate: [number, number]): string {
  return `${coordinate[0].toFixed(5)}, ${coordinate[1].toFixed(5)}`;
}

function sameCoordinate(coordinate: [number, number], latitude: string, longitude: string): boolean {
  const current = explicitCoordinate(latitude, longitude);
  return current !== undefined && current.latitude === coordinate[0] && current.longitude === coordinate[1];
}

/**
 * Prepare one atomic update for the canonical pre-action form. Server submission
 * still verifies the signed snapshot; this client check is not authentication.
 * Do not pass an already published action to this function.
 */
export function buildPlannerAttachmentUpdates(
  form: FormState,
  handoff: PlannerActionHandoff,
  actionId: string | null,
  now = Date.now(),
): Partial<FormState> | null {
  if (form.recordType !== "action" || (handoff.actionId ?? null) !== actionId) return null;
  const { operationalRoute: route, plannerProof, routeCalibrationContext: calibration } = handoff;
  if (!isOperationalRoute(route) || !route.routes.length || route.routes.some(({ geometry }) => geometry.coordinates.length < 2)) return null;
  if (!isRoutePlannerProofShape(plannerProof) || !Number.isFinite(now) || Date.parse(plannerProof.expiresAt) <= now || plannerProof.expiresAt !== handoff.expiresAt) return null;
  if (!isRouteCalibrationContext(calibration) || !calibration.plannerSnapshot) return null;
  if (!operationalRouteMatchesPlannerSnapshot(route, calibration.plannerSnapshot)) return null;

  const expectedTeams = form.organizationalRelations?.expectedTeamCount;
  if (expectedTeams && route.plannerGroupCount !== expectedTeams) return null;
  const prepared = handoff.preparationData;
  const plannedDate = prepared?.actionDate;
  const plannedDeparture = prepared?.departureTime;
  const plannedVolunteers = prepared?.volunteersExpected;
  // Core action context remains canonical. A conflicting plan must be recalculated
  // from that context, not erase an organizer's dates or volunteer composition.
  if (form.actionDate.trim() && plannedDate !== form.actionDate) return null;
  if (form.departureTime.trim() && normalizeClockTime(plannedDeparture) !== normalizeClockTime(form.departureTime)) return null;
  if (form.volunteersCount.trim() && plannedVolunteers !== Number(form.volunteersCount)) return null;

  const departure = route.zones.departure.coordinate;
  const arrival = route.zones.arrival.coordinate;
  const midpoint = route.zones.midpoint.coordinate;
  const open = route.routeTopology === "open";
  if (!departure || (open && !arrival)) return null;
  const departureLabel = sameCoordinate(departure, form.latitude, form.longitude) && form.departureLocationLabel.trim()
    ? form.departureLocationLabel
    : route.zones.departure.label?.trim() || coordinateLabel(departure);
  const arrivalLabel = open && arrival
    ? (form.arrivalCoordinates && form.arrivalCoordinates.latitude === arrival[0] && form.arrivalCoordinates.longitude === arrival[1] && form.arrivalLocationLabel.trim()
        ? form.arrivalLocationLabel : route.zones.arrival.label?.trim() || coordinateLabel(arrival))
    : "";
  return {
    operationalRoute: route,
    routeCalibrationContext: calibration,
    plannerProof,
    geometryMethod: "generator",
    interventionMode: isRouteInterventionMode(form.interventionMode?.mode) ? form.interventionMode : createActionInterventionMode("itinerary"),
    routeTopology: open ? "point_to_point" : "loop",
    latitude: String(departure[0]),
    longitude: String(departure[1]),
    departureLocationLabel: departureLabel,
    ...(!form.locationLabel.trim() || form.locationLabel === form.departureLocationLabel ? { locationLabel: departureLabel } : {}),
    arrivalLocationLabel: arrivalLabel,
    arrivalCoordinates: open && arrival ? { latitude: arrival[0], longitude: arrival[1] } : null,
    midRouteLocationLabel: route.zones.midpoint.label ?? "",
    midRouteCoordinates: midpoint ? { latitude: midpoint[0], longitude: midpoint[1] } : null,
    ...(!form.actionDate.trim() && plannedDate ? { actionDate: plannedDate } : {}),
    ...(!form.departureTime.trim() && plannedDeparture ? { departureTime: plannedDeparture } : {}),
    ...(!form.meetingTime.trim() && prepared?.meetingTime ? { meetingTime: prepared.meetingTime } : {}),
    ...(!form.volunteersCount.trim() && plannedVolunteers !== undefined ? { volunteersCount: String(plannedVolunteers) } : {}),
  };
}

export function attachPlannerRecommendation(
  form: FormState,
  handoff: PlannerActionHandoff,
  actionId: string | null,
  updateFields: (updates: Partial<FormState>) => void,
  now = Date.now(),
): boolean {
  const updates = buildPlannerAttachmentUpdates(form, handoff, actionId, now);
  if (!updates) return false;
  updateFields(updates);
  return true;
}
