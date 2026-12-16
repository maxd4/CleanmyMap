import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), identity: vi.fn(), serverClient: vi.fn(), verifyRateLimit: vi.fn(),
  rateLimitResponse: vi.fn(), reserveSlot: vi.fn(), quotaPayload: vi.fn(), rpc: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: mocks.identity }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.serverClient }));
vi.mock("@/lib/rate-limit/server", () => ({ verifyRateLimit: mocks.verifyRateLimit, createServerRateLimitResponse: mocks.rateLimitResponse }));
vi.mock("@/lib/community/discussion-rate-limit", () => ({ reserveDiscussionMessageSlot: mocks.reserveSlot, toDiscussionRateLimitErrorPayload: mocks.quotaPayload }));

const eventId = "00000000-0000-4000-8000-000000000001";
const messageId = "00000000-0000-4000-8000-000000000002";

describe("/api/chat/spogomi", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ userId: "clerk-member" });
    mocks.identity.mockResolvedValue({ activeRole: "admin" });
    mocks.verifyRateLimit.mockResolvedValue({ allowed: true });
    mocks.rateLimitResponse.mockReturnValue(null);
    mocks.reserveSlot.mockResolvedValue({ allowed: true });
    mocks.quotaPayload.mockReturnValue({ error: "quota" });
    mocks.rpc.mockResolvedValue({ data: { id: eventId, name: "Event", state: "registration_open", startsAt: "2026-01-01T00:00:00Z" }, error: null });
    mocks.serverClient.mockReturnValue({ rpc: mocks.rpc });
  });

  it("requires both Clerk authentication and a current identity before reading", async () => {
    mocks.auth.mockResolvedValueOnce({ userId: null });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/chat/spogomi"));
    expect(response.status).toBe(401);
    expect(mocks.serverClient).not.toHaveBeenCalled();
  });

  it("returns only the server-scoped event directory with private no-store headers", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { events: [], nextCursor: null }, error: null });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/chat/spogomi"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.rpc).toHaveBeenCalledWith("list_spogomi_chat_events_for_server", { p_actor: "clerk-member", p_after: null });
  });

  it("uses an exact event and room for reads and fails closed for invalid pagination", async () => {
    const { GET } = await import("./route");
    const invalid = await GET(new Request(`http://localhost/api/chat/spogomi?eventId=${eventId}&room=general&beforeId=${messageId}`));
    expect(invalid.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    const denied = await GET(new Request(`http://localhost/api/chat/spogomi?eventId=${eventId}&room=general`));
    expect(denied.status).toBe(404);
    expect(mocks.rpc).toHaveBeenCalledWith("read_spogomi_chat_room_for_server", expect.objectContaining({ p_actor: "clerk-member", p_event: eventId, p_room: "general" }));
  });

  it("does not grant admin a membership bypass and sends using the Clerk actor only", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    const { POST } = await import("./route");
    const body = JSON.stringify({ eventId, room: "general", content: "Bonjour" });
    const denied = await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body }));
    expect(denied.status).toBe(404);
    expect(mocks.rpc).toHaveBeenCalledWith("spogomi_chat_event_for_server", { p_actor: "clerk-member", p_event: eventId });
    expect(mocks.reserveSlot).not.toHaveBeenCalled();

    mocks.rpc.mockResolvedValueOnce({ data: { id: eventId, name: "Event", state: "registration_open", startsAt: "2026-01-01T00:00:00Z" }, error: null });
    mocks.rpc.mockResolvedValueOnce({ data: messageId, error: null });
    const accepted = await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body }));
    expect(accepted.status).toBe(201);
    expect(mocks.reserveSlot).toHaveBeenCalledWith(expect.anything(), { userId: "clerk-member", channel: "discussion_event" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("send_spogomi_chat_message_for_server", { p_actor: "clerk-member", p_event: eventId, p_room: "general", p_content: "Bonjour" });
  });

  it("keeps terminal events read only and rejects forged client actor fields", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { id: eventId, name: "Event", state: "cancelled", startsAt: "2026-01-01T00:00:00Z" }, error: null });
    const { POST } = await import("./route");
    const readOnly = await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body: JSON.stringify({ eventId, room: "general", content: "Bonjour" }) }));
    expect(readOnly.status).toBe(403);
    expect(mocks.reserveSlot).not.toHaveBeenCalled();
    const forged = await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body: JSON.stringify({ eventId, room: "general", content: "Bonjour", userId: "other" }) }));
    expect(forged.status).toBe(400);
  });

  it("fails closed for malformed cursors, database errors, and invalid directory or thread payloads", async () => {
    const { GET } = await import("./route");
    expect((await GET(new Request("http://localhost/api/chat/spogomi?after=bad"))).status).toBe(400);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: new Error("database unavailable") });
    expect((await GET(new Request("http://localhost/api/chat/spogomi"))).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: { events: [{ id: "invalid" }], nextCursor: null }, error: null });
    expect((await GET(new Request("http://localhost/api/chat/spogomi"))).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: new Error("database unavailable") });
    expect((await GET(new Request(`http://localhost/api/chat/spogomi?eventId=${eventId}&room=general`))).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: { messages: "unexpected" }, error: null });
    expect((await GET(new Request(`http://localhost/api/chat/spogomi?eventId=${eventId}&room=general`))).status).toBe(503);
  });

  it("enforces POST rate limits, malformed requests, identity, event schema, quota, and send result failures", async () => {
    const { POST } = await import("./route");
    mocks.rateLimitResponse.mockReturnValueOnce(new Response("limited", { status: 429 }));
    mocks.verifyRateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 60 });
    expect((await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST" }))).status).toBe(429);
    expect(mocks.auth).not.toHaveBeenCalled();

    expect((await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body: "not-json" }))).status).toBe(400);
    mocks.identity.mockResolvedValueOnce(null);
    expect((await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body: JSON.stringify({ eventId, room: "general", content: "Salut" }) }))).status).toBe(401);
    mocks.rpc.mockResolvedValueOnce({ data: { id: eventId, name: "Collecte", state: 12, startsAt: "invalid" }, error: null });
    expect((await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body: JSON.stringify({ eventId, room: "general", content: "Salut" }) }))).status).toBe(503);
    mocks.rpc.mockResolvedValueOnce({ data: { id: eventId, name: "Collecte", state: "registration_open", startsAt: "2026-01-01T00:00:00Z" }, error: null });
    mocks.reserveSlot.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 30 });
    expect((await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body: JSON.stringify({ eventId, room: "general", content: "Salut" }) }))).status).toBe(429);
    mocks.rpc.mockResolvedValueOnce({ data: { id: eventId, name: "Collecte", state: "registration_open", startsAt: "2026-01-01T00:00:00Z" }, error: null });
    mocks.rpc.mockResolvedValueOnce({ data: "not-a-uuid", error: null });
    expect((await POST(new Request("http://localhost/api/chat/spogomi", { method: "POST", body: JSON.stringify({ eventId, room: "general", content: "Salut" }) }))).status).toBe(503);
  });

  it("forwards search and pagination cursors and returns 404 when membership is revoked before insert", async () => {
    const { GET, POST } = await import("./route");
    mocks.rpc.mockResolvedValueOnce({
      data: {
        event: { id: eventId, name: "Collecte", state: "registration_open", startsAt: "2026-01-01T00:00:00Z" },
        messages: [],
        nextCursor: null,
      },
      error: null,
    });
    const beforeAt = "2026-11-20T10:00:00Z";
    const readRes = await GET(new Request(`http://localhost/api/chat/spogomi?eventId=${eventId}&room=teams&beforeAt=${encodeURIComponent(beforeAt)}&beforeId=${messageId}&q=gants`));
    expect(readRes.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("read_spogomi_chat_room_for_server", {
      p_actor: "clerk-member",
      p_event: eventId,
      p_room: "teams",
      p_before_at: beforeAt,
      p_before_id: messageId,
      p_query: "gants",
    });

    mocks.rpc.mockResolvedValueOnce({ data: { id: eventId, name: "Collecte", state: "registration_open", startsAt: "2026-01-01T00:00:00Z" }, error: null });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    const revoked = await POST(new Request("http://localhost/api/chat/spogomi", {
      method: "POST",
      body: JSON.stringify({ eventId, room: "teams", content: "Dernier message" }),
    }));
    expect(revoked.status).toBe(404);
    expect(revoked.headers.get("cache-control")).toBe("private, no-store");
  });
});
