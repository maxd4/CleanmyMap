export const ROUTE_RECENT_CLEANING_COOLDOWN_VERSION =
  "recent-cleaning-cooldown-v1" as const;
export const ROUTE_RECENT_CLEANING_COOLDOWN_DAYS = 30;
export const ROUTE_RECENT_CLEANING_MATCH_RADIUS_METERS = 20;
export const ROUTE_RECENT_CLEANING_PRIORITY_MULTIPLIER = 0.25;
const UTC_CALENDAR_DAY_MS = 86_400_000;

export type RouteRecentCleaningRoute = {
  actionDate: string;
  segments: readonly (readonly (readonly [number, number])[])[];
};

export type RouteRecentCleaningCooldownSourceStatus =
  | "available"
  | "partial"
  | "unavailable";

export type RouteRecentCleaningCooldownOutcome =
  | "recently_cleaned_within_cooldown"
  | "observation_overrode_cooldown"
  | "outside_cooldown_window"
  | "no_matching_completed_route"
  | "source_incomplete"
  | "source_unavailable";

export type RouteRecentCleaningCooldownDecision = {
  ruleVersion: typeof ROUTE_RECENT_CLEANING_COOLDOWN_VERSION;
  cooldownDays: typeof ROUTE_RECENT_CLEANING_COOLDOWN_DAYS;
  matchRadiusMeters: typeof ROUTE_RECENT_CLEANING_MATCH_RADIUS_METERS;
  priorityMultiplier: typeof ROUTE_RECENT_CLEANING_PRIORITY_MULTIPLIER;
  sourceStatus: RouteRecentCleaningCooldownSourceStatus;
  outcome: RouteRecentCleaningCooldownOutcome;
  actionDate: string | null;
  observedAt: string | null;
  matchDistanceMeters: number | null;
};

export type RouteRecentCleaningCooldownCandidate = {
  id: string;
  latitude: number;
  longitude: number;
  score?: number;
  finalPlannerContribution?: number;
  family: "observed" | "predicted";
  evidence?: { family: "observed" | "predicted"; observedAt?: string };
};

export type RouteRecentCleaningCooldownAudit = {
  ruleVersion: typeof ROUTE_RECENT_CLEANING_COOLDOWN_VERSION;
  cooldownDays: typeof ROUTE_RECENT_CLEANING_COOLDOWN_DAYS;
  matchRadiusMeters: typeof ROUTE_RECENT_CLEANING_MATCH_RADIUS_METERS;
  priorityMultiplier: typeof ROUTE_RECENT_CLEANING_PRIORITY_MULTIPLIER;
  sourceStatus: RouteRecentCleaningCooldownSourceStatus;
  sourceRouteCount: number;
  decisions: Array<{ candidateId: string } & RouteRecentCleaningCooldownDecision>;
};

type Coordinate = readonly [latitude: number, longitude: number];

function parseIsoDate(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value
    ? parsed
    : null;
}

function pointToSegmentDistanceMeters(
  point: Coordinate,
  start: Coordinate,
  end: Coordinate,
): number {
  const latitudeScale = 111_320;
  const longitudeScale = latitudeScale * Math.cos((point[0] * Math.PI) / 180);
  const px = point[1] * longitudeScale;
  const py = point[0] * latitudeScale;
  const sx = start[1] * longitudeScale;
  const sy = start[0] * latitudeScale;
  const ex = end[1] * longitudeScale;
  const ey = end[0] * latitudeScale;
  const dx = ex - sx;
  const dy = ey - sy;
  const lengthSquared = dx * dx + dy * dy;
  const projection = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((px - sx) * dx + (py - sy) * dy) / lengthSquared));
  return Math.hypot(px - sx - projection * dx, py - sy - projection * dy);
}

function distanceToRouteMeters(
  point: Coordinate,
  route: RouteRecentCleaningRoute,
): number {
  let minimum = Number.POSITIVE_INFINITY;
  for (const segment of route.segments) {
    if (segment.length === 1) {
      minimum = Math.min(minimum, pointToSegmentDistanceMeters(point, segment[0]!, segment[0]!));
      continue;
    }
    for (let index = 1; index < segment.length; index += 1) {
      minimum = Math.min(
        minimum,
        pointToSegmentDistanceMeters(point, segment[index - 1]!, segment[index]!),
      );
    }
  }
  return minimum;
}

function isValidCoordinate(candidate: RouteRecentCleaningCooldownCandidate): boolean {
  return Number.isFinite(candidate.latitude) && candidate.latitude >= -90 && candidate.latitude <= 90 &&
    Number.isFinite(candidate.longitude) && candidate.longitude >= -180 && candidate.longitude <= 180;
}

