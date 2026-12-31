import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn(), limit: vi.fn(), mark: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: h.auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: h.client }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: h.limit }));
vi.mock("@/lib/gamification/quest/quest-store", () => ({ markQuestIntroSeenForUser: h.mark }));

import { POST } from "./route";

const request = (body: unknown) => new Request("http://localhost/api/gamification/quest/intro", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

describe("POST quest intro", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.limit.mockResolvedValue(null);
  });

  it("rejects anonymous and unknown-key requests without creating the server client", async () => {
    h.auth.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true, userId: "user-1" });
    expect((await POST(request({}))).status).toBe(401);
    expect((await POST(request({ extra: true }))).status).toBe(422);
    expect(h.client).not.toHaveBeenCalled();
  });

  it("returns the private idempotent receipt for an authenticated request", async () => {
    h.auth.mockResolvedValue({ ok: true, userId: "user-1" });
    h.client.mockReturnValue({});
    h.mark.mockResolvedValue({ already_seen: true, intro_seen_at: "2026-12-31T10:00:00Z" });
    const response = await POST(request({}));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(h.mark).toHaveBeenCalledTimes(1);
    expect(h.mark.mock.calls[0]?.[1]).toBe("user-1");
  });
});
