import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: vi.fn() }));
import { convertSpogomiTeamApplication, decideSpogomiTeamApplication, loadSpogomiTeamSelectionConfig, SpogomiTeamSelectionError, submitSpogomiTeamApplication, updateSpogomiTeamSelectionConfig, withdrawSpogomiTeamApplication } from "./team-selection-service";

describe("collective team selection service", () => {
  it("fails closed and treats missing configuration as disabled", async () => {
    const from = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }));
    expect(await loadSpogomiTeamSelectionConfig({ from } as never, "event")).toEqual({ enabled: false, maximumSelectedTeams: 35, questions: [], revision: 0 });
    const bad = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { enabled: true, revision: 1, questions: [{ id: "q" }] }, error: null }) }) }) }));
    await expect(loadSpogomiTeamSelectionConfig({ from: bad } as never, "event")).rejects.toBeInstanceOf(SpogomiTeamSelectionError);
  });
  it("persists a distinct three-person application through its own RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { applicationId: "app", status: "submitted" }, error: null });
    const result = await submitSpogomiTeamApplication({ supabase: { rpc } as never, eventId: "event", divisionId: "world", actorClerkId: "referrer", teamName: "Team", members: [{ memberId: "1", name: "A" }, { memberId: "2", name: "B" }, { memberId: "3", name: "C" }], answers: { motivation: "why" }, challengePhotoStoragePath: "private/photo.webp", challengeComment: "Done", membersConsent: true });
    expect(rpc).toHaveBeenCalledWith("spogomi_submit_team_application", expect.objectContaining({ p_members: expect.arrayContaining([expect.objectContaining({ name: "A" })]), p_challenge_photo_storage_path: "private/photo.webp", p_members_consent: true }));
    expect(result).toEqual({ applicationId: "app", status: "submitted" });
  });
  it("returns only public configuration fields and never the server client or actor", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { revision: 1, enabled: true }, error: null });
    const supabase = { rpc };
    const updated = await updateSpogomiTeamSelectionConfig({ supabase: supabase as never, eventId: "event", actorClerkId: "organizer", expectedRevision: 0, enabled: true, maximumSelectedTeams: 35, questions: [{ id: "q", prompt: "Question?", required: true, critical: false }] });
    expect(updated).toEqual({ enabled: true, maximumSelectedTeams: 35, questions: [{ id: "q", prompt: "Question?", required: true, critical: false }], revision: 1 });
    expect(updated).not.toHaveProperty("supabase");
    expect(updated).not.toHaveProperty("actorClerkId");
  });
  it("preserves optimistic organizer decisions and explicit roster conversion", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: { applicationId: "app", status: "selected", revision: 2, actorClerkId: "organizer", decidedAt: "now" }, error: null }).mockResolvedValueOnce({ data: { teamId: "team", alreadyConverted: false, compositionRevision: 10 }, error: null });
    const decision = await decideSpogomiTeamApplication({ supabase: { rpc } as never, eventId: "event", applicationId: "app", actorClerkId: "organizer", decision: "selected", reason: "Revue humaine", expectedRevision: 1, teamChallengeDecision: "approved", teamChallengeReason: "Photo et défi vérifiés." });
    const conversion = await convertSpogomiTeamApplication({ supabase: { rpc } as never, eventId: "event", applicationId: "app", actorClerkId: "organizer", expectedCompositionRevision: 7 });
    expect(decision.revision).toBe(2);
    expect(conversion).toEqual({ teamId: "team", alreadyConverted: false, compositionRevision: 10 });
    expect(rpc.mock.calls[0][0]).toBe("spogomi_decide_team_application");
    expect(rpc.mock.calls[1][0]).toBe("spogomi_convert_team_application");
  });
  it("records withdrawal through the applicant-owned RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    expect(await withdrawSpogomiTeamApplication({ supabase: { rpc } as never, eventId: "event", applicationId: "app", actorClerkId: "referrer" })).toEqual({ withdrawn: true });
    rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(withdrawSpogomiTeamApplication({ supabase: { rpc } as never, eventId: "event", applicationId: "app", actorClerkId: "other" })).rejects.toMatchObject({ kind: "conflict" });
  });
  it("maps concurrent and capacity errors without treating them as success", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "40001", message: "stale" } });
    await expect(decideSpogomiTeamApplication({ supabase: { rpc } as never, eventId: "event", applicationId: "app", actorClerkId: "organizer", decision: "selected", reason: "reason", expectedRevision: 0, teamChallengeDecision: "approved", teamChallengeReason: "verified" })).rejects.toMatchObject({ kind: "conflict" });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "23514", message: "spogomi_team_selection_capacity_reached" } });
    await expect(updateSpogomiTeamSelectionConfig({ supabase: { rpc } as never, eventId: "event", actorClerkId: "organizer", expectedRevision: 0, enabled: true, maximumSelectedTeams: 35, questions: [] })).rejects.toMatchObject({ kind: "validation" });
  });

  it("rejects malformed application and decision responses and maps forbidden, missing and duplicate errors", async () => {
    await expect(submitSpogomiTeamApplication({ supabase: { rpc: vi.fn().mockResolvedValue({ data: { applicationId: "app", status: "approved" }, error: null }) } as never, eventId: "e", divisionId: "d", actorClerkId: "u", teamName: "Team", members: [], answers: {}, challengePhotoStoragePath: "private/p", challengeComment: "Done", membersConsent: true })).rejects.toMatchObject({ kind: "unavailable" });
    await expect(decideSpogomiTeamApplication({ supabase: { rpc: vi.fn().mockResolvedValue({ data: { applicationId: "other", status: "selected", actorClerkId: "admin", revision: 1 }, error: null }) } as never, eventId: "e", applicationId: "app", actorClerkId: "admin", decision: "selected", reason: "Review", expectedRevision: 0, teamChallengeDecision: "approved", teamChallengeReason: null })).rejects.toMatchObject({ kind: "unavailable" });
    for (const [code, kind] of [["42501", "forbidden"], ["23505", "conflict"], ["P0002", "unavailable"], ["22023", "validation"]] as const) {
      await expect(withdrawSpogomiTeamApplication({ supabase: { rpc: vi.fn().mockResolvedValue({ data: null, error: { code } }) } as never, eventId: "e", applicationId: "app", actorClerkId: "u" })).rejects.toMatchObject({ kind });
    }
  });

  it("loads a post-conversion revision when the RPC omits it and rejects unreadable revisions", async () => {
    const makeClient = (data: unknown, error: unknown = null) => ({
      rpc: vi.fn().mockResolvedValue({ data: { teamId: "team-1", alreadyConverted: true }, error: null }),
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error }) }) }) }),
    });
    await expect(convertSpogomiTeamApplication({ supabase: makeClient({ composition_revision: 9 }) as never, eventId: "e", applicationId: "app", actorClerkId: "admin", expectedCompositionRevision: 8 })).resolves.toMatchObject({ compositionRevision: 9 });
    await expect(convertSpogomiTeamApplication({ supabase: makeClient(null) as never, eventId: "e", applicationId: "app", actorClerkId: "admin", expectedCompositionRevision: 8 })).rejects.toMatchObject({ kind: "unavailable" });
  });
});
