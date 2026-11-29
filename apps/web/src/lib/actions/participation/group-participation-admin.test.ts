import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  read: vi.fn(), insert: vi.fn(), update: vi.fn(), count: vi.fn(), action: vi.fn(),
}));

vi.mock("@/lib/actions/metadata", () => ({ extractActionMetadataFromNotes: () => ({ groupJoinEnabled: true }) }));
vi.mock("@/lib/actions/query", () => ({ runSingleActionQuery: (...args: unknown[]) => mocks.action(...args) }));
vi.mock("./action-phase", () => ({ usesRegistrationStore: () => true }));
vi.mock("./group-participation-contract", () => ({
  runActionParticipationStep: async ({ operation }: { operation: () => Promise<unknown> }) => operation(),
}));
vi.mock("./group-participation-persistence", () => ({
  readParticipationRecordForPhase: mocks.read,
  insertParticipationRecordForPhase: mocks.insert,
  updateParticipationRecordForPhase: mocks.update,
}));
vi.mock("./group-participation-review-support", () => ({
  countReviewedParticipants: mocks.count,
  toParticipationAuditValue: (record: { status: string; source: string; joined_at: string; updated_at: string | null }) => ({
    participationStatus: record.status, participationSource: record.source,
    joinedAt: record.joined_at, updatedAt: record.updated_at ?? record.joined_at,
  }),
}));

import { addActionParticipationByAdmin } from "./group-participation-admin";

const supabase = {} as SupabaseClient;
const params = { actionId: "action-1", targetUserId: "user-2" };
const record = { id: "registration-1", status: "confirmed", source: "admin", joined_at: "2026-01-01T00:00:00.000Z", updated_at: null };
const activeAdminRecord = { ...record, source: "admin_override" };

describe("admin participation mutation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.count.mockResolvedValue(3);
    mocks.action.mockResolvedValue({ status: "approved", moderation_visibility: "visible", access_mode: "public", action_phase: "pre_action", notes: null });
    mocks.insert.mockResolvedValue({ ...record, source: "group_form" });
    mocks.update.mockResolvedValue({ ...record, source: "admin" });
  });

  it("inserts a new confirmed registration", async () => {
    mocks.read.mockResolvedValue(null);
    await expect(addActionParticipationByAdmin(supabase, params)).resolves.toMatchObject({
      alreadyJoined: false, participationStatus: "confirmed", participationSource: "group_form", participantsCount: 3,
      previousValue: null,
    });
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ actionId: "action-1", userId: "user-2", status: "confirmed" }));
    expect(mocks.count).toHaveBeenCalledWith(supabase, "action-1", true, true, "user-2");
  });

  it("returns an existing active admin registration without rewriting it", async () => {
    mocks.read.mockResolvedValue(activeAdminRecord);
    await expect(addActionParticipationByAdmin(supabase, params)).resolves.toMatchObject({ alreadyJoined: true, previousValue: expect.any(Object) });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.count).toHaveBeenCalledWith(supabase, "action-1", true, false, "user-2");
  });

  it("promotes an existing registration and preserves its original join date", async () => {
    const existing = { ...record, status: "cancelled", source: "group_form" };
    mocks.read.mockResolvedValue(existing);
    await expect(addActionParticipationByAdmin(supabase, params)).resolves.toMatchObject({ alreadyJoined: false, participationStatus: "confirmed" });
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ recordId: "registration-1", joinedAt: existing.joined_at, source: "admin_override" }));
    expect(mocks.count).toHaveBeenCalledWith(supabase, "action-1", true, true, "user-2");
  });

  it("hides internal actions from the public admin participation mutation", async () => {
    mocks.action.mockResolvedValueOnce({ status: "approved", moderation_visibility: "visible", access_mode: "internal", action_phase: "pre_action", notes: null });
    await expect(addActionParticipationByAdmin(supabase, params)).rejects.toMatchObject({ name: "NotFoundError" });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it.each([
    ["hidden", { moderation_visibility: "hidden" }],
    ["cancelled", { status: "cancelled" }],
    ["unapproved post-action", { status: "pending", action_phase: "post_action_complete" }],
  ])("rejects %s actions before reading registrations", async (_label, override) => {
    mocks.action.mockResolvedValueOnce({ status: "approved", moderation_visibility: "visible", access_mode: "public", action_phase: "pre_action", notes: null, ...override });
    await expect(addActionParticipationByAdmin(supabase, params)).rejects.toBeInstanceOf(Error);
    expect(mocks.read).not.toHaveBeenCalled();
  });
});
