import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  getClient: vi.fn(),
  rateLimit: vi.fn(),
  verifyDiscovery: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: hoisted.requireAuth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: hoisted.getClient }));
vi.mock("@/lib/rate-limit/server", () => ({
  enforceServerRateLimitForAuthenticatedUser: hoisted.rateLimit,
}));
vi.mock("@/lib/gamification/quest/quest-store", () => ({
  verifyAndRecordQuestDiscoveryForUser: hoisted.verifyDiscovery,
}));

import { POST } from "./route";

function discoverRequest(body: unknown) {
  return new Request("http://localhost/api/gamification/quest/discover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/gamification/quest/discover", () => {
  const originalSalt = process.env.QUEST_VERIFICATION_SALT;

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.rateLimit.mockResolvedValue(null);
    process.env.QUEST_VERIFICATION_SALT = "synthetic-route-salt-1234";
  });

  afterEach(() => {
    if (originalSalt === undefined) delete process.env.QUEST_VERIFICATION_SALT;
    else process.env.QUEST_VERIFICATION_SALT = originalSalt;
  });

  it("returns 401 when unauthenticated without accessing DB", async () => {
    hoisted.requireAuth.mockResolvedValue({ ok: false });
    const response = await POST(discoverRequest({ itemCode: "slot-a", proof: "p" }));
    expect(response.status).toBe(401);
    expect(hoisted.getClient).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when verification salt is missing", async () => {
    hoisted.requireAuth.mockResolvedValue({ ok: true, userId: "user-1" });
    delete process.env.QUEST_VERIFICATION_SALT;
    const response = await POST(discoverRequest({ itemCode: "slot-a", proof: "p" }));
    expect(response.status).toBe(503);
    expect(hoisted.getClient).not.toHaveBeenCalled();
  });

  it("returns 400 on invalid proof without leaking expected values", async () => {
    hoisted.requireAuth.mockResolvedValue({ ok: true, userId: "user-1" });
    hoisted.getClient.mockReturnValue({ fake: true });
    hoisted.verifyDiscovery.mockResolvedValue({ status: "invalid" });

    const response = await POST(discoverRequest({ itemCode: "slot-a", proof: "wrong" }));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe("invalid");
  });

  it("returns discovery receipt when proof succeeds", async () => {
    hoisted.requireAuth.mockResolvedValue({ ok: true, userId: "user-1" });
    hoisted.getClient.mockReturnValue({ fake: true });
    hoisted.verifyDiscovery.mockResolvedValue({
      status: "ok",
      discovery: {
        itemCode: "slot-a",
        alreadyDiscovered: false,
        isFirstDiscovery: true,
        discoveredCount: 1,
        totalItems: 10,
      },
    });

    const response = await POST(discoverRequest({ itemCode: "slot-a", proof: "ok-proof" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const body = (await response.json()) as { discovery: { isFirstDiscovery: boolean } };
    expect(body.discovery.isFirstDiscovery).toBe(true);
  });
});
