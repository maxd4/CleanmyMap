import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdminAccessMock = vi.hoisted(() => vi.fn());
const getCurrentUserIdentityMock = vi.hoisted(() => vi.fn());
const enforceServerRateLimitMock = vi.hoisted(() => vi.fn());
const buildOpsHealthDigestMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/authz", () => ({ requireAdminAccess: requireAdminAccessMock, getCurrentUserIdentity: getCurrentUserIdentityMock }));
vi.mock("@/lib/env", () => ({ env: { CLERK_IMU_OWNER_USER_ID: "owner-1" } }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimit: enforceServerRateLimitMock }));
vi.mock("@/lib/admin/ops-health-digest", () => ({ buildOpsHealthDigest: buildOpsHealthDigestMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));

describe("GET /api/admin/ops-health-digest", () => {
  const request = () => new Request("http://localhost/api/admin/ops-health-digest");

  beforeEach(() => {
    requireAdminAccessMock.mockReset().mockResolvedValue({ ok: false, status: 401 });
    getCurrentUserIdentityMock.mockReset().mockResolvedValue(null);
    enforceServerRateLimitMock.mockReset().mockResolvedValue(null);
    buildOpsHealthDigestMock.mockReset().mockResolvedValue({ schemaVersion: 1 });
    getSupabaseServerClientMock.mockReset();
  });

  it("rejects anonymous access before any database read", async () => {
    const { GET } = await import("./route");
    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(buildOpsHealthDigestMock).not.toHaveBeenCalled();
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("rejects an admin who is not the canonical IMU owner before reading data", async () => {
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "admin-2" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "admin-2", role: "admin", activeRole: "admin" });
    const { GET } = await import("./route");
    const response = await GET(request());

    expect(response.status).toBe(403);
    expect(buildOpsHealthDigestMock).not.toHaveBeenCalled();
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("preserves private headers on rate limiting", async () => {
    enforceServerRateLimitMock.mockResolvedValue(new Response("limited", { status: 429 }));
    const { GET } = await import("./route");
    const response = await GET(request());

    expect(response.status).toBe(429);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(requireAdminAccessMock).not.toHaveBeenCalled();
  });

  it("returns the private structured projection only to the canonical owner", async () => {
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "owner-1", role: "max", activeRole: "max" });
    buildOpsHealthDigestMock.mockResolvedValue({ schemaVersion: 1, dataIntegrity: { actionsWithoutRegion: { status: "unknown", count: null } } });
    const { GET } = await import("./route");
    const response = await GET(request());
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(body).toMatchObject({ dataIntegrity: { actionsWithoutRegion: { status: "unknown", count: null } } });
    expect(JSON.stringify(body)).not.toMatch(/owner-1|secret|email|userId|storagePath/i);
  });

  it("returns 503 without leaking an internal error", async () => {
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "owner-1", role: "max", activeRole: "max" });
    buildOpsHealthDigestMock.mockRejectedValue(new Error("private database details"));
    const { GET } = await import("./route");
    const response = await GET(request());

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.not.toContain("private database details");
  });
});
