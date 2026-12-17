import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getCurrentUserIdentity: vi.fn(),
  getSupabaseServerClient: vi.fn(),
  getSupabaseClerkRlsClient: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: mocks.getCurrentUserIdentity }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.getSupabaseServerClient }));
vi.mock("@/lib/supabase/clerk-rls", () => ({ getSupabaseClerkRlsClient: mocks.getSupabaseClerkRlsClient }));

import { GET } from "./route";

describe("GET /api/chat/action-discussions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated callers with 401", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    const res = await GET(new Request("http://localhost/api/chat/action-discussions"));
    expect(res.status).toBe(401);
  });

  it("rejects malformed pagination parameters with 400", async () => {
    mocks.auth.mockResolvedValue({ userId: "user-1" });
    const unpaired = await GET(new Request("http://localhost/api/chat/action-discussions?beforeUpdatedAt=2026-01-01T00:00:00Z"));
    expect(unpaired.status).toBe(400);

    const badLimit = await GET(new Request("http://localhost/api/chat/action-discussions?limit=100"));
    expect(badLimit.status).toBe(400);

    const badId = await GET(new Request("http://localhost/api/chat/action-discussions?beforeUpdatedAt=2026-01-01T00:00:00Z&beforeId=not-a-uuid"));
    expect(badId.status).toBe(400);
  });

  it("uses server-verified Clerk identity to call list_admin_action_discussions for active admin/max", async () => {
    const rpc = vi.fn(async () => ({ data: { items: [{ id: "a1" }], nextCursor: null }, error: null }));
    mocks.auth.mockResolvedValue({ userId: "admin-1" });
    mocks.getCurrentUserIdentity.mockResolvedValue({ userId: "admin-1", activeRole: "admin" });
    mocks.getSupabaseServerClient.mockReturnValue({ rpc });

    const res = await GET(new Request("http://localhost/api/chat/action-discussions?limit=25"));
    expect(res.status).toBe(200);
    expect(mocks.getSupabaseServerClient).toHaveBeenCalledWith(true);
    expect(rpc).toHaveBeenCalledWith("list_admin_action_discussions", {
      p_actor_user_id: "admin-1",
      p_before_updated_at: null,
      p_before_id: null,
      p_limit: 25,
    });
    expect(mocks.getSupabaseClerkRlsClient).not.toHaveBeenCalled();
  });

  it("falls back to Clerk-RLS list_authorized_action_discussions for non-privileged roles", async () => {
    const rpc = vi.fn(async () => ({ data: { items: [], nextCursor: null }, error: null }));
    mocks.auth.mockResolvedValue({ userId: "user-1" });
    mocks.getCurrentUserIdentity.mockResolvedValue({ userId: "user-1", activeRole: "benevole" });
    mocks.getSupabaseClerkRlsClient.mockResolvedValue({ rpc });

    const res = await GET(new Request("http://localhost/api/chat/action-discussions"));
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("list_authorized_action_discussions", {
      p_before_updated_at: null,
      p_before_id: null,
      p_limit: 50,
    });
    expect(mocks.getSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("returns 500 without leaking raw RPC errors", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: "secret internal detail" } }));
    mocks.auth.mockResolvedValue({ userId: "max-1" });
    mocks.getCurrentUserIdentity.mockResolvedValue({ userId: "max-1", activeRole: "max" });
    mocks.getSupabaseServerClient.mockReturnValue({ rpc });

    const res = await GET(new Request("http://localhost/api/chat/action-discussions"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Impossible de charger les discussions.");
  });
});
