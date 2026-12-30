import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  client: { from: vi.fn() },
  memberships: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => mocks.client }));
vi.mock("./service", () => ({ listOrganizations: mocks.memberships }));

describe("organization action-template service authorization", () => {
  afterEach(() => vi.resetAllMocks());

  it("lets an active owner query templates in their organization", async () => {
    const result = { data: [], error: null };
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue(result),
    };
    mocks.client.from.mockReturnValue(query);
    mocks.memberships.mockResolvedValue([{ organization_id: "org-a", member_role: "owner", state: "active" }]);
    const { listActionTemplates } = await import("./action-templates");
    expect(await listActionTemplates("clerk-a", "org-a")).toEqual([]);
    expect(mocks.client.from).toHaveBeenCalledWith("action_templates");
  });

  it("denies an active member of organization B before querying organization A", async () => {
    mocks.memberships.mockResolvedValue([{ organization_id: "org-b", member_role: "owner", state: "active" }]);
    const { listActionTemplates } = await import("./action-templates");
    await expect(listActionTemplates("clerk-b", "org-a")).rejects.toMatchObject({
      status: 403,
    });
    expect(mocks.client.from).not.toHaveBeenCalled();
  });

  it("denies a non-manager even when they belong to the requested organization", async () => {
    mocks.memberships.mockResolvedValue([{ organization_id: "org-a", member_role: "member", state: "active" }]);
    const { listActionTemplates } = await import("./action-templates");
    await expect(listActionTemplates("clerk-member", "org-a")).rejects.toMatchObject({ status: 403 });
    expect(mocks.client.from).not.toHaveBeenCalled();
  });
});
