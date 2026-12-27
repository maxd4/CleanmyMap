import type { RouteRecentCleaningCooldownAudit } from "@/lib/route/route-recent-cleaning-cooldown";

export const completeSourceHealth = {
  partial: false,
  failedSources: [],
  availableSources: ["spots"],
  warnings: [],
};

export const emptyRecentCleaningHistory = {
  routes: [],
  sourceStatus: "available" as const,
  sourceRouteCount: 0,
};

export const recentCleaningAsOf = "2026-12-27T00:00:00.000Z";

export const emptyRecentCleaningAudit = {
  ruleVersion: "recent-cleaning-cooldown-v1",
  cooldownDays: 30,
  matchRadiusMeters: 20,
  priorityMultiplier: 0.25,
  sourceStatus: "available",
  sourceRouteCount: 0,
  decisions: [],
} satisfies RouteRecentCleaningCooldownAudit;

export function routeGeometry(mode: "network" | "fallback" = "network") {
  return {
    isLoop: true,
    origin: [48.85, 2.35] as [number, number],
    returnLeg: { fromStopIndex: 1, toStopIndex: 2, distanceKm: 0.8, estimatedMinutes: 4 },
    coordinates: [],
    distanceKm: mode === "network" ? 2 : 1,
    durationMinutes: mode === "network" ? 12 : 8,
    legs: [],
    provider: mode === "network" ? "fossgis-osrm" : "none",
    profile: mode === "network" ? "foot" : null,
    mode,
    estimated: mode === "fallback",
  };
}
