import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), rate: vi.fn(), supabase: vi.fn(), load: vi.fn(), submit: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/spogomi/referee-qualification-service", () => ({ loadSpogomiRefereeQuiz: mocks.load, submitSpogomiRefereeQuiz: mocks.submit }));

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
  mocks.auth.mockResolvedValue({ ok: true, userId: "referee-1" });
  mocks.rate.mockResolvedValue(null);
  mocks.supabase.mockReturnValue({});
});

describe("SPOGOMI referee quiz route", () => {
  it("rejects unauthenticated and rate-limited requests before loading the quiz", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    expect(requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context())).status).toBe(401);
    expect(requireResponse(await POST(request("https://test.invalid", "POST", {}), context())).status).toBe(401);
    expect(mocks.rate).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValue({ ok: true, userId: "referee-1" });
    mocks.rate.mockResolvedValue(new Response("limited", { status: 429 }));
    expect(requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context())).status).toBe(429);
    expect(requireResponse(await POST(request("https://test.invalid", "POST", {}), context())).status).toBe(429);
    expect(mocks.supabase).not.toHaveBeenCalled();
  });

  it("validates edition and division inputs before GET persistence access", async () => {
    expect(requireResponse(await GET(request("https://test.invalid?divisionId=bad"), context())).status).toBe(422);
    expect(requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context("bad"))).status).toBe(422);
    expect(mocks.supabase).not.toHaveBeenCalled();
  });

  it("returns the private quiz and hides provider details on a load failure", async () => {
    mocks.load.mockResolvedValue({ version: "v1", questions: [] });
    const response = requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context()));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ status: "ok", quiz: { version: "v1", questions: [] } });
    expect(mocks.load).toHaveBeenCalledWith({ supabase: {}, eventId, divisionId });
    mocks.load.mockRejectedValue(new Error("internal quiz detail"));
    const failed = requireResponse(await GET(request(`https://test.invalid?divisionId=${divisionId}`), context()));
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("internal quiz detail");
  });

  it("validates quiz submissions, forwards the account and returns the private evaluation", async () => {
    expect(requireResponse(await POST(request("https://test.invalid", "POST", {}), context())).status).toBe(422);
    expect(requireResponse(await POST(request("https://test.invalid", "POST", { divisionId, quizVersion: "v1", answers: { q1: "  " } }), context())).status).toBe(422);
    const evaluation = { status: "qualified", score: 3 };
    mocks.submit.mockResolvedValue(evaluation);
    const response = requireResponse(await POST(request("https://test.invalid", "POST", { divisionId, quizVersion: " v1 ", answers: { q1: " oui " } }), context()));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ status: "ok", evaluation });
    expect(mocks.submit).toHaveBeenCalledWith({ supabase: {}, eventId, divisionId, userId: "referee-1", quizVersion: "v1", answers: { q1: "oui" } });
    mocks.submit.mockRejectedValue(new Error("internal submit detail"));
    const failed = requireResponse(await POST(request("https://test.invalid", "POST", { divisionId, quizVersion: "v1", answers: { q1: "oui" } }), context()));
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("internal submit detail");
  });
});
