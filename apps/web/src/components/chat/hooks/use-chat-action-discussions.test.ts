import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTION_CONVERSATIONS_PAGE_SIZE,
  filterAccessibleActionDiscussionItems,
  loadAuthorizedActionDiscussionsPage,
  mergePublishedActionItems,
  useChatActionDiscussions,
  type ActionDiscussionsPage,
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

function rpcRow(
  id: string,
  actionDate: string,
  options: {
    status?: ActionStatus;
    publishedAt?: string | null;
    actionTitle?: string | null;
    associationName?: string | null;
    volunteersCount?: number | null;
    durationMinutes?: number | null;
    actionTimezone?: string | null;
  } = {},
) {
  return {
    conversationId: `conv-${id}`,
    updatedAt: "2026-01-02T00:00:00Z",
    id,
    createdAt: "2026-01-01T00:00:00Z",
    actorName: "Alex",
    associationName: options.associationName === undefined ? "CleanAssoc" : options.associationName,
    organizerType: "association" as const,
    actionDate,
    locationLabel: `Parc ${id}`,
    status: options.status ?? "approved",
    publishedAt: options.publishedAt === undefined ? "2026-01-01T00:00:00Z" : options.publishedAt,
    volunteersCount: options.volunteersCount === undefined ? 10 : options.volunteersCount,
    durationMinutes: options.durationMinutes === undefined ? 90 : options.durationMinutes,
    eventStartTime: "10:00",
    eventEndTime: "12:00",
    actionTimezone: options.actionTimezone === undefined ? "Europe/Paris" : options.actionTimezone,
    eventStartAt: null,
    actionTitle: options.actionTitle === undefined ? `Titre ${id}` : options.actionTitle,
  };
}

