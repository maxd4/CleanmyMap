import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireSpogomiResponse as requireResponse } from "@/__tests__/support/spogomi-route";

const requireAuthenticatedAccessMock = vi.hoisted(() => vi.fn());
const enforceRateLimitMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const createRequestMock = vi.hoisted(() => vi.fn());
const loadRequestMock = vi.hoisted(() => vi.fn());
const transitionRequestMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: requireAuthenticatedAccessMock }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: enforceRateLimitMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));
vi.mock("@/lib/spogomi/team-join-requests", () => ({
  createSpogomiTeamJoinRequest: createRequestMock,
  loadSpogomiTeamJoinRequestForRequester: loadRequestMock,
  projectSpogomiTeamJoinRequestForRequester: (request: {
    id: string;
    teamId: string;
    status: string;
    decidedAt: string | null;
    createdAt: string;
    team: { publicName: string; teamNumber: number } | null;
  }) => ({
    id: request.id,
    teamId: request.teamId,
    status: request.status,
    decidedAt: request.decidedAt,
    createdAt: request.createdAt,
    team: request.team,
  }),
  transitionSpogomiTeamJoinRequest: transitionRequestMock,
  SpogomiTeamJoinRequestError: class SpogomiTeamJoinRequestError extends Error {
    constructor(message: string, readonly kind: "unavailable" | "conflict" | "forbidden" | "validation" = "conflict") { super(message); }
  },
}));
vi.mock("@/lib/http/auth-responses", () => ({
  unauthorizedJsonResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
}));
vi.mock("@/lib/http/api-errors", () => ({
  handleApiError: () => new Response(JSON.stringify({ error: "Internal" }), { status: 500 }),
  validationErrorResponse: () => new Response(JSON.stringify({ error: "Invalid" }), { status: 400 }),
}));

