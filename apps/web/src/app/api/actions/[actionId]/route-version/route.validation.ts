import { buildActionRouteVersioning, type ActionRouteVersioning } from "@/lib/route/route-active-version";
import { hashRoutePlannerSnapshot } from "@/lib/route/route-planner-snapshot-hash";
import type { RoutePlannerSnapshot } from "@/lib/route/route-calibration-types";
import { balancedVolunteerCounts, validateRouteGroupInput } from "@/lib/route/route-group-partition";
import type { RoutePlanningMode, RouteTerritorialGuidedGroup } from "@/lib/route/route-planning-mode";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function structurallyEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => structurallyEqual(value, right[index]));
  }
  if (!isRecord(left) || !isRecord(right)) return false;

  const leftKeys = Object.keys(left).filter((key) => left[key] !== undefined).sort();
  const rightKeys = Object.keys(right).filter((key) => right[key] !== undefined).sort();
  return leftKeys.length === rightKeys.length &&
    leftKeys.every((key, index) => key === rightKeys[index] &&
      structurallyEqual(left[key], right[key]));
}

function guidedModeStructure(mode: Extract<RoutePlanningMode, { type: "territorial-guided" }>) {
  return {
    type: mode.type,
    version: mode.version,
    groups: mode.groups.map((group) => {
      const structuralGroup: RouteTerritorialGuidedGroup = { ...group };
      delete structuralGroup.volunteerCount;
      return structuralGroup;
    }),
    budget: "budget" in mode ? mode.budget : undefined,
  };
}

function hasDeterministicGuidedVolunteerCounts(
  counts: readonly (number | undefined)[],
  volunteers: number,
  groupCount: number,
): boolean {
  let expectedCounts: number[];
  try {
    expectedCounts = balancedVolunteerCounts(volunteers, groupCount);
  } catch {
    return false;
  }
  return counts.length === groupCount && counts.every((count, index) =>
    Number.isInteger(count) && count === expectedCounts[index],
  ) && counts.reduce<number>((total, count) => total + (count ?? 0), 0) === volunteers;
}

function guidedVolunteerCountsChanged(
  currentCounts: readonly (number | undefined)[],
  nextCounts: readonly (number | undefined)[],
): boolean | null {
  const currentComplete = currentCounts.length > 0 && currentCounts.every((count) => count !== undefined);
  const nextComplete = nextCounts.length > 0 && nextCounts.every((count) => count !== undefined);
  if (currentComplete && nextComplete) {
    return currentCounts.some((count, index) => count !== nextCounts[index]);
  }
  if (currentCounts.every((count) => count === undefined) && nextCounts.every((count) => count === undefined)) {
    return false;
  }
  return null;
}

function guidedRouteParametersMatchActiveVersion(
  current: ActionRouteVersioning["active"]["calculation"]["parameters"],
  next: RoutePlannerSnapshot["parameters"],
  nextGuidedGroupCounts: readonly (number | undefined)[],
): boolean {
  const currentMode = current.planningMode;
  const nextMode = next.planningMode;
  if (currentMode.type !== "territorial-guided" || nextMode.type !== "territorial-guided") {
    return false;
  }
  if (
    current.groupCount !== next.groupCount ||
    currentMode.groups.length !== current.groupCount ||
    nextMode.groups.length !== next.groupCount ||
    !structurallyEqual(guidedModeStructure(currentMode), guidedModeStructure(nextMode))
  ) {
    return false;
  }

  if (!structurallyEqual({
    ...current,
    planningMode: undefined,
    volunteers: undefined,
    groupCount: undefined,
    origin: { ...current.origin, source: undefined },
  }, {
    ...next,
    planningMode: undefined,
    volunteers: undefined,
    groupCount: undefined,
    origin: { ...next.origin, source: undefined },
  })) {
    return false;
  }

  const nextModeCounts = nextMode.groups.map(({ volunteerCount }) => volunteerCount);
  const currentModeCounts = currentMode.groups.map(({ volunteerCount }) => volunteerCount);
  const hasAnyNextCount = nextGuidedGroupCounts.some((count) => count !== undefined);
  const hasCompleteNextCounts = nextGuidedGroupCounts.length > 0 && nextGuidedGroupCounts.every((count) => count !== undefined);
  const hasCompleteCurrentModeCounts = currentModeCounts.every((count) => count !== undefined);
  const hasCompleteNextModeCounts = nextModeCounts.every((count) => count !== undefined);
  if (currentMode.version === "route-territorial-guided-v2" &&
    (!hasCompleteCurrentModeCounts || !hasCompleteNextModeCounts)) {
    return false;
  }
  if (hasAnyNextCount && !hasCompleteNextCounts) return false;
  if (current.volunteers !== next.volunteers && !hasCompleteNextCounts) return false;
  return true;
}

