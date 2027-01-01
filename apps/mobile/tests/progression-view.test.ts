import { describe, expect, it } from "vitest";
import {
  progressionView,
  recentMissionMonths,
} from "../features/account/progression-view";
import type { MobileAccountPayload } from "../features/account/mobile-account-service";

function accountWith(
  progression: Record<string, unknown>,
  missions: MobileAccountPayload["missions"] = [],
): MobileAccountPayload {
  return {
    identity: {
      userId: "owner",
      displayName: "Ada",
      displayNameMode: "full_name",
      handle: "ada",
      previousHandle: null,
      firstName: "Ada",
      lastName: null,
      username: null,
      email: null,
      grantedRole: "benevole",
      activeRole: "benevole",
      availableActiveRoles: ["benevole"],
      currentLevel: 1,
    },
    onboarding: { completed: true, version: 1, currentVersion: 1 },
    locationPreferences: { residence: null, work: null },
    activityStatus: "active",
    notifications: {
      informationalEnabled: true,
      actionRemindersEnabled: true,
      mutedInformationActionIds: [],
    },
    history: [],
    invitations: [],
    missions,
    createdActions: [],
    progression,
    counts: {
      registrations: 0,
      confirmedParticipations: 0,
      missions: missions.length,
      createdActions: 0,
    },
  };
}

describe("native personal statistics", () => {
  it("does not turn an unknown mass into a measured zero", () => {
    const unknownMass = accountWith({
      totalKg: 0,
      wasteKnownActions: 0,
      validationRatio: 0.5,
      wasteCoverageRate: 20,
    });
    const knownZeroMass = accountWith({ totalKg: 0, wasteKnownActions: 1 });
    expect(progressionView(unknownMass)).toMatchObject({
      mass: null,
      validationRatio: 0.5,
      coverage: 20,
    });
    expect(progressionView(knownZeroMass).mass).toBe(0);
  });
  it("summarizes only completed dated missions and counts missing distances", () => {
    const base = {
      id: "a",
      label: "a",
      action_id: null,
      created_at: "2026-11-01T00:00:00Z",
      started_at: "2026-11-01T00:00:00Z",
      ended_at: null,
      duration_s: null,
    };
    const missions = [
      { ...base, status: "completed", distance_m: 1000 },
      { ...base, id: "b", status: "completed", distance_m: null },
      { ...base, id: "c", status: "tracking", distance_m: 400 },
    ];
    expect(recentMissionMonths(missions)).toEqual([
      { month: "2026-11", distanceM: 1000, known: 1, count: 2 },
    ]);
  });
  it("caps the GPS projection at 30 completed dated missions", () => {
    const missions = Array.from({ length: 31 }, (_, index) => ({
      id: String(index),
      label: "a",
      status: "completed",
      action_id: null,
      created_at: "2026-11-01T00:00:00Z",
      started_at: `2026-11-${String((index % 28) + 1).padStart(2, "0")}T00:00:00Z`,
      ended_at: null,
      distance_m: 10,
      duration_s: null,
    }));
    expect(
      recentMissionMonths(missions).reduce(
        (total, month) => total + month.count,
        0,
      ),
    ).toBe(30);
  });
});
