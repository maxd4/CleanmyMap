import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn(), rateLimit: vi.fn(), leaderboard: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.client }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rateLimit }));
vi.mock("@/lib/gamification/quest/quest-collab", () => ({ getQuestAggregatedLeaderboard: mocks.leaderboard }));

import { GET } from "./route";

describe("GET quest collaboration leaderboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ ok: true, userId: "synthetic-user" });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.client.mockReturnValue({});
    mocks.leaderboard.mockResolvedValue([{ displayHandle: "clean-player", discoveredCount: 12, baseTotal: 10 }]);
  });

  it("requires authentication and validates bounded, unique pagination before client creation", async () => {
    mocks.auth.mockResolvedValueOnce({ ok: false });
    expect((await GET(new Request("http://localhost/api/gamification/quest/leaderboard"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/gamification/quest/leaderboard?limit=101"))).status).toBe(400);
    expect((await GET(new Request("http://localhost/api/gamification/quest/leaderboard?limit=1&limit=2"))).status).toBe(400);
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it("returns only the aggregate projection with private no-store headers", async () => {
    const response = await GET(new Request("http://localhost/api/gamification/quest/leaderboard?limit=20&offset=10"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ items: [{ displayHandle: "clean-player", discoveredCount: 12, baseTotal: 10 }] });
    expect(mocks.leaderboard).toHaveBeenCalledWith(expect.anything(), { limit: 20, offset: 10 });
  });
});
