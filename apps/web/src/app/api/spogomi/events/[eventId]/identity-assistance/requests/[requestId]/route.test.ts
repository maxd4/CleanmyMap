import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAuthenticatedAccessMock = vi.hoisted(() => vi.fn());
const enforceRateLimitMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const loadEventForOrganizerMock = vi.hoisted(() => vi.fn());
const transitionRequestMock = vi.hoisted(() => vi.fn());
const IdentityAssistanceErrorMock = vi.hoisted(() => class extends Error {
  constructor(message: string, readonly kind: "unavailable" | "conflict" | "other") { super(message); }
});

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: requireAuthenticatedAccessMock }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: enforceRateLimitMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));
vi.mock("@/lib/spogomi/preparation-service", () => ({ loadSpogomiEventForOrganizer: loadEventForOrganizerMock }));
vi.mock("@/lib/spogomi/identity-assistance", () => ({ transitionSpogomiIdentityAssistanceRequest: transitionRequestMock, SpogomiIdentityAssistanceError: IdentityAssistanceErrorMock }));
vi.mock("@/lib/http/auth-responses", () => ({
  unauthorizedJsonResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  forbiddenJsonResponse: () => new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
}));
vi.mock("@/lib/http/api-errors", () => ({
  handleApiError: () => new Response(JSON.stringify({ error: "Internal" }), { status: 500 }),
  validationErrorResponse: () => new Response(JSON.stringify({ error: "Invalid" }), { status: 400 }),
}));

describe("SPOGOMI identity assistance decision", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "organizer-1" });
    enforceRateLimitMock.mockResolvedValue(null);
    getSupabaseServerClientMock.mockReturnValue({});
    loadEventForOrganizerMock.mockResolvedValue({ id: "event-1" });
    transitionRequestMock.mockResolvedValue({ id: "request-1", status: "treated", matchedParticipantId: "participant-1" });
  });

  it("requires a selected roster entry and independent verification note", async () => {
    const { PATCH } = await import("./route");
    const response = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ status: "treated" }) }), { params: Promise.resolve({ eventId: "event-1", requestId: "request-1" }) });
    expect(response.status).toBe(400);
    expect(transitionRequestMock).not.toHaveBeenCalled();
  });

  it("keeps refusal organizer-scoped and does not issue a code", async () => {
    const { PATCH } = await import("./route");
    const response = await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ status: "rejected", resolutionNote: "Aucune vérification suffisante." }) }), { params: Promise.resolve({ eventId: "event-1", requestId: "request-1" }) });
    expect(response.status).toBe(200);
    expect(transitionRequestMock).toHaveBeenCalledWith(expect.objectContaining({ targetStatus: "rejected", actorKind: "organizer" }));
  });

  it("covers throttling, malformed bodies, and missing organizer events before mutation", async () => {
    const { PATCH } = await import("./route");
    const context = { params: Promise.resolve({ eventId: "event-1", requestId: "request-1" }) };
    enforceRateLimitMock.mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    expect((await PATCH(new Request("http://localhost", { method: "PATCH", body: "{}" }), context)).status).toBe(429);
    expect((await PATCH(new Request("http://localhost", { method: "PATCH", body: "{" }), context)).status).toBe(400);
    expect((await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ status: "unknown" }) }), context)).status).toBe(400);
    loadEventForOrganizerMock.mockResolvedValueOnce(false);
    expect((await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ status: "rejected" }) }), context)).status).toBe(403);
    loadEventForOrganizerMock.mockResolvedValueOnce(null);
    expect((await PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify({ status: "rejected" }) }), context)).status).toBe(404);
    expect(transitionRequestMock).not.toHaveBeenCalled();
  });

  it("returns typed missing/conflict statuses and hides unexpected provider details", async () => {
    const { PATCH } = await import("./route");
    const context = { params: Promise.resolve({ eventId: "event-1", requestId: "request-1" }) };
    const body = JSON.stringify({ status: "rejected" });
    transitionRequestMock.mockRejectedValueOnce(new IdentityAssistanceErrorMock("request unavailable", "unavailable"));
    expect((await PATCH(new Request("http://localhost", { method: "PATCH", body }), context)).status).toBe(404);
    transitionRequestMock.mockRejectedValueOnce(new IdentityAssistanceErrorMock("revision conflict", "conflict"));
    expect((await PATCH(new Request("http://localhost", { method: "PATCH", body }), context)).status).toBe(409);
    transitionRequestMock.mockRejectedValueOnce(new Error("private provider detail"));
    const failure = await PATCH(new Request("http://localhost", { method: "PATCH", body }), context);
    expect(failure.status).toBe(500);
    expect(await failure.text()).not.toContain("private provider detail");
  });
});
