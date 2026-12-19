import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { ConnectSectionView } from "./connect-section-view";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("framer-motion", () => ({ motion: { div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div {...props}>{children}</div> } }));
vi.mock("@/components/chat/deferred-chat-shell", () => ({ DeferredChatShell: (props: Record<string, unknown>) => <div data-shell-active={String(props.surfaceActive)} data-channel={String(props.initialChannelType)}><button onClick={() => (props.onNavigationChange as (state: unknown) => void)({ activeChannelType: "dm" })}>Navigation {String(props.surfaceActive)}</button></div> }));
vi.mock("@/components/ui/page-header", () => ({ PageHeader: ({ title, subtitle }: { title: React.ReactNode; subtitle: string }) => <header><div>{title}</div><p>{subtitle}</p></header> }));
vi.mock("./connect-components", () => ({ ConnectTabs: ({ activeTab }: { activeTab: string }) => <nav data-active-tab={activeTab} /> }));

const state = { activeChannelType: "community", activeTopicId: null, selectedActionId: null, selectedRecipient: null, selectedZone: "", territoryFocus: null, messageId: null, feedbackId: null, contactRequestId: null, announcementTemplate: null, eventId: null };

describe("ConnectSectionView tabs", () => {
  it("keeps only the selected chat surface active and maps navigation updates to their tab", async () => {
    const onNavigationChange = vi.fn(); let tree!: ReturnType<typeof create>;
    const input = { fr: true, activeTab: "discussions", setActiveTab: vi.fn(), isStaticMotion: true, discussion: { navigationState: state, recipient: null, messageId: "message-1", initialChannelType: "community", initialTopicId: null, initialActionId: null }, dmNavigation: { ...state, activeChannelType: "dm" }, shell: { initialChannelType: "community", initialTopicId: null, initialActionId: null, initialRecipient: null, initialMessageId: null, initialFeedbackId: null, initialContactRequestId: null, initialBuddyRequestId: null } };
    act(() => { tree = create(<ConnectSectionView {...(input as unknown as React.ComponentProps<typeof ConnectSectionView>)} onNavigationChange={onNavigationChange} />); });
    expect(tree.root.findAllByProps({ "data-shell-active": "true" })).toHaveLength(1);
    expect(tree.root.findAllByProps({ "data-shell-active": "false" })).toHaveLength(1);
    expect(tree.root.findAllByProps({ hidden: true }).length).toBeGreaterThan(0);
    const buttons = tree.root.findAllByType("button");
    await act(() => buttons.find(button => button.children.join("").includes("Navigation true"))?.props.onClick());
    await act(() => buttons.find(button => button.children.join("").includes("Navigation false"))?.props.onClick());
    expect(onNavigationChange).toHaveBeenCalledTimes(2);
    expect(onNavigationChange).toHaveBeenNthCalledWith(1, "discussions", { activeChannelType: "dm" });
    expect(onNavigationChange).toHaveBeenNthCalledWith(2, "dm", { activeChannelType: "dm" });
    act(() => tree.unmount());
  });

  it("switches the active panel and its channel defaults for the DM tab", () => {
    let tree!: ReturnType<typeof create>;
    const input = { fr: false, activeTab: "dm", setActiveTab: vi.fn(), isStaticMotion: false, discussion: { navigationState: state, recipient: null, messageId: null, initialChannelType: "action", initialTopicId: "sante", initialActionId: "action-1" }, dmNavigation: { ...state, activeChannelType: "dm" }, shell: { initialChannelType: "action", initialTopicId: "sante", initialActionId: "action-1", initialRecipient: null, initialMessageId: null, initialFeedbackId: null, initialContactRequestId: null, initialBuddyRequestId: null } };
    act(() => { tree = create(<ConnectSectionView {...(input as unknown as React.ComponentProps<typeof ConnectSectionView>)} onNavigationChange={vi.fn()} />); });
    expect(tree.root.findAllByProps({ "data-shell-active": "true" })[0].props["data-channel"]).toBe("dm");
    expect(tree.root.findByProps({ "data-active-tab": "dm" })).toBeTruthy();
    act(() => tree.unmount());
  });
});
