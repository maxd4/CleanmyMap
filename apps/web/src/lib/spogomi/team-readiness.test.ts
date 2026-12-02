import { describe, expect, it } from "vitest";
import { filterSpogomiTeamReadiness, projectSpogomiTeamReadiness } from "./team-readiness";

const approved = { valid: true, status: "ready", activeCompetitorCount: 3, verifiedIdentityCount: 3, quizProofCount: 3, teamChallengeSubmitted: true, teamChallengeDecision: "approved", teamRefereeStatus: "assigned", compositionRevision: "2", regulationVersion: "wc-v2" };
const pending = { ...approved, valid: false, teamChallengeDecision: "pending", teamRefereeStatus: "to_assign" };

describe("SPOGOMI team readiness filters", () => {
  it("uses persisted World Cup evidence, computes overlapping filters and counters", () => {
    const teams = [{ id: "ready" }, { id: "pending" }, { id: "short" }, { id: "local-team-4" }];
    const result = projectSpogomiTeamReadiness({
      divisionType: "world_cup",
      teams,
      persisted: { available: true, teams: [
        { teamId: "ready", activeCompetitorCount: 3, validation: approved },
        { teamId: "pending", activeCompetitorCount: 3, validation: pending },
        { teamId: "short", activeCompetitorCount: 2, validation: null },
      ] },
      refereeAssignments: [{ teamId: "ready", status: "assigned" }, { teamId: "pending", status: "to_assign" }],
    });
    expect(result.counts).toEqual({ all: 4, validated: 1, awaiting: 1, incomplete: 1, withoutReferee: 2 });
    expect(filterSpogomiTeamReadiness(teams, result.items, "awaiting").map((team) => team.id)).toEqual(["pending"]);
    expect(filterSpogomiTeamReadiness(teams, result.items, "without_referee").map((team) => team.id)).toEqual(["pending", "short"]);
    expect(result.items.find((item) => item.teamId === "local-team-4")).toMatchObject({ label: "draft", validated: false });
  });

  it("keeps valid, incomplete and pending teams independently projectable in one division", () => {
    const teams = [{ id: "ready" }, { id: "short" }, { id: "pending" }];
    const result = projectSpogomiTeamReadiness({
      divisionType: "world_cup",
      teams,
      persisted: { available: true, teams: [
        { teamId: "ready", activeCompetitorCount: 3, validation: { ...approved, teamChallengeSource: "collective_application" } },
        { teamId: "short", activeCompetitorCount: 2, validation: { ...approved, valid: false, status: "incomplete", activeCompetitorCount: 2, verifiedIdentityCount: 0, quizProofCount: 0, teamChallengeSubmitted: false, teamChallengeDecision: "not_submitted" } },
        { teamId: "pending", activeCompetitorCount: 3, validation: { ...pending, status: "challenge_pending" } },
      ] },
      refereeAssignments: [{ teamId: "ready", status: "assigned" }, { teamId: "short", status: "assigned" }, { teamId: "pending", status: "to_assign" }],
    });
    expect(result.counts).toEqual({ all: 3, validated: 1, awaiting: 1, incomplete: 1, withoutReferee: 1 });
    expect(result.items.map((item) => item.label)).toEqual(["validated", "incomplete", "awaiting"]);
    expect(result.items[0]?.reasons).toContain("Le défi Team approuvé lors de la candidature collective est réutilisé; aucune seconde photo n’est requise.");
    expect(filterSpogomiTeamReadiness(teams, result.items, "incomplete").map((team) => team.id)).toEqual(["short"]);
    expect(filterSpogomiTeamReadiness(teams, result.items, "awaiting").map((team) => team.id)).toEqual(["pending"]);
  });

  it("distinguishes unavailable proof data from failed criteria and never marks unavailable teams valid", () => {
    const result = projectSpogomiTeamReadiness({
      divisionType: "world_cup",
      teams: [{ id: "team" }],
      persisted: { available: false, teams: [{ teamId: "team", activeCompetitorCount: 3, validation: null }] },
      refereeAssignments: [{ teamId: "team", status: "assigned" }],
    });
    expect(result.items[0]).toMatchObject({ label: "unavailable", validated: false, awaiting: false });
    expect(result.items[0].reasons).toContain("Données de validation indisponibles; aucun statut validé ne peut être confirmé.");
    expect(result.counts.validated).toBe(0);
  });

  it("does not call an absent challenge submission an administrative decision awaiting review", () => {
    const result = projectSpogomiTeamReadiness({ divisionType: "world_cup", teams: [{ id: "team" }], persisted: { available: true, teams: [{ teamId: "team", activeCompetitorCount: 3, validation: { ...pending, teamChallengeSubmitted: false, teamChallengeDecision: "not_submitted" } }] }, refereeAssignments: [{ teamId: "team", status: "assigned" }] });
    expect(result.items[0]).toMatchObject({ label: "needs_review", awaiting: false, validated: false });
    expect(result.items[0].reasons).toContain("Aucune soumission actuelle du défi Team n’est enregistrée.");
  });

  it("reports a complete team with no current quiz proof as an explicit review failure", () => {
    const result = projectSpogomiTeamReadiness({ divisionType: "world_cup", teams: [{ id: "no-proof" }], persisted: { available: true, teams: [{ teamId: "no-proof", activeCompetitorCount: 3, validation: { ...approved, valid: false, status: "quiz_missing", quizProofCount: 0, teamChallengeSubmitted: false, teamChallengeDecision: "not_submitted" } }] }, refereeAssignments: [{ teamId: "no-proof", status: "assigned" }] });
    expect(result.items[0]).toMatchObject({ label: "needs_review", validated: false });
    expect(result.items[0]?.reasons).toContain("Quiz courant validé manquant pour 3 compétiteur(s).");
  });

  it("keeps Casual informational and never applies World Cup validation as a blocker", () => {
    const result = projectSpogomiTeamReadiness({
      divisionType: "casual",
      teams: [{ id: "casual-team" }],
      persisted: { available: true, teams: [{ teamId: "casual-team", activeCompetitorCount: 1, validation: null }] },
      refereeAssignments: [],
      casualMinimumMembers: 2,
    });
    expect(result.items[0]).toMatchObject({ label: "informational", incomplete: true, validated: false, awaiting: false });
    expect(result.items[0].reasons.at(-1)).toContain("ne créent pas de blocage");
  });

  it("filters only the supplied active division projection, including the all counter", () => {
    const casualTeams = [{ id: "casual-1" }];
    const worldTeams = [{ id: "world-1" }];
    const casual = projectSpogomiTeamReadiness({ divisionType: "casual", teams: casualTeams, persisted: null, refereeAssignments: [] });
    const world = projectSpogomiTeamReadiness({ divisionType: "world_cup", teams: worldTeams, persisted: { available: true, teams: [{ teamId: "world-1", activeCompetitorCount: 3, validation: approved }] }, refereeAssignments: [{ teamId: "world-1", status: "assigned" }] });
    expect(casual.counts.all).toBe(1);
    expect(world.counts.all).toBe(1);
    expect(filterSpogomiTeamReadiness(worldTeams, world.items, "validated")).toHaveLength(1);
    expect(filterSpogomiTeamReadiness(casualTeams, casual.items, "validated")).toHaveLength(0);
  });
});
