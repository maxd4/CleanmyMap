import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { claimFinishedActionParticipation } from "./post-action-claims";

function createActionChain(action: Record<string, unknown>) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => ({ data: action, error: null })),
  };
  return chain;
}

function createSupabase(action: Record<string, unknown>, rpc = vi.fn()) {
  return {
    from: vi.fn((table: string) => {
      if (table !== "actions") throw new Error(`Unexpected table: ${table}`);
      return createActionChain(action);
    }),
    rpc,
  } as unknown as SupabaseClient;
}

describe("claimFinishedActionParticipation private access boundary", () => {
  const privateAction = {
    access_mode: "invite_link",
    status: "approved",
    moderation_visibility: "visible",
    published_at: "2026-10-10T10:00:00.000Z",
    action_phase: "post_action_complete",
    action_date: "2026-10-01",
    event_start_time: "09:00:00",
  };

  it("refuses a private action when only the action id is available", async () => {
    const rpc = vi.fn();
    const supabase = createSupabase(privateAction, rpc);

    await expect(claimFinishedActionParticipation(supabase, {
      actionId: "action-private-1",
      userId: "user-1",
    })).rejects.toMatchObject({ name: "NotFoundError" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes the invitation hash to the atomic RPC and keeps the request pending", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        action_id: "action-private-1",
        participant_user_id: "user-1",
        participation_status: "pending",
        participation_source: "post_action_claim",
        joined_at: "2026-10-19T10:00:00.000Z",
        updated_at: "2026-10-19T10:00:00.000Z",
        already_requested: false,
      }],
      error: null,
    });
    const supabase = createSupabase(privateAction, rpc);

    await expect(claimFinishedActionParticipation(supabase, {
      actionId: "action-private-1",
      userId: "user-1",
      tokenHash: "a".repeat(64),
    })).resolves.toMatchObject({
      actionId: "action-private-1",
      participantUserId: "user-1",
      participationStatus: "pending",
      participationSource: "post_action_claim",
      alreadyRequested: false,
      previousValue: null,
    });
    expect(rpc).toHaveBeenCalledWith("claim_private_action_participation", {
      p_action_id: "action-private-1",
      p_user_id: "user-1",
      p_token_hash: "a".repeat(64),
    });
  });

  it("keeps revoked or already refused private requests terminal", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: "private_post_action_claim_invitation_invalid" } })
      .mockResolvedValueOnce({ data: null, error: { message: "private_post_action_claim_already_decided" } });
    const supabase = createSupabase(privateAction, rpc);
    const params = { actionId: "action-private-1", userId: "user-1", tokenHash: "b".repeat(64) };

    await expect(claimFinishedActionParticipation(supabase, params)).rejects.toMatchObject({ name: "NotFoundError" });
    await expect(claimFinishedActionParticipation(supabase, params)).rejects.toMatchObject({
      name: "ValidationError",
      message: "Cette demande a déjà été refusée ou annulée.",
    });
  });

  it("submits only the supplied present roster id to the atomic claim RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        action_id: "public-action-1", participant_user_id: "user-9",
        participation_status: "pending", participation_source: "post_action_claim",
        joined_at: "2026-11-20T10:00:00.000Z", updated_at: null,
        already_requested: false, attendance_entry_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      }],
      error: null,
    });
    const supabase = createSupabase({
      ...privateAction,
      access_mode: "public",
    }, rpc);

    await expect(claimFinishedActionParticipation(supabase, {
      actionId: "public-action-1",
      userId: "user-9",
      rosterEntryId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    })).resolves.toMatchObject({
      participationStatus: "pending",
      participationSource: "post_action_claim",
      alreadyRequested: false,
    });
    expect(rpc).toHaveBeenCalledWith("request_action_attendance_claim", {
      p_action_id: "public-action-1",
      p_user_id: "user-9",
      p_attendance_entry_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
  });

  it("maps an unknown or unavailable roster id to the same non-enumerable not-found result", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "P0002", message: "attendance_claim_unavailable" } });
    const supabase = createSupabase({ ...privateAction, access_mode: "public" }, rpc);

    await expect(claimFinishedActionParticipation(supabase, {
      actionId: "public-action-1", userId: "user-9", rosterEntryId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    })).rejects.toMatchObject({ name: "NotFoundError" });
  });
});

