import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), withdraw: vi.fn(),
  LifecycleError: class extends Error { constructor(message: string, readonly kind: string) { super(message); } },
}));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/spogomi/participant-lifecycle", () => ({ SpogomiParticipantLifecycleError: mocks.LifecycleError, withdrawSpogomiParticipant: mocks.withdraw }));

import { POST } from "./route";

const eventId = "11111111-1111-4111-8111-111111111111";
const participantId = "22222222-2222-4222-8222-222222222222";
const context = (event = eventId, participant = participantId) => ({ params: Promise.resolve({ eventId: event, participantId: participant }) });
const request = (body?: unknown) => new Request("https://test.invalid", { method: "POST", ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ ok: true, userId: "participant-1" });
  mocks.rate.mockResolvedValue(null);
  mocks.supabase.mockReturnValue({});
});

describe("SPOGOMI participant withdrawal route", () => {
  it("rejects unauthenticated and rate-limited requests before the privileged client", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    expect((await POST(request({ reason: "leave" }), context())).status).toBe(401);
    expect(mocks.rate).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValue({ ok: true, userId: "participant-1" });
    mocks.rate.mockResolvedValue(new Response("limited", { status: 429 }));
    expect((await POST(request({ reason: "leave" }), context())).status).toBe(429);
    expect(mocks.supabase).not.toHaveBeenCalled();
  });

  it("rejects invalid route identifiers and oversized reasons before withdrawal", async () => {
    expect((await POST(request(), context("bad", participantId))).status).toBe(422);
    expect((await POST(request(), context(eventId, "bad"))).status).toBe(422);
    expect((await POST(request({ reason: "x".repeat(1201) }), context())).status).toBe(422);
    expect(mocks.withdraw).not.toHaveBeenCalled();
  });

  it("defaults malformed JSON to no reason and returns the withdrawn participant", async () => {
    mocks.withdraw.mockResolvedValue({ participantId, eventId, registrationStatus: "withdrawn", alreadyProcessed: false });
    const malformed = new Request("https://test.invalid", { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    expect((await POST(malformed, context())).status).toBe(200);
    expect(mocks.withdraw).toHaveBeenCalledWith({ supabase: {}, eventId, participantId, clerkId: "participant-1", reason: undefined });
    expect(await (await POST(request({ reason: "  conflit d’horaire  " }), context())).json()).toEqual({ status: "ok", participant: { participantId, eventId, registrationStatus: "withdrawn", alreadyProcessed: false } });
    expect(mocks.withdraw).toHaveBeenLastCalledWith({ supabase: {}, eventId, participantId, clerkId: "participant-1", reason: "conflit d’horaire" });
  });

  it.each([["not_found", 404], ["forbidden", 403], ["conflict", 409], ["validation", 400]] as const)("maps lifecycle kind %s to %s", async (kind, status) => {
    mocks.withdraw.mockRejectedValue(new mocks.LifecycleError("safe lifecycle message", kind));
    const response = await POST(request({}), context());
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: "safe lifecycle message" });
  });

  it("hides provider failure details", async () => {
    mocks.withdraw.mockRejectedValue(new Error("internal provider detail"));
    const response = await POST(request({}), context());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("internal provider detail");
  });
});
