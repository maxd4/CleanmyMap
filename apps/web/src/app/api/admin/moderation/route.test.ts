import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { registerActionFormScenario } from "./route.test.action-form-scenario";
import { registerActionLifecycleScenarios } from "./route.test.action-lifecycle-scenarios";
import { registerActionTransitionScenarios } from "./route.test.action-transition-scenarios";
import { registerActionVisibilityScenarios } from "./route.test.action-visibility-scenarios";
import { registerCleanPlaceScenarios } from "./route.test.clean-place-scenarios";
import { registerSignalementTransitionScenarios } from "./route.test.signalement-transition-scenarios";
import { registerSanitizedErrorScenario } from "./route.test.sanitized-error-scenario";

const requireAdminAccessMock = vi.hoisted(() => vi.fn());
const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const appendAdminOperationAuditMock = vi.hoisted(() => vi.fn());
const loadActionOrganizerIdsForActionMock = vi.hoisted(() => vi.fn());
const refreshProgressionProfileMock = vi.hoisted(() => vi.fn());
const syncUserActionProgressionMock = vi.hoisted(() => vi.fn());
const rebuildUserGamificationBadgesMock = vi.hoisted(() => vi.fn());
const invalidatePublicSurfaceSnapshotsByRouteMock = vi.hoisted(() => vi.fn());
const copyValidatedActionToLocalStoreMock = vi.hoisted(() => vi.fn());
const copyValidatedSpotToLocalStoreMock = vi.hoisted(() => vi.fn());
const moderateSignalementMock = vi.hoisted(() => vi.fn());
const readSignalementForModerationMock = vi.hoisted(() => vi.fn());
const trackActionValidationBonusMock = vi.hoisted(() => vi.fn());
const trackActionRejectionMock = vi.hoisted(() => vi.fn());
const trackSpotValidationBonusMock = vi.hoisted(() => vi.fn());
const notifyActionValidationMock = vi.hoisted(() => vi.fn());
const notifyActionRejectionMock = vi.hoisted(() => vi.fn());
const notifySignalementValidationMock = vi.hoisted(() => vi.fn());
const recordRepollutionPredictionEvaluationForActionMock = vi.hoisted(() => vi.fn());
const runPollutionScoreReferencesJobMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/authz", () => ({
  requireAdminAccess: requireAdminAccessMock,
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: getSupabaseAdminClientMock,
  getSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/admin/audit/operation-audit", () => ({
  appendAdminOperationAudit: appendAdminOperationAuditMock,
}));

vi.mock("@/lib/data/local-sync", () => ({
  copyValidatedActionToLocalStore: copyValidatedActionToLocalStoreMock,
  copyValidatedSpotToLocalStore: copyValidatedSpotToLocalStoreMock,
}));

vi.mock("@/lib/admin/moderation/signalement-moderation", () => ({
  moderateSignalement: moderateSignalementMock,
  readSignalementForModeration: readSignalementForModerationMock,
}));

vi.mock("@/lib/gamification/progression", () => ({
  trackActionValidationBonus: trackActionValidationBonusMock,
  trackActionRejection: trackActionRejectionMock,
  trackSpotValidationBonus: trackSpotValidationBonusMock,
}));

vi.mock("@/lib/admin/moderation/moderation-notifications", () => ({
  notifyActionValidation: notifyActionValidationMock,
  notifyActionRejection: notifyActionRejectionMock,
  notifySignalementValidation: notifySignalementValidationMock,
}));

vi.mock("@/lib/actions/participation/organizers", () => ({
  loadCanonicalActionOrganizerIdsForAction: loadActionOrganizerIdsForActionMock,
}));

vi.mock("@/lib/gamification/reconciliation/progression-tracking", () => ({
  refreshProgressionProfile: refreshProgressionProfileMock,
  syncUserActionProgression: syncUserActionProgressionMock,
}));

vi.mock("@/lib/gamification/badges/rebuild", () => ({
  rebuildUserGamificationBadges: rebuildUserGamificationBadgesMock,
}));

vi.mock("@/lib/public-surface-snapshots", () => ({
  invalidatePublicSurfaceSnapshotsByRoute: invalidatePublicSurfaceSnapshotsByRouteMock,
}));

vi.mock("@/lib/actions/store", () => ({
  loadActionById: vi.fn().mockResolvedValue(null),
  recordRepollutionPredictionEvaluationForAction:
    recordRepollutionPredictionEvaluationForActionMock,
}));

vi.mock("@/lib/actions/pollution/pollution-score-reference-snapshot", () => ({
  runPollutionScoreReferencesJob: runPollutionScoreReferencesJobMock,
}));

