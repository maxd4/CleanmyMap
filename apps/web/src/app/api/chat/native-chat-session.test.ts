import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  client: vi.fn(),
  identity: vi.fn(),
}));
vi.mock("@/lib/auth/mobile-bearer", () => ({
  requireMobileAuthenticatedAccess: mocks.access,
}));
vi.mock("@/lib/supabase/clerk-rls", () => ({
  createSupabaseClerkRlsClient: mocks.client,
}));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: mocks.identity }));
import {
  isNativeChatRequest,
  nativeChatScopeSupported,
  resolveNativeChatSession,
} from "./native-chat-session";

function nativeRequest(token: string): Request {
  return new Request("https://example.test/api/chat", {
    headers: { authorization: `Bearer ${token}` },
  });
}

async function expectRejectedNativeSession(token: string): Promise<void> {
  const result = await resolveNativeChatSession(nativeRequest(token));
  expect(result.ok).toBe(false);
}

describe("native chat session", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.access.mockResolvedValue({ ok: true, userId: "owner" });
    mocks.client.mockReturnValue({ from: vi.fn() });
    mocks.identity.mockResolvedValue({
      userId: "owner",
      activeRole: "benevole",
    });
  });
  it("requires a bearer session and binds identity plus RLS client to the verified owner", async () => {
    const request = nativeRequest("clerk-session");
    expect(isNativeChatRequest(request)).toBe(true);
    const result = await resolveNativeChatSession(request);
    expect(mocks.access).toHaveBeenCalledWith(request);
    expect(mocks.client).toHaveBeenCalledWith("clerk-session");
    expect(mocks.identity).toHaveBeenCalledWith({
      userId: "owner",
      syncActiveRole: true,
    });
    expect(result.ok).toBe(true);
  });
  it("rejects an identity mismatch and limits native scopes to explicit text channels", async () => {
    mocks.identity.mockResolvedValue({ userId: "other" });
    await expectRejectedNativeSession("token");
    expect(nativeChatScopeSupported("community", "appel_aux_benevoles")).toBe(
      true,
    );
    expect(nativeChatScopeSupported("community", "spogomi")).toBe(false);
    expect(nativeChatScopeSupported("territory", null)).toBe(false);
    expect(nativeChatScopeSupported("dm", null)).toBe(true);
  });
  it("does not create an RLS client when Clerk rejects a revoked native session", async () => {
    mocks.access.mockResolvedValue({
      ok: false,
      status: 401,
      error: "Unauthorized",
    });
    await expectRejectedNativeSession("revoked");
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.identity).not.toHaveBeenCalled();
  });
});
