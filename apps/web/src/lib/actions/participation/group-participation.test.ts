import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { appendActionMetadataToNotes } from "../metadata";
import {
  isVisibleInGroupForms,
  loadJoinableActions,
  loadUserParticipationHistory,
} from "./group-participation";
import {
  buildJoinableItem,
  loadConfirmedParticipantIdsForAction,
  resolveParticipationUpdatedAt,
} from "./group-participation.helpers";

type ActionRow = {
  id: string;
  created_at: string;
  action_date: string;
  location_label: string;
  volunteers_count: number;
  duration_minutes: number;
  status: "pending" | "approved" | "rejected";
  moderation_visibility?: "visible" | "hidden";
  action_phase?: "pre_action" | "post_action_draft" | "post_action_complete";
  notes?: string | null;
  published_at?: string | null;
  access_mode?: "public" | "invite_link" | "internal" | null;
  preparation_data?: { actionTitle?: string };
};

const TEST_NOW = new Date("2026-06-01T09:00:00.000Z");

describe("confirmed participant roster", () => {
  it("returns only distinct users confirmed in the final participation register", async () => {
    const eq = vi.fn().mockResolvedValue({
      data: [
        { user_id: "user-confirmed", participation_status: "confirmed" },
        { user_id: "user-confirmed", participation_status: "confirmed" },
        { user_id: "user-pending", participation_status: "pending" },
        { user_id: null, participation_status: "confirmed" },
      ],
      error: null,
    });
    const supabase = {
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq })) })),
    } as unknown as SupabaseClient;

    await expect(loadConfirmedParticipantIdsForAction(supabase, "action-1")).resolves.toEqual([
      "user-confirmed",
    ]);
    expect(supabase.from).toHaveBeenCalledWith("action_participants");
    expect(eq).toHaveBeenCalledWith("action_id", "action-1");
  });
});

function createActionsChain(actions: ActionRow[]) {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    not: vi.fn(() => chain),
    gte: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(async () => ({
      data: actions
        .filter((action) => action.moderation_visibility !== "hidden")
        .map((action) => ({
          ...action,
          access_mode: action.access_mode ?? "public",
          moderation_visibility: action.moderation_visibility ?? "visible",
          published_at:
            action.published_at === undefined
              ? "2026-01-01T00:00:00.000Z"
              : action.published_at,
        })),
      error: null,
    })),
    maybeSingle: vi.fn(async () => ({
      data:
        (() => {
          const action = actions.find((candidate) => candidate.moderation_visibility !== "hidden");
          return action
            ? {
                ...action,
                access_mode: action.access_mode ?? "public",
                moderation_visibility: action.moderation_visibility ?? "visible",
                published_at:
                  action.published_at === undefined
                    ? "2026-01-01T00:00:00.000Z"
                    : action.published_at,
              }
            : null;
        })() ??
        null,
      error: null,
    })),
    then: (
      resolve: (value: { data: ActionRow[] | null; error: null }) => void,
      reject: (reason: unknown) => void,
    ) =>
      Promise.resolve({
        data: actions
          .filter((action) => action.moderation_visibility !== "hidden")
          .map((action) => ({
            ...action,
            access_mode: action.access_mode ?? "public",
            moderation_visibility: action.moderation_visibility ?? "visible",
            published_at:
              action.published_at === undefined
                ? "2026-01-01T00:00:00.000Z"
                : action.published_at,
          })),
        error: null,
      }).then(resolve, reject),
  };

  return chain;
}

function createFailingParticipantsChain(message: string) {
  const error = { message };
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(async () => ({
      data: null,
      error,
    })),
    maybeSingle: vi.fn(async () => ({
      data: null,
      error,
    })),
    then: (
      resolve: (value: { data: null; error: { message: string } }) => void,
      reject: (reason: unknown) => void,
    ) =>
      Promise.resolve({
        data: null,
        error,
      }).then(resolve, reject),
  };

  return chain;
}