describe("POST /api/admin/moderation", () => {
  const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "admin-1" });
    appendAdminOperationAuditMock.mockResolvedValue(undefined);
    loadActionOrganizerIdsForActionMock.mockResolvedValue(["creator-1", "organizer-1"]);
    refreshProgressionProfileMock.mockResolvedValue(undefined);
    syncUserActionProgressionMock.mockResolvedValue(1);
    rebuildUserGamificationBadgesMock.mockResolvedValue({ inserted: 0 });
    trackActionValidationBonusMock.mockResolvedValue(undefined);
    trackActionRejectionMock.mockResolvedValue(undefined);
    trackSpotValidationBonusMock.mockResolvedValue(undefined);
    notifyActionValidationMock.mockResolvedValue(undefined);
    notifyActionRejectionMock.mockResolvedValue(undefined);
    notifySignalementValidationMock.mockResolvedValue(undefined);
    recordRepollutionPredictionEvaluationForActionMock.mockResolvedValue(undefined);
    runPollutionScoreReferencesJobMock.mockResolvedValue({ status: "captured" });
    invalidatePublicSurfaceSnapshotsByRouteMock.mockResolvedValue(undefined);
    copyValidatedActionToLocalStoreMock.mockResolvedValue({
      source: "actions",
      copied: true,
    });
    copyValidatedSpotToLocalStoreMock.mockResolvedValue(true);
    readSignalementForModerationMock.mockResolvedValue({
      id: "spot-1",
      created_at: "2026-08-20T10:00:00.000Z",
      created_by_clerk_id: "creator-1",
      label: "Ancien libellé",
      latitude: 48.1,
      longitude: 2.3,
      status: "new",
      notes: "Anciennes notes",
      sourceTable: "trash_spotter_spots",
      spot_type: "spot",
      validated_at: null,
      cleaned_at: null,
    });
    moderateSignalementMock.mockResolvedValue({
      found: true,
      sourceTable: "trash_spotter_spots",
      signalement: {
        id: "spot-1",
        created_at: "2026-08-20T10:00:00.000Z",
        created_by_clerk_id: "creator-1",
        label: "Zone validée",
        latitude: 48.1,
        longitude: 2.3,
        status: "validated",
        notes: "Anciennes notes",
        sourceTable: "trash_spotter_spots",
        spot_type: "spot",
        validated_at: "2026-08-27T10:00:00.000Z",
        cleaned_at: null,
      },
    });
  });

  it("confirms direct collaboration through the existing admin-only moderation route", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ confirmed_at: "2026-12-30T12:00:00Z" }], error: null });
    getSupabaseAdminClientMock.mockReturnValue({ rpc });
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/admin/moderation", {
      method: "POST",
      body: JSON.stringify({ entityType: "action", id: "action-1", status: "approved", collaborationOperation: "confirm", confirmPhrase: "CONFIRMER MODERATION", reason: "Confirmation vérifiée", edits: {} }),
    }));
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("moderate_action_cleanmymap_collaboration", expect.objectContaining({
      p_action_id: "action-1", p_actor_clerk_id: "admin-1", p_operation: "confirm", p_reason: "Confirmation vérifiée",
    }));
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    const auditEntry: unknown = appendAdminOperationAuditMock.mock.calls[0]?.[0];
    expect(auditEntry).toMatchObject({ outcome: "success", details: { operation: "confirm_cleanmymap_collaboration" } });
  });

  it("rejects a non-admin collaboration confirmation before RPC or confirmation audit", async () => {
    requireAdminAccessMock.mockResolvedValue({ ok: false, status: 403, code: "forbidden" });
    const rpc = vi.fn();
    getSupabaseAdminClientMock.mockReturnValue({ rpc });
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/admin/moderation", {
      method: "POST",
      body: JSON.stringify({ entityType: "action", id: "action-1", status: "approved", collaborationOperation: "confirm", confirmPhrase: "CONFIRMER MODERATION", reason: "Confirmation vérifiée", edits: {} }),
    }));
    expect(response.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).not.toHaveBeenCalled();
  });

  afterAll(() => {
    consoleErrorSpy.mockRestore();
  });

  const scenarioContext = {
    mocks: {
      requireAdminAccessMock,
      getSupabaseAdminClientMock,
      appendAdminOperationAuditMock,
      loadActionOrganizerIdsForActionMock,
      refreshProgressionProfileMock,
      syncUserActionProgressionMock,
      rebuildUserGamificationBadgesMock,
      invalidatePublicSurfaceSnapshotsByRouteMock,
      copyValidatedActionToLocalStoreMock,
      copyValidatedSpotToLocalStoreMock,
      moderateSignalementMock,
      readSignalementForModerationMock,
      trackActionValidationBonusMock,
      trackActionRejectionMock,
      trackSpotValidationBonusMock,
      notifyActionValidationMock,
      notifyActionRejectionMock,
      notifySignalementValidationMock,
    },
  };

  registerActionFormScenario(scenarioContext);
  registerCleanPlaceScenarios(scenarioContext);
  registerSignalementTransitionScenarios(scenarioContext);
  registerActionLifecycleScenarios(scenarioContext);
  registerActionTransitionScenarios(scenarioContext);
  registerActionVisibilityScenarios(scenarioContext);
  registerSanitizedErrorScenario(scenarioContext);
});
