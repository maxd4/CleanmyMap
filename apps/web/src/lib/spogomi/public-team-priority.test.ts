import { describe, expect, it } from "vitest";
import { isPublicTeamCapacityReached, prioritizeLinkedPublicTeam, verifiedPublicIdentityTeam } from "./public-team-priority";

const teams = [
  { id: "wc-2", divisionId: "wc", availablePlaces: 1 },
  { id: "wc-1", divisionId: "wc", availablePlaces: 0 },
];

describe("prioritizeLinkedPublicTeam", () => {
  it("accepts only a linked identity payload with both server-projected identifiers", () => {
    expect(verifiedPublicIdentityTeam({ state: "identity_verified", team: { teamId: "wc-1", divisionId: "wc" } }))
      .toEqual({ teamId: "wc-1", divisionId: "wc" });
    expect(verifiedPublicIdentityTeam({ state: "identity_unlinked", team: { teamId: "wc-1", divisionId: "wc" } })).toBeNull();
    expect(verifiedPublicIdentityTeam({ state: "identity_verified", team: { teamId: "wc-1", divisionId: null } })).toBeNull();
    expect(verifiedPublicIdentityTeam(null)).toBeNull();
  });
  it("puts the verified team first without changing the order of other teams", () => {
    expect(prioritizeLinkedPublicTeam({ teams, divisionId: "wc", identityVerified: true, identityTeam: { teamId: "wc-1", divisionId: "wc" } }))
      .toEqual({ teams: [teams[1], teams[0]], myTeamId: "wc-1" });
  });

  it.each([
    { identityVerified: false, identityTeam: { teamId: "wc-1", divisionId: "wc" } },
    { identityVerified: true, identityTeam: null },
    { identityVerified: true, identityTeam: { teamId: "wc-1", divisionId: "casual" } },
    { identityVerified: true, identityTeam: { teamId: "missing", divisionId: "wc" } },
  ])("retains standard order when identity cannot be verified for this division", (identity) => {
    expect(prioritizeLinkedPublicTeam({ teams, divisionId: "wc", ...identity }))
      .toEqual({ teams, myTeamId: null });
  });

  it("keeps availability distinct from unavailable counts and respects the division capacity", () => {
    const worldCupTeams = teams;
    expect(worldCupTeams.find((team) => team.id === "wc-1")?.availablePlaces).toBe(0);
    expect(isPublicTeamCapacityReached("world_cup", 35, 34)).toBe(false);
    expect(isPublicTeamCapacityReached("world_cup", 35, 35)).toBe(true);
    expect(isPublicTeamCapacityReached("world_cup", 35, 36)).toBe(true);
    expect(isPublicTeamCapacityReached("world_cup", null, 35)).toBe(false);
    expect(isPublicTeamCapacityReached("casual", 35, 35)).toBe(false);
    expect([{ ...teams[0], availablePlaces: null }].filter((team) => team.availablePlaces !== null && team.availablePlaces > 0)).toEqual([]);
  });
});
