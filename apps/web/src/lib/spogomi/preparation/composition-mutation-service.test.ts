import { describe, expect, it, vi } from "vitest";
import {
  createSpogomiManualPlace,
  createSpogomiTeam,
  lockSpogomiTeams,
  moveParticipantToTeam,
  saveSpogomiCompositionDraft,
  SpogomiCompositionProtectionError,
  updateSpogomiParticipantPrivateLabel,
} from "./composition-mutation-service";

const event = { id: "event-1", composition_revision: 9 };
function database(data: unknown, error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data, error });
  return { client: { rpc }, rpc };
}

describe("SPOGOMI composition mutation service", () => {
  it("locks shared and division compositions with their exact revision scope", async () => {
    const result = { already_processed: false, locked: true, teamCount: 3, compositionRevision: 10, divisionId: "division-1", allDivisionsLocked: true };
    const scoped = database(result);
    await expect(lockSpogomiTeams(scoped.client as never, event, "organizer", 9, "division-1")).resolves.toEqual(result);
    expect(scoped.rpc).toHaveBeenCalledWith("spogomi_lock_team_composition_for_division", { p_event_id: "event-1", p_division_id: "division-1", p_expected_revision: 9, p_actor_clerk_id: "organizer" });
    const shared = database({ ...result, divisionId: undefined, allDivisionsLocked: undefined });
    await expect(lockSpogomiTeams(shared.client as never, event, "organizer")).resolves.toMatchObject({ compositionRevision: 10 });
    expect(shared.rpc).toHaveBeenCalledWith("spogomi_lock_team_composition", { p_event_id: "event-1", p_expected_revision: 9, p_actor_clerk_id: "organizer" });
    await expect(lockSpogomiTeams(database({ locked: false }).client as never, event, "organizer")).rejects.toThrow(/verrouillage.*invalide/i);
  });

  it("moves participants across explicit divisions and preserves null team membership", async () => {
    const result = { already_processed: true, participantId: "participant-1", teamId: null, divisionId: "division-1", compositionRevision: 10 };
    const scoped = database(result);
    await expect(moveParticipantToTeam({ supabase: scoped.client as never, event, participantId: "participant-1", teamId: null, divisionId: "division-1", actorClerkId: "organizer" })).resolves.toEqual(result);
    expect(scoped.rpc).toHaveBeenCalledWith("spogomi_move_participant_to_team_for_division", expect.objectContaining({ p_expected_revision: 9, p_team_id: null, p_division_id: "division-1" }));
    const shared = database({ ...result, divisionId: undefined });
    await expect(moveParticipantToTeam({ supabase: shared.client as never, event: { id: "event-1", composition_revision: 0 }, participantId: "participant-1", teamId: "team-1", actorClerkId: "organizer" })).resolves.toMatchObject({ teamId: null });
    expect(shared.rpc).toHaveBeenCalledWith("spogomi_move_participant_to_team", expect.objectContaining({ p_expected_revision: 0 }));
    await expect(moveParticipantToTeam({ supabase: database({ teamId: 7 }).client as never, event, participantId: "p", teamId: null, actorClerkId: "o" })).rejects.toThrow(/déplacement.*invalide/i);
  });

  it("parses team, manual place, private label, and draft save responses", async () => {
    const team = database({ already_processed: false, team: { id: "team-1", divisionId: "division-1", teamNumber: 1, publicName: "Alpha", compositionState: "draft" }, compositionRevision: 10 });
    await expect(createSpogomiTeam({ supabase: team.client as never, event, divisionId: "division-1", actorClerkId: "organizer", expectedRevision: 9 })).resolves.toMatchObject({ team: { publicName: "Alpha" } });
    expect(team.rpc).toHaveBeenCalledWith("spogomi_create_team_for_division", expect.objectContaining({ p_public_name: null }));
    const place = database({ already_processed: false, participant: { id: "place-1", divisionId: "division-1", displayName: "Place 1", teamId: null }, compositionRevision: 10 });
    await expect(createSpogomiManualPlace({ supabase: place.client as never, event, divisionId: "division-1", privateLabel: "Place 1", actorClerkId: "organizer", expectedRevision: 9 })).resolves.toMatchObject({ participant: { teamId: null } });
    const label = database({ already_processed: false, participantId: "place-1", displayName: "Place anonymisée", compositionRevision: 10 });
    await expect(updateSpogomiParticipantPrivateLabel({ supabase: label.client as never, event, divisionId: "division-1", participantId: "place-1", expectedPrivateLabel: "Place 1", privateLabel: "Place anonymisée", actorClerkId: "organizer", expectedRevision: 9 })).resolves.toMatchObject({ displayName: "Place anonymisée" });
    const draft = database({ already_processed: true, divisionId: "division-1", compositionRevision: 10 });
    await expect(saveSpogomiCompositionDraft({ supabase: draft.client as never, event, divisionId: "division-1", expectedRevision: 9, teams: [], participants: [], actorClerkId: "organizer" })).resolves.toEqual({ already_processed: true, divisionId: "division-1", compositionRevision: 10 });
    await expect(createSpogomiTeam({ supabase: database({ team: {} }).client as never, event, divisionId: "division-1", actorClerkId: "organizer", expectedRevision: 9 })).rejects.toThrow(/création d'équipe.*invalide/i);
    await expect(createSpogomiManualPlace({ supabase: database({ participant: {} }).client as never, event, divisionId: "division-1", privateLabel: "Place", actorClerkId: "organizer", expectedRevision: 9 })).rejects.toThrow(/création de place.*invalide/i);
    await expect(updateSpogomiParticipantPrivateLabel({ supabase: database({ displayName: 7 }).client as never, event, divisionId: "division-1", participantId: "p", expectedPrivateLabel: null, privateLabel: "x", actorClerkId: "o", expectedRevision: 9 })).rejects.toThrow(/modification de place.*invalide/i);
    await expect(saveSpogomiCompositionDraft({ supabase: database(null).client as never, event, divisionId: "division-1", expectedRevision: 9, teams: [], participants: [], actorClerkId: "organizer" })).rejects.toThrow(/enregistrement de composition.*invalide/i);
  });

  it.each([
    [{ code: "PT409", message: "stale" }, /Conflict:/],
    [{ code: "42501", message: "explicit audited correction" }, SpogomiCompositionProtectionError],
    [{ code: "42501", message: "preparation requires a versioned correction" }, /déplacements ordinaires/i],
    [{ code: "23514", message: "bad composition" }, /Validation: bad composition/],
    [{ code: "XX000" }, /composition SPOGOMI n’a pas pu être modifiée/],
  ] as const)("keeps composition RPC failures fail-closed: %s", async (error, expected) => {
    const assertion = expect(lockSpogomiTeams(database(null, error).client as never, event, "organizer")).rejects;
    if (expected instanceof RegExp) await assertion.toThrow(expected);
    else await assertion.toBeInstanceOf(expected);
  });
});
