import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rateLimit: vi.fn(),
  getClient: vi.fn(),
  apply: vi.fn(),
  audit: vi.fn(),
  env: { CLERK_IMU_OWNER_USER_ID: "owner-1" as string | undefined },
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rateLimit }));
vi.mock("@/lib/admin/audit/operation-audit", () => ({ appendAdminOperationAudit: mocks.audit }));
vi.mock("@/app/api/gamification/quest/quest-route-helpers", () => ({
  getQuestSupabaseClient: mocks.getClient,
  questPrivateJson: (payload: unknown, status = 200) => Response.json(payload, { status, headers: { "Cache-Control": "private, no-store" } }),
}));
vi.mock("@/lib/gamification/quest/quest-selftest", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/gamification/quest/quest-selftest")>();
  return { ...actual, applyQuestSelfTestAction: mocks.apply };
});

import { POST } from "./route";

const summary = { totalItems: 10, discoveredCount: 10, keysBalance: 5, phaseTwoUnlocked: true };
const actionBodies = [
  { action: "grant_item", itemCode: "item_01" },
  { action: "grant_all" },
  { action: "revoke_item", itemCode: "item_01" },
  { action: "reset_all" },
  { action: "set_keys", keysBalance: 8 },
] as const;

function request(body: unknown): Request {
  return new Request("https://example.test/api/admin/quest/self-test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function responseBody(response: Response): Promise<Record<string, unknown>> {
  return await response.json() as Record<string, unknown>;
}

describe("POST /api/admin/quest/self-test", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.env.CLERK_IMU_OWNER_USER_ID = "owner-1";
    mocks.auth.mockResolvedValue({ ok: true, userId: "owner-1" });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.getClient.mockReturnValue({ client: "privileged" });
    mocks.apply.mockResolvedValue(summary);
    mocks.audit.mockResolvedValue(undefined);
  });

  it("returns 401 before rate limit, audit, or privileged client creation", async () => {
    mocks.auth.mockResolvedValue({ ok: false, status: 401 });
    const response = await POST(request({ action: "grant_all" }));
    expect(response.status).toBe(401);
    expect(mocks.rateLimit).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  it("returns 503 when owner configuration is absent before privileged work", async () => {
    mocks.env.CLERK_IMU_OWNER_USER_ID = undefined;
    const response = await POST(request({ action: "grant_all" }));
    expect(response.status).toBe(503);
    expect(mocks.rateLimit).not.toHaveBeenCalled();
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  it.each(["volunteer-1", "admin-2"])("returns 403 for non-owner identity %s without privileged work", async (userId) => {
    mocks.auth.mockResolvedValue({ ok: true, userId });
    const response = await POST(request({ action: "grant_all" }));
    expect(response.status).toBe(403);
    expect(mocks.rateLimit).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  it.each(["userId", "targetUserId"])("rejects injected %s with 422 before privileged work", async (key) => {
    const response = await POST(request({ action: "grant_all", [key]: "someone-else" }));
    expect(response.status).toBe(422);
    expect(mocks.getClient).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("returns 429 before creating a privileged client when the owner is limited", async () => {
    mocks.rateLimit.mockResolvedValue(new Response(JSON.stringify({ error: "Limited" }), { status: 429, headers: { "Retry-After": "60" } }));
    const response = await POST(request({ action: "grant_all" }));
    expect(response.status).toBe(429);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(mocks.getClient).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it.each(actionBodies)("applies $action only to the authenticated owner and returns a fresh private summary", async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getClient).toHaveBeenCalledTimes(1);
    expect(mocks.apply).toHaveBeenCalledWith({ client: "privileged" }, "owner-1", body);
    expect(mocks.audit).toHaveBeenCalledTimes(2);
    expect(await responseBody(response)).toMatchObject({ status: "ok", quest: summary });
  });
});
