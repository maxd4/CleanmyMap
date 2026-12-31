import { beforeEach, describe, expect, it, vi } from "vitest";
import { patchAction } from "@/__tests__/support/action-route-helpers";
import { appendActionModerationAuditMock, canAccessOrganizationActionMock, createPatchAction, emitActionUpdateNotificationsMock, extractActionMetadataFromNotesMock, getCurrentUserIdentityMock, loadActionByIdMock, loadActionFormEditorIdsMock, loadActionOrganizerIdsForActionMock, loadManualRegistrationIdsForActionMock, requireAuthenticatedAccessMock, resolveActionDepartmentForPersistenceMock, syncActionOrganizersMock, updateMock, resetPatchRouteMocks } from "./route.test.harness";

describe("PATCH /api/actions/:actionId — lecture et édition normale", () => {
  beforeEach(() => {
    resetPatchRouteMocks();
  });

  it("réinitialise puis utilise le mock update hoisted du harness", async () => {
    const staleImplementation = vi.fn(() => {
      throw new Error("stale update implementation");
    });
    updateMock.mockImplementation(staleImplementation);

    resetPatchRouteMocks();
    const response = await patchAction({ actionPhase: "pre_action" });

    expect(response.status).toBe(200);
    expect(staleImplementation).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalled();
  }, 15_000);

  it("keeps a pre-action pending until the harvest is completed", async () => {
    const response = await patchAction({ actionPhase: "pre_action" });

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action_phase: "pre_action",
        status: "pending",
      }),
    );
  });

  it("rejects a stale editor revision before writing any action fields", async () => {
    const response = await patchAction({ expectedRevision: "stale-revision", wasteKg: 12, actionPhase: "post_action_draft" });
    expect(response.status).toBe(409);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("reuses the existing canManageAction boundary for structured equipment edits", async () => {
    const response = await patchAction({
      preparationData: {
        equipmentInventory: { glovesPairs: 3 },
        refreshmentsProvided: { waterDuringAction: true },
      },
    });

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({
      preparation_data: expect.objectContaining({
        equipmentInventory: { glovesPairs: 3 },
        refreshmentsProvided: { waterDuringAction: true },
      }),
    }));
  });

  it("refuses structured equipment edits from an unrelated Clerk user", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: true, userId: "unrelated-user" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({
      userId: "unrelated-user",
      role: "benevole",
      activeRole: "benevole",
    });

    const response = await patchAction({
      preparationData: { equipmentInventory: { glovesPairs: 3 } },
    });

    expect(response.status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("allows a delegated editor to update form fields without rewriting organization relations", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: true, userId: "form-editor" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({ userId: "form-editor", role: "benevole", activeRole: "benevole" });
    loadActionFormEditorIdsMock.mockResolvedValueOnce(["form-editor"]);

    const response = await patchAction({ preparationData: { safetyInstructions: "Consignes vérifiées" } });

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({
      preparation_data: expect.objectContaining({ safetyInstructions: "Consignes vérifiées" }),
    }));
    expect(updateMock.mock.calls[0]?.[0]).not.toHaveProperty("organizer_accounts");
  });

  it("rejects a delegated editor changing protected organizer or invitation relations", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: true, userId: "form-editor" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({ userId: "form-editor", role: "benevole", activeRole: "benevole" });
    loadActionFormEditorIdsMock.mockResolvedValueOnce(["form-editor"]);

    const response = await patchAction({ organizerAccounts: ["attacker"] });

    expect(response.status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("ignores unchanged protected relations echoed by an ordinary delegated form save", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: true, userId: "form-editor" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({ userId: "form-editor", role: "benevole", activeRole: "benevole" });
    loadActionFormEditorIdsMock.mockResolvedValueOnce(["form-editor"]);

    const response = await patchAction({
      organizerAccounts: [],
      participantAccounts: ["user-manual-1"],
      accessMode: "public",
      groupJoinEnabled: false,
    });

    expect(response.status).toBe(200);
    expect(syncActionOrganizersMock).not.toHaveBeenCalled();
    expect(updateMock.mock.calls[0]?.[0]).not.toHaveProperty("access_mode");
  });

  it("uses the revision returned by each persisted write for concurrent operational notifications", async () => {
    loadActionByIdMock.mockResolvedValue({
      id: "action-test-1",
      updated_at: "old-revision",
      status: "approved",
      action_phase: "pre_action",
      published_at: "2026-09-01T09:00:00.000Z",
      moderation_visibility: "visible",
      action_date: "2026-09-13",
      event_start_time: "09:00:00",
      location_label: "Quai de Seine",
      preparation_data: {},
      created_by_clerk_id: "user-test-1",
      notes: null,
    });
    getCurrentUserIdentityMock.mockResolvedValue({ role: "admin", activeRole: "admin" });
    let writeNumber = 0;
    updateMock.mockImplementation(() => ({
      eq: () => ({
        eq: () => ({
          select: () => ({
            single: async () => ({
              data: { id: "action-test-1", updated_at: `persisted-revision-${++writeNumber}` },
              error: null,
            }),
            maybeSingle: async () => ({
              data: { id: "action-test-1", updated_at: `persisted-revision-${++writeNumber}` },
              error: null,
            }),
          }),
        }),
      }),
    }));
    const { PATCH } = await import("./route");

    const requests = ["2026-09-14", "2026-09-15"].map((actionDate) =>
      PATCH(
        new Request("http://localhost/api/actions/action-test-1", {
          method: "PATCH",
          body: JSON.stringify({ actionDate, reason: "Révision opérationnelle validée." }),
        }),
        { params: Promise.resolve({ actionId: "action-test-1" }) },
      ),
    );
    const responses = await Promise.all(requests);

    expect(responses.every((response) => response.status === 200)).toBe(true);
    const eventKeys = emitActionUpdateNotificationsMock.mock.calls.map(
      ([params]) => params.eventKey,
    );
    expect(eventKeys).toEqual([
      "action_update:action-test-1:persisted-revision-1:schedule",
      "action_update:action-test-1:persisted-revision-2:schedule",
    ]);
  });

  it("does not emit an operational notification when the action write fails", async () => {
    loadActionByIdMock.mockResolvedValue({
      id: "action-test-1",
      updated_at: "old-revision",
      status: "approved",
      action_phase: "pre_action",
      published_at: "2026-09-01T09:00:00.000Z",
      moderation_visibility: "visible",
      action_date: "2026-09-13",
      event_start_time: "09:00:00",
      location_label: "Quai de Seine",
      preparation_data: {},
      created_by_clerk_id: "user-test-1",
      notes: null,
    });
    getCurrentUserIdentityMock.mockResolvedValue({ role: "admin", activeRole: "admin" });
    updateMock.mockImplementation(() => ({
      eq: () => ({
        select: () => ({
          single: async () => ({ data: null, error: { code: "PERSISTENCE_FAILURE" } }),
        }),
      }),
    }));

    const { PATCH } = await import("./route");
    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({ actionDate: "2026-09-14", reason: "Révision opérationnelle validée." }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(500);
    expect(emitActionUpdateNotificationsMock).not.toHaveBeenCalled();
  });

  it("allows retrospective finalization while administrative requirements are pending", async () => {
    const response = await patchAction({
      actionPhase: "post_action_complete",
      volunteersCount: 12,
      volunteerParticipation: { childrenCount: 1, adultCount: 11, retiredCount: 0 },
    });

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action_phase: "post_action_complete",
      }),
    );
  });

  it("rejects a direct PATCH to post-action draft before the persisted event end", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-11-24T10:00:00.000Z"));
      loadActionByIdMock.mockResolvedValue(createPatchAction({
        action_date: "2026-11-24",
        event_end_at: "2026-11-24T11:00:00.000Z",
      }));

      const response = await patchAction({ actionPhase: "post_action_draft" });

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "finalization_not_eligible" });
      expect(updateMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects final result fields persisted while the action remains pre-action", async () => {
    const response = await patchAction({ wasteKg: 4 });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "final_results_require_post_action_phase" });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("does not allow a finalized action to return to a draft phase", async () => {
    loadActionByIdMock.mockResolvedValueOnce(createPatchAction({ action_phase: "post_action_complete" }));
    const response = await patchAction({ actionPhase: "post_action_draft" });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "state_conflict" });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("refuses finalization without an explicit participant composition", async () => {
    const response = await patchAction({ actionPhase: "post_action_complete" });

    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("refuses finalization of a post-action draft without an explicit composition", async () => {
    loadActionByIdMock.mockResolvedValueOnce(createPatchAction({
      action_phase: "post_action_draft",
    }));

    const response = await patchAction({ actionPhase: "post_action_complete" });

    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("refuses an explicit future date on an already completed action", async () => {
    loadActionByIdMock.mockResolvedValueOnce(createPatchAction({
      action_phase: "post_action_complete",
      action_date: "2026-09-20",
      duration_minutes: 30,
      event_start_time: "09:00:00",
      event_end_time: "10:00:00",
    }));

    const response = await patchAction({ actionDate: "2999-01-01" });

    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("refuses a partial coordinate pair at the PATCH boundary", async () => {
    const response = await patchAction({ latitude: 48.8566 });

    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it.each([
    ["GPX", "gpx_import" as const],
    ["GPS", "gps_tracking" as const],
  ])("refuses a lower-priority manual drawing after an observed %s route without writing", async (_label, source) => {
    loadActionByIdMock.mockResolvedValueOnce(createPatchAction({
      geometry_source: source,
      latitude: 48.85,
      longitude: 2.35,
      department_code: "75",
      department_name: "Paris",
      derived_geometry_kind: "polyline",
      derived_geometry_geojson: "{\"type\":\"LineString\"}",
      preparation_data: {
        routeObservedDistanceKm: 3.4,
        ...(source === "gpx_import"
          ? { gpxImport: {
              source: "gpx_import",
              observedDistanceKm: 3.4,
              pointCount: 2,
              inferredTopology: "point_to_point",
            } }
          : {}),
      },
      notes: "Trace observée conservée",
    }));

    const response = await patchAction({
      geometrySource: "manual",
      manualDrawing: {
        kind: "polyline",
        coordinates: [[48.9, 2.4], [48.91, 2.41]],
      },
      latitude: 48.9,
      longitude: 2.4,
      notes: "Dessin refusé",
    });

    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects a forged preparation state before loading the action", async () => {
    const { PATCH } = await import("./route");

    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({
          preparationData: { preparationState: "action_en_cours" },
        }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(400);
    expect(loadActionByIdMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects clearing all organizers on a structured action", async () => {
    const { PATCH } = await import("./route");

    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({ organizerAccounts: [] }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("keeps an ordinary final declaration pending moderation", async () => {
    loadActionByIdMock.mockResolvedValueOnce(createPatchAction({
      action_phase: "post_action_draft",
      preparation_data: {
        administrativeRequirements: {
          status: "validated",
          validatedAt: "2026-09-15T10:00:00.000Z",
          validatedByUserId: "validator-1",
        },
      },
    }));
    const response = await patchAction({
      actionPhase: "post_action_complete",
      volunteersCount: 12,
      volunteerParticipation: { childrenCount: 1, adultCount: 11, retiredCount: 0 },
    });

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action_phase: "post_action_complete",
        status: "pending",
      }),
    );
  });

  it("rejects finalizing a spontaneous action without an explicitly selected account", async () => {
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-test-1",
      status: "pending",
      action_phase: "pre_action",
      organizer_type: "spontaneous",
      organizer_id: null,
      organizer_name: "",
      preparation_data: {},
      created_by_clerk_id: "user-test-1",
      notes: null,
    });
    const { PATCH } = await import("./route");

    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({
          organizerType: "spontaneous",
          organizerAccounts: [],
          organizerName: "Organisateur en attente de compte",
          actionPhase: "post_action_complete",
        }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("does not finalize a spontaneous action when organizer persistence fails", async () => {
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-test-1",
      status: "pending",
      action_phase: "pre_action",
      action_date: "2026-01-15",
      action_timezone: "Europe/Paris",
      event_end_at: "2026-01-15T11:00:00.000Z",
      organizer_type: "spontaneous",
      organizer_id: null,
      organizer_name: "Organisateur en attente de compte",
      preparation_data: {
        administrativeRequirements: {
          status: "validated",
          validatedAt: "2026-09-15T10:00:00.000Z",
          validatedByUserId: "validator-1",
        },
      },
      created_by_clerk_id: "user-test-1",
      notes: null,
    });
    syncActionOrganizersMock.mockRejectedValueOnce(new Error("organizer RPC failed"));
    const { PATCH } = await import("./route");

    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({
          organizerType: "spontaneous",
          organizerAccounts: ["user-associated-1"],
          actionPhase: "post_action_complete",
          volunteersCount: 12,
          volunteerParticipation: { childrenCount: 1, adultCount: 11, retiredCount: 0 },
        }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(500);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it.each([
    ["owner", "user-test-1", "benevole"],
    ["admin", "admin-1", "admin"],
  ] as const)("refuses a métier PATCH on a cancelled action for the %s", async (_label, userId, activeRole) => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: true, userId });
    getCurrentUserIdentityMock.mockResolvedValue({
      userId,
      role: activeRole,
      activeRole,
    });
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-test-1",
      status: "cancelled",
      action_phase: "pre_action",
      preparation_data: {},
      created_by_clerk_id: "user-test-1",
      notes: null,
    });

    const { PATCH } = await import("./route");
    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({ notes: "Modification interdite" }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "state_conflict" });
    expect(updateMock).not.toHaveBeenCalled();
    expect(appendActionModerationAuditMock).not.toHaveBeenCalled();
  });

  it("persists explicit null measurements without converting them to zero", async () => {
    const { PATCH } = await import("./route");

    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({ actionPhase: "post_action_draft", wasteKg: null, cigaretteButts: null }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ waste_kg: null, cigarette_butts: null }),
    );
  });

  it("preserves an independent historical mass when PATCH clears only the count", async () => {
    loadActionByIdMock.mockResolvedValueOnce({
      ...createPatchAction({
        action_phase: "post_action_complete",
        cigarette_butts: 1_700,
        notes: "Historique mégots",
      }),
    });
    extractActionMetadataFromNotesMock.mockReturnValue({
      cleanNotes: "Historique mégots",
      cigaretteButtsKg: 1,
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 1_700,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "humide",
        cigaretteButtsCountProvenance: "unknown",
        cigaretteButtsMassProvenance: "unknown",
        cigaretteButtsVolumeProvenance: "unknown",
        cigaretteButtsConversionFormulaVersion: null,
      },
      associationName: null,
      groupJoinEnabled: false,
      departureLocationLabel: null,
      arrivalLocationLabel: null,
      routeStyle: "souple",
      routeAdjustmentMessage: null,
      placeType: null,
      submissionMode: "complete",
      wasteBreakdown: null,
      wasteMeasurementMethod: null,
      photos: null,
      visionEstimate: null,
    });

    const { PATCH } = await import("./route");
    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({
          cigaretteButtsMeasurements: {
            cigaretteButtsCount: null,
            cigaretteButtsMassKg: 1,
            cigaretteButtsVolumeLiters: null,
            cigaretteButtsCondition: "humide",
            cigaretteButtsInputSource: "unknown",
          },
        }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ cigarette_butts: null }),
    );
  });

  it("treats canonical raw PATCH input as server-authoritative and preserves explicit nulls", async () => {
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-test-1",
      updated_at: "old-revision",
      status: "pending",
      action_phase: "post_action_complete",
      preparation_data: {},
      created_by_clerk_id: "user-test-1",
      action_date: "2026-09-13",
      duration_minutes: 30,
      event_start_time: "09:00:00",
      event_end_time: "09:30:00",
      cigarette_butts: 3_000,
      notes: "Anciennes notes",
    });
    extractActionMetadataFromNotesMock.mockReturnValueOnce({
      cleanNotes: "Anciennes notes",
      cigaretteButtsKg: 1.2,
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 3_000,
        cigaretteButtsMassKg: 1.2,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "propre",
        cigaretteButtsCountProvenance: "weight_converted",
        cigaretteButtsMassProvenance: "measured",
        cigaretteButtsVolumeProvenance: "unknown",
        cigaretteButtsConversionFormulaVersion:
          "impact-terrain-2026-butts-mass-v1",
      },
      associationName: null,
      groupJoinEnabled: false,
      departureLocationLabel: null,
      arrivalLocationLabel: null,
      routeStyle: "souple",
      routeAdjustmentMessage: null,
      placeType: null,
      submissionMode: "complete",
      wasteBreakdown: null,
      wasteMeasurementMethod: null,
      photos: null,
      visionEstimate: null,
    });

    const { PATCH } = await import("./route");
    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({
          cigaretteButtsMeasurements: {
            cigaretteButtsCount: null,
            cigaretteButtsMassKg: 1.2,
            cigaretteButtsVolumeLiters: null,
            cigaretteButtsCondition: "propre",
            cigaretteButtsCountProvenance: "estimated",
            cigaretteButtsConversionFormulaVersion: "client-forged",
          },
        }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ cigarette_butts: null }),
    );
  });

  it("does not let a user PATCH department fields bypass server attribution", async () => {
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-test-1",
      updated_at: "old-revision",
      status: "pending",
      action_phase: "pre_action",
      preparation_data: {},
      created_by_clerk_id: "user-test-1",
      actor_name: "Auteur",
      action_date: "2026-09-13",
      location_label: "Paris",
      department_code: "75",
      department_name: "Paris",
      latitude: 48.8566,
      longitude: 2.3522,
      derived_geometry_kind: "point",
      derived_geometry_geojson: null,
      notes: null,
    });
    resolveActionDepartmentForPersistenceMock.mockResolvedValueOnce({
      departmentCode: "75",
      departmentName: "Paris",
    });

    const { PATCH } = await import("./route");
    const response = await PATCH(
      new Request("http://localhost/api/actions/action-test-1", {
        method: "PATCH",
        body: JSON.stringify({
          departmentCode: "2B",
          departmentName: "Haute-Corse",
        }),
      }),
      { params: Promise.resolve({ actionId: "action-test-1" }) },
    );

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        department_code: "75",
        department_name: "Paris",
      }),
    );
    expect(resolveActionDepartmentForPersistenceMock).toHaveBeenCalledWith(
      expect.objectContaining({
        existingDepartmentCode: "75",
        existingDepartmentName: "Paris",
        spatiallyChanged: false,
      }),
    );
    expect(resolveActionDepartmentForPersistenceMock.mock.calls[0][0]).not.toMatchObject({
      departmentCode: "2B",
      departmentName: "Haute-Corse",
    });
  });

  it("refuses an anonymous PATCH before loading or writing", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: false, status: 401, error: "Unauthorized" });

    const response = await patchAction({ notes: "ne doit pas passer" });

    expect(response.status).toBe(401);
    expect(loadActionByIdMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON before the authorization lookup", async () => {
    const { PATCH } = await import("./route");
    const response = await PATCH(new Request("http://localhost/api/actions/action-test-1", {
      method: "PATCH",
      body: "{",
    }), { params: Promise.resolve({ actionId: "action-test-1" }) });

    expect(response.status).toBe(400);
    expect(loadActionByIdMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects protected action fields before loading or writing the action", async () => {
    const response = await patchAction({
      notes: "legitimate field",
      role: "admin",
      activeRole: "admin",
      ownerId: "another-user",
      creation_origin: "native_cleanmymap",
      status: "approved",
      review_state: "approved",
      public_action_contributions_consent: true,
      preparationData: { role: "admin", status: "approved" },
    });

    expect(response.status).toBe(400);
    expect(loadActionByIdMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("rejects an empty action identifier without touching the database", async () => {
    const { PATCH } = await import("./route");
    const response = await PATCH(new Request("http://localhost/api/actions/", {
      method: "PATCH",
      body: JSON.stringify({ notes: "missing id" }),
    }), { params: Promise.resolve({ actionId: "  " }) });

    expect(response.status).toBe(400);
    expect(loadActionByIdMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("returns not found before evaluating ownership", async () => {
    loadActionByIdMock.mockResolvedValueOnce(null);
    const response = await patchAction({ notes: "missing" });

    expect(response.status).toBe(404);
    expect(loadActionOrganizerIdsForActionMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("allows the canonical action organizer even when the creator differs", async () => {
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-test-1",
      updated_at: "old-revision",
      status: "pending",
      action_phase: "pre_action",
      preparation_data: {},
      created_by_clerk_id: "creator-2",
      notes: null,
    });
    loadActionOrganizerIdsForActionMock.mockResolvedValueOnce(["user-test-1"]);

    const response = await patchAction({ notes: "édition du coorganisateur" });

    expect(response.status).toBe(200);
    expect(updateMock).toHaveBeenCalled();
  });

  it("refuses a third-party GET projection without loading participants", async () => {
    requireAuthenticatedAccessMock.mockResolvedValueOnce({ ok: true, userId: "other-user" });
    loadActionByIdMock.mockResolvedValueOnce({
      id: "action-test-1",
      created_by_clerk_id: "creator-2",
      status: "pending",
      action_phase: "pre_action",
      preparation_data: {},
    });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/action-test-1"), {
      params: Promise.resolve({ actionId: "action-test-1" }),
    });

    expect(response.status).toBe(403);
    expect(loadManualRegistrationIdsForActionMock).not.toHaveBeenCalled();
  });

  it("refuses direct editor access to an internal action outside its active organization", async () => {
    canAccessOrganizationActionMock.mockResolvedValueOnce(false);
    loadActionByIdMock.mockResolvedValueOnce(createPatchAction({ access_mode: "internal" }));
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/action-test-1"), {
      params: Promise.resolve({ actionId: "action-test-1" }),
    });
    expect(response.status).toBe(404);
    expect(canAccessOrganizationActionMock).toHaveBeenCalledWith("user-test-1", "action-test-1");
    expect(loadManualRegistrationIdsForActionMock).not.toHaveBeenCalled();
  });

  it("keeps a database write error free of success notifications", async () => {
    updateMock.mockImplementation(() => ({
      eq: () => ({
        select: () => ({
          single: async () => ({ data: null, error: { message: "write failed" } }),
        }),
      }),
    }));
    const response = await patchAction({ notes: "write failure" });

    expect(response.status).toBe(500);
    expect(emitActionUpdateNotificationsMock).not.toHaveBeenCalled();
  });
});