function guidedRouteCountEvidenceMatches(
  current: ActionRouteVersioning["active"]["calculation"]["parameters"],
  next: RoutePlannerSnapshot["parameters"],
  confirmedParticipants: number | null,
  currentCounts: readonly (number | undefined)[],
  nextCounts: readonly (number | undefined)[],
) {
  const countsChanged = guidedVolunteerCountsChanged(currentCounts, nextCounts);
  if (countsChanged === null || (countsChanged && confirmedParticipants === null)) return false;
  const hasCountEvidence = currentCounts.some((count) => count !== undefined)
    || nextCounts.some((count) => count !== undefined);
  if (!countsChanged && !hasCountEvidence && current.volunteers !== next.volunteers) return false;
  if (countsChanged && !hasDeterministicGuidedVolunteerCounts(nextCounts, next.volunteers, next.groupCount)) return false;
  return confirmedParticipants !== null || (current.volunteers === next.volunteers && current.groupCount === next.groupCount);
}

export function routeParametersMatchActiveVersion(
  current: ActionRouteVersioning["active"]["calculation"]["parameters"],
  next: RoutePlannerSnapshot["parameters"],
  confirmedParticipants: number | null,
  currentGuidedGroupCounts: readonly (number | undefined)[],
  nextGuidedGroupCounts: readonly (number | undefined)[],
): boolean {
  if (confirmedParticipants !== null && next.volunteers !== confirmedParticipants) {
    return false;
  }
  try {
    validateRouteGroupInput(next.volunteers, next.groupCount);
  } catch {
    return false;
  }
  if (current.planningMode.type === "territorial-guided" ||
    next.planningMode.type === "territorial-guided") {
    return guidedRouteParametersMatchActiveVersion(current, next, nextGuidedGroupCounts)
      && guidedRouteCountEvidenceMatches(current, next, confirmedParticipants, currentGuidedGroupCounts, nextGuidedGroupCounts);
  }
  return structurallyEqual({
    ...current,
    volunteers: undefined,
    groupCount: undefined,
    origin: { ...current.origin, source: undefined },
  }, {
    ...next,
    volunteers: undefined,
    groupCount: undefined,
    origin: { ...next.origin, source: undefined },
  }) && (confirmedParticipants !== null || (
    current.volunteers === next.volunteers && current.groupCount === next.groupCount
  ));
}

export function initialVersioning(current: {
  preparation_data: {
    routeCalibrationContext?: { plannerSnapshot?: Parameters<typeof buildActionRouteVersioning>[0]["snapshot"] };
    operationalRoute?: Parameters<typeof buildActionRouteVersioning>[0]["operationalRoute"];
  } | null;
  created_by_clerk_id: string;
}): ActionRouteVersioning | null {
  const snapshot = current.preparation_data?.routeCalibrationContext?.plannerSnapshot;
  const operationalRoute = current.preparation_data?.operationalRoute;
  if (!snapshot || !operationalRoute) return null;
  return buildActionRouteVersioning({
    snapshot,
    operationalRoute,
    appliedAt: snapshot.generatedAt,
    appliedByUserId: current.created_by_clerk_id,
    snapshotHash: hashRoutePlannerSnapshot(snapshot),
  });
}
