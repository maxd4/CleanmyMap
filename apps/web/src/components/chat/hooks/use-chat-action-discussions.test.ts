import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTION_CONVERSATIONS_MAX_PAGES,
  ACTION_CONVERSATIONS_PAGE_SIZE,
  filterAccessibleActionDiscussionItems,
  loadAuthorizedActionDiscussions,
  mergePublishedActionItems,
  useChatActionDiscussions,
  type ActionDiscussionsResult,
} from "./use-chat-action-discussions";
import type { ActionListItem, ActionStatus } from "@/lib/actions/types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mocks = vi.hoisted(() => ({ swr: vi.fn(), active: true }));
vi.mock("swr", () => ({ default: mocks.swr }));
vi.mock("../chat-surface-activity-context", () => ({ useChatSurfaceActivity: () => mocks.active }));

function item(id: string, date: string, publishedAt: string | null, status: ActionStatus = "approved"): ActionListItem {
  return {
    id,
    created_at: "2026-01-01T00:00:00Z",
    actor_name: "Alex",
    action_date: date,
    location_label: "Parc",
    latitude: null,
    longitude: null,
    waste_kg: null,
    cigarette_butts: null,
    volunteers_count: 4,
    duration_minutes: 45,
    notes: null,
    status,
    published_at: publishedAt,
  } as ActionListItem;
}

function conversationRow(
  id: string,
  date: string,
  options: {
    publishedAt?: string | null;
    status?: ActionStatus;
    moderationVisibility?: "visible" | "hidden" | null;
    asArray?: boolean;
    eventStartTime?: string | null;
    eventEndTime?: string | null;
    actionTimezone?: string | null;
    eventStartAt?: string | null;
  } = {},
) {
  const action = {
    id,
    created_at: "2026-01-01T00:00:00Z",
    actor_name: "Alex",
    action_date: date,
    location_label: `Parc ${id}`,
    status: options.status ?? "approved",
    published_at: options.publishedAt === undefined ? "2026-01-01T00:00:00Z" : options.publishedAt,
    moderation_visibility: options.moderationVisibility ?? "visible",
    event_start_time: options.eventStartTime ?? null,
    event_end_time: options.eventEndTime ?? null,
    action_timezone: options.actionTimezone ?? null,
    event_start_at: options.eventStartAt ?? null,
  };
  return {
    action_id: id,
    updated_at: "2026-01-02T00:00:00Z",
    action: options.asArray ? [action] : action,
  };
}

function createSupabaseConversationsMock(
  pages: Array<{ data: unknown[] | null; error: unknown }>,
) {
  const ranges: Array<[number, number]> = [];
  const orders: Array<[string, { ascending: boolean }]> = [];
  const range = vi.fn(async (fromIdx: number, toIdx: number) => {
    ranges.push([fromIdx, toIdx]);
    return pages[ranges.length - 1] ?? { data: [], error: null };
  });
  const order = vi.fn((col: string, opts: { ascending: boolean }) => {
    orders.push([col, opts]);
    return { order, range };
  });
  const select = vi.fn(() => ({ order }));
  const from = vi.fn(() => ({ select }));
  return { supabase: { from } as never, from, select, order, range, ranges, orders };
}

