import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), decide: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/spogomi/referee-qualification-service", () => ({ decideSpogomiRefereeApplication: mocks.decide }));

import { POST } from "./route";

const applicationId = "11111111-1111-4111-8111-111111111111";
const context = (id = applicationId) => ({ params: Promise.resolve({ applicationId: id }) });
const request = (body?: unknown) => new Request("https://test.invalid", { method: "POST", ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ ok: true, userId: "organizer-1" });
  mocks.rate.mockResolvedValue(null);
  mocks.supabase.mockReturnValue({});
});

describe("SPOGOMI referee application decision route", () => {
  it("rejects unauthenticated and rate-limited decisions before privileged storage", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    expect((await POST(request({ decision: "approve" }), context())).status).toBe(401);
    expect(mocks.rate).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValue({ ok: true, userId: "organizer-1" });
    mocks.rate.mockResolvedValue(new Response("limited", { status: 429 }));
    expect((await POST(request({ decision: "approve" }), context())).status).toBe(429);
    expect(mocks.supabase).not.toHaveBeenCalled();
  });

  it("validates the application id, decision enum, and strict body before service access", async () => {
    expect((await POST(request({ decision: "approve" }), context("bad"))).status).toBe(422);
    expect((await POST(request(), context())).status).toBe(422);
    expect((await POST(request({ decision: "hold", reason: null }), context())).status).toBe(422);
    expect((await POST(request({ decision: "approve", reason: null, extra: true }), context())).status).toBe(422);
    expect(mocks.decide).not.toHaveBeenCalled();
  });

  it.each(["approve", "refuse"] as const)("forwards a %s decision and returns a private response", async (decision) => {
    const result = { applicationId, decision, state: "updated" };
    mocks.decide.mockResolvedValue(result);
    const response = await POST(request({ decision, reason: "Motif de démonstration" }), context());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ status: "ok", result });
    expect(mocks.decide).toHaveBeenCalledWith({ supabase: {}, applicationId, actorClerkId: "organizer-1", decision, reason: "Motif de démonstration" });
  });

  it("keeps null and absent reasons valid and hides service details", async () => {
    mocks.decide.mockResolvedValue({ ok: true });
    expect((await POST(request({ decision: "approve", reason: null }), context())).status).toBe(200);
    expect((await POST(request({ decision: "refuse" }), context())).status).toBe(200);
    mocks.decide.mockRejectedValue(new Error("private provider detail"));
    const response = await POST(request({ decision: "approve" }), context());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private provider detail");
  });
});