function decisionForCandidate(params: {
  candidate: RouteRecentCleaningCooldownCandidate;
  routes: readonly RouteRecentCleaningRoute[];
  asOf: string;
  sourceStatus: RouteRecentCleaningCooldownSourceStatus;
}): RouteRecentCleaningCooldownDecision {
  const base = {
    ruleVersion: ROUTE_RECENT_CLEANING_COOLDOWN_VERSION,
    cooldownDays: ROUTE_RECENT_CLEANING_COOLDOWN_DAYS,
    matchRadiusMeters: ROUTE_RECENT_CLEANING_MATCH_RADIUS_METERS,
    priorityMultiplier: ROUTE_RECENT_CLEANING_PRIORITY_MULTIPLIER,
    sourceStatus: params.sourceStatus,
  } as const;
  if (params.sourceStatus === "unavailable") {
    return { ...base, outcome: "source_unavailable", actionDate: null, observedAt: null, matchDistanceMeters: null };
  }

  const asOfMs = Date.parse(params.asOf);
  if (!Number.isFinite(asOfMs) || !isValidCoordinate(params.candidate)) {
    return { ...base, outcome: "no_matching_completed_route", actionDate: null, observedAt: null, matchDistanceMeters: null };
  }

  const matches = params.routes.flatMap((route) => {
    const actionMs = parseIsoDate(route.actionDate);
    if (actionMs === null || actionMs > asOfMs || route.segments.length === 0) return [];
    const distanceMeters = distanceToRouteMeters(
      [params.candidate.latitude, params.candidate.longitude],
      route,
    );
    return distanceMeters <= ROUTE_RECENT_CLEANING_MATCH_RADIUS_METERS
      ? [{ actionDate: route.actionDate, actionMs, distanceMeters }]
      : [];
  }).sort((left, right) => right.actionMs - left.actionMs || left.distanceMeters - right.distanceMeters);
  const latestMatch = matches[0];
  if (!latestMatch) {
    return {
      ...base,
      outcome: params.sourceStatus === "partial" ? "source_incomplete" : "no_matching_completed_route",
      actionDate: null,
      observedAt: null,
      matchDistanceMeters: null,
    };
  }

  const ageDays = (asOfMs - latestMatch.actionMs) / 86_400_000;
  if (ageDays >= ROUTE_RECENT_CLEANING_COOLDOWN_DAYS) {
    return {
      ...base,
      outcome: "outside_cooldown_window",
      actionDate: latestMatch.actionDate,
      observedAt: null,
      matchDistanceMeters: Number(latestMatch.distanceMeters.toFixed(1)),
    };
  }

  const observedAt = params.candidate.family === "observed" &&
      params.candidate.evidence?.family === "observed"
    ? params.candidate.evidence.observedAt ?? null
    : null;
  const observedAtMs = observedAt ? Date.parse(observedAt) : Number.NaN;
  if (
    Number.isFinite(observedAtMs) &&
    observedAtMs >= latestMatch.actionMs + UTC_CALENDAR_DAY_MS
  ) {
    return {
      ...base,
      outcome: "observation_overrode_cooldown",
      actionDate: latestMatch.actionDate,
      observedAt,
      matchDistanceMeters: Number(latestMatch.distanceMeters.toFixed(1)),
    };
  }

  return {
    ...base,
    outcome: "recently_cleaned_within_cooldown",
    actionDate: latestMatch.actionDate,
    observedAt: null,
    matchDistanceMeters: Number(latestMatch.distanceMeters.toFixed(1)),
  };
}

export function applyRouteRecentCleaningCooldown<
  T extends RouteRecentCleaningCooldownCandidate,
>(params: {
  candidates: readonly T[];
  routes: readonly RouteRecentCleaningRoute[];
  asOf: string;
  sourceStatus: RouteRecentCleaningCooldownSourceStatus;
}): {
  candidates: Array<T & { recentCleaningCooldown: RouteRecentCleaningCooldownDecision }>;
  audit: RouteRecentCleaningCooldownAudit;
} {
  const decisions = params.candidates.map((candidate) => ({
    candidateId: candidate.id,
    ...decisionForCandidate({
      candidate,
      routes: params.routes,
      asOf: params.asOf,
      sourceStatus: params.sourceStatus,
    }),
  }));
  return {
    candidates: params.candidates.map((candidate, index) => {
      const decision = decisions[index]!;
      const multiplier = decision.outcome === "recently_cleaned_within_cooldown"
        ? ROUTE_RECENT_CLEANING_PRIORITY_MULTIPLIER
        : 1;
      return {
        ...candidate,
        ...(typeof candidate.score === "number" ? { score: candidate.score * multiplier } : {}),
        ...(typeof candidate.finalPlannerContribution === "number"
          ? { finalPlannerContribution: candidate.finalPlannerContribution * multiplier }
          : {}),
        recentCleaningCooldown: decision,
      };
    }),
    audit: {
      ruleVersion: ROUTE_RECENT_CLEANING_COOLDOWN_VERSION,
      cooldownDays: ROUTE_RECENT_CLEANING_COOLDOWN_DAYS,
      matchRadiusMeters: ROUTE_RECENT_CLEANING_MATCH_RADIUS_METERS,
      priorityMultiplier: ROUTE_RECENT_CLEANING_PRIORITY_MULTIPLIER,
      sourceStatus: params.sourceStatus,
      sourceRouteCount: params.routes.length,
      decisions,
    },
  };
}
