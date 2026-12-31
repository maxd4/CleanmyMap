import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), access: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/partners/organization-branding-access", () => ({ resolveOrganizationBrandingAccess: mocks.access }));
import { PUT, runtime } from "./route";

const context = { params: Promise.resolve({ organizationId: "11111111-1111-4111-8111-111111111111", brandingId: "11111111-1111-4111-8111-111111111112" }) };
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ userId: "owner-1" }); });
describe("organization branding logo upload", () => {
  it("rejects unsupported MIME before storage or organization lookup", async () => {
    const response = await PUT(new Request("https://example.test/logo", { method: "PUT", headers: { "content-type": "image/svg+xml" }, body: "<svg/>" }), context);
    expect(response.status).toBe(415);
    expect(mocks.access).not.toHaveBeenCalled();
    expect(runtime).toBe("nodejs");
  });
});
