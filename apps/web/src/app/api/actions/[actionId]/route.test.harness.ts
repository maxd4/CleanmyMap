import { vi } from "vitest";

const requireAuthenticatedAccessMock = vi.hoisted(() => vi.fn());
const getCurrentUserIdentityMock = vi.hoisted(() => vi.fn());
const loadActionByIdMock = vi.hoisted(() => vi.fn());
const recordRepollutionPredictionEvaluationForActionMock = vi.hoisted(() => vi.fn());
const loadManualRegistrationIdsForActionMock = vi.hoisted(() => vi.fn());
const loadActionRegistrationProjectionForActionMock = vi.hoisted(() => vi.fn());
const loadConfirmedParticipantIdsForActionMock = vi.hoisted(() => vi.fn());
const loadManualInvitationStatusesForActionMock = vi.hoisted(() => vi.fn());
const loadActionOrganizerIdsForActionMock = vi.hoisted(() => vi.fn());
const loadCanonicalActionOrganizerIdsForActionMock = vi.hoisted(() => vi.fn());
const loadActionOrganizerRowsForActionMock = vi.hoisted(() => vi.fn());
const loadActionFormEditorIdsMock = vi.hoisted(() => vi.fn());
const resolveActionOrganizersMock = vi.hoisted(() => vi.fn());
const syncActionManualParticipantsMock = vi.hoisted(() => vi.fn());
const syncActionOrganizersMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const extractActionMetadataFromNotesMock = vi.hoisted(() => vi.fn());
const appendActionModerationAuditMock = vi.hoisted(() => vi.fn());
const unauthorizedJsonResponseMock = vi.hoisted(() => vi.fn());
const handleApiErrorMock = vi.hoisted(() => vi.fn());
const validationErrorResponseMock = vi.hoisted(() =>
  vi.fn((errors: Record<string, string[]>) =>
    Response.json({ error: errors }, { status: 400 }),
  ),
);
const resolveActionDepartmentForPersistenceMock = vi.hoisted(() => vi.fn());
const ensureGpxGeometryContributionEligibleMock = vi.hoisted(() => vi.fn());
const recordGpxGeometryContributionIfPresentMock = vi.hoisted(() => vi.fn());
const hasGpxGeometryContributionMock = vi.hoisted(() => vi.fn());
const reconcileGeometryContributionProgressionIfNeededMock = vi.hoisted(() => vi.fn());
const emitActionUpdateNotificationsMock = vi.hoisted(() => vi.fn());
const canAccessOrganizationActionMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/lib/authz", () => ({
  getCurrentUserIdentity: getCurrentUserIdentityMock,
  requireAuthenticatedAccess: requireAuthenticatedAccessMock,
}));

vi.mock("@/lib/actions/store", () => ({
  loadActionById: loadActionByIdMock,
  buildPersistedNotes: vi.fn(),
  recordRepollutionPredictionEvaluationForAction:
    recordRepollutionPredictionEvaluationForActionMock,
}));
vi.mock("@/lib/organizations/service", () => ({ canAccessOrganizationAction: canAccessOrganizationActionMock }));

vi.mock("@/lib/actions/persistence/notes", () => ({
  buildPersistedNotes: vi.fn(),
}));

vi.mock("@/lib/actions/persistence/post-processing", () => ({
  recordRepollutionPredictionEvaluationForAction:
    recordRepollutionPredictionEvaluationForActionMock,
}));

vi.mock("@/lib/actions/participation/registration-records", () => ({
  loadActionRegistrationProjectionForAction: loadActionRegistrationProjectionForActionMock,
  loadManualRegistrationIdsForAction: loadManualRegistrationIdsForActionMock,
  loadManualInvitationStatusesForAction: loadManualInvitationStatusesForActionMock,
}));
vi.mock("@/lib/actions/participation/group-participation.helpers", () => ({
  loadConfirmedParticipantIdsForAction: loadConfirmedParticipantIdsForActionMock,
}));

vi.mock("@/lib/actions/participation/organizers", () => ({
  loadActionOrganizerRowsForAction: loadActionOrganizerRowsForActionMock,
  loadActionOrganizerIdsForAction: loadActionOrganizerIdsForActionMock,
  loadCanonicalActionOrganizerIdsForAction: loadCanonicalActionOrganizerIdsForActionMock,
  resolveActionOrganizers: resolveActionOrganizersMock,
  syncActionManualParticipants: syncActionManualParticipantsMock,
}));

vi.mock("@/lib/actions/action-form-editors", () => ({
  loadActionFormEditorIds: loadActionFormEditorIdsMock,
}));

vi.mock("@/lib/actions/participation/organizer-sync", () => ({
  syncActionOrganizers: syncActionOrganizersMock,
}));

