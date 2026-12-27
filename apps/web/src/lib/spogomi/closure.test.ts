import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { deriveSpogomiClosureSummary, effectiveSpogomiTeamClosureDecision } from "./closure";
import { loadSpogomiClosureSnapshot, loadSpogomiClosureSummary, setSpogomiTeamClosureDecision, transitionSpogomiEvent } from "./closure-service";

describe("SPOGOMI closure decisions", () => {
  it.each([
    ["present_measured", true, "eligible", true],
    ["absent", false, "excluded", false],
    ["forfeit", false, "excluded", false],
    ["excluded", false, "excluded", true],
    ["disqualified", false, "eligible", true],
    ["result_missing", false, "unknown", true],
    ["contested", false, "unknown", true],
  ] as const)("keeps sport and environmental eligibility explicit for %s", (status, sportEligible, environmentalEligibility, certifiedSubmission) => {
    const decision = effectiveSpogomiTeamClosureDecision({
      teamId: `team-${status}`, divisionId: "casual", certifiedSubmission,
      decision: { teamId: `team-${status}`, divisionId: "casual", status, sportEligible, environmentalEligibility, decisionVersion: 2, reason: "Décision synthétique." },
    });
    expect(decision).toMatchObject({ status, sportEligible, environmentalEligibility, decisionVersion: 2 });
  });

  it("keeps absence and forfeit outside both rankings and environmental totals", () => {
    const decision = effectiveSpogomiTeamClosureDecision({
      teamId: "team-forfeit",
      divisionId: "casual",
      certifiedSubmission: false,
      decision: { teamId: "team-forfeit", divisionId: "casual", status: "forfeit", sportEligible: false, environmentalEligibility: "excluded", decisionVersion: 1, reason: "Forfait confirmé par l’organisateur." },
    });
    expect(decision).toMatchObject({ status: "forfeit", sportEligible: false, environmentalEligibility: "excluded" });
  });

  it("keeps a disqualified but measured team eligible for the environmental balance", () => {
    const summary = deriveSpogomiClosureSummary({
      eventState: "judging",
      publicResultsVisibility: "provisional",
      actionStatus: "draft",
      actionPublishedAt: null,
      environmentalConsolidated: false,
      pendingIndividualRequests: 0,
      divisions: [{
        id: "world",
        type: "world_cup",
        regulationComplete: true,
        officialRankingCount: 0,
        teams: [{ teamId: "team-1", divisionId: "world", certifiedSubmission: true, decision: { teamId: "team-1", divisionId: "world", status: "disqualified", sportEligible: false, environmentalEligibility: "eligible", decisionVersion: 1, reason: "Décision arbitrale." } }],
      }],
    });
    expect(summary.divisions[0]).toMatchObject({ sportEligibleTeams: 0, certifiedTeams: 1 });
    expect(summary.blockers).not.toContain("world:official_ranking_missing");
    expect(summary.rankings).toBe("certified");
    expect(summary.environmental).toBe("pending");
  });

  it("does not block the environmental phase on a missing sports ranking", () => {
    const summary = deriveSpogomiClosureSummary({
      eventState: "certified",
      publicResultsVisibility: "hidden",
      actionStatus: "approved",
      actionPublishedAt: null,
      environmentalConsolidated: false,
      pendingIndividualRequests: 0,
      divisions: [{
        id: "casual",
        type: "casual",
        regulationComplete: true,
        officialRankingCount: 0,
        teams: [{ teamId: "team-1", divisionId: "casual", certifiedSubmission: true }],
      }],
    });
    expect(summary.blockers).toContain("casual:official_ranking_missing");
    expect(summary.environmental).toBe("pending");
  });

  it("does not infer action publication from sport certification", () => {
    const summary = deriveSpogomiClosureSummary({
      eventState: "certified",
      publicResultsVisibility: "certified",
      actionStatus: "approved",
      actionPublishedAt: null,
      environmentalConsolidated: true,
      pendingIndividualRequests: 2,
      divisions: [{ id: "casual", type: "casual", regulationComplete: true, officialRankingCount: 2, teams: [{ teamId: "team-1", divisionId: "casual", certifiedSubmission: true }] }],
    });
    expect(summary).toMatchObject({ rankings: "published", environmental: "consolidated", action: "approved", individualRequests: "pending" });
  });

  it("blocks a result missing or contested team until the decision is resolved", () => {
    const summary = deriveSpogomiClosureSummary({
      eventState: "judging",
      publicResultsVisibility: "hidden",
      actionStatus: null,
      actionPublishedAt: null,
      environmentalConsolidated: false,
      pendingIndividualRequests: 0,
      divisions: [{
        id: "casual",
        type: "casual",
        regulationComplete: true,
        officialRankingCount: 0,
        teams: [
          { teamId: "missing", divisionId: "casual", certifiedSubmission: false },
          { teamId: "contested", divisionId: "casual", certifiedSubmission: true, decision: { teamId: "contested", divisionId: "casual", status: "contested", sportEligible: false, environmentalEligibility: "unknown", decisionVersion: 1, reason: "Résultat contesté." } },
        ],
      }],
    });
    expect(summary.arbitration).toBe("ongoing");
    expect(summary.environmental).toBe("blocked");
    expect(summary.blockers).toEqual(expect.arrayContaining(["casual:certification_remaining", "casual:contested_result"]));
  });

  it("keeps team identity, certified submission version and current decision in the cockpit summary", () => {
    const decision = { teamId: "team-1", divisionId: "casual", status: "present_measured" as const, sportEligible: true, environmentalEligibility: "eligible" as const, decisionVersion: 3, reason: "Présence mesurée." };
    const summary = deriveSpogomiClosureSummary({
      eventState: "judging",
      publicResultsVisibility: "hidden",
      actionStatus: null,
      actionPublishedAt: null,
      environmentalConsolidated: false,
      pendingIndividualRequests: 0,
      divisions: [{ id: "casual", type: "casual", regulationComplete: true, officialRankingCount: 0, teams: [{ teamId: "team-1", divisionId: "casual", teamNumber: 1, publicName: "Les nettoyeurs", certifiedSubmission: true, certifiedSubmissionVersion: 7, decision }] }],
    });
    expect(summary.divisions[0]?.teams[0]).toEqual({ teamId: "team-1", divisionId: "casual", teamNumber: 1, publicName: "Les nettoyeurs", certifiedSubmission: true, certifiedSubmissionVersion: 7, decision });
  });

  it("loads all team closure metadata from the existing private summary queries", async () => {
    const rows: Record<string, unknown> = {
      spogomi_divisions: [{ id: "division-1", division_type: "casual", regulation_status: "complete" }],
      spogomi_teams: [{ id: "team-1", division_id: "division-1", team_number: 1, public_name: "Les nettoyeurs", certified_submission_id: "submission-1" }],
      spogomi_result_submissions: [{ id: "submission-1", status: "certified", version: 6 }],
      spogomi_team_closure_decisions: [{ id: "decision-1", team_id: "team-1", division_id: "division-1", status: "forfeit", sport_eligible: false, environmental_eligibility: "excluded", decision_version: 2, reason: "Forfait confirmé." }],
      spogomi_official_rankings: [],
      spogomi_team_join_requests: [],
    };
    const supabase = {
      from(table: string) {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          range: async () => ({ data: rows[table] ?? [], error: null }),
          maybeSingle: async () => ({ data: table === "spogomi_events" ? { id: "event-1", state: "judging", public_results_visibility: "hidden", action_id: "action-1" } : table === "spogomi_action_consolidations" ? null : { status: "draft", published_at: null }, error: null }),
        };
        return chain;
      },
    };
    const summary = await loadSpogomiClosureSummary({ supabase: supabase as never, eventId: "event-1" });
    expect(summary?.divisions[0]?.teams[0]).toMatchObject({ teamNumber: 1, publicName: "Les nettoyeurs", certifiedSubmission: true, certifiedSubmissionVersion: 6, decision: expect.objectContaining({ status: "forfeit", decisionVersion: 2 }) });
  });

  it("sends a trimmed decision reason to the canonical RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { decision_version: 2 }, error: null });

    await expect(setSpogomiTeamClosureDecision({
      supabase: { rpc } as never,
      eventId: "event-1",
      divisionId: "division-1",
      teamId: "team-1",
      status: "present_measured",
      sportEligible: true,
      environmentalEligibility: "eligible",
      reason: "  Présence mesurée  ",
      decisionVersion: 2,
      actorClerkId: "organizer-1",
    })).resolves.toEqual({ decision_version: 2 });

    expect(rpc).toHaveBeenCalledWith("spogomi_set_team_closure_decision", {
      p_event_id: "event-1",
      p_division_id: "division-1",
      p_team_id: "team-1",
      p_status: "present_measured",
      p_sport_eligible: true,
      p_environmental_eligibility: "eligible",
      p_reason: "Présence mesurée",
      p_decision_version: 2,
      p_actor_clerk_id: "organizer-1",
    });
  });

  it("maps stale and duplicate closure decisions to a conflict without retrying the mutation", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { code: "40001", message: "stale" } })
      .mockResolvedValueOnce({ data: null, error: { code: "23505", message: "duplicate" } });
    const params = {
      supabase: { rpc } as never,
      eventId: "event-1",
      divisionId: "division-1",
      teamId: "team-1",
      status: "forfeit" as const,
      sportEligible: false,
      environmentalEligibility: "excluded" as const,
      reason: "Équipe absente",
      decisionVersion: 3,
      actorClerkId: "organizer-1",
    };

    await expect(setSpogomiTeamClosureDecision(params)).rejects.toThrow("décision de clôture a changé");
    await expect(setSpogomiTeamClosureDecision(params)).rejects.toThrow("décision de clôture a changé");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("ignores historical draft or superseded submissions when loading current certified team results and handles multi-division mixed statuses", async () => {
    const rows: Record<string, unknown> = {
      spogomi_divisions: [
        { id: "div-casual", division_type: "casual", regulation_status: "complete" },
        { id: "div-wc", division_type: "world_cup", regulation_status: "complete" },
      ],
      spogomi_teams: [
        { id: "team-c1", division_id: "div-casual", team_number: 1, public_name: "C1", certified_submission_id: "sub-c1-cert" },
        { id: "team-c2", division_id: "div-casual", team_number: 2, public_name: "C2", certified_submission_id: null },
        { id: "team-w1", division_id: "div-wc", team_number: 1, public_name: "W1", certified_submission_id: null },
      ],
      spogomi_result_submissions: [
        { id: "sub-c1-draft", status: "draft", version: 1 },
        { id: "sub-c1-superseded", status: "superseded", version: 2 },
        { id: "sub-c1-cert", status: "certified", version: 3 },
      ],
      spogomi_team_closure_decisions: [
        { id: "dec-c2", team_id: "team-c2", division_id: "div-casual", status: "absent", sport_eligible: false, environmental_eligibility: "excluded", decision_version: 1, reason: "Équipe absente." },
      ],
      spogomi_official_rankings: [{ division_id: "div-casual", status: "certified" }],
      spogomi_team_join_requests: [],
    };
    const supabase = {
      from(table: string) {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          range: async () => ({ data: rows[table] ?? [], error: null }),
          maybeSingle: async () => ({ data: table === "spogomi_events" ? { id: "event-1", state: "judging", public_results_visibility: "hidden", action_id: "action-1" } : table === "spogomi_action_consolidations" ? null : { status: "draft", published_at: null }, error: null }),
        };
        return chain;
      },
    };
    const summary = await loadSpogomiClosureSummary({ supabase: supabase as never, eventId: "event-1" });
    expect(summary?.divisions[0]).toMatchObject({ id: "div-casual", certifiedTeams: 1, blockers: ["ranking_not_published"] });
    expect(summary?.divisions[1]).toMatchObject({ id: "div-wc", certifiedTeams: 0, blockers: ["certification_remaining"] });
    expect(summary?.certificationsRemaining).toBe(1);
    expect(summary?.arbitration).toBe("ongoing");
  });

  it("returns no summary for a missing event and propagates event read failures", async () => {
    const makeClient = (event: { data: unknown; error: unknown }) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => event }) }) }) });
    await expect(loadSpogomiClosureSummary({ supabase: makeClient({ data: null, error: null }) as never, eventId: "missing" })).resolves.toBeNull();
    await expect(loadSpogomiClosureSummary({ supabase: makeClient({ data: null, error: new Error("event read") }) as never, eventId: "event-1" })).rejects.toThrow("event read");
  });

  it("validates private closure snapshot state and payload before projection", async () => {
    const read = (data: unknown, error: unknown = null) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error }) }) }) }) });
    await expect(loadSpogomiClosureSnapshot({ supabase: read(null) as never, eventId: "event-1" })).resolves.toBeNull();
    const valid = { id: "snapshot-1", event_id: "event-1", event_state: "judging", closed_at: "2026-12-01T10:00:00Z", actor_clerk_id: "organizer-1", event_revision: 4, snapshot_version: 1, snapshot: { teams: [] } };
    await expect(loadSpogomiClosureSnapshot({ supabase: read(valid) as never, eventId: "event-1" })).resolves.toMatchObject({ eventId: "event-1", snapshot: { teams: [] } });
    await expect(loadSpogomiClosureSnapshot({ supabase: read({ ...valid, event_state: "finished" }) as never, eventId: "event-1" })).rejects.toThrow(/snapshot privé.*invalide/i);
    await expect(loadSpogomiClosureSnapshot({ supabase: read(null, new Error("snapshot read")) as never, eventId: "event-1" })).rejects.toThrow("snapshot read");
  });

  it("maps event transitions to conflicts and rejects malformed transition payloads", async () => {
    const params = { eventId: "event-1", transition: "close" as const, expectedRevision: 4, actorClerkId: "organizer-1" };
    await expect(transitionSpogomiEvent({ supabase: { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "23505" } }) } as never, ...params })).rejects.toThrow(/Conflict/);
    await expect(transitionSpogomiEvent({ supabase: { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "42501" } }) } as never, ...params })).rejects.toMatchObject({ code: "42501" });
    await expect(transitionSpogomiEvent({ supabase: { rpc: vi.fn().mockResolvedValue({ data: [] , error: null }) } as never, ...params })).rejects.toThrow(/transition SPOGOMI est invalide/);
  });
});
