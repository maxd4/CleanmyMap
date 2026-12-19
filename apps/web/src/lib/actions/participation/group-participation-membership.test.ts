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
  access_mode?: "public" | "invite_link" | "internal";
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

function createMembershipSupabase(
  action: ActionFixture,
  initialRecord: Record<string, unknown> | null = null,
  recovery: { duplicateOnInsert?: Record<string, unknown>; conflictOnUpdate?: Record<string, unknown> } = {},
) {
  let record = initialRecord;
  let participants = initialRecord?.registration_status === "confirmed" ? 1 : 0;
  const inserted: Array<Record<string, unknown>> = [];
  const updates: Array<Record<string, unknown>> = [];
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
        if (recovery.duplicateOnInsert) {
          record = recovery.duplicateOnInsert;
          return { data: null, error: { code: "23505", message: "duplicate registration" } };
        }
        record = { id: "registration-1", action_id: "action-1", created_at: payload.registered_at, updated_at: payload.registered_at, registration_cancellation_reason: null, ...payload };
        inserted.push(record);
      } else if (operation === "update" && record) {
        if (recovery.conflictOnUpdate) {
          record = recovery.conflictOnUpdate;
          return { data: null, error: { code: "PGRST116", message: "0 rows updated" } };
        }
        updates.push(payload);
        record = { ...record, ...payload, updated_at: payload.registered_at };
      }
      participants = record?.registration_status === "confirmed" ? 1 : 0;
      return { data: record, error: null };
    });
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ count: participants, data: [], error: null }).then(resolve);
    if (table !== "actions" && table !== "action_registrations") throw new Error(`Unexpected table ${table}`);
    return query;
  });
  return { supabase: { from } as unknown as SupabaseClient, from, inserted, updates };
}