describe("chat action discussions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.active = true;
  });

  it("deduplicates sources, excludes unpublished records and keeps future actions first", () => {
    const result = mergePublishedActionItems([
      [item("past", "2025-01-01", "2025-01-01T00:00:00Z"), item("private", "2099-01-01", null)],
      [item("future", "2099-01-01", "2026-01-01T00:00:00Z"), item("past", "2025-01-01", "2025-01-01T00:00:00Z")],
    ]);
    expect(result.map(({ id }) => id)).toEqual(["future", "past"]);
  });

  it("shows only action discussions returned by the caller's RLS-scoped conversation query", () => {
    const actions = [item("allowed", "2026-01-01", "2026-01-01T00:00:00Z"), item("private", "2026-01-02", "2026-01-01T00:00:00Z")];
    expect(filterAccessibleActionDiscussionItems(actions, [{ action_id: "allowed" }])).toEqual([actions[0]]);
  });

  it("paginates authorized conversations beyond 100 actions with deterministic ordering", async () => {
    const page0 = Array.from({ length: ACTION_CONVERSATIONS_PAGE_SIZE }, (_, idx) =>
      conversationRow(`action-${idx}`, "2025-06-01"),
    );
    const page1 = Array.from({ length: ACTION_CONVERSATIONS_PAGE_SIZE }, (_, idx) =>
      conversationRow(`action-${ACTION_CONVERSATIONS_PAGE_SIZE + idx}`, "2025-06-02"),
    );
    const page2 = [
      conversationRow("action-beyond-100", "2099-05-01", {
        eventStartTime: "10:00",
        eventEndTime: "12:00",
        actionTimezone: "Europe/Paris",
      }),
      conversationRow("action-duplicate", "2025-06-03", { asArray: true }),
      conversationRow("action-duplicate", "2025-06-03"),
    ];
    const mock = createSupabaseConversationsMock([
      { data: page0, error: null },
      { data: page1, error: null },
      { data: page2, error: null },
    ]);

    const result = await loadAuthorizedActionDiscussions(mock.supabase);
    expect(mock.from).toHaveBeenCalledWith("action_conversations");
    expect(mock.orders.slice(0, 2)).toEqual([
      ["updated_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
    expect(mock.ranges).toEqual([
      [0, 49],
      [50, 99],
      [100, 149],
    ]);
    expect(result.isTruncated).toBe(false);
    expect(result.items).toHaveLength(102);
    expect(result.items[0]?.id).toBe("action-beyond-100");
    expect(result.items[0]?.contract?.dates.actionTimezone).toBe("Europe/Paris");
  });

  it("preserves cancelled readable actions and excludes hidden, unpublished, or null rows", async () => {
    const mock = createSupabaseConversationsMock([
      {
        data: [
          conversationRow("cancelled-visible", "2025-03-01", { status: "cancelled" }),
          conversationRow("hidden-mod", "2025-03-02", { moderationVisibility: "hidden" }),
          conversationRow("unpublished", "2025-03-03", { publishedAt: null }),
          { action_id: "null-action", action: null },
          { action_id: "empty-array", action: [] },
        ],
        error: null,
      },
    ]);

    const result = await loadAuthorizedActionDiscussions(mock.supabase);
    expect(result.items.map((entry) => ({ id: entry.id, status: entry.status }))).toEqual([
      { id: "cancelled-visible", status: "cancelled" },
    ]);
  });

  it("flags partial results when the bounded page limit is reached", async () => {
    const pages = Array.from({ length: ACTION_CONVERSATIONS_MAX_PAGES }, (_, pageIndex) => ({
      data: Array.from({ length: ACTION_CONVERSATIONS_PAGE_SIZE }, (_, idx) =>
        conversationRow(`p${pageIndex}-${idx}`, "2025-01-01"),
      ),
      error: null,
    }));
    const mock = createSupabaseConversationsMock(pages);

    const result = await loadAuthorizedActionDiscussions(mock.supabase);
    expect(mock.ranges).toHaveLength(ACTION_CONVERSATIONS_MAX_PAGES);
    expect(result.isTruncated).toBe(true);
    expect(result.items).toHaveLength(ACTION_CONVERSATIONS_MAX_PAGES * ACTION_CONVERSATIONS_PAGE_SIZE);
  });

  it("scopes SWR key to userId and active role, and disables queries when inactive or unauthenticated", async () => {
    const visible = item("visible", "2026-01-01", "2026-01-01T00:00:00Z");
    const mock = createSupabaseConversationsMock([
      { data: [conversationRow("visible", "2026-01-01")], error: null },
    ]);
    let fetcher!: () => Promise<ActionDiscussionsResult>;
    let state!: ReturnType<typeof useChatActionDiscussions>;
    mocks.swr.mockImplementation((_key: unknown, load: () => Promise<ActionDiscussionsResult>) => {
      fetcher = load;
      return { data: { items: [visible], isTruncated: false }, error: undefined, isLoading: false, mutate: vi.fn() };
    });

    function Probe({
      enabled = true,
      userId = "member-1",
      role = "benevole",
      supabase = mock.supabase,
    }: {
      enabled?: boolean;
      userId?: string;
      role?: string | null;
      supabase?: typeof mock.supabase | null;
    }) {
      state = useChatActionDiscussions(enabled, userId, role, supabase);
      return null;
    }

    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(createElement(Probe)); });
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toEqual(["chat-action-discussions", "member-1", "benevole"]);
    const loaded = await fetcher();
    expect(loaded.items.map(({ id }) => id)).toEqual(["visible"]);
    expect(state.items).toEqual([visible]);
    expect(state.isTruncated).toBe(false);

    act(() => tree.update(createElement(Probe, { userId: "member-2", role: "coordinateur" })));
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toEqual(["chat-action-discussions", "member-2", "coordinateur"]);

    act(() => tree.update(createElement(Probe, { enabled: false })));
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toBeNull();

    act(() => tree.update(createElement(Probe, { enabled: true, supabase: null })));
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toBeNull();

    mocks.active = false;
    act(() => tree.update(createElement(Probe, { enabled: true, supabase: mock.supabase })));
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toBeNull();

    act(() => tree.unmount());
  });

  it("fails closed on conversation lookup errors and displays safe Error and non-Error messages", async () => {
    const mock = createSupabaseConversationsMock([
      { data: null, error: new Error("RLS denied") },
    ]);
    let fetcher!: () => Promise<ActionDiscussionsResult>;
    let state!: ReturnType<typeof useChatActionDiscussions>;
    let swrError: unknown = "network";
    mocks.swr.mockImplementation((_key: unknown, load: () => Promise<ActionDiscussionsResult>) => {
      fetcher = load;
      return { data: undefined, error: swrError, isLoading: false, mutate: vi.fn() };
    });

    function Probe() {
      state = useChatActionDiscussions(true, "member-1", "benevole", mock.supabase);
      return null;
    }

    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(createElement(Probe)); });
    await expect(fetcher()).rejects.toThrow("RLS denied");
    expect(state.items).toEqual([]);
    expect(state.isTruncated).toBe(false);
    expect(state.error).toBe("Impossible de charger les actions.");

    swrError = new Error("Connexion refusée");
    act(() => { tree.update(createElement(Probe)); });
    expect(state.error).toBe("Connexion refusée");

    act(() => tree.unmount());
  });
});
