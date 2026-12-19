import { describe, expect, it, vi } from "vitest";
import { buildChatShellSidebarProps } from "./chat-shell-view-props";

describe("buildChatShellSidebarProps", () => {
  it("forwards action discussion items, truncation, continuation, and handlers", () => {
    const loadMore = vi.fn();
    const props = buildChatShellSidebarProps({
      context: {
        activeChannelType: "community",
        selectedActionId: "action-1",
        effectiveZone: "Paris 11",
        profileDefaultZone: "Paris 11",
        setSelectedZone: vi.fn(),
        actionDiscussions: {
          items: [{ id: "action-1" } as never],
          isLoading: false,
          error: null,
          hasMore: true,
          isTruncated: true,
          loadingMore: false,
          loadMore,
          refresh: vi.fn(),
        },
      } as never,
      navigation: {
        sidebar: {
          sidebarChannels: [],
          sidebarTopicSectionTitle: "Sujets",
          sidebarTopicSectionDescription: null,
          sidebarTopics: [],
        },
        selection: {
          handleSelectChannelForPresentation: vi.fn(),
          handleSelectTopicForPresentation: vi.fn(),
          handleSelectAction: vi.fn(),
        },
      } as never,
    });

    expect(props.actionItems).toHaveLength(1);
    expect(props.actionHasMore).toBe(true);
    expect(props.actionTruncated).toBe(true);
    expect(props.actionLoadingMore).toBe(false);
    expect(props.onLoadMoreActions?.()).toBeUndefined();
    expect(loadMore).toHaveBeenCalledOnce();
  });
});