vi.mock("@/lib/actions/metadata", async () => {
  const actual = await vi.importActual<typeof import("@/lib/actions/metadata")>(
    "@/lib/actions/metadata",
  );
  return {
    ...actual,
    extractActionMetadataFromNotes: extractActionMetadataFromNotesMock,
  };
});

vi.mock("@/lib/actions/moderation-audit", () => ({
  appendActionModerationAudit: appendActionModerationAuditMock,
  isModerationReasonRequired: (operation: string) => operation === "correct_impact",
  normalizeModerationReason: (
    value: unknown,
    options?: { required?: boolean },
  ) => {
    const normalized = typeof value === "string" ? value.trim() : "";
    return normalized && (!options?.required || normalized.length >= 5)
      ? normalized
      : null;
  },
}));

vi.mock("@/lib/actions/permissions", async () => {
  const actual = await vi.importActual<typeof import("@/lib/actions/permissions")>(
    "@/lib/actions/permissions",
  );
  return actual;
});

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));

vi.mock("@/lib/http/api-errors", () => ({
  handleApiError: handleApiErrorMock,
  validationErrorResponse: validationErrorResponseMock,
  parseJsonBodyWithValidation: async (request: Request, schema: { safeParse: (value: unknown) => { success: boolean; data?: unknown; error?: { flatten: () => { fieldErrors: Record<string, string[]> } } } }) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return { ok: false, response: Response.json({ error: "Invalid JSON payload" }, { status: 400 }) };
    }
    const parsed = schema.safeParse(body);
    return parsed.success
      ? { ok: true, data: parsed.data }
      : { ok: false, response: validationErrorResponseMock(parsed.error?.flatten().fieldErrors ?? {}) };
  },
}));

vi.mock("@/lib/http/auth-responses", () => ({
  unauthorizedJsonResponse: unauthorizedJsonResponseMock,
}));

vi.mock("@/lib/geo/action-department-resolver", () => ({
  resolveActionDepartmentForPersistence: resolveActionDepartmentForPersistenceMock,
}));

vi.mock("@/lib/actions/geometry/action-geometry-contribution-workflow", () => ({
  ensureGpxGeometryContributionEligible: ensureGpxGeometryContributionEligibleMock,
  hasGpxGeometryContribution: hasGpxGeometryContributionMock,
  recordGpxGeometryContributionIfPresent: recordGpxGeometryContributionIfPresentMock,
  reconcileGeometryContributionProgressionIfNeeded: reconcileGeometryContributionProgressionIfNeededMock,
  stripObservedGeometryProjectionFields: vi.fn((value) => value),
}));

vi.mock("@/lib/actions/action-update-notifications", () => ({
  emitActionUpdateNotifications: emitActionUpdateNotificationsMock,
}));

const updateMock = vi.hoisted(() => vi.fn());
const fromMock = vi.hoisted(() => vi.fn());

export {
  appendActionModerationAuditMock,
  canAccessOrganizationActionMock,
  emitActionUpdateNotificationsMock,
  extractActionMetadataFromNotesMock,
  getCurrentUserIdentityMock,
  handleApiErrorMock,
  loadActionByIdMock,
  loadCanonicalActionOrganizerIdsForActionMock,
  loadActionOrganizerRowsForActionMock,
  loadActionFormEditorIdsMock,
  loadActionOrganizerIdsForActionMock,
  loadManualRegistrationIdsForActionMock,
  loadActionRegistrationProjectionForActionMock,
  loadManualInvitationStatusesForActionMock,
  recordRepollutionPredictionEvaluationForActionMock,
  requireAuthenticatedAccessMock,
  resolveActionDepartmentForPersistenceMock,
  syncActionManualParticipantsMock,
  syncActionOrganizersMock,
  updateMock,
  recordGpxGeometryContributionIfPresentMock,
  hasGpxGeometryContributionMock,
  reconcileGeometryContributionProgressionIfNeededMock,
};

export function createPatchAction(overrides: Record<string, unknown> = {}) {
  return {
    id: "action-test-1",
    updated_at: "old-revision",
    status: "pending",
    action_phase: "pre_action",
    action_date: "2026-01-15",
    action_timezone: "Europe/Paris",
    event_start_time: "10:00:00",
    event_end_time: "12:00:00",
    event_start_at: "2026-01-15T09:00:00.000Z",
    event_end_at: "2026-01-15T11:00:00.000Z",
    preparation_data: {},
    created_by_clerk_id: "user-test-1",
    notes: null,
    ...overrides,
  };
}

export function seedValidatedImpactAction() {
  loadActionByIdMock.mockResolvedValueOnce(createPatchAction({
    status: "approved",
    action_phase: "post_action_complete",
    waste_kg: 1,
    cigarette_butts: 2,
    volunteers_count: 3,
    duration_minutes: 30,
  }));
}

