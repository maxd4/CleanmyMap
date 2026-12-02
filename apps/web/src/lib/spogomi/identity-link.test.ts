import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const joinActionParticipationMock = vi.hoisted(() => vi.fn());
const claimFinishedActionParticipationMock = vi.hoisted(() => vi.fn());
const loadSpogomiResultsProjectionMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/actions/participation/group-participation", () => ({ joinActionParticipation: joinActionParticipationMock }));
vi.mock("@/lib/actions/participation/post-action-claims", () => ({ claimFinishedActionParticipation: claimFinishedActionParticipationMock }));
vi.mock("./results/results-projection-service", () => ({ loadSpogomiResultsProjection: loadSpogomiResultsProjectionMock }));
import {
  generateSpogomiIdentityCode,
  hashSpogomiIdentityCode,
  normalizeSpogomiIdentityCode,
  SpogomiIdentityLinkError,
} from "./identity-link";

const migration = readFileSync(
  new URL("../../../supabase/migrations/20261012000008_spogomi_identity_links.sql", import.meta.url),
  "utf8",
);
const claimRoute = readFileSync(
  new URL("../../app/api/spogomi/events/[eventId]/identity-link/route.ts", import.meta.url),
  "utf8",
);

function createIdentityLinkChain(result: unknown, useLimit = false) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    limit: vi.fn(async () => useLimit ? { data: result, error: null } : { data: null, error: null }),
    maybeSingle: vi.fn(async () => useLimit ? { data: null, error: null } : { data: result, error: null }),
  };
  return chain;
}

function makeIdentityLinkSupabase(participantRows: unknown[], registrationStatus: string | null) {
  return {
    from: vi.fn((table: string) => {
      if (table === "spogomi_events") return createIdentityLinkChain({ action_id: "action-1" });
      if (table === "spogomi_participants") return createIdentityLinkChain(participantRows, true);
      if (table === "actions") return createIdentityLinkChain({ action_phase: "pre_action" });
      return createIdentityLinkChain(registrationStatus ? { registration_status: registrationStatus } : null);
    }),
  } as never;
}

