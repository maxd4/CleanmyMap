import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatSidebar } from "./chat-sidebar";

vi.mock("./chat-sidebar-sections", () => ({
  ChatSidebarContent: ({ isLight, isMessagerie }: { isLight: boolean; isMessagerie: boolean }) => (
    <div data-testid="sidebar-content" data-light={String(isLight)} data-messagerie={String(isMessagerie)} />
  ),
}));

describe("ChatSidebar shell", () => {
  it("preserves the existing channel props and appends event rooms in the messaging view", () => {
    const markup = renderToStaticMarkup(<ChatSidebar channels={[]} currentChannelType="community" onSelectChannel={vi.fn()} onSelectTopic={vi.fn()} topics={[]}
      tone="light" presentation="messagerie" className="flex" additionalRooms={<button type="button">My event rooms</button>} />);
    expect(markup).toContain('data-light="true"');
    expect(markup).toContain('data-messagerie="true"');
    expect(markup).toContain("My event rooms");
    expect(markup).toContain("md:w-72");
  });

  it("keeps the default dark sidebar presentation", () => {
    const markup = renderToStaticMarkup(<ChatSidebar channels={[]} currentChannelType="community" onSelectChannel={vi.fn()} onSelectTopic={vi.fn()} topics={[]} />);
    expect(markup).toContain('data-light="false"');
    expect(markup).toContain('data-messagerie="false"');
    expect(markup).toContain("w-24");
  });
});
