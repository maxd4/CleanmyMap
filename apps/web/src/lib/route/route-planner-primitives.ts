import { isVolunteerRouteEligible } from "@/lib/actions/trash-spotter-actionable-candidates";
import { haversineDistanceKm } from "@/lib/geo/geodesic-distance";
import type { RoutePlannerCandidate } from "./route-planner";

function isPlannerSafetyExcluded(
  candidate: RoutePlannerCandidate,
  options: { allowUnknownPredictedSafety?: boolean } = {},
): boolean {
  return candidate.volunteerSafety?.status === "excluded" ||
    (candidate.family === "predicted" &&
      candidate.volunteerSafety !== undefined &&
      candidate.volunteerSafety.status !== "safe" &&
      !(options.allowUnknownPredictedSafety && candidate.volunteerSafety.status === "unknown"));
}

/** Shared server-side eligibility gate used by single- and multi-group planning. */
export function isRoutePlannerCandidateEligible(
  candidate: RoutePlannerCandidate,
  options: { allowUnknownPredictedSafety?: boolean } = {},
): boolean {
  return !isPlannerSafetyExcluded(candidate, options) &&
    (candidate.family === "predicted" || isVolunteerRouteEligible(candidate));
}

export function routeDistanceKm(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
): number {
  return haversineDistanceKm(
    [from.latitude, from.longitude],
    [to.latitude, to.longitude],
  );
}
