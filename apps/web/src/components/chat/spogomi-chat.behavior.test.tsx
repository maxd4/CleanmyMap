import { act, create, type ReactTestInstance } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SpogomiRoomDirectory, SpogomiRoomPane, useSpogomiRoomDirectory } from "./spogomi-chat";
import type { SpogomiChatEvent, SpogomiRoom } from "@/lib/chat/spogomi-chat-contract";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const swr = vi.hoisted(() => vi.fn());
vi.mock("swr", () => ({ default: swr }));
vi.mock("./chat-surface-activity-context", () => ({ useChatSurfaceActivity: () => true }));

const event: SpogomiChatEvent = { id: "00000000-0000-4000-8000-000000000001", name: "Nettoyage", startsAt: "2026-11-20T10:00:00Z", state: "registration_open" };
let swrData: unknown;
let swrError: Error | undefined;
let swrLoading: boolean;
let fetcher: (() => Promise<unknown>) | undefined;
let mutate: ReturnType<typeof vi.fn>;
function ProbeDirectory({ onValue }: { onValue: (value: ReturnType<typeof useSpogomiRoomDirectory>) => void }) {
  const directory = useSpogomiRoomDirectory("member-1");
  onValue(directory);
  return <SpogomiRoomDirectory directory={directory} selected={null} onSelect={vi.fn()} />;
}
function textNodes(root: ReactTestInstance, predicate: (node: ReactTestInstance) => boolean) { return root.findAll(predicate); }

