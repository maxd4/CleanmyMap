import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), create: vi.fn(), load: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/spogomi/referee-qualification-service", () => ({ createSpogomiRefereeApplication: mocks.create, loadSpogomiRefereeApplication: mocks.load }));

import { GET, POST } from "./route";

const eventId = "11111111-1111-4111-8111-111111111111";
const divisionId = "22222222-2222-4222-8222-222222222222";
const context = (id = eventId) => ({ params: Promise.resolve({ eventId: id }) });
const request = (url: string, method = "GET", body?: unknown) => new Request(url, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
const requireResponse = (response: Response | undefined): Response => {
  if (!response) throw new Error("Expected the route to return a response.");
  return response;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ ok: true, userId: "candidate-1" });
  mocks.rate.mockResolvedValue(null);
  mocks.supabase.mockReturnValue({});
});

describe("SPOGOMI referee application route", () => {
  it("rejects unauthenticated and rate-limited requests before storage access", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    expect(requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context())).status).toBe(401);
    expect(requireResponse(await POST(request("https://test.invalid", "POST", { divisionId }), context())).status).toBe(401);
    expect(mocks.rate).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValue({ ok: true, userId: "candidate-1" });
    mocks.rate.mockResolvedValue(new Response("limited", { status: 429 }));
    expect(requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context())).status).toBe(429);
    expect(requireResponse(await POST(request("https://test.invalid", "POST", { divisionId }), context())).status).toBe(429);
    expect(mocks.supabase).not.toHaveBeenCalled();
  });

  it("validates edition and division values before GET access", async () => {
    expect(requireResponse(await GET(request("https://test.invalid?divisionId=bad"), context())).status).toBe(422);
    expect(requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context("bad"))).status).toBe(422);
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it("loads a private application and maps provider failures without leaking details", async () => {
    mocks.load.mockResolvedValue({ id: "application-1", state: "pending" });
    const response = requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context()));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ status: "ok", application: { id: "application-1", state: "pending" } });
    expect(mocks.load).toHaveBeenCalledWith({ supabase: {}, eventId, divisionId, clerkId: "candidate-1" });
    mocks.load.mockRejectedValue(new Error("private provider detail"));
    const failed = requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context()));
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("private provider detail");
  });

  it("creates a referee application with validated division and maps service errors", async () => {
    expect(requireResponse(await POST(new Request("https://test.invalid", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }), context())).status).toBe(422);
    expect(requireResponse(await POST(request("https://test.invalid", "POST", {}), context())).status).toBe(422);
    expect(requireResponse(await POST(request("https://test.invalid", "POST", { divisionId: "bad" }), context())).status).toBe(422);
    mocks.create.mockResolvedValue({ id: "application-1", state: "pending" });
    const response = requireResponse(await POST(request("https://test.invalid", "POST", { divisionId }), context()));
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.create).toHaveBeenCalledWith({ supabase: {}, eventId, divisionId, clerkId: "candidate-1" });
    mocks.create.mockRejectedValue(new Error("provider detail"));
    const failed = requireResponse(await POST(request("https://test.invalid", "POST", { divisionId }), context()));
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("provider detail");
  });
});
