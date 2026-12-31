import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateActionPayload } from "../types";

const resolveCanonicalCreateActionPayloadMock = vi.hoisted(() => vi.fn());
const recordCreateActionTrainingExampleMock = vi.hoisted(() => vi.fn());
const recordRepollutionPredictionEvaluationForActionMock = vi.hoisted(() => vi.fn());
const reconstructActionRouteMock = vi.hoisted(() => vi.fn());
const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());
const resolveTrustedActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("../organizer-directory-registry", () => ({
  resolveCanonicalCreateActionPayload: resolveCanonicalCreateActionPayloadMock,
}));
vi.mock("./post-processing", () => ({
  recordCreateActionTrainingExample: recordCreateActionTrainingExampleMock,
  recordRepollutionPredictionEvaluationForAction: recordRepollutionPredictionEvaluationForActionMock,
}));
vi.mock("@/lib/actions/geometry/route-reconstruction", () => ({
  reconstructActionRoute: reconstructActionRouteMock,
}));
vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
  resolveTrustedActionDepartmentForPersistence: resolveTrustedActionDepartmentForPersistenceMock,
}));

import { createAction } from "./create";

function payload(overrides: Partial<CreateActionPayload> = {}): CreateActionPayload {
  return {
    actorName: "Collectif test",
    associationName: "Action spontanée",
    actionDate: "2026-10-20",
    locationLabel: "Paris",
    latitude: 48.85,
    longitude: 2.35,
    wasteKg: 2,
    cigaretteButts: 0,
    volunteersCount: 2,
    durationMinutes: 30,
    notes: "preuve comportementale",
    ...overrides,
  };
}

function harness(result: { action_id: string; replayed?: boolean }) {
  const calls: Array<[string, Record<string, unknown>?]> = [];
  const rpc = vi.fn(async (...rpcArgs: [string, Record<string, unknown>?]): Promise<{ data: unknown; error: null }> => {
    calls.push(rpcArgs);
    return { data: [result], error: null };
  });
  return { rpc, calls, client: { rpc } as unknown as SupabaseClient };
}

