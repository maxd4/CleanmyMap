import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  access: vi.fn(),
  loadDraft: vi.fn(),
  serverClient: vi.fn(),
}));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth }));
vi.mock("@/lib/partners/organization-branding-access", () => ({ resolveOrganizationBrandingAccess: mocks.access }));
vi.mock("@/lib/partners/organization-branding", () => ({
  loadOrganizationBrandingDraft: mocks.loadDraft,
  saveOrganizationBrandingLogo: vi.fn(),
  OrganizationBrandingError: class OrganizationBrandingError extends Error {},
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.serverClient }));
import { PUT, runtime } from "./route";

const context = { params: Promise.resolve({ organizationId: "11111111-1111-4111-8111-111111111111", brandingId: "11111111-1111-4111-8111-111111111112" }) };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: "owner-1" });
  mocks.access.mockResolvedValue({ allowed: true, isAdmin: false, isOwner: true });
  mocks.loadDraft.mockResolvedValue(null);
});
describe("organization branding logo upload", () => {
  it("rejects anonymous access before organization or branding lookup", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    const response = await PUT(new Request("https://example.test/logo", { method: "PUT" }), context);
    expect(response.status).toBe(401);
    expect(mocks.access).not.toHaveBeenCalled();
    expect(mocks.loadDraft).not.toHaveBeenCalled();
  });

  it("rejects unsupported MIME before storage or organization lookup", async () => {
    const response = await PUT(new Request("https://example.test/logo", { method: "PUT", headers: { "content-type": "image/svg+xml" }, body: "<svg/>" }), context);
    expect(response.status).toBe(415);
    expect(mocks.access).not.toHaveBeenCalled();
    expect(runtime).toBe("nodejs");
  });

  it("rejects an owner from another organization before loading a branding ID", async () => {
    mocks.access.mockResolvedValue({ allowed: false, isAdmin: false, isOwner: false });
    const response = await PUT(new Request("https://example.test/logo", {
      method: "PUT",
      headers: { "content-type": "image/png" },
      body: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]),
    }), context);
    expect(response.status).toBe(403);
    expect(mocks.access).toHaveBeenCalledWith("owner-1", "11111111-1111-4111-8111-111111111111");
    expect(mocks.loadDraft).not.toHaveBeenCalled();
    expect(mocks.serverClient).not.toHaveBeenCalled();
  });

  it("keeps branding IDs scoped to the organization in the URL and stops before Storage", async () => {
    const response = await PUT(new Request("https://example.test/logo", {
      method: "PUT",
      headers: { "content-type": "image/png" },
      body: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]),
    }), context);
    expect(response.status).toBe(404);
    expect(mocks.access).toHaveBeenCalledWith("owner-1", "11111111-1111-4111-8111-111111111111");
    expect(mocks.loadDraft).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "11111111-1111-4111-8111-111111111112");
    expect(mocks.serverClient).not.toHaveBeenCalled();
  });
});
