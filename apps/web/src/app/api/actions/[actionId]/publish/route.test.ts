import { beforeEach, describe, expect, it, vi } from "vitest";
import { deriveActionFormalitiesFacts } from "@/lib/actions/formalities/facts";
import { qualifyActionFormalities } from "@/lib/actions/formalities/qualification";
import { buildFormalitiesWorkflowState } from "@/lib/actions/formalities/workflow";
import { parseJsonSafely } from "@/lib/actions/http-errors";
import { validateActionFormalitiesForPublication } from "@/lib/actions/formalities/publication-validation";
import { isAssociationActionReviewRequired } from "@/lib/actions/association-action-review";
import type { ActionRow } from "@/types/database";

const requireAuthenticatedAccessMock = vi.hoisted(() => vi.fn());
const getCurrentUserIdentityMock = vi.hoisted(() => vi.fn());
const loadActionByIdMock = vi.hoisted(() => vi.fn());
const loadActionOrganizerIdsForActionMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const emitAdministrativeRequirementNotificationsMock = vi.hoisted(() => vi.fn());
const resolveActionTerritoryMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/authz", () => ({
  requireAuthenticatedAccess: requireAuthenticatedAccessMock,
  getCurrentUserIdentity: getCurrentUserIdentityMock,
}));
vi.mock("@/lib/actions/store", () => ({ loadActionById: loadActionByIdMock }));
vi.mock("@/lib/actions/participation/organizers", () => ({
  loadCanonicalActionOrganizerIdsForAction: loadActionOrganizerIdsForActionMock,
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));
vi.mock("@/lib/actions/administrative-requirement-notifications", () => ({
  emitAdministrativeRequirementNotifications:
    emitAdministrativeRequirementNotificationsMock,
}));
vi.mock("@/lib/geo/action-territory-resolver", () => ({ resolveActionTerritory: resolveActionTerritoryMock }));
vi.mock("@/lib/http/auth-responses", () => ({
  unauthorizedJsonResponse: vi.fn(() => new Response("Unauthorized", { status: 401 })),
}));
vi.mock("@/lib/http/api-errors", () => ({
  handleApiError: vi.fn((error: unknown) => new Response(error instanceof Error ? error.message : "error", { status: 500 })),
}));

function createUpdateClient(result: { data: unknown; error: unknown }) {
  const chain = {
    update: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    is: vi.fn(() => chain),
    select: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => result),
  };
  return {
    from: vi.fn(() => chain),
    eq: chain.eq,
    rpc: vi.fn().mockResolvedValue({ data: 0, error: null }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

describe("POST /api/actions/:actionId/publish", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "owner-1", role: null, activeRole: null });
    loadActionOrganizerIdsForActionMock.mockResolvedValue(["owner-1"]);
    loadActionByIdMock.mockResolvedValue({
      id: "action-1",
      updated_at: "2026-09-14T09:00:00.000Z",
      created_by_clerk_id: "owner-1",
      action_phase: "pre_action",
      published_at: null,
    });
    emitAdministrativeRequirementNotificationsMock.mockResolvedValue(true);
    resolveActionTerritoryMock.mockResolvedValue(null);
  });

  it("publishes a private pre-action without changing moderation status", async () => {
    const supabase = createUpdateClient({ data: { id: "action-1", published_at: "2026-09-14T10:00:00.000Z" }, error: null });
    getSupabaseServerClientMock.mockReturnValue(supabase);
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });
    const body = await parseJsonSafely(response);
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ status: "published", alreadyPublished: false });
    expect(supabase.eq).toHaveBeenCalledWith("updated_at", "2026-09-14T09:00:00.000Z");
    const notificationCall: unknown = emitAdministrativeRequirementNotificationsMock.mock.calls[0]?.[0];
    expect(notificationCall).toMatchObject({
      supabase,
      actionId: "action-1",
    });
    expect(supabase.from).not.toHaveBeenCalledWith("action_participants");
  });

  it("refuses publication by a third party", async () => {
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "intruder-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "intruder-1", role: null, activeRole: null });
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });
    expect(response.status).toBe(403);
  });

  it("does not apply a mismatched Clerk role to the authenticated requester", async () => {
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "intruder-1", role: "admin", activeRole: "admin" });
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-1",
      created_by_clerk_id: "creator-1",
      action_phase: "pre_action",
      published_at: null,
    });
    const { POST } = await import("./route");

    const response = await POST(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });

    expect(response.status).toBe(403);
    expect(getCurrentUserIdentityMock).toHaveBeenCalledWith({ userId: "owner-1" });
    expect(getSupabaseServerClientMock).toHaveBeenCalledTimes(1);
  });

  it("is idempotent when the action is already published", async () => {
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-1",
      created_by_clerk_id: "owner-1",
      action_phase: "pre_action",
      published_at: "2026-09-14T10:00:00.000Z",
    });
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });
    const body = await parseJsonSafely(response);
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ alreadyPublished: true });
    expect(emitAdministrativeRequirementNotificationsMock).not.toHaveBeenCalled();
  });

  it.each(["rejected", "cancelled"] as const)(
    "refuses to publish a %s terminal pre-action",
    async (status) => {
      loadActionByIdMock.mockResolvedValueOnce({
        id: "action-1",
        created_by_clerk_id: "owner-1",
        action_phase: "pre_action",
        status,
        published_at: status === "cancelled" ? "2026-09-14T10:00:00.000Z" : null,
      });
      const { POST } = await import("./route");
      const response = await POST(new Request("http://localhost"), {
        params: Promise.resolve({ actionId: "action-1" }),
      });
      expect(response.status).toBe(422);
    },
  );

  it("rejects a spontaneous action with only a legacy display label", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: true, userId: "admin-1" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({ userId: "admin-1", role: "admin", activeRole: "admin" });
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-1",
      created_by_clerk_id: "owner-1",
      action_phase: "pre_action",
      published_at: null,
      organizer_type: "spontaneous",
      organizer_name: "Ancien référent libre",
    });
    loadActionOrganizerIdsForActionMock.mockResolvedValueOnce([]);
    const { POST } = await import("./route");

    const response = await POST(new Request("http://localhost"), {
      params: Promise.resolve({ actionId: "action-1" }),
    });

    expect(response.status).toBe(422);
  });

  it("does not let the internal administrative attestation bypass a required formality", async () => {
    const facts = {
      ...deriveActionFormalitiesFacts({
        departmentCode: "75", departmentName: "Paris", plannedObjective: "nettoyage", resolvedPoint: true,
        resolvedTerritory: {
          commune: { code: "75056", name: "Paris" }, department: { code: "75", name: "Paris" },
          region: { code: "11", name: "Île-de-France" },
          specialTerritory: { code: "FR-PARIS", name: "Paris" }, source: "geo.api.gouv.fr",
        },
      }),
      publicSpace: "public_domain" as const,
      manager: { kind: "paris_city" as const, label: "Ville de Paris" },
      hasInstallations: true,
      requiresPhysicalOccupation: true,
      isPublicRoadwayActivity: false,
      isItinerant: false,
      isClaiming: false,
      localCustomaryUse: false,
      largeCrowdOrComplexInstallations: false,
    };
    const qualification = qualifyActionFormalities(facts);
    expect(qualification.formalities).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "paris-city-public-domain-aot", requirementStatus: "required" }),
    ]));
    const workflow = buildFormalitiesWorkflowState({ facts, qualification });
    resolveActionTerritoryMock.mockResolvedValue({
      commune: { code: "75056", name: "Paris" },
      department: { code: "75", name: "Paris" },
      region: { code: "11", name: "Île-de-France" },
      specialTerritory: { code: "FR-PARIS", name: "Paris" },
      source: "geo.api.gouv.fr",
    });
    const current = {
      id: "action-1",
      action_date: "2026-12-01",
      location_label: "Paris",
      latitude: 48.8566,
      longitude: 2.3522,
      derived_geometry_kind: "point",
      derived_geometry_geojson: null,
      created_by_clerk_id: "owner-1",
      action_phase: "pre_action",
      published_at: null,
      status: "pending",
      organizer_type: "association",
      department_code: "75",
      department_name: "Paris",
      preparation_data: {
        formalitiesContext: facts,
        formalitiesWorkflow: workflow,
        administrativeRequirements: { status: "validated", validatedAt: "2026-10-10T10:00:00.000Z" },
      },
    } as unknown as ActionRow;
    expect(isAssociationActionReviewRequired(current)).toBe(true);
    expect(await validateActionFormalitiesForPublication(current)).toMatchObject({ ok: false });
    loadActionByIdMock.mockResolvedValueOnce(current);
    const supabase = createUpdateClient({ data: { id: "action-1", published_at: null }, error: null });
    getSupabaseServerClientMock.mockReturnValue(supabase);
    const { POST } = await import("./route");

    const response = await POST(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });
    const body = await parseJsonSafely(response);
    expect(response.status).toBe(422);
    expect(body).toMatchObject({ code: "required_formality_not_ready" });
    if (!isRecord(body) || !Array.isArray(body.formalityIds)) {
      throw new Error("Expected required formality identifiers in the error response");
    }
    expect(body.formalityIds).toContain("paris-city-public-domain-aot");
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("refuses an anonymous publication before loading the action", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" });
    const { POST } = await import("./route");

    const response = await POST(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });

    expect(response.status).toBe(401);
    expect(loadActionByIdMock).not.toHaveBeenCalled();
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("returns not found without reading organizers or writing", async () => {
    loadActionByIdMock.mockResolvedValueOnce(null);
    const { POST } = await import("./route");

    const response = await POST(new Request("http://localhost"), { params: Promise.resolve({ actionId: "missing" }) });

    expect(response.status).toBe(404);
    expect(loadActionOrganizerIdsForActionMock).not.toHaveBeenCalled();
    expect(getSupabaseServerClientMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["empty id", "", 400],
    ["already approved", "approved", 422],
    ["already completed", "post_action_complete", 422],
  ] as const)("refuses publication for %s before persistence", async (_label, state, expectedStatus) => {
    const { POST } = await import("./route");
    const params = state === "" ? { actionId: "" } : { actionId: "action-1" };
    if (state === "approved" || state === "post_action_complete") {
      loadActionByIdMock.mockResolvedValueOnce({
        id: "action-1",
        created_by_clerk_id: "owner-1",
        action_phase: state,
        published_at: null,
        status: "approved",
      });
    }

    const response = await POST(new Request("http://localhost"), { params: Promise.resolve(params) });

    expect(response.status).toBe(expectedStatus);
    if (state === "") expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
    else expect(getSupabaseServerClientMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a lost publication update as a conflict and does not notify", async () => {
    const supabase = createUpdateClient({ data: null, error: null });
    getSupabaseServerClientMock.mockReturnValue(supabase);
    const { POST } = await import("./route");

    const response = await POST(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) });

    expect(response.status).toBe(409);
    expect(emitAdministrativeRequirementNotificationsMock).not.toHaveBeenCalled();
  });
});