describe("createAction behavioral persistence orchestration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveCanonicalCreateActionPayloadMock.mockImplementation(async ({ payload: value }: { payload: CreateActionPayload }) => value);
    reconstructActionRouteMock.mockResolvedValue(null);
    resolveActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: "75", departmentName: "Paris" });
    resolveTrustedActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: "75", departmentName: "Paris" });
  });

  it("persists a new action and runs the training post-processing once", async () => {
    const fixture = harness({ action_id: "action-1", replayed: false });

    await expect(createAction(fixture.client, {
      userId: "user-1",
      payload: Object.assign(payload({ routeTopology: "loop" }), { creation_origin: "admin_import" }),
      organizers: [],
      status: "pending",
      clientRequestId: "request-1",
    })).resolves.toEqual({ id: "action-1" });

    expect(fixture.rpc).toHaveBeenCalledWith("create_action_with_relations", expect.objectContaining({
      p_creator_id: "user-1",
      p_client_request_id: "request-1",
      p_creation_origin: "native_cleanmymap",
      p_action: expect.objectContaining({
        action_phase: "post_action_complete",
        department_code: "75",
        data_provenance: "real",
      }),
    }));
    expect(fixture.rpc).toHaveBeenCalledWith("create_action_with_relations", expect.objectContaining({
      p_action: expect.not.objectContaining({ creation_origin: expect.anything() }),
    }));
    expect(recordCreateActionTrainingExampleMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ actionId: "action-1" }));
    expect(recordRepollutionPredictionEvaluationForActionMock).not.toHaveBeenCalled();
  });

  it("sends organization creation context through the canonical atomic RPC", async () => {
    const fixture = harness({ action_id: "action-enterprise", replayed: false });
    fixture.rpc.mockResolvedValueOnce({ data: true, error: null });
    await createAction(fixture.client, {
      userId: "user-1",
      payload: payload({ recordType: "action", organizationLink: { organizationId: "org-1", siteId: "site-1" } }),
      organizers: [],
      status: "pending",
      clientRequestId: "request-enterprise",
    });
    expect(fixture.rpc).toHaveBeenCalledTimes(2);
    expect(fixture.rpc).toHaveBeenNthCalledWith(1, "organization_action_creation_enabled");
    expect(fixture.rpc).toHaveBeenNthCalledWith(2, "create_action_with_relations", expect.any(Object));
    expect(fixture.rpc).toHaveBeenCalledWith("create_action_with_relations", expect.objectContaining({
      p_action: expect.objectContaining({
        _enterprise_organization_link: expect.objectContaining({ organization_id: "org-1", site_id: "site-1" }),
      }),
    }));
  });

  it.each(["admin_import", "external_sync"] as const)(
    "passes the server-selected %s origin independently from action JSON",
    async (creationOrigin) => {
      const fixture = harness({ action_id: `action-${creationOrigin}`, replayed: false });
      await createAction(fixture.client, {
        userId: "user-1",
        creationOrigin,
        payload: payload({ recordType: "action" }),
        organizers: [],
      });
      expect(fixture.rpc).toHaveBeenCalledWith("create_action_with_relations", expect.objectContaining({
        p_creation_origin: creationOrigin,
        p_action: expect.not.objectContaining({ creation_origin: expect.anything() }),
      }));
    },
  );

  it("rejects an enterprise link without an idempotency key before persistence", async () => {
    const fixture = harness({ action_id: "unused", replayed: false });
    await expect(createAction(fixture.client, {
      userId: "user-1",
      payload: payload({ organizationLink: { organizationId: "org-1", siteId: null } }),
      organizers: [],
    })).rejects.toThrow("création d’action idempotente");
    expect(fixture.rpc).not.toHaveBeenCalled();
  });

  it("passes the collective link to atomic creation and rejects a second AI link", async () => {
    const fixture = harness({ action_id: "action-collective", replayed: false });
    const link = { reportId: "00000000-0000-4000-8000-000000000001", publishAggregate: true };
    await createAction(fixture.client, {
      userId: "user-1", payload: payload({ actionPhase: "pre_action", collectiveEnvironmentalLink: link }),
      organizers: [], clientRequestId: "request-collective",
    });
    expect(fixture.rpc).toHaveBeenCalledWith("create_action_with_relations", expect.objectContaining({
      p_action: expect.objectContaining({ _collective_environmental_link: { report_id: link.reportId, publish_aggregate: true } }),
    }));
    fixture.rpc.mockClear();
    await expect(createAction(fixture.client, {
      userId: "user-1", payload: payload({ actionPhase: "pre_action", collectiveEnvironmentalLink: link,
        personalAiDeclarationId: link.reportId }), organizers: [], clientRequestId: "request-other",
    })).rejects.toThrow("un seul bilan");
    expect(fixture.rpc).not.toHaveBeenCalled();
  });

  it("passes the count of resolved spontaneous organizers into canonical provenance", async () => {
    const fixture = harness({ action_id: "action-spontaneous", replayed: false });
    const organizers = [{ userId: "organizer-1", displayName: "Compte réel", handle: "compte-reel", isPrimary: true, sourceToken: "organizer-1" }];

    await createAction(fixture.client, {
      userId: "user-1",
      payload: payload({ organizerType: "spontaneous", organizerName: "Compte réel" }),
      organizers,
      status: "pending",
    });

    expect(resolveCanonicalCreateActionPayloadMock).toHaveBeenCalledWith(expect.objectContaining({
      resolvedOrganizerAccountCount: 1,
    }));
  });

  it("persists a spontaneous action without primary organization attribution and retains explicit co-organizer reporting data", async () => {
    const fixture = harness({ action_id: "action-spontaneous-coorganizers", replayed: false });
    const organizationalRelations = {
      primaryExpectedParticipants: 4,
      independentExpectedParticipants: 1,
      coorganizers: [{
        structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e",
        organizerType: "association" as const,
        organizerId: "association-coorganizer",
        name: "Association partenaire",
        expectedParticipants: 2,
      }],
    };

    await createAction(fixture.client, {
      userId: "user-1",
      payload: payload({
        organizerType: "spontaneous",
        organizerId: "stale-primary-association",
        organizerName: "Compte personnel",
        preparationData: { organizationalRelations },
      }),
      organizers: [],
    });

    const persistedAction = fixture.rpc.mock.calls.find(([name]) => name === "create_action_with_relations")?.[1]?.p_action;
    expect(persistedAction).toMatchObject({
      organizer_type: "spontaneous",
      organizer_id: null,
      preparation_data: { organizationalRelations },
    });
  });

  it("passes the absent-duration status and the persisted fallback target to reconstruction", async () => {
    const fixture = harness({ action_id: "action-absent-duration", replayed: false });

    await createAction(fixture.client, {
      userId: "user-1",
      payload: payload({
        durationMinutes: 0,
        routeTopology: "loop",
        preparationData: { durationMinutesDeclared: false },
      }),
      organizers: [],
    });

    expect(reconstructActionRouteMock).toHaveBeenCalledWith(expect.objectContaining({
      durationMinutes: 0,
      durationMinutesDeclared: false,
      routeTargetDistanceKm: 1,
      routeTargetDistanceSource: "derived",
    }));
    expect(fixture.rpc.mock.calls[0]?.[1]?.p_action).toMatchObject({
      preparation_data: {
        durationMinutesDeclared: false,
        routeTargetDistanceKm: 1,
        routeTargetDistanceSource: "derived",
      },
    });
  });

  it("keeps an explicitly declared zero distinct during reconstruction", async () => {
    const fixture = harness({ action_id: "action-zero-duration", replayed: false });

    await createAction(fixture.client, {
      userId: "user-1",
      payload: payload({
        durationMinutes: 0,
        routeTopology: "loop",
        preparationData: { durationMinutesDeclared: true },
      }),
      organizers: [],
    });

    expect(reconstructActionRouteMock).toHaveBeenCalledWith(expect.objectContaining({
      durationMinutes: 0,
      durationMinutesDeclared: true,
      routeTargetDistanceKm: 0,
      routeTargetDistanceSource: "derived",
    }));
    expect(fixture.rpc.mock.calls[0]?.[1]?.p_action).toMatchObject({
      preparation_data: {
        durationMinutesDeclared: true,
        routeTargetDistanceKm: 0,
        routeTargetDistanceSource: "derived",
      },
    });
  });

  it("returns an atomic replay without running post-processing again", async () => {
    const fixture = harness({ action_id: "action-existing", replayed: true });
    await expect(createAction(fixture.client, {
      userId: "user-1",
      payload: payload({ preparationData: { interventionMode: { mode: "fixed_area", version: "intervention-mode-v1" } } }),
      organizers: [],
      status: "approved",
    })).resolves.toEqual({ id: "action-existing", replayed: true });
    expect(recordCreateActionTrainingExampleMock).not.toHaveBeenCalled();
    expect(recordRepollutionPredictionEvaluationForActionMock).not.toHaveBeenCalled();
  });

  it("uses the trusted department resolver and runs approved-action evaluation after persistence", async () => {
    const fixture = harness({ action_id: "action-approved", replayed: false });
    resolveTrustedActionDepartmentForPersistenceMock.mockResolvedValue({ departmentCode: "69", departmentName: "Rhône" });

    await expect(createAction(fixture.client, {
      userId: "admin-1",
      payload: payload({ routeTopology: "point_to_point", arrivalLocationLabel: "Lyon" }),
      organizers: [],
      status: "approved",
      departmentAttribution: { trust: "trusted", source: "admin_import" },
    })).resolves.toEqual({ id: "action-approved" });

    expect(resolveTrustedActionDepartmentForPersistenceMock).toHaveBeenCalledOnce();
    expect(resolveActionDepartmentForPersistenceMock).not.toHaveBeenCalled();
    expect(recordRepollutionPredictionEvaluationForActionMock).toHaveBeenCalledWith(expect.anything(), "action-approved");
  });

  it("preserves an absent route target and does not invent a drawing when reconstruction is unavailable", async () => {
    const fixture = harness({ action_id: "action-fixed-area", replayed: false });
    await createAction(fixture.client, {
      userId: "user-1",
      payload: payload({ preparationData: { interventionMode: { mode: "fixed_area", version: "intervention-mode-v1" } }, manualDrawing: undefined }),
      organizers: [],
    });

    expect(fixture.rpc.mock.calls[0]?.[1]?.p_action).toMatchObject({
      derived_geometry_kind: "point",
      geometry_source: "fallback_point",
    });
    expect(fixture.rpc.mock.calls[0]?.[1]?.p_action).not.toHaveProperty("route_target_distance_km");
  });
});
