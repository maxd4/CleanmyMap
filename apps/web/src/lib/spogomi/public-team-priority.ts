export type PublicTeamIdentity = { teamId: string; divisionId: string };
export type PublicTeamForPriority = { id: string; divisionId: string };

export function isPublicTeamCapacityReached(divisionType: "casual" | "world_cup" | undefined, teamCapacityLimit: number | null, persistedTeamCount: number): boolean {
  return divisionType === "world_cup" && teamCapacityLimit !== null && persistedTeamCount >= teamCapacityLimit;
}

export function verifiedPublicIdentityTeam(payload: unknown): PublicTeamIdentity | null {
  if (!payload || typeof payload !== "object") return null;
  const value = payload as { state?: unknown; team?: { teamId?: unknown; divisionId?: unknown } | null };
  if (typeof value.state !== "string" || value.state === "identity_unlinked" || !value.team) return null;
  if (typeof value.team.teamId !== "string" || !value.team.teamId || typeof value.team.divisionId !== "string" || !value.team.divisionId) return null;
  return { teamId: value.team.teamId, divisionId: value.team.divisionId };
}

/** Promote only a server-verified identity that matches a public team in this division. */
export function prioritizeLinkedPublicTeam<T extends PublicTeamForPriority>(args: {
  teams: readonly T[];
  divisionId: string | null;
  identityVerified: boolean;
  identityTeam: PublicTeamIdentity | null;
}): { teams: T[]; myTeamId: string | null } {
  const teams = [...args.teams];
  if (!args.identityVerified || !args.divisionId || !args.identityTeam || args.identityTeam.divisionId !== args.divisionId) {
    return { teams, myTeamId: null };
  }
  const match = teams.find((team) => team.id === args.identityTeam?.teamId && team.divisionId === args.divisionId);
  if (!match) return { teams, myTeamId: null };
  return { teams: [match, ...teams.filter((team) => team.id !== match.id)], myTeamId: match.id };
}
