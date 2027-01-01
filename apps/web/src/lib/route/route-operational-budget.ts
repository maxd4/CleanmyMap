import {
  estimateRouteCleanupDuration,
  type RouteCalibrationContext,
  type RouteCleanupDurationEstimate,
  type RouteCalibrationStatus,
} from "./route-calibration";
import {
  ROUTE_OPERATIONAL_BUDGET_CONTRACT_VERSION,
  ROUTE_ORGANIZATION_MARGIN_MINUTES,
} from "./route-operational-budget-contract";
import {
  plannerWeatherOperationalAssessment,
  type PlannerWeatherContext,
} from "@/lib/weather/planner-weather";
import type { WeatherRiskLevel } from "@/lib/weather/ops-weather";

export {
  ROUTE_OPERATIONAL_BUDGET_CONTRACT_VERSION,
  ROUTE_ORGANIZATION_MARGIN_MINUTES,
  isRouteOperationalBudget,
} from "./route-operational-budget-contract";

export type RouteOperationalBudget = {
  contractVersion: typeof ROUTE_OPERATIONAL_BUDGET_CONTRACT_VERSION;
  travelMinutes: number | null;
  /** Future duration model output: walking + collection + sorting + weighing. */
  actionMinutes: number | null;
  eventBudgetMinutes: number | null;
  actionBudgetMinutes: number | null;
  organizationMarginMinutes: typeof ROUTE_ORGANIZATION_MARGIN_MINUTES;
  /** Legacy read compatibility alias for actionMinutes. */
  serviceMinutes: number | null;
  /** Diagnostic model uncertainty; never added to totalMinutes. */
  uncertaintyReserveMinutes: number | null;
  /** actionMinutes + organizationMarginMinutes. */
  totalMinutes: number | null;
  withinBudget: boolean | null;
  calibrationStatus: RouteCalibrationStatus;
  durationModelVersion: string;
  durationReason: string;
  durationProvenance: RouteCleanupDurationEstimate["provenance"];
  weather: RouteWeatherBudgetEffect;
};

type RouteWeatherBudgetEffect = {
  status: "not_provided" | "nominal" | "limited" | "fallback";
  riskLevel: WeatherRiskLevel | null;
  reasons: string[];
  ruleVersion: string | null;
  ruleSource: string | null;
  operationalLimitMinutes: number | null;
  eventBudgetBeforeWeatherMinutes: number | null;
  weatherLimitedEventMinutes: number | null;
};

type RouteOperationalBudgetEstimator = (input: {
  context: RouteCalibrationContext;
  travelMinutes?: number | null;
}) => RouteCleanupDurationEstimate;

export type RouteOperationalBudgetDependency = {
  estimateDuration: RouteOperationalBudgetEstimator;
  generatedAt?: string;
};

function normalizeBudgetMinutes(value: number | null | undefined): number | null {
  return finiteNonNegative(value) ? round(value) : null;
}

function resolveWeatherBudgetEffect(
  budgetMinutes: number | null | undefined,
  assessment: ReturnType<typeof plannerWeatherOperationalAssessment>,
) {
  const eventBudgetBeforeWeatherMinutes = normalizeBudgetMinutes(budgetMinutes);
  const operationalLimitMinutes = normalizeBudgetMinutes(assessment?.operationalLimitMinutes);
  const weatherLimitedEventMinutes = eventBudgetBeforeWeatherMinutes === null
    ? null
    : Math.min(eventBudgetBeforeWeatherMinutes, operationalLimitMinutes ?? eventBudgetBeforeWeatherMinutes);
  return {
    eventBudgetMinutes: weatherLimitedEventMinutes,
    actionBudgetMinutes: weatherLimitedEventMinutes === null
      ? null
      : Math.max(0, weatherLimitedEventMinutes - ROUTE_ORGANIZATION_MARGIN_MINUTES),
    weather: {
      status: assessment?.status ?? "not_provided",
      riskLevel: assessment?.riskLevel ?? null,
      reasons: assessment?.reasons ?? [],
      ruleVersion: assessment?.ruleVersion ?? null,
      ruleSource: assessment?.ruleSource ?? null,
      operationalLimitMinutes,
      eventBudgetBeforeWeatherMinutes,
      weatherLimitedEventMinutes,
    } satisfies RouteWeatherBudgetEffect,
  };
}

function resolveDurationEstimate(
  context: RouteCalibrationContext | null | undefined,
  travelMinutes: number | null,
  dependency: RouteOperationalBudgetDependency | null | undefined,
): RouteCleanupDurationEstimate {
  if (!context) return unavailableDurationEstimate();
  return dependency
    ? dependency.estimateDuration({ context, travelMinutes })
    : estimateRouteCleanupDuration({ context });
}

export function buildRouteOperationalBudget(input: {
  travelMinutes: number | null;
  calibrationContext?: RouteCalibrationContext | null;
  /** Existing transport field now carries the total user event slot. */
  budgetMinutes?: number | null;
  durationDependency?: RouteOperationalBudgetDependency | null;
  weatherContext?: PlannerWeatherContext | null;
}): RouteOperationalBudget {
  const travelMinutes = normalizeBudgetMinutes(input.travelMinutes);
  const weatherAssessment = plannerWeatherOperationalAssessment(input.weatherContext);
  const weatherBudget = resolveWeatherBudgetEffect(input.budgetMinutes, weatherAssessment);
  const durationEstimate = resolveDurationEstimate(input.calibrationContext, travelMinutes, input.durationDependency);
  const actionMinutes = normalizeBudgetMinutes(durationEstimate.minutes);
  const uncertaintyReserveMinutes = normalizeBudgetMinutes(durationEstimate.uncertaintyMinutes);
  const totalMinutes = actionMinutes !== null
      ? round(actionMinutes + ROUTE_ORGANIZATION_MARGIN_MINUTES)
      : null;

  return {
    contractVersion: ROUTE_OPERATIONAL_BUDGET_CONTRACT_VERSION,
    travelMinutes,
    actionMinutes,
    eventBudgetMinutes: weatherBudget.eventBudgetMinutes,
    actionBudgetMinutes: weatherBudget.actionBudgetMinutes,
    organizationMarginMinutes: ROUTE_ORGANIZATION_MARGIN_MINUTES,
    serviceMinutes: actionMinutes,
    uncertaintyReserveMinutes,
    totalMinutes,
    withinBudget:
      actionMinutes === null || weatherBudget.actionBudgetMinutes === null
        ? null
        : actionMinutes <= weatherBudget.actionBudgetMinutes,
    calibrationStatus:
      totalMinutes === null ? "data_insufficient" : durationEstimate.calibrationStatus,
    durationModelVersion: durationEstimate.modelVersion,
    durationReason: durationEstimate.reason,
    durationProvenance: durationEstimate.provenance,
    weather: weatherBudget.weather,
  };
}

function unavailableDurationEstimate(): RouteCleanupDurationEstimate {
  return estimateRouteCleanupDuration({ context: null });
}

function finiteNonNegative(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function round(value: number): number {
  return Number(value.toFixed(2));
}