export function resetPatchRouteMocks() {
  vi.resetModules();
  vi.resetAllMocks();

  validationErrorResponseMock.mockImplementation((errors: Record<string, string[]>) =>
    Response.json({ error: errors }, { status: 400 }),
  );

  requireAuthenticatedAccessMock.mockResolvedValue({
    ok: true,
    userId: "user-test-1",
  });
  canAccessOrganizationActionMock.mockResolvedValue(true);
  getCurrentUserIdentityMock.mockResolvedValue({
    role: "benevole",
    activeRole: "benevole",
  });
  extractActionMetadataFromNotesMock.mockReturnValue({
    cleanNotes: null,
    associationName: null,
    groupJoinEnabled: false,
    departureLocationLabel: null,
    arrivalLocationLabel: null,
    routeStyle: "souple",
    routeAdjustmentMessage: null,
    placeType: null,
    submissionMode: "quick",
    wasteBreakdown: null,
    wasteMeasurementMethod: null,
    cigaretteButtsKg: null,
    photos: null,
    visionEstimate: null,
  });
  const updateResult = {
    data: { id: "action-test-1", updated_at: "next-revision" },
    error: null,
  };
  const updateResultQuery = {
    single: vi.fn().mockResolvedValue(updateResult),
    maybeSingle: vi.fn().mockResolvedValue(updateResult),
  };
  const updateFilterQuery = {
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnValue(updateResultQuery),
  };
  updateMock.mockReset().mockReturnValue({
    eq: vi.fn().mockReturnValue(updateFilterQuery),
  });
  fromMock.mockReset().mockImplementation((table: string) => {
    if (table === "action_participants") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ data: [], count: 0, error: null }),
        }),
      };
    }
    return {
      update: updateMock,
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { cleanmymap_collaboration_declared: false },
            error: null,
          }),
        }),
      }),
    };
  });
  getSupabaseServerClientMock.mockReturnValue({
    from: fromMock,
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  });
  loadActionByIdMock.mockResolvedValue({
    id: "action-test-1",
    updated_at: "old-revision",
    status: "pending",
    action_phase: "pre_action",
    action_date: "2026-01-15",
    action_timezone: "Europe/Paris",
    event_end_at: "2026-01-15T11:00:00.000Z",
    preparation_data: {},
    created_by_clerk_id: "user-test-1",
    notes: null,
  });
  loadManualRegistrationIdsForActionMock.mockResolvedValue(["user-manual-1"]);
  loadActionRegistrationProjectionForActionMock.mockResolvedValue([
    { userId: "user-manual-1", status: "confirmed", source: "manual_add", cancellationReason: null },
  ]);
  loadConfirmedParticipantIdsForActionMock.mockResolvedValue([]);
  loadManualInvitationStatusesForActionMock.mockResolvedValue([]);
  loadActionOrganizerIdsForActionMock.mockResolvedValue(["user-test-1"]);
  loadCanonicalActionOrganizerIdsForActionMock.mockResolvedValue(["user-test-1"]);
  loadActionOrganizerRowsForActionMock.mockResolvedValue([]);
  loadActionFormEditorIdsMock.mockResolvedValue([]);
  resolveActionOrganizersMock.mockImplementation(async ({ organizerAccounts = [] }: { organizerAccounts?: string[] }) => ({
    organizers: organizerAccounts.map((userId, index) => ({
      userId,
      displayName: userId,
      handle: null,
      isPrimary: index === 0,
      sourceToken: userId,
    })),
    unresolvedTokens: [],
  }));
  syncActionManualParticipantsMock.mockResolvedValue({
    participants: [],
    unresolvedTokens: [],
  });
  syncActionOrganizersMock.mockResolvedValue({
    organizers: [],
    unresolvedTokens: [],
  });
  appendActionModerationAuditMock.mockResolvedValue(undefined);
  recordRepollutionPredictionEvaluationForActionMock.mockResolvedValue(undefined);
  resolveActionDepartmentForPersistenceMock.mockResolvedValue({
    departmentCode: null,
    departmentName: null,
  });
  ensureGpxGeometryContributionEligibleMock.mockResolvedValue(null);
  hasGpxGeometryContributionMock.mockReturnValue(false);
  recordGpxGeometryContributionIfPresentMock.mockResolvedValue(null);
  reconcileGeometryContributionProgressionIfNeededMock.mockResolvedValue(undefined);
  emitActionUpdateNotificationsMock.mockResolvedValue(true);
  unauthorizedJsonResponseMock.mockReturnValue({ status: 401 });
  handleApiErrorMock.mockResolvedValue(new Response("error", { status: 500 }));
}
