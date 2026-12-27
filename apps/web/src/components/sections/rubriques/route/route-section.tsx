"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useEffectiveAuthState } from "@/hooks/use-effective-auth-state";
import { useRouteData } from "./hooks/use-route-data";
import { deriveRouteSectionState } from "./route-section.model";
import { RouteSectionLayout } from "./route-section.layout";
import { useRouteSectionAttachment } from "./route-section.attachment";
import type { PlannerActionHandoff } from "@/lib/route/route-operational";
import type { RoutePlanningMode, RouteMultiRouteDisplayMode, RouteOptions } from "./route-types";
import type { RouteRiskHeatmapCategory } from "@/lib/route/route-risk-heatmap-contract";
import { buildPlannerActionHref as buildPlannerActionHrefImpl } from "./route-section.navigation";

export function buildPlannerActionHref(actionId: string | null | undefined, planningMode: RoutePlanningMode): string {
  return buildPlannerActionHrefImpl(actionId, planningMode);
}
export function RouteSection({ actionId, initialOptions, initialPlanningMode, onAttachRecommendation, onPlannerStateChange }: {
  actionId?: string | null;
  initialOptions?: Partial<RouteOptions>;
  initialPlanningMode?: RoutePlanningMode;
  onAttachRecommendation?: (handoff: PlannerActionHandoff) => boolean;
  onPlannerStateChange?: (options: RouteOptions, mode: RoutePlanningMode) => void;
} = {}) {
  const router = useRouter();
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [selectedGroupIndex, setSelectedGroupIndex] = useState<number | null>(null);
  const [multiRouteDisplayMode, setMultiRouteDisplayMode] = useState<RouteMultiRouteDisplayMode>("colors");
  const [riskHeatmapCategory, setRiskHeatmapCategory] = useState<RouteRiskHeatmapCategory>("mixed");
  const { isLoaded, isSignedIn } = useEffectiveAuthState();
  const routeData = useRouteData({ initialOptions, initialPlanningMode, persistDraft: !onAttachRecommendation });
  const { data, picks, fr, serviceMinutes, operationalTotalMinutes } = routeData;
  const derived = deriveRouteSectionState({ data, picks, selectedGroupIndex, fr, serviceMinutes, operationalTotalMinutes });
  const { attachmentResult, createActionFromRecommendation } = useRouteSectionAttachment({
    router,
    actionId,
    routeData,
    onAttachRecommendation,
    onPlannerStateChange,
  });
  return <RouteSectionLayout routeData={routeData} derived={derived} view={{ isLoaded, isSignedIn, selectedStopId, setSelectedStopId, selectedGroupIndex, setSelectedGroupIndex, multiRouteDisplayMode, setMultiRouteDisplayMode, riskHeatmapCategory, setRiskHeatmapCategory, attachmentResult, createActionFromRecommendation, onAttachRecommendation }} />;
}
