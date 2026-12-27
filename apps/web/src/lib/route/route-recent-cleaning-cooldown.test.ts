import { describe, expect, it } from "vitest";
import {
  applyRouteRecentCleaningCooldown,
  type RouteRecentCleaningRoute,
} from "./route-recent-cleaning-cooldown";

const route: RouteRecentCleaningRoute = {
  actionDate: "2026-12-17",
  segments: [[[48.8566, 2.3522], [48.8566, 2.3622]]],
};
const candidate = (id: string, longitude: number, family: "observed" | "predicted" = "predicted", observedAt?: string) => ({
  id,
  latitude: 48.8566,
  longitude,
  score: 100,
  family,
  ...(family === "observed" ? { evidence: { family: "observed" as const, observedAt } } : {}),
});

describe("applyRouteRecentCleaningCooldown", () => {
  it("de-prioritizes a target near a recent completed route and leaves an uncovered route untouched", () => {
    const result = applyRouteRecentCleaningCooldown({
      candidates: [candidate("covered", 2.3572), candidate("uncovered", 2.38)],
      routes: [route],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    });

    expect(result.candidates.map(({ recentCleaningCooldown }) => recentCleaningCooldown.outcome)).toEqual([
      "recently_cleaned_within_cooldown",
      "no_matching_completed_route",
    ]);
    expect(result.candidates[0]?.score).toBe(25);
    expect(result.audit.decisions[0]).toMatchObject({
      ruleVersion: "recent-cleaning-cooldown-v1",
      cooldownDays: 30,
      actionDate: "2026-12-17",
      matchDistanceMeters: 0,
    });
  });

  it("does not cool down a route from 31 days ago", () => {
    const result = applyRouteRecentCleaningCooldown({
      candidates: [candidate("covered", 2.3572)],
      routes: [{ ...route, actionDate: "2026-11-26" }],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    });

    expect(result.audit.decisions[0]?.outcome).toBe("outside_cooldown_window");
    expect(result.candidates[0]?.score).toBe(100);
  });

  it("lets a later validated observation override the cooldown on the same target", () => {
    const result = applyRouteRecentCleaningCooldown({
      candidates: [candidate("reobserved", 2.3572, "observed", "2026-12-25T09:00:00.000Z")],
      routes: [route],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    });

    expect(result.audit.decisions[0]).toMatchObject({
      outcome: "observation_overrode_cooldown",
      actionDate: "2026-12-17",
      observedAt: "2026-12-25T09:00:00.000Z",
    });
    expect(result.candidates[0]?.score).toBe(100);
  });

  it("keeps same-calendar-day observations in cooldown and lets the next day override it", () => {
    const sameDay = applyRouteRecentCleaningCooldown({
      candidates: [candidate("same-day", 2.3572, "observed", "2026-12-17T08:00:00.000Z")],
      routes: [route],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    });
    const nextDay = applyRouteRecentCleaningCooldown({
      candidates: [candidate("next-day", 2.3572, "observed", "2026-12-18T00:00:00.000Z")],
      routes: [route],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    });

    expect(sameDay.audit.decisions[0]?.outcome).toBe("recently_cleaned_within_cooldown");
    expect(sameDay.candidates[0]?.score).toBe(25);
    expect(nextDay.audit.decisions[0]?.outcome).toBe("observation_overrode_cooldown");
    expect(nextDay.candidates[0]?.score).toBe(100);
  });

  it("does not apply cooldown when dates or usable route geometry are missing", () => {
    const result = applyRouteRecentCleaningCooldown({
      candidates: [candidate("target", 2.3572, "observed")],
      routes: [
        { ...route, actionDate: "" },
        { ...route, segments: [] },
      ],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    });

    expect(result.audit.decisions[0]?.outcome).toBe("no_matching_completed_route");
    expect(result.candidates[0]?.score).toBe(100);
  });

  it("does not cool down when the route source is incomplete but contains no matching usable route", () => {
    const result = applyRouteRecentCleaningCooldown({
      candidates: [candidate("target", 2.3572)],
      routes: [],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "partial",
    });

    expect(result.audit.decisions[0]?.outcome).toBe("source_incomplete");
  });

  it("does not fabricate cooldowns for missing routes or unavailable history", () => {
    const noRoute = applyRouteRecentCleaningCooldown({
      candidates: [candidate("target", 2.3572)],
      routes: [],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    });
    const unavailable = applyRouteRecentCleaningCooldown({
      candidates: [candidate("target", 2.3572)],
      routes: [route],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "unavailable",
    });

    expect(noRoute.audit.decisions[0]?.outcome).toBe("no_matching_completed_route");
    expect(unavailable.audit.decisions[0]?.outcome).toBe("source_unavailable");
  });

  it("does not consider a point on a nearby parallel street covered", () => {
    const result = applyRouteRecentCleaningCooldown({
      candidates: [{ ...candidate("parallel", 2.3572), latitude: 48.8566 + 0.0003 }],
      routes: [route],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    });

    expect(result.audit.decisions[0]?.outcome).toBe("no_matching_completed_route");
  });
});
