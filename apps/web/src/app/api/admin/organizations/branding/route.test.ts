import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  rate: vi.fn(),
  list: vi.fn(),
  review: vi.fn(),
}));
vi.mock("@/lib/authz", () => ({ requireAdminAccess: mocks.admin }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rate }));
vi.mock("@/lib/partners/organization-branding", () => ({
  listAdminOrganizationBranding: mocks.list, reviewOrganizationBranding: mocks.review, OrganizationBrandingError: class extends Error { status = 503; },
}));
import { GET, PATCH, runtime } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.admin.mockResolvedValue({ ok: false, status: 403 });
  mocks.rate.mockResolvedValue(null);
});
describe("admin organization branding route", () => {
  it("declares the Node runtime for private image previews", () => {
    expect(runtime).toBe("nodejs");
  });
  it("refuses non-admin reads and decisions before calling the service", async () => {
    expect((await GET(new Request("https://example.test/api/admin/organizations/branding"))).status).toBe(403);
    expect((await PATCH(new Request("https://example.test/api/admin/organizations/branding", { method: "PATCH", body: "{}" }))).status).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.review).not.toHaveBeenCalled();
  });
  it("validates strict review input and records the authenticated admin", async () => {
    mocks.admin.mockResolvedValue({ ok: true, userId: "admin-1" });
    const invalid = await PATCH(new Request("https://example.test/api/admin/organizations/branding", { method: "PATCH", body: JSON.stringify({ action: "validate", brandingId: "bad", extra: true }) }));
    expect(invalid.status).toBe(400); expect(mocks.review).not.toHaveBeenCalled();
    mocks.review.mockResolvedValue(undefined);
    const response = await PATCH(new Request("https://example.test/api/admin/organizations/branding", { method: "PATCH", body: JSON.stringify({ action: "validate", brandingId: "11111111-1111-4111-8111-111111111111" }) }));
    expect(response.status).toBe(200);
    expect(mocks.review).toHaveBeenCalledWith({ action: "validate", brandingId: "11111111-1111-4111-8111-111111111111", adminUserId: "admin-1" });
  });
});
