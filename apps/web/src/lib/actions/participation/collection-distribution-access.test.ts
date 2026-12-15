import { describe, expect, it, vi } from "vitest";
import { requireCollectionDistributionAccess } from "./collection-distribution-access";

const mocks = vi.hoisted(() => ({ browser: vi.fn(), mobile: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.browser }));
vi.mock("@/lib/auth/mobile-bearer", () => ({ requireMobileAuthenticatedAccess: mocks.mobile }));

describe("collection distribution authentication", () => {
  it("uses the verified bearer for native clients and the session for browsers", async () => {
    const browser = new Request("https://example.test");
    const mobile = new Request("https://example.test", { headers: { authorization: "Bearer token" } });
    mocks.browser.mockResolvedValue({ ok: true, userId: "browser" });
    mocks.mobile.mockResolvedValue({ ok: false, status: 401 });
    expect(await requireCollectionDistributionAccess(browser)).toEqual({ ok: true, userId: "browser" });
    expect(await requireCollectionDistributionAccess(mobile)).toEqual({ ok: false, status: 401 });
    expect(mocks.mobile).toHaveBeenCalledWith(mobile);
  });
});