describe("SPOGOMI chat UI behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    swrData = undefined; swrError = undefined; swrLoading = false; fetcher = undefined;
    mutate = vi.fn(async () => undefined);
    swr.mockImplementation((key: unknown, load?: () => Promise<unknown>) => {
      if (typeof key === "object" && key !== null) fetcher = load;
      return { data: swrData, error: swrError, isLoading: swrLoading, mutate };
    });
    vi.stubGlobal("fetch", vi.fn());
  });

  it("scopes directory pagination to its owner, shows loading and retry states, and exposes event rooms", async () => {
    swrLoading = true;
    let directory!: ReturnType<typeof useSpogomiRoomDirectory>;
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<ProbeDirectory onValue={value => { directory = value; }} />); });
    expect(directory.loading).toBe(true);
    expect(swr.mock.calls.at(-1)?.[0]).toEqual(["/api/chat/spogomi", "member-1", ""]);
    swrError = new Error("offline");
    act(() => tree.update(<ProbeDirectory onValue={value => { directory = value; }} />));
    expect(directory.error).toBe(true);
    textNodes(tree.root, node => node.type === "button" && node.children.join("").includes("Réessayer"))[0].props.onClick();
    expect(mutate).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());

    swrError = undefined; swrData = { events: [event], nextCursor: "page-2" };
    const selected: Array<[string, SpogomiRoom]> = [];
    act(() => { tree = create(<SpogomiRoomDirectory directory={{ events: [event], error: false, loading: false, canNext: true, canReset: false, next: vi.fn(), reset: vi.fn(), retry: vi.fn() }} selected={null} onSelect={(id, room) => selected.push([id, room])} />); });
    expect(tree.root.findAllByType("button").length).toBeGreaterThan(1);
    await act(() => tree.root.findAllByType("button")[0].props.onClick());
    expect(selected[0][0]).toBe(event.id);
    act(() => tree.unmount());
  });

  it("advances and resets directory pagination and propagates HTTP and JSON read failures", async () => {
    swrData = { events: [event], nextCursor: "00000000-0000-4000-8000-000000000099" };
    let directory!: ReturnType<typeof useSpogomiRoomDirectory>; let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<ProbeDirectory onValue={value => { directory = value; }} />); });
    act(() => { directory.next(); });
    expect(swr.mock.calls.at(-1)?.[0][2]).toBe("00000000-0000-4000-8000-000000000099");
    expect(directory.canReset).toBe(true);
    act(() => { directory.reset(); });
    expect(swr.mock.calls.at(-1)?.[0][2]).toBe("");
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ events: [event], nextCursor: null }), { status: 200 }));
    await expect(fetcher?.()).resolves.toMatchObject({ events: [event] });
    fetchMock.mockResolvedValueOnce(new Response("offline", { status: 503 }));
    await expect(fetcher?.()).rejects.toThrow("Discussion indisponible.");
    act(() => tree.unmount());
  });

  it("keeps salon searches and writes scoped, rejects empty sends, and renders the server thread", async () => {
    const thread = { event, room: "general", messages: [{ id: "00000000-0000-4000-8000-000000000002", senderId: "member-1", senderName: "Camille", content: "Salut", createdAt: "2026-11-20T10:00:00Z" }], nextCursor: { createdAt: "2026-11-20T10:00:00Z", id: "00000000-0000-4000-8000-000000000002" } };
    swrData = thread;
    vi.mocked(fetch).mockResolvedValue(new Response("{}", { status: 201 }));
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<SpogomiRoomPane owner="member-1" event={event} room="general" onBack={vi.fn()} />); });
    expect(tree.root.findAllByType("textarea")[0].props.disabled).toBe(false);
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Messages précédents"))?.props.onClick());
    expect(tree.root.findAllByType("textarea")[0].props.disabled).toBe(true);
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Messages récents"))?.props.onClick());
    const forms = tree.root.findAllByType("form");
    const searchInput = tree.root.findAllByType("input")[0];
    await act(() => searchInput.props.onChange({ target: { value: "  sac  " } }));
    await act(() => forms[0].props.onSubmit({ preventDefault: vi.fn() }));
    expect(fetcher).toBeDefined();
    expect(swr.mock.calls.at(-1)?.[0][2]).toContain("q=sac");
    await act(() => tree.root.findAllByType("button").find(button => button.children.join("").includes("Effacer"))?.props.onClick());
    const textarea = tree.root.findAllByType("textarea")[0];
    await act(() => textarea.props.onChange({ target: { value: "   " } }));
    const send = tree.root.findAllByType("button").find(button => button.children.join("").includes("Envoyer"));
    expect(send?.props.disabled).toBe(true);
    await act(() => textarea.props.onChange({ target: { value: "Message salon" } }));
    await act(async () => { await tree.root.findAllByType("form")[1].props.onSubmit({ preventDefault: vi.fn() }); });
    expect(fetch).toHaveBeenCalledWith("/api/chat/spogomi", expect.objectContaining({ method: "POST", body: JSON.stringify({ eventId: event.id, room: "general", content: "Message salon" }) }));
    vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
    await act(() => tree.root.findAllByType("textarea")[0].props.onChange({ target: { value: "À renvoyer" } }));
    await act(async () => { await tree.root.findAllByType("form")[1].props.onSubmit({ preventDefault: vi.fn() }); });
    expect(tree.root.findAllByProps({ role: "alert" }).some(node => node.children.join("").includes("Envoi impossible"))).toBe(true);
    act(() => tree.unmount());
  });

  it("disables writes for a closed event and surfaces thread load errors", () => {
    swrData = undefined; swrError = new Error("forbidden");
    const closed = { ...event, state: "completed" } as SpogomiChatEvent;
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<SpogomiRoomPane owner="member-1" event={closed} room="general" onBack={vi.fn()} />); });
    expect(tree.root.findAllByType("textarea")[0].props.disabled).toBe(true);
    expect(tree.root.findAllByProps({ role: "alert" }).length).toBe(1);
    act(() => tree.unmount());
  });

  it("resets directory pagination on account switch and keeps two events distinct", async () => {
    function SwitchableDirectory({ owner }: { owner: string }) {
      const directory = useSpogomiRoomDirectory(owner);
      return <SpogomiRoomDirectory directory={directory} selected={null} onSelect={vi.fn()} />;
    }
    const eventTwo: SpogomiChatEvent = { id: "00000000-0000-4000-8000-000000000009", name: "Collecte Lyon", startsAt: "2026-11-22T10:00:00Z", state: "certified" };
    swrData = { events: [event, eventTwo], nextCursor: "00000000-0000-4000-8000-000000000099" };
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<SwitchableDirectory owner="member-1" />); });
    expect(tree.root.findAllByType("h4").map(n => n.children.filter(c => typeof c === "string").join(""))).toEqual(["Nettoyage", "Collecte Lyon"]);
    await act(async () => {
      tree.root.findAllByType("button").find(b => b.children.join("").includes("Autres événements"))?.props.onClick();
    });
    expect(swr.mock.calls.at(-1)?.[0]).toEqual(["/api/chat/spogomi", "member-1", "00000000-0000-4000-8000-000000000099"]);
    act(() => { tree.update(<SwitchableDirectory owner="member-2" />); });
    expect(swr.mock.calls.at(-1)?.[0]).toEqual(["/api/chat/spogomi", "member-2", ""]);
    act(() => tree.unmount());
  });
});
