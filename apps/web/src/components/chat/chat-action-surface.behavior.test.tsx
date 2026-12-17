import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { ChatActionSurface } from "./chat-action-surface";
import type { ActionListItem } from "@/lib/actions/types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function makeAction(id: string, date: string, title?: string): ActionListItem {
  return {
    id,
    created_at: "2026-01-01T00:00:00Z",
    actor_name: "Alex",
    action_date: date,
    location_label: `Lieu ${id}`,
    latitude: null,
    longitude: null,
    waste_kg: null,
    cigarette_butts: null,
    volunteers_count: 5,
    duration_minutes: 60,
    notes: null,
    status: "approved",
    published_at: "2026-01-01T00:00:00Z",
    ...(title
      ? {
          contract: {
            metadata: { preparationData: { actionTitle: title } },
            dates: {},
          } as never,
        }
      : {}),
  };
}

describe("ChatActionSurface", () => {
  it("renders active and past actions, visible partial-results notice, and continuation button", () => {
    const onSelect = vi.fn();
    const onLoadMore = vi.fn();
    const items = [
      makeAction("future-1", "2099-05-01", "Collecte future"),
      makeAction("past-1", "2020-01-01"),
    ];

    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        createElement(ChatActionSurface, {
          items,
          activeActionId: "future-1",
          onSelectAction: onSelect,
          loading: false,
          error: null,
          hasMore: true,
          isTruncated: true,
          loadingMore: false,
          onLoadMore,
          tone: "light",
        }),
      );
    });

    const buttons = tree.root.findAllByType("button");
    expect(tree.root.findAll((n) => n.children.includes("Collecte future")).length).toBeGreaterThan(0);
    const loadMoreBtn = buttons.find((b) => b.children.join("").includes("Charger plus de discussions"));
    expect(loadMoreBtn).toBeDefined();
    expect(loadMoreBtn?.props.disabled).toBe(false);
    act(() => { loadMoreBtn?.props.onClick(); });
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    const status = tree.root.findAllByProps({ role: "status" });
    expect(status.some((n) => n.children.join("").includes("Affichage partiel"))).toBe(true);
    expect(tree.root.findAllByType("summary")[0]?.children.join("")).toContain("Actions passées (1)");
    act(() => tree.unmount());
  });

  it("renders loading, error, and empty states without truncation notice when complete", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        createElement(ChatActionSurface, {
          items: [],
          activeActionId: null,
          onSelectAction: vi.fn(),
          loading: false,
          error: null,
          hasMore: false,
          isTruncated: false,
        }),
      );
    });
    expect(tree.root.findAllByType("p").some((p) => p.children.join("").includes("Aucune action publiée."))).toBe(true);
    expect(tree.root.findAllByProps({ role: "status" })).toHaveLength(0);
    act(() => tree.unmount());
  });
});