describe("public post-action claim transitions", () => {
  const action = {
    access_mode: "public", status: "approved", moderation_visibility: "visible",
    published_at: "2026-10-10T10:00:00.000Z", action_phase: "post_action_complete",
    action_date: "2026-10-01", event_start_time: "09:00:00",
  };
  const params = { actionId: "action-1", userId: "user-1", now: new Date("2026-11-01T10:00:00Z") };
  const record = {
    action_id: "action-1", created_at: "2026-10-20T10:00:00Z", joined_at: null, updated_at: null,
    participation_status: "pending", participation_source: "post_action_claim",
  };

  function publicStore(existing: Record<string, unknown> | null, insertError?: { code: string; message: string }) {
    const insert = vi.fn(() => chain);
    const chain = {
      select: () => chain, eq: () => chain, insert,
      maybeSingle: async () => ({ data: existing, error: null }),
      single: async () => ({ data: insertError ? null : record, error: insertError ?? null }),
    };
    const actionChain = createActionChain(action);
    const supabase = { from: (table: string) => table === "actions" ? actionChain : chain } as unknown as SupabaseClient;
    return { supabase, insert };
  }

  it("reuses pending claims and rejects previously cancelled or unrelated requests", async () => {
    const pending = publicStore(record);
    const result = await claimFinishedActionParticipation(pending.supabase, params);
    expect(result).toMatchObject({ alreadyRequested: true, joinedAt: record.created_at, previousValue: result.newValue });
    expect(pending.insert).not.toHaveBeenCalled();
    const cancelled = publicStore({ ...record, participation_status: "cancelled" });
    await expect(claimFinishedActionParticipation(cancelled.supabase, params)).rejects.toMatchObject({
      name: "ValidationError", message: "Cette demande a déjà été refusée ou annulée.",
    });
    const unrelated = publicStore({ ...record, participation_source: "group_form" });
    await expect(claimFinishedActionParticipation(unrelated.supabase, params)).rejects.toMatchObject({ name: "ValidationError" });
  });

  it("recovers a concurrent claim and propagates other insert failures", async () => {
    let reads = 0;
    const chain = {
      select: () => chain, eq: () => chain, insert: () => chain,
      maybeSingle: async () => ({ data: reads++ ? record : null, error: null }),
      single: async () => ({ data: null, error: { code: "23505", message: "duplicate" } }),
    };
    const supabase = { from: (table: string) => table === "actions" ? createActionChain(action) : chain } as unknown as SupabaseClient;
    await expect(claimFinishedActionParticipation(supabase, params)).resolves.toMatchObject({ alreadyRequested: true });
    expect(reads).toBe(2);
    const failing = publicStore(null, { code: "42501", message: "permission denied" });
    await expect(claimFinishedActionParticipation(failing.supabase, params)).rejects.toThrow("permission denied");
    expect(failing.insert).toHaveBeenCalledOnce();
  });

  it("creates a pending claim with no previous audit value", async () => {
    const store = publicStore(null);
    await expect(claimFinishedActionParticipation(store.supabase, params)).resolves.toMatchObject({
      alreadyRequested: false, participationStatus: "pending", participationSource: "post_action_claim", previousValue: null,
    });
    expect(store.insert).toHaveBeenCalledWith(expect.objectContaining({ action_id: params.actionId, user_id: params.userId,
      participation_status: "pending", participation_source: "post_action_claim" }));
  });

  it("rejects hidden or future actions before reading participant data", async () => {
    for (const change of [{ moderation_visibility: "hidden" }, { action_date: "2027-01-01" }, { status: "pending" }]) {
      const supabase = createSupabase({ ...action, ...change });
      await expect(claimFinishedActionParticipation(supabase, params)).rejects.toMatchObject({ name: "NotFoundError" });
    }
  });

  it("rejects roster responses for a different action, user or source", async () => {
    for (const change of [{ action_id: "other" }, { participant_user_id: "other" }, { participation_source: "group_form" }]) {
      const rpc = vi.fn().mockResolvedValue({ data: {
        action_id: params.actionId, participant_user_id: params.userId, participation_source: "post_action_claim", ...change,
      }, error: null });
      await expect(claimFinishedActionParticipation(createSupabase(action, rpc), {
        ...params, rosterEntryId: "entry-1",
      })).rejects.toMatchObject({ name: "NotFoundError" });
    }
  });
});