function createSupabaseMock(params: {
  actions: ActionRow[];
  participantErrorMessage?: string;
  historyErrorMessage?: string;
}) {
  const actionChain = createActionsChain(params.actions);
  const failingParticipantsChain = createFailingParticipantsChain(
    params.participantErrorMessage ?? "action_participants unavailable",
  );
  const historyChain = createFailingParticipantsChain(
    params.historyErrorMessage ?? "history unavailable",
  );

  return {
    rpc: vi.fn(async () => ({
      data: null,
      error: { message: "rpc unavailable" },
    })),
    from: vi.fn((table: string) => {
      if (table === "actions") {
        return actionChain;
      }

      if (table === "action_registrations") {
        return params.historyErrorMessage ? historyChain : failingParticipantsChain;
      }

      if (table === "action_participants") {
        return params.historyErrorMessage ? historyChain : failingParticipantsChain;
      }

      throw new Error(`Unexpected table: ${table}`);
    }),
  } as unknown as SupabaseClient;
}

describe("group participation fallback handling", () => {
  it("keeps only pre-actions explicitly published as group forms", () => {
    expect(
      isVisibleInGroupForms(
        {
          action_date: "2026-06-10",
          event_start_time: null,
          action_phase: "pre_action",
          status: "pending",
          moderation_visibility: "visible",
          published_at: "2026-01-01T00:00:00.000Z",
          access_mode: "public",
        },
        { groupJoinEnabled: true },
        TEST_NOW,
      ),
    ).toBe(true);
    expect(
      isVisibleInGroupForms(
        {
          action_date: "2026-06-10",
          event_start_time: null,
          action_phase: "pre_action",
          status: "pending",
          moderation_visibility: "visible",
          published_at: "2026-01-01T00:00:00.000Z",
        },
        { groupJoinEnabled: false },
        TEST_NOW,
      ),
    ).toBe(false);
    expect(
      isVisibleInGroupForms(
        {
          action_date: "2026-06-10",
          event_start_time: null,
          action_phase: "post_action_complete",
          status: "approved",
          moderation_visibility: "visible",
        },
        { groupJoinEnabled: true },
        TEST_NOW,
      ),
    ).toBe(false);
    expect(
      isVisibleInGroupForms(
        {
          action_date: "2026-06-10",
          event_start_time: null,
          action_phase: "pre_action",
          status: "pending",
          moderation_visibility: "visible",
          published_at: "2026-01-01T00:00:00.000Z",
          access_mode: "invite_link",
        },
        { groupJoinEnabled: true },
        TEST_NOW,
      ),
    ).toBe(false);
  });

  it("builds a joinable item from the extracted helper seam", () => {
    const item = buildJoinableItem(
      {
        id: "action-1",
        created_at: "2026-06-01T10:00:00Z",
        action_date: "2026-06-10",
        location_label: "Parc Nord",
        volunteers_count: 12,
        duration_minutes: 45,
        status: "approved",
        notes: "[EVENT_REF]event-42\nNote privée",
        action_phase: "pre_action",
        preparation_data: {
          actionTitle: "Nettoyage des berges",
          accessibility: "Accès par la rampe nord.",
          safetyInstructions: "Rester en binôme.",
          recommendedMaterials: "Gants et sacs.",
          participantMessage: "Rendez-vous devant la grille.",
          expectedWasteCategories: ["battery"],
          logisticsNotes: "Note privée",
        },
      },
      { groupJoinEnabled: true },
      4,
      {
        actionId: "action-1",
        activeCount: 4,
        totalCount: 6,
        myParticipationStatus: "pending",
        myParticipationSource: "group_form",
        myJoinedAt: "2026-06-02T10:00:00Z",
        myUpdatedAt: null,
      },
    );

    expect(item).toMatchObject({
      actionPhase: "pre_action",
      eventRef: "event-42",
      actionTitle: "Nettoyage des berges",
      participantsCount: 4,
      joined: false,
      awaitingApproval: true,
      joinedAt: "2026-06-02T10:00:00Z",
      participationUpdatedAt: "2026-06-02T10:00:00Z",
      groupJoinEnabled: true,
      pendingRequestsCount: 2,
    });
    expect(item.practicalInfo).toMatchObject({
      accessibility: "Accès par la rampe nord.",
      safetyInstructions: "Rester en binôme.",
      materialsToBring: "Gants et sacs.",
      participantMessage: "Rendez-vous devant la grille.",
    });
    expect(item).not.toHaveProperty("preparation_data");
    expect(item).not.toHaveProperty("notes");
    expect(JSON.stringify(item)).not.toContain("Note privée");
  });

  it("does not turn a missing participation summary into confirmed zero staffing", () => {
    const item = buildJoinableItem(
      {
        id: "action-without-summary",
        created_at: "2026-06-01T10:00:00Z",
        action_date: "2026-06-10",
        location_label: "Parc Nord",
        volunteers_count: 12,
        duration_minutes: 45,
        status: "approved",
        notes: null,
        action_phase: "pre_action",
        preparation_data: { equipmentInventory: { glovesPairs: 0 } },
      },
      { groupJoinEnabled: true },
      0,
      null,
    );

    expect(item.practicalInfo.volunteerChecklist?.staffing).toEqual({
      source: "unknown",
      count: null,
      label: "Effectif exploitable non renseigné",
    });
  });

  it("resolves the latest participation timestamp from a row", () => {
    expect(
      resolveParticipationUpdatedAt({
        created_at: "2026-06-01T10:00:00Z",
        joined_at: "2026-06-02T10:00:00Z",
        updated_at: undefined,
      }),
    ).toBe("2026-06-02T10:00:00Z");
  });

  it("keeps the joinable actions list available when participation summaries cannot be loaded", async () => {
    const supabase = createSupabaseMock({
      actions: [
        {
          id: "action-1",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "pending",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
        },
      ],
      participantErrorMessage: "RLS: action_participants is service only",
    });

    const items = await loadJoinableActions(supabase, {
      limit: 8,
      userId: null,
      now: TEST_NOW,
    });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "action-1",
      participantsCount: 0,
      joined: false,
      awaitingApproval: false,
    });
  });

  it("keeps public future actions visible even without an open group form", async () => {
    const supabase = createSupabaseMock({
      actions: [
        {
          id: "action-1",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "pending",
          action_phase: "pre_action",
          notes: "Préparation sans publication explicite",
        },
        {
          id: "action-2",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-11",
          location_label: "Quai Sud",
          volunteers_count: 8,
          duration_minutes: 45,
          status: "pending",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
        },
      ],
    });

    const items = await loadJoinableActions(supabase, {
      limit: 8,
      userId: null,
      now: TEST_NOW,
    });

    expect(items.map((item) => item.id)).toEqual(["action-1", "action-2"]);
  });

  it("hides pre-actions masked by moderation visibility", async () => {
    const supabase = createSupabaseMock({
      actions: [
        {
          id: "action-hidden",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "pending",
          moderation_visibility: "hidden",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
        },
        {
          id: "action-visible",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-11",
          location_label: "Quai Sud",
          volunteers_count: 8,
          duration_minutes: 45,
          status: "pending",
          moderation_visibility: "visible",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
        },
      ],
    });

    const items = await loadJoinableActions(supabase, {
      limit: 8,
      userId: null,
      now: TEST_NOW,
    });

    expect(items.map((item) => item.id)).toEqual(["action-visible"]);
  });

  it("requires every public-future and joinability condition", async () => {
    const supabase = createSupabaseMock({
      actions: [
        {
          id: "future-approved",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "approved",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
        },
        {
          id: "past",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-05-31",
          location_label: "Passée",
          volunteers_count: 4,
          duration_minutes: 30,
          status: "approved",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Fermée", { groupJoinEnabled: true }),
        },
        {
          id: "rejected",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-11",
          location_label: "Rejetée",
          volunteers_count: 4,
          duration_minutes: 30,
          status: "rejected",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Rejetée", { groupJoinEnabled: true }),
        },
        {
          id: "unpublished",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-12",
          location_label: "Privée",
          volunteers_count: 4,
          duration_minutes: 30,
          status: "approved",
          action_phase: "pre_action",
          published_at: null,
          notes: appendActionMetadataToNotes("Privée", { groupJoinEnabled: true }),
        },
        {
          id: "closed-form",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-13",
          location_label: "Fermée",
          volunteers_count: 4,
          duration_minutes: 30,
          status: "approved",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Fermée", { groupJoinEnabled: false }),
        },
      ],
    });

    const items = await loadJoinableActions(supabase, {
      limit: 8,
      userId: null,
      now: TEST_NOW,
    });

    expect(items.map((item) => item.id)).toEqual(["future-approved", "closed-form"]);
  });

  it("does not bypass publication rules when a hidden action is targeted directly", async () => {
    const supabase = createSupabaseMock({
      actions: [
        {
          id: "action-1",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "approved",
          action_phase: "pre_action",
          notes: "Préparation sans publication explicite",
        },
        {
          id: "action-2",
          created_at: "2026-06-01T10:00:00Z",
          action_date: "2026-06-11",
          location_label: "Quai Sud",
          volunteers_count: 8,
          duration_minutes: 45,
          status: "approved",
          action_phase: "pre_action",
          notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
        },
      ],
    });

    const items = await loadJoinableActions(supabase, {
      limit: 8,
      userId: null,
      actionId: "action-1",
      now: TEST_NOW,
    });

    expect(items).toHaveLength(2);
    expect(items.map((item) => item.id)).toEqual(["action-1", "action-2"]);
  });

  it("returns an empty history instead of failing when participation history cannot be loaded", async () => {
    const supabase = createSupabaseMock({
      actions: [],
      historyErrorMessage: "RLS: action_participants is service only",
    });

    const history = await loadUserParticipationHistory(supabase, {
      userId: "user-1",
      limit: 12,
    });

    expect(history).toEqual([]);
  });
});

