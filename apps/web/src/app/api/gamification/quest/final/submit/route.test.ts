import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ auth: vi.fn(), client: vi.fn(), limit: vi.fn(), record: vi.fn(), verify: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: h.auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: h.client }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: h.limit }));
vi.mock("@/lib/gamification/quest/quest-store", () => ({ recordQuestFinalSolutionForUser: h.record }));
vi.mock("@/lib/gamification/quest/quest-policy", () => ({ verifyQuestSecret: h.verify }));

import { POST } from "./route";

const request = (body: unknown) => new Request("http://localhost/api/gamification/quest/final/submit", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

describe("POST quest final submission", () => {
  const originalSalt = process.env.QUEST_VERIFICATION_SALT;
  const originalHash = process.env.QUEST_PHASE_TWO_VERIFICATION_HASH;

  beforeEach(() => {
    vi.clearAllMocks();
    h.auth.mockResolvedValue({ ok: true, userId: "user-1" });
    h.limit.mockResolvedValue(null);
    process.env.QUEST_VERIFICATION_SALT = "synthetic-final-salt-1234";
    process.env.QUEST_PHASE_TWO_VERIFICATION_HASH = "a".repeat(64);
  });

  afterEach(() => {
    if (originalSalt === undefined) delete process.env.QUEST_VERIFICATION_SALT;
    else process.env.QUEST_VERIFICATION_SALT = originalSalt;
    if (originalHash === undefined) delete process.env.QUEST_PHASE_TWO_VERIFICATION_HASH;
    else process.env.QUEST_PHASE_TWO_VERIFICATION_HASH = originalHash;
  });

  it("fails closed before service client creation when configuration is absent", async () => {
    delete process.env.QUEST_PHASE_TWO_VERIFICATION_HASH;
    const response = await POST(request({ proof: "fictional-proof" }));
    expect(response.status).toBe(503);
    expect(h.client).not.toHaveBeenCalled();
  });

  it("rejects invalid proof without recording it", async () => {
    h.verify.mockReturnValue(false);
    const response = await POST(request({ proof: "fictional-proof" }));
    expect(response.status).toBe(400);
    expect(h.client).not.toHaveBeenCalled();
  });

  it("records valid proof through the idempotent server RPC", async () => {
    h.verify.mockReturnValue(true);
    h.client.mockReturnValue({});
    h.record.mockResolvedValue({ already_solved: true, final_solved_at: "2026-12-31T10:00:00Z" });
    const response = await POST(request({ proof: "fictional-proof" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(h.record).toHaveBeenCalledTimes(1);
    expect(h.record.mock.calls[0]?.[1]).toBe("user-1");
    expect(await response.text()).not.toContain("fictional-proof");
  });
});
