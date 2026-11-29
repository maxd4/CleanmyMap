import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appendActionMetadataToNotes } from "../metadata";
import { cancelActionParticipation, joinActionParticipation } from "./group-participation-membership";

type ActionFixture = {
  status: "pending" | "approved" | "rejected" | "cancelled";
  moderation_visibility: "visible" | "hidden" | null;
  action_phase: "pre_action" | "post_action_complete";
  action_date: string;
  event_start_time: string | null;
  published_at: string | null;
  notes: string | null;
};

function createActionSupabase(action: ActionFixture) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => ({ data: action, error: null })),
  };
  const supabase = {
    from: vi.fn((table: string) => {
      if (table !== "actions") {
        throw new Error(`Unexpected mutation/read of ${table}`);
      }
      return chain;
    }),
  };
  return { supabase: supabase as unknown as SupabaseClient, from: supabase.from };
}

function createMembershipSupabase(action: ActionFixture, initialRecord: Record<string, unknown> | null = null) {
  let record = initialRecord;
  let participants = initialRecord?.registration_status === "confirmed" ? 1 : 0;
  const inserted: Array<Record<string, unknown>> = [];
  const from = vi.fn((table: string) => {
    let operation: "select" | "insert" | "update" = "select";
    let payload: Record<string, unknown> = {};
    const query: Record<string, unknown> = {};
    query.select = vi.fn(() => query);
    query.eq = vi.fn(() => query);
    query.update = vi.fn((data: Record<string, unknown>) => { operation = "update"; payload = data; return query; });
    query.insert = vi.fn((data: Record<string, unknown>) => { operation = "insert"; payload = data; return query; });
    query.maybeSingle = vi.fn(async () => ({ data: table === "actions" ? action : record, error: null }));
    query.single = vi.fn(async () => {
      if (operation === "insert") {
        record = { id: "registration-1", action_id: "action-1", created_at: payload.registered_at, updated_at: payload.registered_at, registration_cancellation_reason: null, ...payload };
        inserted.push(record);
      } else if (operation === "update" && record) {
        record = { ...record, ...payload, updated_at: payload.registered_at };
      }
      participants = record?.registration_status === "confirmed" ? 1 : 0;
      return { data: record, error: null };
    });
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ count: participants, data: [], error: null }).then(resolve);
    if (table !== "actions" && table !== "action_registrations") throw new Error(`Unexpected table ${table}`);
    return query;
  });
  return { supabase: { from } as unknown as SupabaseClient, from, inserted };
}

describe("joinActionParticipation eligibility boundary", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-09-14T09:00:00.000Z") }));
  afterEach(() => vi.useRealTimers());

  it.each([
    ["past", { action_date: "2026-09-13" }],
    ["rejected", { status: "rejected" as const }],
    ["cancelled", { status: "cancelled" as const }],
    ["hidden", { moderation_visibility: "hidden" as const }],
    ["unpublished", { published_at: null }],
    ["not a pre-action", { action_phase: "post_action_complete" as const }],
    [
      "closed group form",
      { notes: appendActionMetadataToNotes("Fermée", { groupJoinEnabled: false }) },
    ],
  ] as const)("fails closed and does not mutate a %s action", async (_label, override) => {
    const action: ActionFixture = {
      status: "approved",
      moderation_visibility: "visible",
      action_phase: "pre_action",
      action_date: "2026-09-15",
      event_start_time: "10:00",
      published_at: "2026-09-01T10:00:00.000Z",
      notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
      ...override,
    };
    const { supabase, from } = createActionSupabase(action);

    await expect(
      joinActionParticipation(supabase, {
        actionId: "action-ineligible",
        userId: "user-1",
        isAdminLike: false,
      }),
    ).rejects.toMatchObject({ name: "NotFoundError" });

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("actions");
  });
});

describe("joinActionParticipation membership transitions", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-09-14T09:00:00.000Z") }));
  afterEach(() => vi.useRealTimers());

  const openAction: ActionFixture = {
    status: "approved", moderation_visibility: "visible", action_phase: "pre_action",
    action_date: "2026-09-15", event_start_time: "10:00", published_at: "2026-09-01T10:00:00.000Z",
    notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
  };

  it("creates a pending guest registration and reports its persisted state", async () => {
    const { supabase, inserted } = createMembershipSupabase(openAction);
    const result = await joinActionParticipation(supabase, { actionId: "action-1", userId: "user-1", isAdminLike: false });
    expect(inserted[0]).toMatchObject({ registration_status: "pending", registration_source: "group_form", user_id: "user-1" });
    expect(result).toMatchObject({ alreadyJoined: false, participationStatus: "pending", participantsCount: 0 });
  });

  it("confirms an admin registration and does not downgrade an existing confirmed participant", async () => {
    const fresh = createMembershipSupabase(openAction);
    const joined = await joinActionParticipation(fresh.supabase, { actionId: "action-1", userId: "admin-1", isAdminLike: true });
    expect(joined).toMatchObject({ participationStatus: "confirmed", participationSource: "admin_override", participantsCount: 1 });

    const existing = createMembershipSupabase(openAction, {
      id: "registration-2", action_id: "action-1", user_id: "member-1", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: "2026-09-11T00:00:00.000Z", updated_at: null, registration_status: "confirmed",
      registration_source: "group_join", registration_cancellation_reason: null,
    });
    const duplicate = await joinActionParticipation(existing.supabase, { actionId: "action-1", userId: "member-1", isAdminLike: false });
    expect(duplicate).toMatchObject({ alreadyJoined: true, participationStatus: "confirmed", participantsCount: 1 });
    expect(existing.inserted).toHaveLength(0);
  });

  it("rejects cancellation of a missing request and returns an idempotent cancelled result", async () => {
    const missing = createMembershipSupabase(openAction);
    await expect(cancelActionParticipation(missing.supabase, { actionId: "action-1", userId: "missing" }))
      .rejects.toMatchObject({ name: "NotFoundError" });
    const cancelled = createMembershipSupabase(openAction, {
      id: "registration-3", action_id: "action-1", user_id: "member-2", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: null, updated_at: null, registration_status: "cancelled", registration_source: "group_join",
      registration_cancellation_reason: null,
    });
    await expect(cancelActionParticipation(cancelled.supabase, { actionId: "action-1", userId: "member-2" }))
      .resolves.toMatchObject({ alreadyCancelled: true, participationStatus: "cancelled", participantsCount: 0 });
  });
});