describe("joinActionParticipation eligibility boundary", () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date("2026-09-14T09:00:00.000Z") }));
  afterEach(() => vi.useRealTimers());

  it("fails closed when the action disappears before registration is read", async () => {
    const { supabase, from } = createActionSupabase(null as unknown as ActionFixture);
    await expect(joinActionParticipation(supabase, {
      actionId: "deleted-action", userId: "user-1", isAdminLike: false,
    })).rejects.toMatchObject({ name: "NotFoundError" });
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("actions");
  });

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

  it("routes internal registration through the organization-scoped atomic RPC", async () => {
    const base = createMembershipSupabase({ ...openAction, access_mode: "internal" });
    const rpc = vi.fn(async () => ({ data: [{
      action_id: "action-1", created_at: "2026-09-14T09:00:00.000Z", registered_at: "2026-09-14T09:00:00.000Z",
      updated_at: "2026-09-14T09:00:00.000Z", registration_status: "pending", registration_source: "group_form",
      registration_cancellation_reason: null, manual_invitation_version: 0,
      already_cancelled: false,
    }], error: null }));
    const supabase = { ...base.supabase, rpc } as unknown as SupabaseClient;
    await expect(joinActionParticipation(supabase, {
      actionId: "action-1", userId: "member-1", isAdminLike: false,
      accessScope: "organization", organizationId: "org-alpha",
    })).resolves.toMatchObject({ participationStatus: "pending", participationSource: "group_form" });
    expect(rpc).toHaveBeenCalledWith("mutate_internal_action_registration", expect.objectContaining({
      p_action_id: "action-1", p_organization_id: "org-alpha", p_actor_id: "member-1", p_operation: "join",
    }));
    expect(base.inserted).toHaveLength(0);
  });

  it("hides an internal action from an unscoped or foreign organization join", async () => {
    const base = createMembershipSupabase({ ...openAction, access_mode: "internal" });
    const rpc = vi.fn();
    const supabase = { ...base.supabase, rpc } as unknown as SupabaseClient;
    await expect(joinActionParticipation(supabase, {
      actionId: "action-1", userId: "stranger", isAdminLike: false,
    })).rejects.toMatchObject({ name: "NotFoundError" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps internal membership revocation and detachment to a hidden action", async () => {
    const base = createMembershipSupabase({ ...openAction, access_mode: "internal" });
    const rpc = vi.fn(async () => ({ data: null, error: { code: "42501", message: "membership is inactive" } }));
    const supabase = { ...base.supabase, rpc } as unknown as SupabaseClient;
    await expect(joinActionParticipation(supabase, {
      actionId: "action-1", userId: "member-1", isAdminLike: false,
      accessScope: "organization", organizationId: "org-alpha",
    })).rejects.toMatchObject({ name: "NotFoundError" });
  });

  it("surfaces internal membership mutation failures and malformed responses", async () => {
    const base = createMembershipSupabase({ ...openAction, access_mode: "internal" });
    const failing = { ...base.supabase, rpc: vi.fn(async () => ({ data: null, error: { code: "XX000", message: "database unavailable" } })) } as unknown as SupabaseClient;
    await expect(joinActionParticipation(failing, {
      actionId: "action-1", userId: "member-1", isAdminLike: false,
      accessScope: "organization", organizationId: "org-alpha",
    })).rejects.toThrow("database unavailable");
    const malformed = { ...base.supabase, rpc: vi.fn(async () => ({ data: null, error: null })) } as unknown as SupabaseClient;
    await expect(joinActionParticipation(malformed, {
      actionId: "action-1", userId: "member-1", isAdminLike: false,
      accessScope: "organization", organizationId: "org-alpha",
    })).rejects.toThrow("Internal registration mutation returned no row.");
  });

  it("routes internal cancellation through the same organization-scoped atomic RPC", async () => {
    const base = createMembershipSupabase(openAction);
    const rpc = vi.fn(async () => ({ data: [{
      action_id: "action-1", created_at: "2026-09-14T09:00:00.000Z", registered_at: "2026-09-14T09:00:00.000Z",
      updated_at: "2026-09-14T09:00:00.000Z", registration_status: "cancelled", registration_source: "group_form",
      registration_cancellation_reason: null, manual_invitation_version: 0,
      already_cancelled: false,
    }], error: null }));
    const supabase = { ...base.supabase, rpc } as unknown as SupabaseClient;
    await expect(cancelActionParticipation(supabase, {
      actionId: "action-1", userId: "member-1", organizationId: "org-alpha",
    })).resolves.toMatchObject({ participationStatus: "cancelled", alreadyCancelled: false });
    expect(rpc).toHaveBeenCalledWith("mutate_internal_action_registration", expect.objectContaining({
      p_action_id: "action-1", p_organization_id: "org-alpha", p_actor_id: "member-1", p_operation: "cancel",
    }));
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

  it("keeps an existing pending request and recovers a concurrent duplicate insert", async () => {
    const pending = {
      id: "registration-pending", action_id: "action-1", user_id: "guest-1", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: "2026-09-11T00:00:00.000Z", updated_at: null, registration_status: "pending",
      registration_source: "group_form", registration_cancellation_reason: null,
    };
    const existing = createMembershipSupabase(openAction, pending);
    await expect(joinActionParticipation(existing.supabase, { actionId: "action-1", userId: "guest-1", isAdminLike: false }))
      .resolves.toMatchObject({ alreadyJoined: false, participationStatus: "pending" });

    const concurrent = createMembershipSupabase(openAction, null, { duplicateOnInsert: pending });
    await expect(joinActionParticipation(concurrent.supabase, { actionId: "action-1", userId: "guest-1", isAdminLike: false }))
      .resolves.toMatchObject({ alreadyJoined: false, participationStatus: "pending" });
    expect(concurrent.inserted).toHaveLength(0);
  });

  it("reconciles a registration conflict when the concurrent state already satisfies the request", async () => {
    const pending = {
      id: "registration-concurrent", action_id: "action-1", user_id: "guest-2", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: "2026-09-11T00:00:00.000Z", updated_at: null, registration_status: "pending",
      registration_source: "group_form", registration_cancellation_reason: null,
    };
    const stale = { ...pending, registration_status: "cancelled" };
    const concurrent = createMembershipSupabase(openAction, stale, { conflictOnUpdate: pending });
    await expect(joinActionParticipation(concurrent.supabase, { actionId: "action-1", userId: "guest-2", isAdminLike: false }))
      .resolves.toMatchObject({ alreadyJoined: false, participationStatus: "pending" });
  });

  it("rejects divergent concurrent updates and accepts a concurrent cancellation", async () => {
    const record = {
      id: "registration-race", action_id: "action-1", user_id: "member-1", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: null, updated_at: null, registration_status: "pending",
      registration_source: "group_form", registration_cancellation_reason: null,
    };
    const cancelled = { ...record, registration_status: "cancelled" };
    const confirmed = { ...record, registration_status: "confirmed" };
    const cancelRace = createMembershipSupabase(openAction, record, { conflictOnUpdate: cancelled });
    await expect(cancelActionParticipation(cancelRace.supabase, { actionId: "action-1", userId: "member-1" }))
      .resolves.toMatchObject({ alreadyCancelled: true, participationStatus: "cancelled", joinedAt: record.created_at });

    const conflictingCancel = createMembershipSupabase(openAction, record, { conflictOnUpdate: confirmed });
    await expect(cancelActionParticipation(conflictingCancel.supabase, { actionId: "action-1", userId: "member-1" }))
      .rejects.toMatchObject({ name: "ParticipationStateConflictError" });

    const conflictingJoin = createMembershipSupabase(openAction, cancelled, { conflictOnUpdate: cancelled });
    await expect(joinActionParticipation(conflictingJoin.supabase, { actionId: "action-1", userId: "member-1", isAdminLike: true }))
      .rejects.toMatchObject({ name: "ParticipationStateConflictError" });
  });

  it("resolves duplicate inserts with a different status and rejects a second conflicting transition", async () => {
    const cancelled = {
      id: "registration-race", action_id: "action-1", user_id: "member-1", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: null, updated_at: null, registration_status: "cancelled",
      registration_source: "group_form", registration_cancellation_reason: null,
    };
    const recovered = createMembershipSupabase(openAction, null, { duplicateOnInsert: cancelled });
    await expect(joinActionParticipation(recovered.supabase, { actionId: "action-1", userId: "member-1", isAdminLike: true }))
      .resolves.toMatchObject({ participationStatus: "confirmed", participationSource: "admin_override" });
    expect(recovered.updates).toHaveLength(1);

    const conflict = createMembershipSupabase(openAction, null, { duplicateOnInsert: cancelled, conflictOnUpdate: cancelled });
    await expect(joinActionParticipation(conflict.supabase, { actionId: "action-1", userId: "member-1", isAdminLike: true }))
      .rejects.toMatchObject({ name: "ParticipationStateConflictError" });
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

  it("cancels confirmed manual registrations with the corresponding audit reason", async () => {
    const manual = createMembershipSupabase(openAction, {
      id: "registration-manual", action_id: "action-1", user_id: "member-3", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: "2026-09-11T00:00:00.000Z", updated_at: null, registration_status: "confirmed",
      registration_source: "manual_add", registration_cancellation_reason: null,
    });
    await expect(cancelActionParticipation(manual.supabase, { actionId: "action-1", userId: "member-3" }))
      .resolves.toMatchObject({ alreadyCancelled: false, participationStatus: "cancelled", participationSource: "manual_add" });
    expect(manual.inserted).toHaveLength(0);
    expect(manual.updates[0]).toMatchObject({ registration_cancellation_reason: "accepted_cancelled" });
  });

  it("uses the invitation rejection reason for pending manual registrations and no manual reason for group joins", async () => {
    const pendingManual = createMembershipSupabase(openAction, {
      id: "registration-pending-manual", action_id: "action-1", user_id: "invitee", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: "2026-09-11T00:00:00.000Z", updated_at: null, registration_status: "pending",
      registration_source: "manual_add", registration_cancellation_reason: null,
    });
    await expect(cancelActionParticipation(pendingManual.supabase, { actionId: "action-1", userId: "invitee" }))
      .resolves.toMatchObject({ alreadyCancelled: false, participationStatus: "cancelled" });
    expect(pendingManual.updates[0]).toMatchObject({ registration_cancellation_reason: "recipient_rejected" });

    const groupJoin = createMembershipSupabase(openAction, {
      id: "registration-group", action_id: "action-1", user_id: "member-4", created_at: "2026-09-10T00:00:00.000Z",
      registered_at: "2026-09-11T00:00:00.000Z", updated_at: null, registration_status: "confirmed",
      registration_source: "group_form", registration_cancellation_reason: null,
    });
    await expect(cancelActionParticipation(groupJoin.supabase, { actionId: "action-1", userId: "member-4" }))
      .resolves.toMatchObject({ alreadyCancelled: false, participationStatus: "cancelled" });
    expect(groupJoin.updates[0]).toMatchObject({ registration_cancellation_reason: null });
  });
});
