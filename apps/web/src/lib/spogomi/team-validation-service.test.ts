import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { assertSpogomiTeamChallengeSubmissionAccess, decideSpogomiTeamChallenge, loadSpogomiWorldCupDivisionTeamValidations, loadSpogomiWorldCupTeamValidation, SpogomiTeamValidationError, submitSpogomiTeamChallenge } from "./team-validation-service";

const result = { valid: false, status: "challenge_pending", activeCompetitorCount: 3, verifiedIdentityCount: 3, quizProofCount: 2, teamChallengeSubmitted: true, teamChallengeDecision: "pending", teamRefereeStatus: "unavailable", compositionRevision: "12", regulationVersion: "wc-v2" };

describe("World Cup team validation service", () => {
  it("preserves a failed server decision as failed without implicit approval", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: result, error: null });
    const validation = await loadSpogomiWorldCupTeamValidation({ supabase: { rpc } as never, eventId: "event", divisionId: "world", teamId: "team" });
    expect(validation.valid).toBe(false);
    expect(validation.quizProofCount).toBe(2);
    expect(rpc).toHaveBeenCalledWith("spogomi_world_cup_team_validation", { p_event_id: "event", p_division_id: "world", p_team_id: "team" });
  });

  it("fails closed when the private server projection is malformed or unavailable", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { ...result, valid: "true" }, error: null });
    await expect(loadSpogomiWorldCupTeamValidation({ supabase: { rpc } as never, eventId: "event", divisionId: "world", teamId: "team" })).rejects.toBeInstanceOf(SpogomiTeamValidationError);
    rpc.mockResolvedValueOnce({ data: null, error: { code: "P0002", message: "missing" } });
    await expect(loadSpogomiWorldCupTeamValidation({ supabase: { rpc } as never, eventId: "event", divisionId: "world", teamId: "team" })).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("loads all persisted team proof snapshots with one division-scoped RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ teamId: "team-1", validation: result }], error: null });
    await expect(loadSpogomiWorldCupDivisionTeamValidations({ supabase: { rpc } as never, eventId: "event", divisionId: "world" })).resolves.toEqual([{ teamId: "team-1", validation: result }]);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("spogomi_world_cup_division_team_validations", { p_event_id: "event", p_division_id: "world" });
  });

  it("submits the versioned 30-minute challenge without exposing the photo path in its response", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { submissionId: "submission-1", submissionRevision: 1, submittedAt: "2026-12-02T00:00:00Z", status: "pending" }, error: null });
    const submission = await submitSpogomiTeamChallenge({ supabase: { rpc } as never, eventId: "event", divisionId: "world", teamId: "team", actorClerkId: "member-1", photoStoragePath: "private/path", comment: "Défi réalisé.", challengeVersion: "spogomi-team-challenge-v1" });
    expect(rpc).toHaveBeenCalledWith("spogomi_submit_team_challenge", expect.objectContaining({ p_duration_minutes: 30, p_photo_storage_path: "private/path", p_challenge_version: "spogomi-team-challenge-v1" }));
    expect(submission).not.toHaveProperty("photoStoragePath");
  });

  it("requires the organizer decision response to match the submitted optimistic revision", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { decisionId: "decision-1", revision: 3, decision: "approved", decidedAt: "2026-12-02T00:00:00Z", actorClerkId: "organizer-1" }, error: null });
    const decision = await decideSpogomiTeamChallenge({ supabase: { rpc } as never, eventId: "event", divisionId: "world", teamId: "team", submissionId: "submission-1", actorClerkId: "organizer-1", decision: "approved", reason: "Vérifié.", expectedDecisionRevision: 2 });
    expect(rpc).toHaveBeenCalledWith("spogomi_decide_team_challenge", expect.objectContaining({ p_expected_decision_revision: 2 }));
    expect(decision.revision).toBe(3);
  });

  it("fails closed for missing membership, closed events, and current evidence errors", async () => {
    const makeClient = (state: string | null, member: unknown, evidence: { data?: unknown; error?: unknown } = { data: {}, error: null }) => ({
      from: (table: string) => {
        const query = { select: () => query, eq: () => query, limit: () => query, maybeSingle: async () => ({ data: table === "spogomi_events" ? state ? { state } : null : member, error: null }) };
        return query;
      },
      rpc: vi.fn(async () => ({ data: evidence.data ?? null, error: evidence.error ?? null })),
    });
    const params = { eventId: "event", divisionId: "world", teamId: "team", actorClerkId: "member" };
    await expect(assertSpogomiTeamChallengeSubmissionAccess({ supabase: makeClient("draft", null) as never, ...params })).rejects.toMatchObject({ kind: "forbidden" });
    await expect(assertSpogomiTeamChallengeSubmissionAccess({ supabase: makeClient("finished", { id: "p" }) as never, ...params })).rejects.toMatchObject({ kind: "unavailable" });
    await expect(assertSpogomiTeamChallengeSubmissionAccess({ supabase: makeClient("draft", { id: "p" }, { error: { code: "P0002" } }) as never, ...params })).rejects.toMatchObject({ kind: "unavailable" });
    await expect(assertSpogomiTeamChallengeSubmissionAccess({ supabase: makeClient(null, { id: "p" }) as never, ...params })).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("rejects malformed challenge and division validation projections and maps conflict classes", async () => {
    for (const code of ["PT409", "40001", "42501", "XX000"]) {
      await expect(loadSpogomiWorldCupTeamValidation({ supabase: { rpc: vi.fn().mockResolvedValue({ data: null, error: { code } }) } as never, eventId: "event", divisionId: "world", teamId: "team" })).rejects.toBeInstanceOf(SpogomiTeamValidationError);
    }
    await expect(submitSpogomiTeamChallenge({ supabase: { rpc: vi.fn().mockResolvedValue({ data: { submissionId: "s", submissionRevision: "1", submittedAt: "now", status: "pending" }, error: null }) } as never, eventId: "e", divisionId: "d", teamId: "t", actorClerkId: "u", photoStoragePath: "private/p", comment: "ok", challengeVersion: "v1" })).rejects.toMatchObject({ kind: "validation" });
    await expect(loadSpogomiWorldCupDivisionTeamValidations({ supabase: { rpc: vi.fn().mockResolvedValue({ data: [null], error: null }) } as never, eventId: "e", divisionId: "d" })).rejects.toMatchObject({ kind: "unavailable" });
    await expect(loadSpogomiWorldCupDivisionTeamValidations({ supabase: { rpc: vi.fn().mockResolvedValue({ data: [{ teamId: "team", validation: { ...result, valid: 1 } }], error: null }) } as never, eventId: "e", divisionId: "d" })).rejects.toMatchObject({ kind: "unavailable" });
  });
});
