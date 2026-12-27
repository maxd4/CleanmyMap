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

function resolveValidGroupCount(form: FormState, volunteers: number, validVolunteers: boolean): number | undefined {
  const groupCount = form.organizationalRelations?.expectedTeamCount ?? form.operationalRoute?.plannerGroupCount;
  return validVolunteers && groupCount && groupCount <= 12 && groupCount <= volunteers ? groupCount : undefined;
}

function resolveScheduleOptions(form: FormState) {
  const start = normalizeClockTime(form.departureTime);
  const end = normalizeClockTime(form.eventEndTime);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(form.actionDate) ? form.actionDate : null;
  return {
    scheduledStartAt: date && start ? `${date}T${start}` : undefined,
    scheduledEndAt: date && start && end && end > start ? `${date}T${end}` : undefined,
  };
}

function pruneInheritedPlannerOptions(
  form: FormState,
  origin: RouteRecommendationOrigin | undefined,
  arrival: RouteRecommendationOrigin | undefined,
  routeTopology: "open" | "loop",
  schedule: ReturnType<typeof resolveScheduleOptions>,
  groupCount: number | undefined,
): Partial<RouteOptions> {
  const inherited = { ...form.routePlannerOptions };
  if (!origin) delete inherited.startLocation;
  if (routeTopology !== "open" || !arrival) delete inherited.arrival;
  if (!schedule.scheduledStartAt) delete inherited.scheduledStartAt;
  if (!schedule.scheduledEndAt) delete inherited.scheduledEndAt;
  if (form.organizationalRelations?.expectedTeamCount !== undefined) {
    if (groupCount) inherited.groupCount = groupCount;
    else delete inherited.groupCount;
  }
  return inherited;
}

function resolvePickupPreference(form: FormState): "cigarette_butts" | "balanced" | undefined {
  if (form.plannedObjective === "collecte_mégots") return "cigarette_butts";
  if (form.plannedObjective === "action_mixte") return "balanced";
  return undefined;
}

/** Prefill from the form, without treating its service duration as travel time. */
export function buildFormPlannerOptions(form: FormState): Partial<RouteOptions> {
  const origin = explicitCoordinate(form.latitude, form.longitude);
  const arrival = form.arrivalCoordinates
    ? explicitCoordinate(String(form.arrivalCoordinates.latitude), String(form.arrivalCoordinates.longitude))
    : undefined;
  const volunteers = Number(form.volunteersCount);
  const validVolunteers = Number.isInteger(volunteers) && volunteers >= 1 && volunteers <= 100;
  const groupCount = resolveValidGroupCount(form, volunteers, validVolunteers);
  const schedule = resolveScheduleOptions(form);
  const routeTopology = form.routeTopology === "point_to_point" ? "open" : "loop";
  const inheritedOptions = pruneInheritedPlannerOptions(form, origin, arrival, routeTopology, schedule, groupCount);
  const pickupPreference = resolvePickupPreference(form);
  return {
    ...inheritedOptions,
    routeTopology,
    ...(origin ? { startLocation: { mode: "precise", label: form.departureLocationLabel.trim() || form.locationLabel.trim() || "Coordonnées du formulaire", origin } } : {}),
    ...(routeTopology === "open" && arrival ? { arrival } : {}),
    ...(validVolunteers ? { volunteers } : {}),
    ...(groupCount ? { groupCount } : {}),
    ...(schedule.scheduledStartAt ? { scheduledStartAt: schedule.scheduledStartAt } : {}),
    // Without an explicit next-day date, an earlier end must not be reinterpreted.
    ...(schedule.scheduledEndAt ? { scheduledEndAt: schedule.scheduledEndAt } : {}),
    ...(pickupPreference ? { pickupPreference } : {}),
  };
}

function coordinateLabel(coordinate: [number, number]): string {
  return `${coordinate[0].toFixed(5)}, ${coordinate[1].toFixed(5)}`;
}

function sameCoordinate(coordinate: [number, number], latitude: string, longitude: string): boolean {
  const current = explicitCoordinate(latitude, longitude);
  return current !== undefined && current.latitude === coordinate[0] && current.longitude === coordinate[1];
}

