"use client";

import { useState } from "react";
import { RouteSection } from "@/components/sections/rubriques/route";
import { CmmButton } from "@/components/ui/cmm-button";
import type { PlannerActionHandoff } from "@/lib/route/route-operational";
import type { FormState } from "../model";
import { buildFormPlannerOptions } from "./planner-form-attachment";

export type ActionBeforeRoutePlannerContext = {
  form: FormState;
  actionId: string | null;
  onAttachRecommendation: (handoff: PlannerActionHandoff) => boolean;
  onRemoveRecommendation: () => void;
  onPlannerStateChange: (options: import("@/lib/route/route-response-contract").RouteOptions, mode: import("@/lib/route/route-planning-mode").RoutePlanningMode) => void;
};

export function ActionBeforeRoutePlanner({
  form, actionId, onAttachRecommendation, onRemoveRecommendation, onPlannerStateChange, linkedEventId, scope,
}: ActionBeforeRoutePlannerContext & { onPlannerStateChange: (options: import("@/lib/route/route-response-contract").RouteOptions, mode: import("@/lib/route/route-planning-mode").RoutePlanningMode) => void; linkedEventId?: string; scope: string }) {
  const [resetVersion, setResetVersion] = useState(0);
  const initialOptions = buildFormPlannerOptions(form);
  // Key only the canonical inputs, not the result: an old request cannot attach
  // after switching action, workspace, participant count, time or departure.
  const contextKey = JSON.stringify([
    scope, actionId, linkedEventId, resetVersion, form.actionDate, form.departureTime,
    form.eventStartTime, form.eventEndTime, form.durationMinutes, form.latitude, form.longitude,
    form.departureLocationLabel, form.arrivalCoordinates, form.routeTopology,
    form.volunteersCount, form.plannedObjective,
  ]);
  return <section aria-label="Parcours calculé" className="space-y-3">
    {form.operationalRoute ? <div className="flex flex-wrap items-center justify-between gap-2">
      <p role="status" className="text-sm font-semibold text-emerald-800">Parcours prévu rattaché au formulaire.</p>
      <CmmButton type="button" size="sm" onClick={() => {
        onRemoveRecommendation();
        setResetVersion((current) => current + 1);
      }}>Retirer le parcours calculé</CmmButton>
    </div> : null}
    <RouteSection key={contextKey} actionId={actionId} initialOptions={initialOptions}
    initialPlanningMode={linkedEventId ? { type: "event-centered", eventId: linkedEventId } : form.routePlanningMode ?? { type: "free" }}
    onPlannerStateChange={onPlannerStateChange}
      onAttachRecommendation={onAttachRecommendation} />
  </section>;
}