describe("SPOGOMI public team join request", () => {
  const params = { eventId: "00000000-0000-4000-8000-000000000001", teamId: "00000000-0000-4000-8000-000000000002" };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
    enforceRateLimitMock.mockResolvedValue(null);
    getSupabaseServerClientMock.mockReturnValue({});
    createRequestMock.mockResolvedValue({ id: "request-1", status: "pending", teamId: params.teamId, decidedAt: null, createdAt: "2026-10-15T09:00:00.000Z", team: { publicName: "Alpha", teamNumber: 1 } });
    loadRequestMock.mockResolvedValue(null);
    transitionRequestMock.mockResolvedValue({
      id: "request-1",
      eventId: params.eventId,
      teamId: params.teamId,
      requesterClerkId: "user-1",
      status: "cancelled",
      matchedParticipantId: "participant-internal",
      verificationNote: "Note interne.",
      resolutionNote: "Décision interne.",
      decidedByClerkId: "admin-internal",
      decidedAt: "2026-10-15T10:00:00.000Z",
      createdAt: "2026-10-15T09:00:00.000Z",
      team: { publicName: "Alpha", teamNumber: 1 },
    });
  });

  it("refuses anonymous requests before the team service is reached", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: false, status: 401 });
    const { POST } = await import("./route");
    const response = requireResponse(await POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve(params) }));
    expect(response.status).toBe(401);
    expect(createRequestMock).not.toHaveBeenCalled();
  });

  it("rejects a foreign-shaped URL before reading or mutating a team request", async () => {
    const { GET, POST, DELETE } = await import("./route");
    const invalidParams = { eventId: "event-not-uuid", teamId: "team-not-uuid" };
    expect(requireResponse(await GET(new Request("http://localhost"), { params: Promise.resolve(invalidParams) })).status).toBe(400);
    expect(requireResponse(await POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve(invalidParams) })).status).toBe(400);
    expect(requireResponse(await DELETE(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve(invalidParams) })).status).toBe(400);
    expect(createRequestMock).not.toHaveBeenCalled();
    expect(loadRequestMock).not.toHaveBeenCalled();
    expect(transitionRequestMock).not.toHaveBeenCalled();
  });

  it("allows an authenticated account to create an idempotent pending request", async () => {
    const { POST } = await import("./route");
    const response = requireResponse(await POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve(params) }));
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      request: {
        id: "request-1",
        status: "pending",
        teamId: params.teamId,
        decidedAt: null,
        createdAt: "2026-10-15T09:00:00.000Z",
        team: { publicName: "Alpha", teamNumber: 1 },
      },
    });
    expect(createRequestMock).toHaveBeenCalledWith({ supabase: {}, eventId: params.eventId, teamId: params.teamId, requesterClerkId: "user-1" });
  });

  it("returns the requester projection for the effective approved team", async () => {
    loadRequestMock.mockResolvedValueOnce({
      id: "request-1",
      teamId: params.teamId,
      status: "approved",
      decidedAt: "2026-10-15T10:00:00.000Z",
      createdAt: "2026-10-15T09:00:00.000Z",
      team: { publicName: "Alpha", teamNumber: 1 },
    });
    const { GET } = await import("./route");
    const response = requireResponse(await GET(new Request("http://localhost"), { params: Promise.resolve(params) }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      request: {
        id: "request-1",
        teamId: params.teamId,
        status: "approved",
        decidedAt: "2026-10-15T10:00:00.000Z",
        createdAt: "2026-10-15T09:00:00.000Z",
        team: { publicName: "Alpha", teamNumber: 1 },
      },
    });
    expect(loadRequestMock).toHaveBeenCalledWith({}, expect.objectContaining({ requesterClerkId: "user-1" }));
  });

  it("cancels only the requester-owned pending request", async () => {
    loadRequestMock.mockResolvedValueOnce({ id: "request-1", status: "pending", teamId: "team-1" });
    const { DELETE } = await import("./route");
    const response = requireResponse(await DELETE(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve(params) }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      request: {
        id: "request-1",
        teamId: params.teamId,
        status: "cancelled",
        decidedAt: "2026-10-15T10:00:00.000Z",
        createdAt: "2026-10-15T09:00:00.000Z",
        team: { publicName: "Alpha", teamNumber: 1 },
      },
    });
    expect(transitionRequestMock).toHaveBeenCalledWith(expect.objectContaining({ actorKind: "requester", actorClerkId: "user-1", targetStatus: "cancelled" }));
  });

  it("does not cancel a request that is absent from the requester projection", async () => {
    loadRequestMock.mockResolvedValueOnce(null);
    const { DELETE } = await import("./route");
    const response = requireResponse(await DELETE(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve(params) }));
    expect(response.status).toBe(404);
    expect(transitionRequestMock).not.toHaveBeenCalled();
  });

  it("maps rate limits, idempotent creates, conflicts, and provider failures", async () => {
    const { GET, POST, DELETE } = await import("./route");
    enforceRateLimitMock.mockResolvedValueOnce(new Response("limited", { status: 429 }));
    expect(requireResponse(await GET(new Request("http://localhost"), { params: Promise.resolve(params) })).status).toBe(429);
    createRequestMock.mockResolvedValueOnce({ id: "request-1", status: "approved", teamId: params.teamId, decidedAt: null, createdAt: "now", team: null });
    expect(requireResponse(await POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve(params) })).status).toBe(200);
    createRequestMock.mockRejectedValueOnce(new Error("provider detail"));
    expect(requireResponse(await POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve(params) })).status).toBe(500);
    loadRequestMock.mockRejectedValueOnce(new Error("provider detail"));
    expect(requireResponse(await GET(new Request("http://localhost"), { params: Promise.resolve(params) })).status).toBe(500);
    loadRequestMock.mockResolvedValueOnce({ id: "request-1" });
    transitionRequestMock.mockRejectedValueOnce(new Error("provider detail"));
    expect(requireResponse(await DELETE(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve(params) })).status).toBe(500);
    createRequestMock.mockRejectedValueOnce(new (await import("@/lib/spogomi/team-join-requests")).SpogomiTeamJoinRequestError("gone", "unavailable"));
    expect(requireResponse(await POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve(params) })).status).toBe(404);
    createRequestMock.mockRejectedValueOnce(new (await import("@/lib/spogomi/team-join-requests")).SpogomiTeamJoinRequestError("forbidden", "forbidden"));
    expect(requireResponse(await POST(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve(params) })).status).toBe(403);
    loadRequestMock.mockResolvedValueOnce({ id: "request-1" });
    transitionRequestMock.mockRejectedValueOnce(new (await import("@/lib/spogomi/team-join-requests")).SpogomiTeamJoinRequestError("invalid", "validation"));
    expect(requireResponse(await DELETE(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve(params) })).status).toBe(400);
  });
});
