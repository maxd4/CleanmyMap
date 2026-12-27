import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), confirm: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/spogomi/referee-qualification-service", () => ({ confirmSpogomiRefereePractical: mocks.confirm }));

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

describe("SPOGOMI referee practical confirmation route", () => {
  it("rejects unauthenticated and rate-limited requests before persistence", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    expect((await POST(request({ confirmationVersion: "v1" }), context())).status).toBe(401);
    expect(mocks.rate).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValue({ ok: true, userId: "organizer-1" });
    mocks.rate.mockResolvedValue(new Response("limited", { status: 429 }));
    expect((await POST(request({ confirmationVersion: "v1" }), context())).status).toBe(429);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("validates route id and versioned confirmation body", async () => {
    expect((await POST(request({ confirmationVersion: "v1" }), context("bad"))).status).toBe(422);
    expect((await POST(request(), context())).status).toBe(422);
    expect((await POST(request({ confirmationVersion: " " }), context())).status).toBe(422);
    expect((await POST(request({ confirmationVersion: "v".repeat(129) }), context())).status).toBe(422);
    expect((await POST(request({ confirmationVersion: "v1", unknown: true }), context())).status).toBe(422);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("forwards practical details and returns the private confirmation", async () => {
    const result = { status: "confirmed", version: "v2" };
    mocks.confirm.mockResolvedValue(result);
    const details = { observed: true, notes: ["synthetic"] };
    const response = await POST(request({ confirmationVersion: " v2 ", details }), context());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ status: "ok", result });
    expect(mocks.confirm).toHaveBeenCalledWith({ supabase: {}, applicationId, actorClerkId: "organizer-1", confirmationVersion: "v2", details });
    mocks.confirm.mockRejectedValue(new Error("provider detail"));
    const failed = await POST(request({ confirmationVersion: "v2" }), context());
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("provider detail");
  });
});
