import { beforeEach, describe, expect, it, vi } from "vitest";

const requireActionRequestAccessMock = vi.hoisted(() => vi.fn());
const loadActionFieldRoleStateMock = vi.hoisted(() => vi.fn());
const loadActionParticipationReviewsMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: requireActionRequestAccessMock }));
const resolveActionFieldRoleAccessMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/actions/field-roles-http", () => ({ resolveActionFieldRoleAccess: resolveActionFieldRoleAccessMock }));
vi.mock("@/lib/actions/field-roles", () => ({
  ACTION_FIELD_ROLE_OPTIONS: [{ code: "cigarette_bag_lead", label: "Responsable", description: "Coordination" }],
  loadActionFieldRoleState: loadActionFieldRoleStateMock,
}));
vi.mock("@/lib/actions/participation/group-participation", () => ({ loadActionParticipationReviews: loadActionParticipationReviewsMock }));

const action = { id: "action-1", action_phase: "pre_action", status: "approved", created_by_clerk_id: "creator-1" };
const baseAccess = {
  ok: true as const,
  action,
  supabase: {},
  identity: { role: "benevole", activeRole: "benevole" },
  organizerRows: [{ organizer_clerk_id: "organizer-1", organizer_label: "Organisateur", organizer_handle: null, is_primary: true }],
  isManager: false,
  isGlobalAdmin: false,
  isCreator: false,
  isPrimary: false,
  confirmedVolunteer: true,
};

describe("/api/actions/[actionId]/field-roles", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    requireActionRequestAccessMock.mockResolvedValue({ ok: true, userId: "volunteer-1" });
    resolveActionFieldRoleAccessMock.mockResolvedValue(baseAccess);
    loadActionFieldRoleStateMock.mockResolvedValue({ assignments: [], pendingTransfer: null, transferProposals: [] });
    loadActionParticipationReviewsMock.mockResolvedValue([]);
  });

  it("refuses unauthenticated callers before touching the role state", async () => {
    requireActionRequestAccessMock.mockResolvedValue({ ok: false });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });
    expect(response.status).toBe(401);
    expect(resolveActionFieldRoleAccessMock).not.toHaveBeenCalled();
  });

  it("does not expose roles to a pending or unrelated account", async () => {
    resolveActionFieldRoleAccessMock.mockResolvedValue({ ok: false, status: 403, supabase: {} });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });
    expect(response.status).toBe(403);
    expect(loadActionFieldRoleStateMock).not.toHaveBeenCalled();
  });

  it("returns the authenticated legacy write conflict without reading or mutating roles", async () => {
    const { PUT } = await import("./route");
    const response = await PUT(new Request("http://localhost", { method: "PUT", body: "not-json" }), { params: Promise.resolve({ actionId: "action-1" }) });
    expect(response.status).toBe(409);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Les responsabilités opérationnelles se gèrent depuis les équipes." });
    expect(resolveActionFieldRoleAccessMock).not.toHaveBeenCalled();
    expect(loadActionFieldRoleStateMock).not.toHaveBeenCalled();
  });

  it("refuses the legacy write before reading its body when unauthenticated", async () => {
    requireActionRequestAccessMock.mockResolvedValue({ ok: false });
    const { PUT } = await import("./route");
    const response = await PUT(new Request("http://localhost", { method: "PUT", body: "not-json" }), { params: Promise.resolve({ actionId: "action-1" }) });
    expect(response.status).toBe(401);
    expect(resolveActionFieldRoleAccessMock).not.toHaveBeenCalled();
  });
});
