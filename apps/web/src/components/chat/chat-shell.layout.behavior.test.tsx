import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { ChatShellLayout } from "./chat-shell.layout";
import type { ChatShellLayoutProps } from "./chat-shell.layout";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const directory = vi.hoisted(() => ({ events: [{ id: "00000000-0000-4000-8000-000000000001", name: "Collecte", startsAt: "2026-11-20T10:00:00Z", state: "registration_open" }] }));
vi.mock("./spogomi-chat", () => ({
  useSpogomiRoomDirectory: vi.fn((owner?: string) => ({ owner, events: owner ? directory.events : [], error: false, loading: false, canNext: false, canReset: false, next: vi.fn(), reset: vi.fn(), retry: vi.fn() })),
  SpogomiRoomDirectory: ({ onSelect, selected }: { onSelect: (id: string, room: "general") => void; selected: unknown }) => <button data-selected={Boolean(selected)} onClick={() => onSelect(directory.events[0].id, "general")}>Ouvrir le salon</button>,
  SpogomiRoomPane: ({ owner, onBack }: { owner: string; onBack: () => void }) => <section data-owner={owner}><button onClick={onBack}>Retour salon</button></section>,
}));
vi.mock("./chat-sidebar", () => ({ ChatSidebar: ({ onSelectChannel, onSelectTopic, onSelectAction, additionalRooms }: { onSelectChannel: (value: string) => void; onSelectTopic: (value: string) => void; onSelectAction?: (value: string) => void; additionalRooms?: React.ReactNode }) => <aside><button onClick={() => onSelectChannel("community")}>Canal</button><button onClick={() => onSelectTopic("local")}>Sujet</button><button onClick={() => onSelectAction?.("action-1")}>Action</button>{additionalRooms}</aside> }));
vi.mock("./chat-thread-pane", () => ({ ChatThreadPane: ({ onBackToContextList, activeChannelType }: { onBackToContextList?: () => void; activeChannelType: string }) => <main data-channel={activeChannelType}><button onClick={onBackToContextList}>Retour contexte</button></main> }));
vi.mock("./dm-inbox", () => ({ DmInbox: ({ className }: { className: string }) => <aside data-inbox-class={className}>Inbox</aside> }));
vi.mock("./chat-context-sidebar", () => ({ ChatContextSidebar: () => <aside data-testid="context">Contexte</aside> }));

function props(overrides: Partial<ChatShellLayoutProps> = {}): ChatShellLayoutProps {
  return {
    fullHeight: true, isLight: true, messagerieMode: true, isDmSurface: false,
    showDmThreadOnMobile: false, showPublicThreadOnMobile: true, showThreadOnMobile: true,
    dmInboxProps: {} as never,
    sidebarProps: { onSelectChannel: vi.fn(), onSelectTopic: vi.fn(), onSelectAction: vi.fn() } as never,
    threadProps: { isAuthenticated: true, userId: "member-1", activeChannelType: "community", onBackToContextList: vi.fn(), onBackToDmInbox: vi.fn() } as never,
    ...overrides,
  };
}

describe("ChatShellLayout navigation and room isolation", () => {
  it("opens an event room for the signed-in owner, clears it on navigation and returns to the context list", async () => {
    const input = props(); let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<ChatShellLayout {...input} />); });
    expect(tree.root.findByProps({ "data-channel": "community" })).toBeTruthy();
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Ouvrir"))?.props.onClick());
    expect(tree.root.findByProps({ "data-owner": "member-1" })).toBeTruthy();
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Retour salon"))?.props.onClick());
    expect(input.threadProps.onBackToContextList).toHaveBeenCalledTimes(1);
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Ouvrir"))?.props.onClick());
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Canal"))?.props.onClick());
    expect(tree.root.findAllByProps({ "data-owner": "member-1" })).toHaveLength(0);
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Ouvrir"))?.props.onClick());
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Sujet"))?.props.onClick());
    expect(input.sidebarProps.onSelectTopic).toHaveBeenCalledWith("local");
    expect(tree.root.findAllByProps({ "data-owner": "member-1" })).toHaveLength(0);
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Ouvrir"))?.props.onClick());
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Action"))?.props.onClick());
    expect(input.sidebarProps.onSelectAction).toHaveBeenCalledWith("action-1");
    expect(tree.root.findAllByProps({ "data-owner": "member-1" })).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("does not carry a room selection across an account change and applies DM surface visibility", async () => {
    let tree!: ReturnType<typeof create>; const input = props(); act(() => { tree = create(<ChatShellLayout {...input} />); });
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Ouvrir"))?.props.onClick());
    const changed = props({ threadProps: { ...input.threadProps, userId: "member-2" } as never, isDmSurface: true, showDmThreadOnMobile: true, messagerieMode: false });
    act(() => tree.update(<ChatShellLayout {...changed} />));
    expect(tree.root.findAllByProps({ "data-owner": "member-1" })).toHaveLength(0);
    expect(tree.root.findByProps({ "data-inbox-class": "hidden md:flex" })).toBeTruthy();
    expect(tree.root.findByProps({ "data-testid": "context" })).toBeTruthy();
    act(() => tree.unmount());
  });
});
