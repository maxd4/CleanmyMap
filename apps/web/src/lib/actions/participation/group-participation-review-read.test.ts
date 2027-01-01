import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { loadActionParticipationReviewPage, loadActionParticipationReviews, searchActionParticipationCandidates } from "./group-participation-review-read";

describe("action participation review read", () => {
  it("excludes pending manual invitations from the future-action review queue", async () => {
    const registrationRows = [
      {
        id: "manual-invitation-1",
        action_id: "action-1",
        created_at: "2026-06-01T09:00:00Z",
        registered_at: "2026-06-01T09:00:00Z",
        updated_at: "2026-06-01T09:00:00Z",
        user_id: "invitee-1",
        registration_status: "pending",
        registration_source: "manual_add",
      },
      {
        id: "group-request-1",
        action_id: "action-1",
        created_at: "2026-06-01T10:00:00Z",
        registered_at: "2026-06-01T10:00:00Z",
        updated_at: "2026-06-01T10:00:00Z",
        user_id: "requester-1",
        registration_status: "pending",
        registration_source: "group_form",
      },
    ];
    const profiles = [{ id: "requester-1", display_name: "Alice", handle: "alice" }];
    const registrationState: Record<string, string> = {};
    const registrationChain = {
      select: vi.fn(() => registrationChain),
      eq: vi.fn((field: string, value: string) => {
        registrationState[field] = value;
        return registrationChain;
      }),
      in: vi.fn(() => registrationChain),
      order: vi.fn(() => registrationChain),
      range: vi.fn(async (from: number, to: number) => ({
        data: registrationRows.filter((row) =>
          !registrationState.registration_source || row.registration_source === registrationState.registration_source,
        ).slice(from, to + 1),
        error: null,
      })),
    };
    const profileChain = {
      select: vi.fn(() => profileChain),
      in: vi.fn(() => profileChain),
      limit: vi.fn(async () => ({ data: profiles, error: null })),
    };
    const supabase = {
      from: vi.fn((table: string) => table === "public_profiles" ? profileChain : registrationChain),
    } as unknown as SupabaseClient;

    const result = await loadActionParticipationReviews(supabase, {
      actionId: "action-1",
      actionPhase: "pre_action",
      statuses: ["pending"],
    });

    expect(registrationState.registration_source).toBe("group_form");
    expect(result.map((item) => item.id)).toEqual(["group-request-1"]);
    expect(result[0]?.participationSource).toBe("group_form");
  });

  it("paginates every confirmed participant with a stable offset and optional identity filter", async () => {
    const participantRows = Array.from({ length: 101 }, (_, index) => ({
      id: `participant-row-${index}`,
      action_id: "action-1",
      created_at: `2026-10-19T10:${String(index).padStart(2, "0")}:00Z`,
      updated_at: `2026-10-19T10:${String(index).padStart(2, "0")}:00Z`,
      joined_at: `2026-10-19T10:${String(index).padStart(2, "0")}:00Z`,
      user_id: `user-${String(index).padStart(3, "0")}`,
      participation_status: "confirmed",
      participation_source: "group_form",
    }));
    const state: Record<string, unknown> = {};
    const participantChain = {
      select: vi.fn(() => participantChain),
      eq: vi.fn((field: string, value: string) => { state[field] = value; return participantChain; }),
      in: vi.fn(() => participantChain),
      order: vi.fn(() => participantChain),
      range: vi.fn(async (from: number, to: number) => ({ data: participantRows.filter((row) => !state.user_id || row.user_id === state.user_id).slice(from, to + 1), error: null })),
    };
    const profileChain = {
      select: vi.fn(() => profileChain),
      in: vi.fn(() => profileChain),
      limit: vi.fn(async () => ({ data: [], error: null })),
    };
    const spogomiChain = {
      select: vi.fn(() => spogomiChain),
      eq: vi.fn(() => spogomiChain),
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    };
    const supabase = {
      from: vi.fn((table: string) => table === "action_participants" ? participantChain : table === "public_profiles" ? profileChain : spogomiChain),
    } as unknown as SupabaseClient;

    const firstPage = await loadActionParticipationReviewPage(supabase, {
      actionId: "action-1",
      actionPhase: "post_action_complete",
      statuses: ["confirmed"],
      limit: 100,
    });
    expect(firstPage.items).toHaveLength(100);
    expect(firstPage.items[0]?.userId).toBe("user-000");
    expect(firstPage.nextOffset).toBe(100);
    expect(firstPage.hasMore).toBe(true);

    const lastPage = await loadActionParticipationReviewPage(supabase, {
      actionId: "action-1",
      actionPhase: "post_action_complete",
      statuses: ["confirmed"],
      limit: 100,
      offset: 0,
      userId: "user-100",
    });
    expect(lastPage.items.map((item) => item.userId)).toEqual(["user-100"]);
    expect(state.user_id).toBe("user-100");
    expect(lastPage.hasMore).toBe(false);
  });
});

