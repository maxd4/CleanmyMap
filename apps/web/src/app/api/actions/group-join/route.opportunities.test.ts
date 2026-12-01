import { beforeEach, describe, expect, it, vi } from "vitest";

const loadOpportunitiesMock = vi.hoisted(() => vi.fn());
const supabaseClientMock = vi.hoisted(() => ({}));
vi.mock("@/lib/actions/participation/group-participation", () => ({
  loadPublicRegistrationOpportunityPage: loadOpportunitiesMock,
  joinActionParticipation: vi.fn(),
  loadJoinableActions: vi.fn(),
  loadUserParticipationHistory: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: vi.fn(() => supabaseClientMock) }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: vi.fn(), requireAuthenticatedAccess: vi.fn() }));
vi.mock("@/lib/gamification/reconciliation/progression-tracking", () => ({ refreshProgressionProfile: vi.fn() }));
vi.mock("@/lib/gamification/badges/rebuild", () => ({ rebuildUserGamificationBadges: vi.fn() }));
vi.mock("@/lib/organizations/service", () => ({ readOrganization: vi.fn(), OrganizationServiceError: class OrganizationServiceError extends Error {} }));

describe("GET /api/actions/group-join registration opportunity view", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    loadOpportunitiesMock.mockResolvedValue({
      items: [{ id: "eligible-1", title: "Open registration", actionDate: "2030-06-01", locationLabel: "River" }],
      nextCursor: "100:1",
      hasMore: true,
      partialSource: true,
    });
  });

  it("returns only the canonical opportunity projection and its continuation state", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?view=registration_opportunities&limit=2&cursor=50%3A1"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok", count: 1, items: [{ id: "eligible-1" }], nextCursor: "100:1", hasMore: true, partialSource: true,
    });
    expect(loadOpportunitiesMock).toHaveBeenCalledWith(supabaseClientMock, { limit: 2, cursor: "50:1" });
  });

  it("rejects malformed cursors before reading the projection", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?view=registration_opportunities&cursor=skip"));

    expect(response.status).toBe(422);
    expect(loadOpportunitiesMock).not.toHaveBeenCalled();
  });
});