function createSupabaseRpcMock(
  responses: Array<{ data: unknown; error: unknown }>,
) {
  let callIndex = 0;
  const rpc = vi.fn(async () => {
    const res = responses[callIndex] ?? { data: { items: [], nextCursor: null }, error: null };
    callIndex += 1;
    return res;
  });
  return { supabase: { rpc } as never, rpc };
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

  it("loads authorized projection with title, association, volunteers, duration, and unknown nulls", async () => {
    const mock = createSupabaseRpcMock([
      {
        data: {
          items: [
            rpcRow("cancelled-1", "2025-04-01", {
              status: "cancelled",
              actionTitle: "Action annulée",
              associationName: "Assoc A",
              volunteersCount: 14,
              durationMinutes: 120,
            }),
            rpcRow("unknown-meta", "2025-04-02", {
              actionTitle: null,
              associationName: null,
              volunteersCount: null,
              durationMinutes: null,
            }),
            rpcRow("unpublished", "2025-04-03", { publishedAt: null }),
          ],
          nextCursor: { updatedAt: "2026-01-02T00:00:00Z", id: "conv-unknown-meta" },
        },
        error: null,
      },
    ]);

    const page = await loadAuthorizedActionDiscussionsPage(mock.supabase);
    expect(mock.rpc).toHaveBeenCalledWith("list_authorized_action_discussions", {
      p_before_updated_at: null,
      p_before_id: null,
      p_limit: ACTION_CONVERSATIONS_PAGE_SIZE,
    });
    expect(page.nextCursor).toEqual({ updatedAt: "2026-01-02T00:00:00Z", id: "conv-unknown-meta" });
    expect(page.items).toHaveLength(2);
    const unknownItem = page.items.find((entry) => entry.id === "unknown-meta");
    const cancelledItem = page.items.find((entry) => entry.id === "cancelled-1");
    expect(cancelledItem?.status).toBe("cancelled");
    expect(cancelledItem?.association_name).toBe("Assoc A");
    expect(cancelledItem?.volunteers_count).toBe(14);
    expect(cancelledItem?.duration_minutes).toBe(120);
    expect(cancelledItem?.contract?.metadata.preparationData?.actionTitle).toBe("Action annulée");
    expect(unknownItem?.volunteers_count).toBeNull();
    expect(unknownItem?.duration_minutes).toBeNull();
    expect(unknownItem?.contract?.metadata.durationMinutes).toBeNull();
    expect(unknownItem?.association_name).toBeNull();
  });

  it("supports explicit keyset continuation beyond 500 items and resets on account or role switch", async () => {
    const firstItems = Array.from({ length: 50 }, (_, idx) => item(`item-0-${idx}`, "2025-06-01", "2025-06-01T00:00:00Z"));
    const nextPages: Array<{
      data: { items: unknown[]; nextCursor: { updatedAt: string; id: string } | null };
      error: null;
    }> = Array.from({ length: 9 }, (_, pageOffset) => {
      const pageNum = pageOffset + 1;
      return {
        data: {
          items: Array.from({ length: 50 }, (_, idx) => rpcRow(`item-${pageNum}-${idx}`, "2025-06-01")),
          nextCursor: { updatedAt: "2025-06-01T00:00:00Z", id: `conv-${pageNum}-49` },
        },
        error: null,
      };
    });
    nextPages.push({
      data: {
        items: Array.from({ length: 20 }, (_, idx) =>
          rpcRow(idx === 19 ? "beyond-500-item" : `item-10-${idx}`, idx === 19 ? "2099-05-01" : "2025-06-01"),
        ),
        nextCursor: null,
      },
      error: null,
    });
    const mock = createSupabaseRpcMock(nextPages);

    let state!: ReturnType<typeof useChatActionDiscussions>;
    let swrData: ActionDiscussionsPage = {
      items: firstItems,
      nextCursor: { updatedAt: "2025-06-01T00:00:00Z", id: "conv-0-49" },
    };
    const mutate = vi.fn(async () => swrData);
    mocks.swr.mockImplementation(() => ({
      data: swrData,
      error: undefined,
      isLoading: false,
      mutate,
    }));

    function Probe({ userId = "member-1", role = "benevole", enabled = true }: { userId?: string; role?: string; enabled?: boolean }) {
      state = useChatActionDiscussions(enabled, userId, role, mock.supabase);
      return null;
    }

    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(createElement(Probe)); });
    expect(state.hasMore).toBe(true);
    expect(state.isTruncated).toBe(true);
    expect(state.items).toHaveLength(50);

    for (let page = 1; page <= 10; page += 1) {
      await act(async () => { await state.loadMore(); });
    }
    expect(mock.rpc).toHaveBeenCalledTimes(10);
    expect(state.items).toHaveLength(520);
    expect(state.items[0]?.id).toBe("beyond-500-item");
    expect(state.hasMore).toBe(false);
    expect(state.isTruncated).toBe(false);

    // Account/role switch drops previous user's continuation state.
    swrData = { items: [], nextCursor: null };
    act(() => { tree.update(createElement(Probe, { userId: "member-2", role: "coordinateur" })); });
    expect(state.items).toEqual([]);
    expect(state.hasMore).toBe(false);

    act(() => tree.unmount());
  }, 15_000);

  it("invalidates memorized continuation on SWR revalidation and ignores late loadMore responses after refresh", async () => {
    let resolveLate!: (value: { data: unknown; error: unknown }) => void;
    const latePromise = new Promise<{ data: unknown; error: unknown }>((resolve) => {
      resolveLate = resolve;
    });
    let callCount = 0;
    const rpc = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          data: {
            items: [rpcRow("revoked-after-reval", "2025-05-01")],
            nextCursor: null,
          },
          error: null,
        };
      }
      return latePromise;
    });
    const supabase = { rpc } as never;

    let swrData: ActionDiscussionsPage = {
      items: [item("page0-1", "2025-06-01", "2025-06-01T00:00:00Z")],
      nextCursor: { updatedAt: "2025-06-01T00:00:00Z", id: "conv-page0" },
    };
    const mutate = vi.fn(async () => swrData);
    mocks.swr.mockImplementation(() => ({
      data: swrData,
      error: undefined,
      isLoading: false,
      mutate,
    }));

    let state!: ReturnType<typeof useChatActionDiscussions>;
    function Probe({ userId = "member-1" }: { userId?: string }) {
      state = useChatActionDiscussions(true, userId, "benevole", supabase);
      return null;
    }

    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(createElement(Probe)); });
    await act(async () => { await state.loadMore(); });
    expect(state.items.map((entry) => entry.id)).toEqual(["page0-1", "revoked-after-reval"]);

    // SWR revalidates with updated page0 metadata and without the revoked discussion.
    swrData = {
      items: [item("page0-1", "2025-06-02", "2025-06-02T00:00:00Z", "cancelled")],
      nextCursor: { updatedAt: "2025-06-02T00:00:00Z", id: "conv-page0-new" },
    };
    act(() => { tree.update(createElement(Probe)); });
    expect(state.items.map((entry) => ({ id: entry.id, status: entry.status }))).toEqual([
      { id: "page0-1", status: "cancelled" },
    ]);

    // Trigger loadMore, then refresh before it resolves; late response must be ignored.
    let pendingLoad!: Promise<void>;
    act(() => { pendingLoad = state.loadMore(); });
    await act(async () => { await state.refresh(); });
    await act(async () => {
      resolveLate({ data: { items: [rpcRow("stale-late-item", "2025-01-01")], nextCursor: null }, error: null });
      await pendingLoad;
    });
    expect(state.items.some((entry) => entry.id === "stale-late-item")).toBe(false);

    act(() => tree.unmount());
  }, 15_000);

  it("handles RPC errors, invalid payloads, and loadMore failures safely", async () => {
    const mock = createSupabaseRpcMock([
      { data: null, error: new Error("RLS denied") },
      { data: null, error: null },
    ]);
    await expect(loadAuthorizedActionDiscussionsPage(mock.supabase)).rejects.toThrow("RLS denied");
    await expect(loadAuthorizedActionDiscussionsPage(mock.supabase)).resolves.toEqual({ items: [], nextCursor: null });

    let state!: ReturnType<typeof useChatActionDiscussions>;
    const failMock = createSupabaseRpcMock([{ data: null, error: new Error("Timeout") }]);
    const swrPage: ActionDiscussionsPage = {
      items: [item("a1", "2025-01-01", "2025-01-01T00:00:00Z")],
      nextCursor: { updatedAt: "2025-01-01T00:00:00Z", id: "c1" },
    };
    mocks.swr.mockImplementation(() => ({
      data: swrPage,
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    }));
    function Probe() {
      state = useChatActionDiscussions(true, "member-1", "benevole", failMock.supabase);
      return null;
    }
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(createElement(Probe)); });
    await act(async () => { await state.loadMore(); });
    expect(state.error).toBe("Timeout");
    expect(state.hasMore).toBe(true);
    act(() => tree.unmount());
  }, 15_000);

  it("routes admin/max discussion loads through the Clerk-verified server endpoint", async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({
        items: [rpcRow("adm-1", "2025-04-01", { actionTitle: "Action admin" })],
        nextCursor: { updatedAt: "2025-04-01T00:00:00Z", id: "conv-adm-1" },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    vi.stubGlobal("fetch", fetchMock);
    const mock = createSupabaseRpcMock([]);

    const page = await loadAuthorizedActionDiscussionsPage(
      mock.supabase,
      { updatedAt: "2025-04-02T00:00:00Z", id: "00000000-0000-4000-8000-000000000001" },
      20,
      { role: "admin" },
    );

    expect(mock.rpc).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/chat/action-discussions?limit=20&beforeUpdatedAt=2025-04-02T00%3A00%3A00Z&beforeId=00000000-0000-4000-8000-000000000001",
      { method: "GET", credentials: "same-origin" },
    );
    expect(page.items.map((entry) => entry.id)).toEqual(["adm-1"]);

    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 403 }));
    await expect(loadAuthorizedActionDiscussionsPage(mock.supabase, null, 20, { role: "max" })).rejects.toThrow(
      "Impossible de charger les discussions.",
    );
    vi.unstubAllGlobals();
  });
});