describe("participation candidate search and review evidence", () => {
  it("prefers exact identities, deduplicates results and bounds the query", async () => {
    const row = { id: "user", display_name: "  Alice  ", handle: " alice ", previous_handle: " old_alice " };
    const eq = vi.fn(() => chain);
    const limit = vi.fn(async () => ({ data: [row], error: null }));
    const chain = { select: () => chain, eq, limit };
    const supabase = { from: vi.fn(() => chain) } as unknown as SupabaseClient;
    expect(await searchActionParticipationCandidates(supabase, " alice ", 100)).toEqual([
      { userId: "user", displayName: "Alice", handle: "alice", previousHandle: "old_alice" },
    ]);
    expect(eq).toHaveBeenCalledWith("id", "alice");
    expect(eq).toHaveBeenCalledWith("handle", "alice");
    expect(eq).toHaveBeenCalledWith("previous_handle", "alice");
    expect(limit).toHaveBeenCalledWith(20);
    expect(await searchActionParticipationCandidates(supabase, "  ")).toEqual([]);
  });

  it("escapes wildcard searches and tolerates unavailable profile search", async () => {
    let partial = false;
    const or = vi.fn(() => { partial = true; return chain; });
    const chain = { select: () => chain, eq: () => chain, or, order: () => chain,
      limit: vi.fn(async () => partial ? { data: [{ id: "fallback", display_name: " ", handle: null },
        { id: "fallback", display_name: " ", handle: null }], error: null } : { data: null, error: { message: "unavailable" } }) };
    const supabase = { from: () => chain } as unknown as SupabaseClient;
    expect(await searchActionParticipationCandidates(supabase, "a%_")).toEqual([
      { userId: "fallback", displayName: "fallback", handle: null, previousHandle: null },
    ]);
    expect(or).toHaveBeenCalledWith(expect.stringContaining("a\\%\\_"));
    chain.limit.mockResolvedValue({ data: null, error: { message: "unavailable" } });
    expect(await searchActionParticipationCandidates(supabase, "missing")).toEqual([]);
  });

  it("combines claim registration and verified attendance without requiring the optional schema", async () => {
    const rows = [
      { id: "p1", action_id: "action", user_id: "alice", created_at: "t1", participation_status: "confirmed",
        participation_source: "post_action_claim", collection_status: "collected" },
      { id: "p2", action_id: "action", user_id: "bob", created_at: "t2", participation_status: "confirmed",
        participation_source: "group_form", collection_status: "not_collected" },
    ];
    let optionalFailure = false;
    const supabase = { from: (table: string) => {
      const chain = {
        select: () => chain, eq: () => chain, in: () => chain, order: () => chain,
        range: async () => ({ data: rows, error: null }),
        limit: async () => ({ data: [{ id: "alice", display_name: null, handle: "alice-handle", previous_handle: "alice-previous" }], error: null }),
        maybeSingle: async () => { if (optionalFailure) throw new Error("schema unavailable"); return { data: { id: "event" }, error: null }; },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(table === "action_registrations"
          ? { data: [{ user_id: " alice " }], error: null }
          : { data: [{ clerk_id: "alice", attendance_status: "present" }, { clerk_id: "bob", attendance_status: "absent" }], error: null }).then(resolve),
      };
      return chain;
    } } as unknown as SupabaseClient;
    const params = { actionId: "action", actionPhase: "post_action_complete" as const, statuses: ["confirmed" as const] };
    const page = await loadActionParticipationReviewPage(supabase, params);
    expect(page.items[0]).toMatchObject({ displayName: "alice-handle", previousHandle: "alice-previous", wasRegisteredBeforeAction: true, spogomiIdentityStatus: "verified_present" });
    expect(page.items[1]).toMatchObject({ displayName: "bob", wasRegisteredBeforeAction: false, spogomiIdentityStatus: "verified_not_present" });
    optionalFailure = true;
    const fallback = await loadActionParticipationReviewPage(supabase, params);
    expect(fallback.items[0].spogomiIdentityStatus).toBeUndefined();
    expect(fallback.items[0].wasRegisteredBeforeAction).toBe(true);
  });
});
