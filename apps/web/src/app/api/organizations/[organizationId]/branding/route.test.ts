import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), access: vi.fn(), create: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/partners/organization-branding-access", () => ({ resolveOrganizationBrandingAccess: mocks.access }));
vi.mock("@/lib/partners/organization-branding", () => ({
  createOrganizationBrandingDraft: mocks.create, OrganizationBrandingError: class extends Error { status = 503; },
}));
import { GET, POST, runtime } from "./route";

const context = { params: Promise.resolve({ organizationId: "11111111-1111-4111-8111-111111111111" }) };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: "owner-1" });
  mocks.access.mockResolvedValue({ allowed: true, isAdmin: false });
});
describe("organization branding submission route", () => {
  it("denies non-owner reads and declares the Node runtime", async () => {
    mocks.access.mockResolvedValue({ allowed: false, isAdmin: false, isOwner: false });
    const response = await GET(new Request("https://example.test/api/organizations/org/branding"), context);
    expect(response.status).toBe(403);
    expect(runtime).toBe("nodejs");
  });
  it("requires explicit public contact consent and active owner membership", async () => {
    const invalidConsent = await POST(new Request("https://example.test/api/organizations/org/branding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ websiteHttps: null, publicContact: { email: "public@example.test" }, publicContactConsent: false, socialLinks: {}, requestId: "11111111-1111-4111-8111-111111111112" }),
    }), context);
    expect(invalidConsent.status).toBe(400); expect(mocks.create).not.toHaveBeenCalled();
    mocks.access.mockResolvedValue({ allowed: false, isAdmin: false });
    const outsider = await POST(new Request("https://example.test/api/organizations/org/branding", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ websiteHttps: null, publicContact: {}, publicContactConsent: false, socialLinks: {}, requestId: "11111111-1111-4111-8111-111111111112" }) }), context);
    expect(outsider.status).toBe(403); expect(mocks.create).not.toHaveBeenCalled();
  });
  it("rejects server-owned branding review fields before creating a draft", async () => {
    const response = await POST(new Request("https://example.test/api/organizations/org/branding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        websiteHttps: "https://example.test",
        publicContact: {},
        publicContactConsent: false,
        socialLinks: {},
        requestId: "11111111-1111-4111-8111-111111111112",
        status: "approved",
        verified_at: "2026-12-31T00:00:00Z",
        approved_by: "attacker",
        ownerId: "attacker",
      }),
    }), context);
    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("creates a version after confirming an active organization owner", async () => {
    mocks.create.mockResolvedValue({ brandingId: "11111111-1111-4111-8111-111111111113" });
    const response = await POST(new Request("https://example.test/api/organizations/org/branding", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ websiteHttps: "https://example.test", publicContact: {}, publicContactConsent: false, socialLinks: {}, requestId: "11111111-1111-4111-8111-111111111112" }) }), context);
    expect(response.status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "11111111-1111-4111-8111-111111111111", actorUserId: "owner-1", isAdmin: false }));
  });
});
