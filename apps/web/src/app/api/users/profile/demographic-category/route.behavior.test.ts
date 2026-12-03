import { beforeEach, describe, expect, it, vi } from "vitest";

const requireActionRequestAccessMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: requireActionRequestAccessMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));

import { GET, PATCH } from "./route";

function setupChain() {
  const chain = { from: vi.fn(), select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), upsert: vi.fn(), delete: vi.fn(), single: vi.fn(), then: vi.fn() };
  chain.from.mockReturnValue(chain);
  chain.select.mockReturnValue(chain);
  chain.eq.mockReturnValue(chain);
  chain.upsert.mockReturnValue(chain);
  chain.delete.mockReturnValue(chain);
  chain.maybeSingle.mockResolvedValue({ data: { demographic_category: "adult", updated_at: "2026-12-03T10:00:00Z" }, error: null });
  chain.single.mockResolvedValue({ data: { demographic_category: "retired", updated_at: "2026-12-03T10:00:00Z" }, error: null });
  chain.then.mockImplementation((resolve, reject) => Promise.resolve({ error: null }).then(resolve, reject));
  getSupabaseServerClientMock.mockReturnValue(chain);
  return chain;
}

describe("private demographic category route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireActionRequestAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
  });

  it("scopes the private read to the authenticated canonical identity", async () => {
    const chain = setupChain();
    const response = await GET(new Request("http://localhost/api/users/profile/demographic-category"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(chain.eq).toHaveBeenCalledWith("user_id", "owner-1");
  });

  it("saves an exclusive category and deletes it when cleared", async () => {
    const chain = setupChain();
    const saved = await PATCH(new Request("http://localhost/api/users/profile/demographic-category", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ demographicCategory: "retired" }) }));
    expect(saved.status).toBe(200);
    expect(saved.headers.get("cache-control")).toBe("private, no-store");
    expect(chain.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "owner-1", demographic_category: "retired" }), { onConflict: "user_id" });
    const cleared = await PATCH(new Request("http://localhost/api/users/profile/demographic-category", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ demographicCategory: null }) }));
    expect(cleared.status).toBe(200);
    expect(cleared.headers.get("cache-control")).toBe("private, no-store");
    expect(chain.delete).toHaveBeenCalled();
    expect(chain.eq).toHaveBeenLastCalledWith("user_id", "owner-1");
  });

  it("rejects unauthorized and malformed writes before touching private storage", async () => {
    requireActionRequestAccessMock.mockResolvedValue({ ok: false, status: 401 });
    const denied = await GET(new Request("http://localhost/api/users/profile/demographic-category"));
    expect(denied.status).toBe(401);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
    requireActionRequestAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    const malformed = await PATCH(new Request("http://localhost/api/users/profile/demographic-category", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ demographicCategory: "mystery", userId: "other-user" }) }));
    expect(malformed.status).toBe(422);
  });
});
