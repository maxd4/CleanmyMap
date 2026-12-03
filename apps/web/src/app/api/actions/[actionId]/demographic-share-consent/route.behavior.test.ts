import { beforeEach, describe, expect, it, vi } from "vitest";

const requireActionRequestAccessMock = vi.hoisted(() => vi.fn());
const resolveActionFieldRoleAccessMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: requireActionRequestAccessMock }));
vi.mock("@/lib/actions/field-roles-http", () => ({ resolveActionFieldRoleAccess: resolveActionFieldRoleAccessMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));

import { DELETE, GET, POST } from "./route";

function setupChain() {
  const chain = { from: vi.fn(), select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(), upsert: vi.fn(), update: vi.fn(), not: vi.fn(), then: vi.fn() };
  for (const method of [chain.from, chain.select, chain.eq, chain.upsert, chain.update, chain.not]) method.mockReturnValue(chain);
  chain.maybeSingle.mockResolvedValue({ data: { consented_at: "2026-12-03T10:00:00Z", revoked_at: null, consent_version: "demographic-category-share-v1" }, error: null });
  chain.then.mockImplementation((resolve, reject) => Promise.resolve({ error: null }).then(resolve, reject));
  getSupabaseServerClientMock.mockReturnValue(chain);
  return chain;
}

const context = { params: Promise.resolve({ actionId: "11111111-1111-4111-8111-111111111111" }) };

describe("action demographic share consent route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireActionRequestAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    resolveActionFieldRoleAccessMock.mockResolvedValue({ ok: true, action: { access_mode: "invite_link" }, confirmedVolunteer: true, isManager: false });
  });

  it("reads only the holder's consent for this action", async () => {
    const chain = setupChain();
    const response = await GET(new Request("http://localhost"), context);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ enabled: true });
    expect(chain.eq).toHaveBeenCalledWith("action_id", "11111111-1111-4111-8111-111111111111");
    expect(chain.eq).toHaveBeenCalledWith("user_id", "owner-1");
  });

  it("records holder consent and revokes only the same action and holder pair", async () => {
    const chain = setupChain();
    const posted = await POST(new Request("http://localhost", { method: "POST" }), context);
    expect(posted.status).toBe(200);
    expect(posted.headers.get("cache-control")).toBe("private, no-store");
    expect(resolveActionFieldRoleAccessMock).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "owner-1");
    expect(chain.upsert).toHaveBeenCalledWith(expect.objectContaining({ action_id: "11111111-1111-4111-8111-111111111111", user_id: "owner-1", consent_version: "demographic-category-share-v1" }), { onConflict: "action_id,user_id" });
    const revoked = await DELETE(new Request("http://localhost", { method: "DELETE" }), context);
    expect(revoked.status).toBe(200);
    expect(revoked.headers.get("cache-control")).toBe("private, no-store");
    expect(chain.eq).toHaveBeenCalledWith("action_id", "11111111-1111-4111-8111-111111111111");
    expect(chain.eq).toHaveBeenCalledWith("user_id", "owner-1");
  });

  it("refuses a private action consent grant without confirmed contextual access", async () => {
    resolveActionFieldRoleAccessMock.mockResolvedValue({ ok: false, status: 403 });
    setupChain();
    const response = await POST(new Request("http://localhost", { method: "POST" }), context);
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("allows the holder to revoke consent after contextual access is lost", async () => {
    resolveActionFieldRoleAccessMock.mockResolvedValue({ ok: false, status: 403 });
    const chain = setupChain();
    const response = await DELETE(new Request("http://localhost", { method: "DELETE" }), context);
    expect(response.status).toBe(200);
    expect(resolveActionFieldRoleAccessMock).not.toHaveBeenCalled();
    expect(chain.update).toHaveBeenCalledWith(expect.objectContaining({ revoked_at: expect.any(String) }));
    expect(chain.eq).toHaveBeenCalledWith("action_id", "11111111-1111-4111-8111-111111111111");
    expect(chain.eq).toHaveBeenCalledWith("user_id", "owner-1");
  });

  it("rejects unauthorized access before the service client is created", async () => {
    requireActionRequestAccessMock.mockResolvedValue({ ok: false, status: 401 });
    const response = await POST(new Request("http://localhost"), context);
    expect(response.status).toBe(401);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });
});