function hasValidPlannerProof(handoff: PlannerActionHandoff, now: number): boolean {
  return isRoutePlannerProofShape(handoff.plannerProof)
    && Number.isFinite(now)
    && Date.parse(handoff.plannerProof.expiresAt) > now
    && handoff.plannerProof.expiresAt === handoff.expiresAt;
}

function hasValidRouteGeometry(handoff: PlannerActionHandoff): boolean {
  return isOperationalRoute(handoff.operationalRoute)
    && handoff.operationalRoute.routes.length > 0
    && handoff.operationalRoute.routes.every(({ geometry }) => geometry.coordinates.length >= 2);
}

function matchesCanonicalPlannerContext(
  form: FormState,
  handoff: PlannerActionHandoff,
): boolean {
  if (!isRouteCalibrationContext(handoff.routeCalibrationContext)
    || !handoff.routeCalibrationContext.plannerSnapshot
    || !operationalRouteMatchesPlannerSnapshot(handoff.operationalRoute, handoff.routeCalibrationContext.plannerSnapshot)) {
    return false;
  }
  const expectedTeams = form.organizationalRelations?.expectedTeamCount;
  if (expectedTeams && handoff.operationalRoute.plannerGroupCount !== expectedTeams) return false;
  const prepared = handoff.preparationData;
  if (form.actionDate.trim() && prepared?.actionDate !== form.actionDate) return false;
  if (form.departureTime.trim() && normalizeClockTime(prepared?.departureTime) !== normalizeClockTime(form.departureTime)) return false;
  return !form.volunteersCount.trim() || prepared?.volunteersExpected === Number(form.volunteersCount);
}

function hasCompatiblePreparationContext(form: FormState, handoff: PlannerActionHandoff, actionId: string | null, now: number): boolean {
  return form.recordType === "action"
    && (handoff.actionId ?? null) === actionId
    && hasValidRouteGeometry(handoff)
    && hasValidPlannerProof(handoff, now)
    && matchesCanonicalPlannerContext(form, handoff);
}

function resolveRouteAttachmentCoordinates(
  form: FormState,
  route: PlannerActionHandoff["operationalRoute"],
) {
  const departure = route.zones.departure.coordinate;
  const arrival = route.zones.arrival.coordinate;
  const midpoint = route.zones.midpoint.coordinate;
  const isOpenRoute = route.routeTopology === "open";
  if (!departure || (isOpenRoute && !arrival)) return null;
  const departureLabel = sameCoordinate(departure, form.latitude, form.longitude) && form.departureLocationLabel.trim()
    ? form.departureLocationLabel
    : route.zones.departure.label?.trim() || coordinateLabel(departure);
  const arrivalLabel = isOpenRoute && arrival
    ? (form.arrivalCoordinates && form.arrivalCoordinates.latitude === arrival[0] && form.arrivalCoordinates.longitude === arrival[1] && form.arrivalLocationLabel.trim()
        ? form.arrivalLocationLabel : route.zones.arrival.label?.trim() || coordinateLabel(arrival))
    : "";
  return { departure, arrival, midpoint, isOpenRoute, departureLabel, arrivalLabel };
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
  if (!hasCompatiblePreparationContext(form, handoff, actionId, now)) return null;
  const { operationalRoute: route, plannerProof, routeCalibrationContext: calibration } = handoff;
  const { actionDate: plannedDate, departureTime: plannedDeparture, volunteersExpected: plannedVolunteers } = handoff.preparationData ?? {};
  // Core action context remains canonical. A conflicting plan must be recalculated
  // from that context, not erase an organizer's dates or volunteer composition.
  const coordinates = resolveRouteAttachmentCoordinates(form, route);
  if (!coordinates) return null;
  const { departure, arrival, midpoint, isOpenRoute: open, departureLabel, arrivalLabel } = coordinates;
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
    ...(!form.meetingTime.trim() && handoff.preparationData?.meetingTime ? { meetingTime: handoff.preparationData.meetingTime } : {}),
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
