import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { filterAccessibleActionDiscussionItems, mergePublishedActionItems, useChatActionDiscussions } from "./use-chat-action-discussions";
import type { ActionListItem } from "@/lib/actions/types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mocks = vi.hoisted(() => ({ swr: vi.fn(), fetchActions: vi.fn(), active: true }));
vi.mock("swr", () => ({ default: mocks.swr }));
vi.mock("@/lib/actions/http", () => ({ fetchActions: mocks.fetchActions }));
vi.mock("../chat-surface-activity-context", () => ({ useChatSurfaceActivity: () => mocks.active }));

function item(id: string, date: string, publishedAt: string | null): ActionListItem {
  return {
    id, created_at: "2026-01-01T00:00:00Z", actor_name: "Alex", action_date: date,
    location_label: "Parc", latitude: null, longitude: null, waste_kg: null,
    cigarette_butts: null, volunteers_count: 4, duration_minutes: 45,
    notes: null, status: "approved", published_at: publishedAt,
  } as ActionListItem;
}

describe("chat action discussions", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.active = true; });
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

  it("loads published action rows, exposes only RLS-visible conversations, and keeps inactive surfaces unqueried", async () => {
    const visible = item("visible", "2026-01-01", "2026-01-01T00:00:00Z");
    const hidden = item("hidden", "2026-01-02", "2026-01-01T00:00:00Z");
    const from = vi.fn(() => ({ select: vi.fn(() => ({ in: vi.fn(async () => ({ data: [{ action_id: "visible" }], error: null })) })) }));
    let fetcher!: () => Promise<ActionListItem[]>;
    let state!: ReturnType<typeof useChatActionDiscussions>;
    mocks.fetchActions.mockResolvedValueOnce({ items: [visible, hidden] }).mockResolvedValueOnce({ items: [] });
    mocks.swr.mockImplementation((_key: unknown, load: () => Promise<ActionListItem[]>) => { fetcher = load; return { data: [visible], error: undefined, isLoading: false, mutate: vi.fn() }; });
    function Probe({ enabled = true }: { enabled?: boolean }) { state = useChatActionDiscussions(enabled, "member-1", "benevole", { from } as never); return null; }
    let tree!: ReturnType<typeof create>; act(() => { tree = create(createElement(Probe)); });
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toEqual(["chat-action-discussions", "member-1", "benevole"]);
    const result = await fetcher();
    expect(result.map(({ id }) => id)).toEqual(["visible"]);
    expect(from).toHaveBeenCalledWith("action_conversations");
    expect(state.items).toEqual([visible]);
    act(() => tree.update(createElement(Probe, { enabled: false })));
    expect(mocks.swr.mock.calls.at(-1)?.[0]).toBeNull();
    act(() => tree.unmount());
  });

  it("fails closed on conversation lookup errors and displays a safe fetch failure", async () => {
    const action = item("action", "2026-01-01", "2026-01-01T00:00:00Z");
    const from = vi.fn(() => ({ select: vi.fn(() => ({ in: vi.fn(async () => ({ data: null, error: new Error("RLS denied") })) })) }));
    let fetcher!: () => Promise<ActionListItem[]>;
    let state!: ReturnType<typeof useChatActionDiscussions>;
    mocks.fetchActions.mockResolvedValue({ items: [action] });
    mocks.swr.mockImplementation((_key: unknown, load: () => Promise<ActionListItem[]>) => { fetcher = load; return { data: undefined, error: "network", isLoading: false, mutate: vi.fn() }; });
    function Probe() { state = useChatActionDiscussions(true, "member-1", "benevole", { from } as never); return null; }
    let tree!: ReturnType<typeof create>; act(() => { tree = create(createElement(Probe)); });
    await expect(fetcher()).rejects.toThrow("RLS denied");
    expect(state.items).toEqual([]);
    expect(state.error).toBe("Impossible de charger les actions.");
    act(() => tree.unmount());
  });
});
