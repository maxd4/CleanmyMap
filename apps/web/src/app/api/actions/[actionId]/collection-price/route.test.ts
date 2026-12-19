import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";

const mocks = vi.hoisted(() => ({ access: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: mocks.access }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimit: async () => null }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/http/auth-responses", () => ({
  unauthorizedJsonResponse: () => Response.json({ error: "unauthorized" }, { status: 401 }),
}));
const context = { params: Promise.resolve({ actionId: "f419b880-704c-4a63-bb95-6f009330b093" }) };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ ok: true, userId: "owner" });
  mocks.rpc.mockResolvedValue({ data: { status: "unknown", amountCents: null }, error: null });
});

describe("private collection price API", () => {
  it("uses the authenticated actor and disables caching", async () => {
    const response = await GET(new Request("https://example.test"), context);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.rpc).toHaveBeenCalledWith("action_collection_private_price", expect.objectContaining({ p_actor: "owner", p_write: false }));
  });
  it("rejects unauthenticated and malformed writes before the RPC", async () => {
    mocks.access.mockResolvedValueOnce({ ok: false });
    expect((await GET(new Request("https://example.test"), context)).status).toBe(401);
    const request = new Request("https://example.test", { method: "PUT", body: JSON.stringify({ status: "paid", amountCents: 0 }) });
    expect((await PUT(request, context)).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("preserves authorization and technical failures", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { code: "42501" } });
    expect((await GET(new Request("https://example.test"), context)).status).toBe(403);
    mocks.rpc.mockResolvedValueOnce({ error: { code: "08006" } });
    expect((await GET(new Request("https://example.test"), context)).status).toBe(503);
  });
});
