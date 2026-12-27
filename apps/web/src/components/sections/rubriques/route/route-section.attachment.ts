"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { RouteOptions, RoutePlanningMode, RouteResponse } from "./route-types";
import { createOperationalRouteFromRecommendation, createPlannerActionPreparationData, type PlannerActionHandoff } from "@/lib/route/route-operational";
import { writePlannerActionHandoff } from "@/lib/route/route-action-handoff";
import { useRouteData } from "./hooks/use-route-data";
import { buildPlannerActionHref } from "./route-section.navigation";

export function buildRecommendationHandoff(result: RouteResponse, submittedOptions: RouteOptions, actionId?: string | null): PlannerActionHandoff {
  return {
    ...(actionId ? { actionId } : {}),
    operationalRoute: createOperationalRouteFromRecommendation(result),
    routeCalibrationContext: result.calibrationContext ?? null,
    plannerProof: result.plannerProof ?? null,
    preparationData: createPlannerActionPreparationData(result, submittedOptions),
    expiresAt: result.plannerProof?.expiresAt ?? new Date(0).toISOString(),
  };
}

export type RouteSectionData = ReturnType<typeof useRouteData>;

export function useRouteSectionAttachment({
  router,
  actionId,
  routeData,
  onAttachRecommendation,
  onPlannerStateChange,
}: {
  router: ReturnType<typeof useRouter>;
  actionId?: string | null;
  routeData: RouteSectionData;
  onAttachRecommendation?: (handoff: PlannerActionHandoff) => boolean;
  onPlannerStateChange?: (options: RouteOptions, mode: RoutePlanningMode) => void;
}) {
  const { options, planningMode, data, hasRoute } = routeData;
  const attemptedAttachment = useRef<RouteResponse | null>(null);
  const [attachmentResult, setAttachmentResult] = useState<{ data: RouteResponse; ok: boolean } | null>(null);
  const onPlannerStateChangeRef = useRef(onPlannerStateChange);
  useEffect(() => {
    onPlannerStateChangeRef.current = onPlannerStateChange;
  }, [onPlannerStateChange]);
  useEffect(() => {
    if (onPlannerStateChangeRef.current) onPlannerStateChangeRef.current(options, planningMode);
  }, [options, planningMode]);

  const createActionFromRecommendation = () => {
    const submission = routeData.resultSubmission;
    if (!data || !hasRoute || !submission || onAttachRecommendation) return;
    const ok = writePlannerActionHandoff(buildRecommendationHandoff(data, submission.options, actionId));
    setAttachmentResult({ data, ok });
    if (ok) router.push(buildPlannerActionHref(actionId, submission.planningMode));
  };

  useEffect(() => {
    const submission = routeData.resultSubmission;
    if (!onAttachRecommendation || !data || !hasRoute || !submission || attemptedAttachment.current === data) return;
    attemptedAttachment.current = data;
    const handoff = buildRecommendationHandoff(data, submission.options, actionId);
    setAttachmentResult({ data, ok: onAttachRecommendation(handoff) });
  }, [actionId, data, hasRoute, onAttachRecommendation, routeData.resultSubmission]);

  return { attachmentResult, createActionFromRecommendation };
}