describe("organization-scoped participation history", () => {
  it("filters linked action IDs before a 200-row history limit", async () => {
    const targetId = "00000000-0000-4000-8000-000000000001";
    const foreignRows = Array.from({ length: 201 }, (_, index) => ({
      user_id: "user-1", action_id: `foreign-${index}`, registration_status: "confirmed",
      registration_source: "group_form", registered_at: `2027-01-${String((index % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
      updated_at: `2027-01-${String((index % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
    }));
    const targetRow = {
      user_id: "user-1", action_id: targetId, registration_status: "pending", registration_source: "group_form",
      registered_at: "2026-12-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z",
    };
    const registrationCalls: string[] = [];
    const registrations = createChain([...foreignRows, targetRow], registrationCalls);
    const participants = createChain([], []);
    const action = {
      id: targetId, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z",
      action_date: "2027-06-10", event_start_time: null, event_start_at: "2027-06-10T09:00:00.000Z",
      location_label: "Parc lié", volunteers_count: 3, collectors_count: 3, duration_minutes: 30,
      status: "approved", review_state: "approved", moderation_visibility: "visible", notes: null,
      action_phase: "pre_action", published_at: "2026-01-01T00:00:00.000Z", access_mode: "public",
    };
    const actionChain = createChain([action], []);
    const supabase = {
      from: vi.fn((table: string) => table === "action_registrations" ? registrations : table === "action_participants" ? participants : actionChain),
      rpc: vi.fn(async () => ({ data: [{
        action_id: targetId, active_count: 0, total_count: 1, my_participation_status: "pending",
        my_participation_source: "group_form", my_joined_at: targetRow.registered_at, my_updated_at: targetRow.updated_at,
      }], error: null })),
    } as unknown as SupabaseClient;

    const history = await loadUserParticipationHistory(supabase, { userId: "user-1", limit: 200, actionIds: [targetId] });
    expect(history.map(({ id }) => id)).toEqual([targetId]);
    expect(registrationCalls.indexOf("in:action_id")).toBeLessThan(registrationCalls.indexOf("limit:200"));
  });
});

function createChain<T extends { action_id?: string; id?: string }>(rows: T[], calls: string[]) {
  let allowedIds: string[] | null = null;
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    order: vi.fn(() => chain),
    in: vi.fn((column: string, ids: string[]) => { calls.push(`in:${column}`); allowedIds = ids; return chain; }),
    limit: vi.fn(async (limit: number) => {
      calls.push(`limit:${limit}`);
      const filtered = allowedIds ? rows.filter((row) => allowedIds?.includes(row.action_id ?? row.id ?? "")) : rows;
      return { data: filtered.slice(0, limit), error: null };
    }),
    maybeSingle: vi.fn(async () => ({ data: rows[0] ?? null, error: null })),
    then: (resolve: (value: { data: T[]; error: null }) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: allowedIds ? rows.filter((row) => allowedIds?.includes(row.id ?? row.action_id ?? "")) : rows, error: null }).then(resolve, reject),
  };
  return chain;
}
