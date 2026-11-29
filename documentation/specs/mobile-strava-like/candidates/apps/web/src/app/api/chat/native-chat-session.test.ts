import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ native: vi.fn(), identity: vi.fn() }));
vi.mock("@/lib/supabase/clerk-rls", () => ({ getVerifiedNativeClerkRlsSession: mocks.native }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: mocks.identity }));
import { isNativeChatRequest, nativeChatScopeSupported, resolveNativeChatSession } from "./native-chat-session";

describe("native chat session", () => {
  beforeEach(() => { mocks.native.mockReset(); mocks.identity.mockReset(); });
  const request = new Request("https://example.test/api/chat", { headers: { Authorization: "Bearer token" } });
  it("rejects an unverified bearer before identity lookup", async () => {
    mocks.native.mockResolvedValue({ ok: false, status: 401 });
    const response = await resolveNativeChatSession(request);
    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(401);
    expect(mocks.identity).not.toHaveBeenCalled();
  });
  it("requires the same identity as the verified RLS session", async () => {
    const supabase = {};
    mocks.native.mockResolvedValue({ ok: true, userId: "a", supabase });
    mocks.identity.mockResolvedValueOnce({ userId: "b" });
    expect((await resolveNativeChatSession(request) as Response).status).toBe(401);
    mocks.identity.mockResolvedValueOnce({ userId: "a" });
    expect(await resolveNativeChatSession(request)).toEqual({ userId: "a", identity: { userId: "a" }, supabase });
  });
  it("does not allow the legacy SPOGOMI aggregate or unsupported native channels", () => {
    expect(isNativeChatRequest(request)).toBe(true);
    expect(nativeChatScopeSupported("community", "spogomi")).toBe(false);
    expect(nativeChatScopeSupported("community", null)).toBe(false);
    expect(nativeChatScopeSupported("community", "appel_aux_benevoles")).toBe(true);
    expect(nativeChatScopeSupported("dm", null)).toBe(true);
    expect(nativeChatScopeSupported("action", null)).toBe(true);
    expect(nativeChatScopeSupported("admin_elu", null)).toBe(false);
  });
});
