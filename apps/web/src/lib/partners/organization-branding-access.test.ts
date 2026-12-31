import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), organizations: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAdminAccess: mocks.admin }));
vi.mock("@/lib/organizations/service", () => ({ listOrganizations: mocks.organizations }));

import { resolveOrganizationBrandingAccess } from "./organization-branding-access";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.admin.mockResolvedValue({ ok: false, status: 403 });
});

describe("organization branding access scope", () => {
  it("denies an active owner of organization B access to organization A", async () => {
    mocks.organizations.mockResolvedValue([
      { organization_id: "org-b", member_role: "owner", state: "active" },
    ]);

    await expect(resolveOrganizationBrandingAccess("owner-b", "org-a")).resolves.toEqual({
      allowed: false,
      isAdmin: false,
      isOwner: false,
    });
  });

  it("denies a revoked owner membership even when its organization ID matches", async () => {
    mocks.organizations.mockResolvedValue([
      { organization_id: "org-a", member_role: "owner", state: "revoked" },
    ]);

    await expect(resolveOrganizationBrandingAccess("owner-a", "org-a")).resolves.toEqual({
      allowed: false,
      isAdmin: false,
      isOwner: false,
    });
  });

  it("allows only an active owner of the requested organization", async () => {
    mocks.organizations.mockResolvedValue([
      { organization_id: "org-a", member_role: "owner", state: "active" },
    ]);

    await expect(resolveOrganizationBrandingAccess("owner-a", "org-a")).resolves.toEqual({
      allowed: true,
      isAdmin: false,
      isOwner: true,
    });
  });
});
