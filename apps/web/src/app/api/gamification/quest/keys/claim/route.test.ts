import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn(), limit: vi.fn(), claim: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: h.auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: h.client }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: h.limit }));
vi.mock("@/lib/gamification/quest/quest-store", () => ({ claimQuestLevelKeysForUser: h.claim }));

import { POST } from "./route";

const request = (body: unknown) => new Request("http://localhost/api/gamification/quest/keys/claim", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

describe("POST quest level key claim", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.limit.mockResolvedValue(null);
  });

  it("rejects anonymous, throttled, and client-controlled level requests before DB access", async () => {
    h.auth.mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true, userId: "user-1" });
    expect((await POST(request({}))).status).toBe(401);
    h.limit.mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect((await POST(request({ level: 4 }))).status).toBe(429);
    h.limit.mockResolvedValue(null);
    expect((await POST(request({ level: 4 }))).status).toBe(422);
    expect(h.client).not.toHaveBeenCalled();
  });

  it("returns an owner-scoped idempotent receipt without accepting a level", async () => {
    h.auth.mockResolvedValue({ ok: true, userId: "user-1" });
    h.client.mockReturnValue({});
    h.claim.mockResolvedValue({ already_claimed: true, claimed_level: 3, key_delta: 0, keys_balance: 2 });
    const response = await POST(request({}));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(h.claim).toHaveBeenCalledTimes(1);
    expect(h.claim.mock.calls[0]?.[1]).toBe("user-1");
  });
});
