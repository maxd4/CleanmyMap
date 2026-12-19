import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { DmInbox } from "./dm-inbox";
import type { ActionShareContactRequest, DmConversation } from "./chat-types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
function containsText(node: { children: Array<string | number | object> }, text: string): boolean {
  return node.children.some(child => typeof child === "string" ? child.includes(text) : typeof child === "object" && child !== null && "children" in child && containsText(child as { children: Array<string | number | object> }, text));
}
const peer = { id: "peer-1", display_name: "Camille", handle: "camille", avatar_url: null };
const conversation = { peer, unreadCount: 2, lastMessage: { createdAt: "2026-11-28T12:00:00Z", direction: "received", content: "À bientôt" } } as DmConversation;
const request = { id: "request-1", sender: peer, message: "Parlons de l'action", action: { title: "Nettoyage", locationLabel: "Paris" } } as ActionShareContactRequest;

describe("DmInbox interaction behavior", () => {
  it("renders loading, error, empty, and selected conversation states with retry and selection", async () => {
    const retry = vi.fn(); const select = vi.fn(); const start = vi.fn();
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<DmInbox conversations={[]} activePeerId={null} isLoading onSelectConversation={select} onStartConversation={start} onRetry={retry} />); });
    expect(tree.root.findByProps({ role: "status" }).props["aria-label"]).toBe("Chargement des conversations");
    act(() => tree.update(<DmInbox conversations={[]} activePeerId={null} isLoading={false} error={new Error("offline")} onSelectConversation={select} onStartConversation={start} onRetry={retry} />));
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Réessayer"))?.props.onClick());
    expect(retry).toHaveBeenCalledTimes(1);
    act(() => tree.update(<DmInbox conversations={[]} activePeerId={null} isLoading={false} onSelectConversation={select} onStartConversation={start} onRetry={retry} />));
    expect(tree.root.findAll(node => node.children.join("").includes("Aucune conversation privée")).length).toBeGreaterThan(0);
    act(() => tree.update(<DmInbox conversations={[conversation, { ...conversation, peer: { ...peer, id: "peer-invalid-date" }, lastMessage: { ...conversation.lastMessage, createdAt: "invalid" } }]} activePeerId="peer-1" isLoading={false} notificationUnreadCount={2} onSelectConversation={select} onStartConversation={start} onRetry={retry} />));
    const item = tree.root.findAllByType("button").find(button => button.props["aria-current"] === "true");
    await act(() => item?.props.onClick());
    expect(select).toHaveBeenCalledWith(conversation);
    await act(() => tree.root.findAllByType("button")[0].props.onClick());
    expect(start).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it("searches and selects recipients and awaits an explicit contact-request decision", async () => {
    const change = vi.fn(); const selectRecipient = vi.fn(); const respond = vi.fn(async () => undefined);
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<DmInbox conversations={[]} activePeerId={null} isLoading={false} onSelectConversation={vi.fn()} onStartConversation={vi.fn()} onRetry={vi.fn()} contactRequests={[request]} onRespondToContactRequest={respond} contactRequestsLoading contactRequestsError={new Error("offline")} isRecipientPickerOpen recipientQuery="cam" dmSuggestions={[peer]} onRecipientQueryChange={change} onSelectRecipient={selectRecipient} />); });
    expect(tree.root.findAllByProps({ role: "status" }).length).toBeGreaterThan(0);
    expect(tree.root.findAll(node => node.children.join("").includes("demandes de partage sont momentanément indisponibles")).length).toBeGreaterThan(0);
    const input = tree.root.findByType("input");
    await act(() => input.props.onChange({ target: { value: "camille" } }));
    expect(change).toHaveBeenCalledWith("camille");
    await act(() => tree.root.findAllByType("button").find(button => containsText(button, "Camille"))?.props.onClick());
    expect(selectRecipient).toHaveBeenCalledWith(peer);
    const accept = tree.root.findAllByType("button").find(button => button.children.join("").includes("Accepter"));
    await act(async () => { await accept?.props.onClick(); });
    expect(respond).toHaveBeenCalledWith(request, "accept");
    await act(async () => { await tree.root.findAllByType("button").find(button => button.children.join("").includes("Refuser"))?.props.onClick(); });
    await act(async () => { await tree.root.findAllByType("button").find(button => button.children.join("").includes("Ignorer"))?.props.onClick(); });
    expect(respond).toHaveBeenNthCalledWith(2, request, "reject");
    expect(respond).toHaveBeenNthCalledWith(3, request, "ignore");
    expect(tree.root.findAllByType("button").filter(button => ["Accepter", "Refuser", "Ignorer"].some(label => button.children.join("").includes(label))).every(button => !button.props.disabled)).toBe(true);
    act(() => tree.unmount());
  });

  it("prevents a second decision while the first contact response is pending and supports empty search", async () => {
    let finish!: () => void;
    const respond = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<DmInbox conversations={[]} activePeerId={null} isLoading={false} onSelectConversation={vi.fn()} onStartConversation={vi.fn()} onRetry={vi.fn()} contactRequests={[request]} onRespondToContactRequest={respond} isRecipientPickerOpen dmSuggestions={[]} />); });
    expect(tree.root.findAll(node => node.children.join("").includes("Saisissez un nom ou un pseudo.")).length).toBeGreaterThan(0);
    const accept = tree.root.findAllByType("button").find(button => button.children.join("").includes("Accepter"));
    let firstResponse!: Promise<void>;
    act(() => { firstResponse = accept?.props.onClick(); });
    expect(tree.root.findAllByType("button").filter(button => ["Accepter", "Refuser", "Ignorer"].some(label => button.children.join("").includes(label))).every(button => button.props.disabled)).toBe(true);
    await act(async () => { await accept?.props.onClick(); });
    expect(respond).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await firstResponse; });
    act(() => tree.unmount());
  });

  it("renders dark mode, sent-message previews, unread counts, and empty versus matching recipient search", () => {
    let tree!: ReturnType<typeof create>;
    const sentAndRead = { ...conversation, peer: { ...peer, id: "peer-read" }, unreadCount: 0, lastMessage: { ...conversation.lastMessage, direction: "sent" as const } };
    act(() => { tree = create(<DmInbox conversations={[sentAndRead]} activePeerId={null} isLoading={false} tone="dark" notificationUnreadCount={1} onSelectConversation={vi.fn()} onStartConversation={vi.fn()} onRetry={vi.fn()} isRecipientPickerOpen recipientQuery="" dmSuggestions={[peer]} />); });
    expect(tree.root.findAll(node => containsText(node, "Vous : ")).length).toBeGreaterThan(0);
    expect(tree.root.findAll(node => containsText(node, "À bientôt")).length).toBeGreaterThan(0);
    expect(tree.root.findAll(node => containsText(node, "camille")).length).toBeGreaterThan(0);
    act(() => tree.update(<DmInbox conversations={[]} activePeerId={null} isLoading={true} tone="dark" onSelectConversation={vi.fn()} onStartConversation={vi.fn()} onRetry={vi.fn()} />));
    expect(tree.root.findByProps({ role: "status" }).props["aria-label"]).toBe("Chargement des conversations");
    act(() => tree.update(<DmInbox conversations={[]} activePeerId={null} isLoading={false} error={new Error("offline")} tone="dark" onSelectConversation={vi.fn()} onStartConversation={vi.fn()} onRetry={vi.fn()} />));
    expect(tree.root.findAll(node => containsText(node, "Impossible de charger les conversations.")).length).toBeGreaterThan(0);
    act(() => tree.update(<DmInbox conversations={[]} activePeerId={null} isLoading={false} tone="dark" onSelectConversation={vi.fn()} onStartConversation={vi.fn()} onRetry={vi.fn()} isRecipientPickerOpen recipientQuery="personne" dmSuggestions={[]} />));
    expect(tree.root.findAll(node => containsText(node, "Aucun membre trouvé.")).length).toBeGreaterThan(0);
    act(() => tree.unmount());
  });
});
