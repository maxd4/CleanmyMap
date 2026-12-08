import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAccess: vi.fn(),
  loadAction: vi.fn(),
  identity: vi.fn(),
  organizers: vi.fn(),
  registration: vi.fn(),
  organizationAccess: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: mocks.requireAccess }));
vi.mock("@/lib/actions/store", () => ({ loadActionById: mocks.loadAction }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: mocks.identity }));
vi.mock("@/lib/actions/participation/organizers", () => ({ loadCanonicalActionOrganizerIdsForAction: mocks.organizers }));
vi.mock("@/lib/actions/participation/registration-records", () => ({ readActionRegistrationRecord: mocks.registration }));
vi.mock("@/lib/organizations/service", () => ({ canAccessOrganizationAction: mocks.organizationAccess }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));

const actionId = "11111111-1111-4111-8111-111111111111";
const needId = "22222222-2222-4222-8222-222222222222";
const context = { params: Promise.resolve({ actionId }) };

function action(overrides: Record<string, unknown> = {}) {
  return {
    id: actionId,
    created_by_clerk_id: "owner",
    action_phase: "pre_action",
    status: "approved",
    moderation_visibility: "visible",
    review_state: "approved",
    published_at: "2026-12-01T10:00:00.000Z",
    access_mode: "public",
    action_date: "2030-01-16",
    event_start_time: "10:00",
    ...overrides,
  };
}

function request(operation?: "promise" | "receive", quantity = 2) {
  return new Request("https://example.test", {
    method: operation ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    ...(operation ? { body: JSON.stringify({ operation, needId, quantity, expectedRevision: 1 }) } : {}),
  });
}

async function handlers() {
  return import("./route");
}

describe("equipment-needs access and mutations", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.requireAccess.mockResolvedValue({ ok: true, userId: "volunteer" });
    mocks.loadAction.mockResolvedValue(action());
    mocks.identity.mockResolvedValue({ userId: "volunteer", role: "benevole", activeRole: "benevole" });
    mocks.organizers.mockResolvedValue(["owner"]);
    mocks.registration.mockResolvedValue({ registration_status: "confirmed" });
    mocks.organizationAccess.mockResolvedValue(true);
    mocks.rpc.mockResolvedValue({ data: [], error: null });
  });

  it("rejects anonymous access before loading private action data", async () => {
    mocks.requireAccess.mockResolvedValue({ ok: false, status: 401 });
    const { GET, POST } = await handlers();
    expect((await GET(request(), context)).status).toBe(401);
    expect((await POST(request("promise"), context)).status).toBe(401);
    expect(mocks.loadAction).not.toHaveBeenCalled();
  });

  it("denies public volunteers for unpublished, hidden, or non-visible pre-actions", async () => {
    const { GET, POST } = await handlers();
    for (const override of [
      { published_at: null },
      { moderation_visibility: "hidden" },
      { review_state: "pending_review" },
      { status: "cancelled" },
      { status: "rejected" },
    ]) {
      mocks.loadAction.mockResolvedValueOnce(action(override));
      expect((await GET(request(), context)).status).toBe(404);
      mocks.loadAction.mockResolvedValueOnce(action(override));
      expect((await POST(request("promise"), context)).status).toBe(404);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("requires organization membership and confirmed invite registration", async () => {
    const { GET } = await handlers();
    mocks.loadAction.mockResolvedValueOnce(action({ access_mode: "internal" }));
    mocks.organizationAccess.mockResolvedValueOnce(false);
    expect((await GET(request(), context)).status).toBe(404);

    mocks.loadAction.mockResolvedValueOnce(action({ access_mode: "internal" }));
    mocks.organizationAccess.mockResolvedValueOnce(true);
    expect((await GET(request(), context)).status).toBe(200);

    mocks.loadAction.mockResolvedValueOnce(action({ access_mode: "invite_link" }));
    mocks.registration.mockResolvedValueOnce({ registration_status: "pending" });
    expect((await GET(request(), context)).status).toBe(404);

    mocks.loadAction.mockResolvedValueOnce(action({ access_mode: "invite_link" }));
    mocks.registration.mockResolvedValueOnce({ registration_status: "confirmed" });
    expect((await GET(request(), context)).status).toBe(200);
  });

  it("limits receipts to the action owner and sends the current revision to PostgreSQL", async () => {
    const { POST } = await handlers();
    expect((await POST(request("receive", 4), context)).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();

    mocks.requireAccess.mockResolvedValue({ ok: true, userId: "owner" });
    mocks.identity.mockResolvedValue({ userId: "owner", role: "benevole", activeRole: "benevole" });
    const response = await POST(request("receive", 4), context);
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("set_action_equipment_received", {
      p_action_id: actionId,
      p_need_id: needId,
      p_expected_revision: 1,
      p_received_quantity: 4,
      p_actor_clerk_id: "owner",
    });
  });

  it("stores and withdraws commitments under the authenticated volunteer identity", async () => {
    const { POST } = await handlers();
    expect((await POST(request("promise", 3), context)).status).toBe(200);
    expect((await POST(request("promise", 0), context)).status).toBe(200);
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "set_action_equipment_commitment", {
      p_action_id: actionId,
      p_need_id: needId,
      p_volunteer_clerk_id: "volunteer",
      p_quantity: 3,
    });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "set_action_equipment_commitment", {
      p_action_id: actionId,
      p_need_id: needId,
      p_volunteer_clerk_id: "volunteer",
      p_quantity: 0,
    });
  });

  it("returns a conflict for a stale receipt instead of overwriting newer state", async () => {
    mocks.requireAccess.mockResolvedValue({ ok: true, userId: "owner" });
    mocks.identity.mockResolvedValue({ userId: "owner", role: "benevole", activeRole: "benevole" });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "40001" } });
    const { POST } = await handlers();
    expect((await POST(request("receive", 4), context)).status).toBe(409);
  });
});