describe("SPOGOMI identity link", () => {
  beforeEach(() => {
    joinActionParticipationMock.mockReset();
    claimFinishedActionParticipationMock.mockReset();
    loadSpogomiResultsProjectionMock.mockReset();
  });

  it("normalizes display separators without weakening the random code", () => {
    const code = generateSpogomiIdentityCode();
    expect(code).toMatch(/^SPOGOMI(?:-[A-F0-9]{5}){4}-[A-F0-9]{10}$/);
    expect(normalizeSpogomiIdentityCode(` ${code.toLowerCase()} `)).toBe(normalizeSpogomiIdentityCode(code));
    expect(hashSpogomiIdentityCode(code)).toBe(hashSpogomiIdentityCode(code.toLowerCase()));
    expect(hashSpogomiIdentityCode(code)).not.toBe(hashSpogomiIdentityCode(generateSpogomiIdentityCode()));
  });

  it("accepts a verified code without name matching and maps each action phase once", async () => {
    const { claimSpogomiIdentityLink, requestCleanMyMapParticipation } = await import("./identity-link");
    const supabase = {
      rpc: vi.fn().mockResolvedValue({
        data: [{ link_status: "linked", participant_id: "participant-1", action_id: "action-1", attendance_status: "present" }],
        error: null,
      }),
    } as never;
    await expect(claimSpogomiIdentityLink(supabase, { eventId: "event-1", code: generateSpogomiIdentityCode(), clerkId: "user_1" })).resolves.toMatchObject({
      linkStatus: "linked",
      participantId: "participant-1",
      attendanceStatus: "present",
    });

    joinActionParticipationMock.mockResolvedValueOnce({ participationStatus: "pending" });
    await expect(requestCleanMyMapParticipation(supabase, { actionId: "action-1", clerkId: "user_1", actionPhase: "pre_action" })).resolves.toEqual({ status: "pending", store: "action_registrations" });
    expect(joinActionParticipationMock).toHaveBeenCalledWith(supabase, { actionId: "action-1", userId: "user_1", isAdminLike: false });

    claimFinishedActionParticipationMock.mockResolvedValueOnce({ participationStatus: "confirmed" });
    await expect(requestCleanMyMapParticipation(supabase, { actionId: "action-1", clerkId: "user_1", actionPhase: "post_action_complete" })).resolves.toEqual({ status: "confirmed", store: "action_participants" });
    expect(claimFinishedActionParticipationMock).toHaveBeenCalledWith(supabase, { actionId: "action-1", userId: "user_1" });
    await expect(requestCleanMyMapParticipation(supabase, { actionId: "action-1", clerkId: "user_1", actionPhase: "post_action_draft" })).resolves.toEqual({ status: "unavailable", store: null });
  });

  it("fails closed for an invalid code or an identity already linked to another account", async () => {
    const { claimSpogomiIdentityLink } = await import("./identity-link");
    const invalidSupabase = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "P0001" } }) } as never;
    await expect(claimSpogomiIdentityLink(invalidSupabase, { eventId: "event-1", code: generateSpogomiIdentityCode(), clerkId: "user_1" })).rejects.toMatchObject({ kind: "invalid_code" });
    const conflictSupabase = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "23505" } }) } as never;
    await expect(claimSpogomiIdentityLink(conflictSupabase, { eventId: "event-1", code: generateSpogomiIdentityCode(), clerkId: "user_2" })).rejects.toMatchObject({ kind: "already_linked" });
  });

  it("rejects malformed identity codes and malformed or unavailable RPC envelopes", async () => {
    expect(() => hashSpogomiIdentityCode("too-short")).toThrow(SpogomiIdentityLinkError);
    const { issueSpogomiIdentityCode, claimSpogomiIdentityLink } = await import("./identity-link");
    await expect(issueSpogomiIdentityCode({ rpc: vi.fn().mockResolvedValue({ data: null, error: null }) } as never, {
      eventId: "event-1", participantId: "participant-1", organizerId: "organizer-1", now: new Date("2026-10-01T00:00:00Z"),
    })).rejects.toMatchObject({ kind: "validation" });
    await expect(claimSpogomiIdentityLink({ rpc: vi.fn().mockResolvedValue({ data: [{ link_status: "linked" }], error: null }) } as never, {
      eventId: "event-1", code: generateSpogomiIdentityCode(), clerkId: "user-1",
    })).rejects.toMatchObject({ kind: "validation" });
    await expect(issueSpogomiIdentityCode({ rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "P0002" } }) } as never, {
      eventId: "event-1", participantId: "participant-1", organizerId: "organizer-1",
    })).rejects.toMatchObject({ kind: "not_found" });
  });

  it("maps participation dependency validation to unavailable while propagating transport failures", async () => {
    const { requestCleanMyMapParticipation } = await import("./identity-link");
    const notFound = Object.assign(new Error("not found"), { name: "NotFoundError" });
    joinActionParticipationMock.mockRejectedValueOnce(notFound);
    await expect(requestCleanMyMapParticipation({} as never, { actionId: "action-1", clerkId: "user-1", actionPhase: "pre_action" }))
      .resolves.toEqual({ status: "unavailable", store: "action_registrations" });
    const validation = Object.assign(new Error("invalid"), { name: "ValidationError" });
    claimFinishedActionParticipationMock.mockRejectedValueOnce(validation);
    await expect(requestCleanMyMapParticipation({} as never, { actionId: "action-1", clerkId: "user-1", actionPhase: "post_action_complete" }))
      .resolves.toEqual({ status: "unavailable", store: "action_participants" });
    joinActionParticipationMock.mockRejectedValueOnce(new Error("dependency down"));
    await expect(requestCleanMyMapParticipation({} as never, { actionId: "action-1", clerkId: "user-1", actionPhase: "pre_action" })).rejects.toThrow("dependency down");
  });

  it("fails closed when verified identity reads or the team projection are malformed", async () => {
    const { loadSpogomiIdentityState } = await import("./identity-link");
    const readErrorFrom = vi.fn((table: string) => {
      const chain = {} as Record<string, ReturnType<typeof vi.fn>>;
      chain.select = vi.fn(() => chain);
      chain.eq = vi.fn(() => chain);
      chain.limit = vi.fn(async () => ({ data: null, error: { message: "participant read failed" } }));
      chain.maybeSingle = vi.fn(async () => ({ data: { action_id: "action-1" }, error: null }));
      if (table === "spogomi_events") chain.maybeSingle = vi.fn(async () => ({ data: { action_id: "action-1" }, error: null }));
      return chain;
    });
    await expect(loadSpogomiIdentityState({ from: readErrorFrom } as never, { eventId: "event-1", clerkId: "user-1" })).rejects.toThrow("participant read failed");

    const malformedTeam = (table: string) => {
      const chain = {} as Record<string, ReturnType<typeof vi.fn>>;
      chain.select = vi.fn(() => chain);
      chain.eq = vi.fn(() => chain);
      chain.limit = vi.fn(async () => ({ data: table === "spogomi_participants" ? [{ id: "participant-1", team_id: "team-1", account_link_status: "verified" }] : null, error: null }));
      chain.maybeSingle = vi.fn(async () => ({ data: table === "spogomi_events" ? { action_id: "action-1" } : table === "actions" ? { action_phase: "pre_action" } : table === "spogomi_teams" ? { id: "team-1", division_id: "division-1" } : table === "spogomi_divisions" ? { division_type: "casual" } : null, error: null }));
      return chain;
    };
    await expect(loadSpogomiIdentityState({ from: vi.fn(malformedTeam) } as never, { eventId: "event-1", clerkId: "user-1" })).resolves.toMatchObject({
      state: "identity_verified",
      team: { divisionType: "casual", publishedResults: null },
    });
  });

  it("keeps proof, uniqueness, audit and private access in the database contract", () => {
    expect(migration).toContain("spogomi_participants_verified_account_per_event");
    expect(migration).toContain("spogomi_participants_identity_link_code_hash_unique");
    expect(migration).toContain("spogomi_identity_link_events");
    expect(migration).toContain("claim_spogomi_identity_link");
    expect(migration).toContain("for update");
    expect(migration).toMatch(/revoke all on function public\.claim_spogomi_identity_link[\s\S]*?from public, anon, authenticated/i);
    expect(migration).not.toMatch(/grant .*spogomi_identity_link_events.*authenticated/i);
    expect(migration).not.toContain("create user");
    expect(migration).not.toContain("display_name");
  });

  it("never uses a name match and keeps action participation on existing stores", () => {
    expect(claimRoute).toContain("claimSpogomiIdentityLink");
    expect(claimRoute).toContain("resumeSpogomiIdentityParticipation");
    expect(claimRoute).toContain("loadSpogomiIdentityState");
    expect(claimRoute).toContain("code: z.string().trim().min(16).max(100).optional()");
    expect(claimRoute).toContain("export async function GET");
    expect(claimRoute).not.toContain("display_name");
    expect(claimRoute).not.toContain("action_participants");
  });

  it("recovers a verified identity without a second code and does not re-request existing participation", async () => {
    const { resumeSpogomiIdentityParticipation } = await import("./identity-link");
    const actionRegistration = { registration_status: "pending" };
    const supabase = {
      from: vi.fn((table: string) => table === "spogomi_events"
        ? createIdentityLinkChain({ action_id: "action-1" })
        : table === "spogomi_participants"
          ? createIdentityLinkChain([{ id: "participant-1", clerk_id: "user-1", account_link_status: "verified", attendance_status: "present" }], true)
          : table === "actions"
            ? createIdentityLinkChain({ action_phase: "pre_action" })
            : createIdentityLinkChain(actionRegistration)),
    } as never;

    await expect(resumeSpogomiIdentityParticipation(supabase, { eventId: "event-1", clerkId: "user-1" })).resolves.toMatchObject({
      state: "participation_pending",
      participation: { status: "pending", store: "action_registrations" },
    });
    expect(joinActionParticipationMock).not.toHaveBeenCalled();
  });

  it("uses the canonical post-action claim store when the action is complete", async () => {
    const { resumeSpogomiIdentityParticipation } = await import("./identity-link");
    claimFinishedActionParticipationMock.mockResolvedValueOnce({ participationStatus: "pending" });
    const supabase = {
      from: vi.fn((table: string) => table === "spogomi_events"
        ? createIdentityLinkChain({ action_id: "action-1" })
        : table === "spogomi_participants"
          ? createIdentityLinkChain([{ id: "participant-1", attendance_status: "present" }], true)
          : table === "actions"
            ? createIdentityLinkChain({ action_phase: "post_action_complete" })
            : createIdentityLinkChain(null)),
    } as never;

    await expect(resumeSpogomiIdentityParticipation(supabase, { eventId: "event-1", clerkId: "user-1" })).resolves.toMatchObject({
      state: "participation_pending",
      participation: { store: "action_participants" },
    });
    expect(claimFinishedActionParticipationMock).toHaveBeenCalledWith(supabase, { actionId: "action-1", userId: "user-1" });
  });

  it("does not silently reactivate a cancelled request and denies another account without roster details", async () => {
    const { resumeSpogomiIdentityParticipation, loadSpogomiIdentityState } = await import("./identity-link");
    await expect(resumeSpogomiIdentityParticipation(
      makeIdentityLinkSupabase([{ id: "participant-1", attendance_status: "unknown" }], "cancelled"),
      { eventId: "event-1", clerkId: "user-1" },
    )).resolves.toMatchObject({ state: "participation_cancelled" });
    expect(joinActionParticipationMock).not.toHaveBeenCalled();

    await expect(loadSpogomiIdentityState(
      makeIdentityLinkSupabase([], null),
      { eventId: "event-1", clerkId: "user-2" },
    )).resolves.toMatchObject({ state: "identity_unlinked", participantId: null });
    await expect(resumeSpogomiIdentityParticipation(
      makeIdentityLinkSupabase([], null),
      { eventId: "event-1", clerkId: "user-2" },
    )).rejects.toMatchObject({ kind: "not_found" });
  });

  it("loads only the linked team's public projection after identity verification", async () => {
    const { loadSpogomiIdentityState } = await import("./identity-link");
    loadSpogomiResultsProjectionMock.mockResolvedValue({
      results: {
        sport: { entries: [{ teamId: "team-1", status: "certified", rank: 2, score: 84, countedButts: null, ratio: null }] },
        butts: { entries: [{ teamId: "team-1", status: "unavailable", rank: null }] },
      },
    });
    const makeChain = (data: unknown) => {
      const chain = {
        select: vi.fn(() => chain),
        eq: vi.fn(() => chain),
        limit: vi.fn(async () => ({ data, error: null })),
        maybeSingle: vi.fn(async () => ({ data, error: null })),
      };
      return chain;
    };
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "spogomi_events") return makeChain({ action_id: "action-1" });
        if (table === "spogomi_participants") return makeChain([{ id: "participant-1", clerk_id: "user-1", division_id: "division-casual", team_id: "team-1", account_link_status: "verified", attendance_status: "present" }]);
        if (table === "actions") return makeChain({ action_phase: "post_action_complete" });
        if (table === "spogomi_teams") return makeChain({ id: "team-1", division_id: "division-casual", team_number: 7, public_name: "Équipe verte" });
        if (table === "spogomi_divisions") return makeChain({ division_type: "casual" });
        return makeChain({ participation_status: "pending" });
      }),
    } as never;

    await expect(loadSpogomiIdentityState(supabase, { eventId: "event-1", clerkId: "user-1" })).resolves.toMatchObject({
      state: "participation_pending",
      team: {
        teamId: "team-1",
        divisionId: "division-casual",
        publicName: "Équipe verte",
        teamNumber: 7,
        divisionType: "casual",
        attendanceStatus: "present",
        participationStatus: "pending",
        publishedResults: {
          sport: { status: "certified", rank: 2, score: 84 },
          butts: null,
        },
      },
    });
    expect(loadSpogomiResultsProjectionMock).toHaveBeenCalledWith({ supabase, eventId: "event-1", publicOnly: true });
  });

  it("loads the linked World Cup results when a mixed edition reuses the team number", async () => {
    const { loadSpogomiIdentityState } = await import("./identity-link");
    loadSpogomiResultsProjectionMock.mockResolvedValue({
      event: { mode: "mixed" },
      results: {
        sport: { entries: [{ teamId: "casual-team-1", status: "certified", rank: 1, score: 40 }] },
        butts: { entries: [{ teamId: "casual-team-1", status: "certified", rank: 1, ratio: 2 }] },
        divisions: [
          { id: "division-casual", sport: { entries: [{ teamId: "casual-team-1", status: "certified", rank: 1, score: 40 }] }, butts: { entries: [{ teamId: "casual-team-1", status: "certified", rank: 1, ratio: 2 }] } },
          { id: "division-world", sport: { entries: [{ teamId: "world-team-1", status: "certified", rank: 3, score: 90 }] }, butts: { entries: [{ teamId: "world-team-1", status: "provisional", rank: 2, ratio: 4 }] } },
        ],
      },
    });
    const makeChain = (data: unknown) => {
      const chain = {
        select: vi.fn(() => chain),
        eq: vi.fn(() => chain),
        limit: vi.fn(async () => ({ data, error: null })),
        maybeSingle: vi.fn(async () => ({ data, error: null })),
      };
      return chain;
    };
    const supabase = {
      from: vi.fn((table: string) => {
        if (table === "spogomi_events") return makeChain({ action_id: "action-1" });
        if (table === "spogomi_participants") return makeChain([{ id: "participant-1", division_id: "division-world", team_id: "world-team-1", account_link_status: "verified", attendance_status: "present" }]);
        if (table === "actions") return makeChain({ action_phase: "post_action_complete" });
        if (table === "spogomi_teams") return makeChain({ id: "world-team-1", division_id: "division-world", team_number: 1, public_name: "World Cup" });
        if (table === "spogomi_divisions") return makeChain({ division_type: "world_cup" });
        return makeChain({ participation_status: "confirmed" });
      }),
    } as never;

    await expect(loadSpogomiIdentityState(supabase, { eventId: "event-1", clerkId: "user-1" })).resolves.toMatchObject({
      team: {
        teamNumber: 1,
        divisionType: "world_cup",
        publishedResults: {
          sport: { rank: 3, score: 90, status: "certified" },
          butts: { rank: 2, ratio: 4, status: "provisional" },
        },
      },
    });
  });

  it("fails closed when a mixed team's division is absent from the public projection", async () => {
    const { loadSpogomiIdentityState } = await import("./identity-link");
    loadSpogomiResultsProjectionMock.mockResolvedValue({ event: { mode: "mixed" }, results: { divisions: [{ id: "division-casual", sport: { entries: [] }, butts: { entries: [] } }] } });
    const supabase = {
      from: vi.fn((table: string) => table === "spogomi_events"
        ? createIdentityLinkChain({ action_id: "action-1" })
        : table === "spogomi_participants"
          ? createIdentityLinkChain([{ id: "participant-1", division_id: "division-world", team_id: "world-team-1", account_link_status: "verified", attendance_status: "present" }], true)
          : table === "actions"
            ? createIdentityLinkChain({ action_phase: "pre_action" })
            : table === "spogomi_teams"
              ? createIdentityLinkChain({ id: "world-team-1", division_id: "division-world", team_number: 1, public_name: "World Cup" })
              : table === "spogomi_divisions"
                ? createIdentityLinkChain({ division_type: "world_cup" })
                : createIdentityLinkChain({ registration_status: "pending" })),
    } as never;

    await expect(loadSpogomiIdentityState(supabase, { eventId: "event-1", clerkId: "user-1" })).resolves.toMatchObject({
      team: { divisionType: "world_cup", publishedResults: null },
    });
  });
});
