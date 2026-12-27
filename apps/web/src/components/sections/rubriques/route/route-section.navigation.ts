import type { RoutePlanningMode } from "./route-types";

export function buildPlannerActionHref(actionId: string | null | undefined, planningMode: RoutePlanningMode): string {
  const params = new URLSearchParams({ from: "planner", panel: "itineraire" });
  if (actionId) params.set("actionId", actionId);
  if (planningMode.type === "event-centered") params.set("fromEventId", planningMode.eventId);
  return `/actions/new?${params.toString()}`;
}
