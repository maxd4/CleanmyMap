import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useChatShellData } from "./use-chat-shell-data";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mocks = vi.hoisted(() => Object.fromEntries([
  "data", "actions", "dm", "contacts", "notifications", "shellSearch", "chatSearch",
].map(key => [key, vi.fn()])) as Record<string, ReturnType<typeof vi.fn>>);
vi.mock("./use-chat-shell-search", () => ({ useChatShellSearch: mocks.shellSearch }));
vi.mock("./use-chat-data", () => ({ useChatData: mocks.data }));
vi.mock("./use-chat-action-discussions", () => ({ useChatActionDiscussions: mocks.actions }));
vi.mock("./use-dm-inbox", () => ({ useDmInbox: mocks.dm }));
vi.mock("./use-action-share-contact-requests", () => ({ useActionShareContactRequests: mocks.contacts }));
vi.mock("./use-chat-notification-unreads", () => ({ useChatNotificationUnreads: mocks.notifications }));
vi.mock("./use-chat-shell-runtime-context", () => ({ useChatShellRuntimeContext: vi.fn() }));
vi.mock("./use-chat-search", () => ({ useChatSearch: mocks.chatSearch }));
vi.mock("./use-chat-state", () => ({ useChatState: vi.fn() }));

describe("useChatShellData orchestration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.shellSearch.mockReturnValue({ searchQuery: "parc", targetMessageIdForScope: "message-1" });
    mocks.data.mockReturnValue({ sendChatMessage: vi.fn(async () => undefined) });
    mocks.actions.mockReturnValue([]);
    mocks.dm.mockReturnValue({ refreshInbox: vi.fn(async () => undefined), error: null, isLoading: false, conversations: [] });
    mocks.contacts.mockReturnValue({ requests: [], error: null, isLoading: false, respond: vi.fn() });
    mocks.notifications.mockReturnValue({ counts: {}, markRead: vi.fn() });
  });

  it("passes active scope to data owners and refreshes the inbox after a successful send", async () => {
    let result!: ReturnType<typeof useChatShellData>;
    const setViewMode = vi.fn(); const setActiveFeedbackId = vi.fn();
    const state = { activeChannelType: "dm", activeTopicId: null, selectedActionId: null, selectedRecipient: { id: "peer-1" }, showMentions: true, mentionQuery: "@cam", recipientQuery: "cam", setViewMode };
    const runtime = { effectiveZone: "Paris centre", territoryFocus: 2, userId: "member-1", currentRoleLabel: "benevole", supabase: null };
    const flags = { canAccessProtectedChat: true, actionDiscussionsEnabled: true, chatSearchEnabled: true, dmInboxEnabled: true, contactRequestsEnabled: true, notificationsEnabled: true };
    function Probe() { result = useChatShellData({ state: state as never, runtime: runtime as never, featureFlags: flags as never, initialChannelType: "dm", initialTopicId: null, initialRecipient: state.selectedRecipient as never, initialMessageId: null, activeFeedbackId: "feedback-1", setActiveFeedbackId }); return null; }
    let tree!: ReturnType<typeof create>; act(() => { tree = create(<Probe />); });
    expect(mocks.data).toHaveBeenCalledWith(expect.objectContaining({ activeChannelType: "dm", selectedRecipientId: "peer-1", effectiveZone: "Paris centre", territoryFocus: 2, mentionQuery: "@cam", initialMessageId: "message-1", currentUserId: "member-1" }));
    expect(mocks.chatSearch).toHaveBeenCalledWith(expect.objectContaining({ query: "parc", selectedRecipientId: "peer-1", enabled: true }));
    expect(mocks.actions).toHaveBeenCalledWith(true, "member-1", "benevole", null);
    expect(result).toMatchObject({ selectedRecipientId: "peer-1", feedbackIdForSubmit: "feedback-1", isDmInboxLoading: false, actionShareContactRequestsLoading: false });
    const refreshInbox = (mocks.dm.mock.results.at(-1)?.value as { refreshInbox: ReturnType<typeof vi.fn> }).refreshInbox;
    const history = { state: { token: true }, replaceState: vi.fn() };
    vi.stubGlobal("window", { location: { href: "https://example.org/sections/messagerie?feedbackId=feedback-1&tab=dm#conversation" }, history });
    await act(async () => { await result.sendChatMessageWithInboxRefresh({ body: { channelType: "dm", feedbackId: "feedback-1" } } as never); });
    expect(setActiveFeedbackId).toHaveBeenCalledWith(null);
    expect(history.replaceState).toHaveBeenCalledWith(history.state, "", "/sections/messagerie?tab=dm#conversation");
    expect(refreshInbox).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
    act(() => tree.unmount());
  });

  it("handles an anonymous public scope and consumes a matching feedback send without browser history", async () => {
    let result!: ReturnType<typeof useChatShellData>;
    const setActiveFeedbackId = vi.fn(); const refreshInbox = vi.fn(async () => undefined);
    mocks.dm.mockReturnValue({ refreshInbox, error: null, isLoading: false, conversations: [] });
    const state = { activeChannelType: "community", activeTopicId: null, selectedActionId: null, selectedRecipient: null, showMentions: false, mentionQuery: "", recipientQuery: "", setViewMode: vi.fn() };
    const runtime = { effectiveZone: "", territoryFocus: null, userId: undefined, currentRoleLabel: null, supabase: null };
    const flags = { canAccessProtectedChat: false, actionDiscussionsEnabled: false, chatSearchEnabled: false, dmInboxEnabled: false, contactRequestsEnabled: false, notificationsEnabled: false };
    function Probe() { result = useChatShellData({ state: state as never, runtime: runtime as never, featureFlags: flags as never, initialChannelType: "community", initialMessageId: null, activeFeedbackId: "feedback-1", setActiveFeedbackId }); return null; }
    let tree!: ReturnType<typeof create>; act(() => { tree = create(<Probe />); });
    expect(result.selectedRecipientId).toBeNull();
    expect(result.feedbackIdForSubmit).toBeNull();
    vi.stubGlobal("window", undefined);
    await act(async () => { await result.sendChatMessageWithInboxRefresh({ body: { channelType: "community", feedbackId: "feedback-1" } } as never); });
    expect(setActiveFeedbackId).toHaveBeenCalledWith(null);
    expect(refreshInbox).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    act(() => tree.unmount());
  });
});
