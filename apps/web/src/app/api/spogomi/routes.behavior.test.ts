import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => {
  const queryResult: { data: unknown; error: unknown } = { data: [], error: null };
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    range: vi.fn(() => query),
    insert: vi.fn(() => query),
    update: vi.fn(() => query),
    delete: vi.fn(() => query),
    upsert: vi.fn(() => query),
    maybeSingle: vi.fn(),
    single: vi.fn(),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(queryResult).then(resolve, reject),
  };
  const supabase = {
    from: vi.fn(() => query),
    rpc: vi.fn(),
    schema: vi.fn(() => ({ from: vi.fn(() => query) })),
  };
  const event = {
    id: "event-1",
    action_id: "action-1",
    event_slug: "paris-2026",
    name: "SPOGOMI Paris",
    state: "draft",
    mode: "casual",
    starts_at: "2026-06-01T08:00:00.000Z",
    ends_at: null,
  };
  const requireAuthenticatedAccess = vi.fn();
  const requireAdminAccess = vi.fn();
  const auth = vi.fn();
  const currentUser = vi.fn();
  const getSupabaseServerClient = vi.fn();
  const enforceServerRateLimit = vi.fn();
  const enforceServerRateLimitForAuthenticatedUser = vi.fn();
  const loadAuthorizedSpogomiEvent = vi.fn();
  const loadSpogomiEventForOrganizer = vi.fn();
  const createSpogomiEvent = vi.fn();
  const updateSpogomiEvent = vi.fn();
  const loadSpogomiManagementProjection = vi.fn();
  const attachOfficialGpx = vi.fn();
  const autoComposeTeams = vi.fn();
  const lockSpogomiTeams = vi.fn();
  const moveParticipantToTeam = vi.fn();
  const previewRosterImportChanges = vi.fn();
  const confirmRosterImport = vi.fn();
  const renameSpogomiTeam = vi.fn();
  const issueSpogomiIdentityCode = vi.fn();
  const loadSpogomiTeamResultForm = vi.fn();
  const saveSpogomiTeamSubmission = vi.fn();
  const loadSpogomiResultsProjection = vi.fn();
  const getSpogomiDivisionProjections = vi.fn((projection: unknown) => [projection]);
  const loadSpogomiEventResultReviews = vi.fn();
  const resolveSpogomiReviewerRole = vi.fn();
  const reviewSpogomiTeamSubmission = vi.fn();
  const assignSpogomiReferee = vi.fn();
  const revokeSpogomiReferee = vi.fn();
  const assignSpogomiObserver = vi.fn();
  const revokeSpogomiObserver = vi.fn();
  const assignSpogomiCheckin = vi.fn();
  const revokeSpogomiCheckin = vi.fn();
  const buildSpogomiConsolidationPreview = vi.fn();
  const publishSpogomiConsolidation = vi.fn();
  const loadSpogomiGalleryEntries = vi.fn();
  const upsertSpogomiGalleryPhoto = vi.fn();
  const withdrawSpogomiGalleryPhoto = vi.fn();
  const reconcileSpogomiRecognition = vi.fn();
  const getSpogomiRecognitionPartialDetails = vi.fn();
  const loadSpogomiVolunteerEventForUser = vi.fn();
  const buildSpogomiVolunteerSourceFingerprint = vi.fn();
  const resolveSpogomiVolunteerContributionStatus = vi.fn();
  const issueSpogomiVolunteerCertificate = vi.fn();
  const loadSpogomiCertificateForUser = vi.fn();
  const revokeSpogomiVolunteerCertificate = vi.fn();
  const consumeSpogomiTeamAccessToken = vi.fn();
  const issueSpogomiTeamAccessGrant = vi.fn();
  const revokeSpogomiTeamAccessGrant = vi.fn();
  const parseSpogomiImportMapping = vi.fn();
  const readSpogomiRosterImportForm = vi.fn((form: FormData) => ({
    file: form.get("file"),
    mappingResult: parseSpogomiImportMapping(form.get("mapping")),
    divisionId: typeof form.get("divisionId") === "string" && form.get("divisionId") ? String(form.get("divisionId")) : undefined,
    sheetName: typeof form.get("sheetName") === "string" && form.get("sheetName") ? String(form.get("sheetName")) : undefined,
    headerRow: typeof form.get("headerRow") === "string" && form.get("headerRow") ? String(form.get("headerRow")) : undefined,
    acceptedRowNumbers: typeof form.get("acceptedRowNumbers") === "string" && form.get("acceptedRowNumbers") ? String(form.get("acceptedRowNumbers")) : undefined,
    allowIncompatibleMapping: form.get("allowIncompatibleMapping") === "true",
  }));
  const previewRosterFile = vi.fn();
  const loadPublishedSpogomiEventForAction = vi.fn();
  const buildXlsxWorkbook = vi.fn();
  const safeXlsxFilename = vi.fn();
  const buildPdfReportLines = vi.fn();
  const buildSimplePdf = vi.fn();
  const parseJsonBodyWithValidation = vi.fn();
  const validationErrorResponse = vi.fn();
  const handleApiError = vi.fn();

  class SpogomiCompositionProtectionError extends Error {}
  class SpogomiIdentityLinkError extends Error {
    kind = "already_linked";
  }

  return {
    query,
    queryResult,
    supabase,
    event,
    requireAuthenticatedAccess,
    requireAdminAccess,
    auth,
    currentUser,
    getSupabaseServerClient,
    enforceServerRateLimit,
    enforceServerRateLimitForAuthenticatedUser,
    loadAuthorizedSpogomiEvent,
    loadSpogomiEventForOrganizer,
    createSpogomiEvent,
    updateSpogomiEvent,
    loadSpogomiManagementProjection,
    attachOfficialGpx,
    autoComposeTeams,
    lockSpogomiTeams,
    moveParticipantToTeam,
    previewRosterImportChanges,
    confirmRosterImport,
    renameSpogomiTeam,
    issueSpogomiIdentityCode,
    loadSpogomiTeamResultForm,
    saveSpogomiTeamSubmission,
    loadSpogomiResultsProjection,
    getSpogomiDivisionProjections,
    loadSpogomiEventResultReviews,
    resolveSpogomiReviewerRole,
    reviewSpogomiTeamSubmission,
    assignSpogomiReferee,
    revokeSpogomiReferee,
    assignSpogomiObserver,
    revokeSpogomiObserver,
    assignSpogomiCheckin,
    revokeSpogomiCheckin,
    buildSpogomiConsolidationPreview,
    publishSpogomiConsolidation,
    loadSpogomiGalleryEntries,
    upsertSpogomiGalleryPhoto,
    withdrawSpogomiGalleryPhoto,
    reconcileSpogomiRecognition,
    getSpogomiRecognitionPartialDetails,
    loadSpogomiVolunteerEventForUser,
    buildSpogomiVolunteerSourceFingerprint,
    resolveSpogomiVolunteerContributionStatus,
    issueSpogomiVolunteerCertificate,
    loadSpogomiCertificateForUser,
    revokeSpogomiVolunteerCertificate,
    consumeSpogomiTeamAccessToken,
    issueSpogomiTeamAccessGrant,
    revokeSpogomiTeamAccessGrant,
    parseSpogomiImportMapping,
    readSpogomiRosterImportForm,
    previewRosterFile,
    loadPublishedSpogomiEventForAction,
    buildXlsxWorkbook,
    safeXlsxFilename,
    buildPdfReportLines,
    buildSimplePdf,
    parseJsonBodyWithValidation,
    validationErrorResponse,
    handleApiError,
    SpogomiCompositionProtectionError,
    SpogomiIdentityLinkError,
  };
});

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.requireAuthenticatedAccess, requireAdminAccess: mocks.requireAdminAccess }));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth, currentUser: mocks.currentUser }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.getSupabaseServerClient }));
vi.mock("@/lib/rate-limit/server", () => ({
  enforceServerRateLimit: mocks.enforceServerRateLimit,
  enforceServerRateLimitForAuthenticatedUser: mocks.enforceServerRateLimitForAuthenticatedUser,
}));
vi.mock("@/lib/http/auth-responses", () => ({
  unauthorizedJsonResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  forbiddenJsonResponse: () => new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
  adminAccessErrorJsonResponse: (access: { status: number }) => new Response(JSON.stringify({ error: access.status === 401 ? "Unauthorized" : "Forbidden" }), { status: access.status }),
}));
vi.mock("@/lib/http/api-errors", () => ({
  handleApiError: mocks.handleApiError,
  validationErrorResponse: mocks.validationErrorResponse,
  parseJsonBodyWithValidation: mocks.parseJsonBodyWithValidation,
}));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: vi.fn(() => ({ value: "session-token" })) })) }));
vi.mock("@/lib/spogomi/route-auth", () => ({ loadAuthorizedSpogomiEvent: mocks.loadAuthorizedSpogomiEvent }));
vi.mock("@/lib/spogomi/preparation-service", () => ({
  attachOfficialGpx: mocks.attachOfficialGpx,
  autoComposeTeams: mocks.autoComposeTeams,
  confirmRosterImport: mocks.confirmRosterImport,
  createSpogomiEvent: mocks.createSpogomiEvent,
  loadSpogomiEventForOrganizer: mocks.loadSpogomiEventForOrganizer,
  lockSpogomiTeams: mocks.lockSpogomiTeams,
  moveParticipantToTeam: mocks.moveParticipantToTeam,
  previewRosterImportChanges: mocks.previewRosterImportChanges,
  updateSpogomiEvent: mocks.updateSpogomiEvent,
  SpogomiCompositionProtectionError: mocks.SpogomiCompositionProtectionError,
}));
vi.mock("@/lib/spogomi/management-projection", () => ({
  loadSpogomiManagementProjection: mocks.loadSpogomiManagementProjection,
}));
vi.mock("@/lib/spogomi/result-service", () => ({
  assignSpogomiObserver: mocks.assignSpogomiObserver,
  assignSpogomiReferee: mocks.assignSpogomiReferee,
  assignSpogomiCheckin: mocks.assignSpogomiCheckin,
  loadSpogomiEventResultReviews: mocks.loadSpogomiEventResultReviews,
  loadSpogomiTeamResultForm: mocks.loadSpogomiTeamResultForm,
  resolveSpogomiReviewerRole: mocks.resolveSpogomiReviewerRole,
  reviewSpogomiTeamSubmission: mocks.reviewSpogomiTeamSubmission,
  revokeSpogomiReferee: mocks.revokeSpogomiReferee,
  revokeSpogomiObserver: mocks.revokeSpogomiObserver,
  revokeSpogomiCheckin: mocks.revokeSpogomiCheckin,
  saveSpogomiTeamSubmission: mocks.saveSpogomiTeamSubmission,
}));
vi.mock("@/lib/spogomi/team-access", () => ({
  consumeSpogomiTeamAccessToken: mocks.consumeSpogomiTeamAccessToken,
  issueSpogomiTeamAccessGrant: mocks.issueSpogomiTeamAccessGrant,
  revokeSpogomiTeamAccessGrant: mocks.revokeSpogomiTeamAccessGrant,
  SPOGOMI_TEAM_SESSION_COOKIE: "cmm_spogomi_team_session",
}));
vi.mock("@/lib/spogomi/team-name-service", () => ({ renameSpogomiTeam: mocks.renameSpogomiTeam }));
vi.mock("@/lib/spogomi/consolidation-service", () => ({
  buildSpogomiConsolidationPreview: mocks.buildSpogomiConsolidationPreview,
  publishSpogomiConsolidation: mocks.publishSpogomiConsolidation,
}));
vi.mock("@/lib/spogomi/photo-gallery-service", () => ({
  loadSpogomiGalleryEntries: mocks.loadSpogomiGalleryEntries,
  upsertSpogomiGalleryPhoto: mocks.upsertSpogomiGalleryPhoto,
  withdrawSpogomiGalleryPhoto: mocks.withdrawSpogomiGalleryPhoto,
}));
vi.mock("@/lib/spogomi/recognition-service", () => ({
  getSpogomiRecognitionPartialDetails: mocks.getSpogomiRecognitionPartialDetails,
  reconcileSpogomiRecognition: mocks.reconcileSpogomiRecognition,
}));
vi.mock("@/lib/spogomi/volunteer", () => ({
  buildSpogomiVolunteerSourceFingerprint: mocks.buildSpogomiVolunteerSourceFingerprint,
  issueSpogomiVolunteerCertificate: mocks.issueSpogomiVolunteerCertificate,
  loadSpogomiCertificateForUser: mocks.loadSpogomiCertificateForUser,
  loadSpogomiVolunteerEventForUser: mocks.loadSpogomiVolunteerEventForUser,
  resolveSpogomiVolunteerContributionStatus: mocks.resolveSpogomiVolunteerContributionStatus,
  revokeSpogomiVolunteerCertificate: mocks.revokeSpogomiVolunteerCertificate,
}));
vi.mock("@/lib/spogomi/results-projection-service", () => ({
  loadSpogomiResultsProjection: mocks.loadSpogomiResultsProjection,
}));
vi.mock("@/lib/spogomi/results-projection", () => ({
  getSpogomiDivisionProjections: mocks.getSpogomiDivisionProjections,
}));
vi.mock("@/lib/spogomi/identity-link", () => ({
  issueSpogomiIdentityCode: mocks.issueSpogomiIdentityCode,
  SpogomiIdentityLinkError: mocks.SpogomiIdentityLinkError,
}));
vi.mock("@/lib/spogomi/import-route-schemas", () => ({ parseSpogomiImportMapping: mocks.parseSpogomiImportMapping, readSpogomiRosterImportForm: mocks.readSpogomiRosterImportForm }));
vi.mock("@/lib/spogomi/preparation", () => ({ previewRosterFile: mocks.previewRosterFile }));
vi.mock("@/lib/spogomi/public-service", () => ({ loadPublishedSpogomiEventForAction: mocks.loadPublishedSpogomiEventForAction }));
vi.mock("@/lib/spogomi/ticket-reconciliation", () => ({ isCachanTicketCompositionEligible: vi.fn(() => true) }));
vi.mock("@/lib/reports/xlsx-export", () => ({ buildXlsxWorkbook: mocks.buildXlsxWorkbook, safeXlsxFilename: mocks.safeXlsxFilename }));
vi.mock("@/lib/pdf-export/simple-pdf", () => ({ buildPdfReportLines: mocks.buildPdfReportLines, buildSimplePdf: mocks.buildSimplePdf }));

const eventContext = { params: Promise.resolve({ eventId: "event-1" }) };
const teamContext = { params: Promise.resolve({ eventId: "event-1", teamId: "team-1" }) };
const participantContext = { params: Promise.resolve({ eventId: "event-1", participantId: "participant-1" }) };

function jsonRequest(url: string, body: unknown, method = "POST") {
  return new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function formRequest(url: string, fields: Record<string, string | File>, method = "POST") {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return new Request(url, { method, body: form });
}

describe("SPOGOMI persistence routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queryResult.data = [];
    mocks.queryResult.error = null;
    mocks.event.state = "draft";
    mocks.requireAuthenticatedAccess.mockResolvedValue({ ok: true, userId: "user-1" });
    mocks.requireAdminAccess.mockResolvedValue({ ok: true, userId: "user-1" });
    mocks.auth.mockResolvedValue({ userId: "user-1" });
    mocks.currentUser.mockResolvedValue({ firstName: "Alex", lastName: "Martin", username: "alex" });
    mocks.getSupabaseServerClient.mockReturnValue(mocks.supabase);
    mocks.enforceServerRateLimit.mockResolvedValue(null);
    mocks.enforceServerRateLimitForAuthenticatedUser.mockResolvedValue(null);
    mocks.loadAuthorizedSpogomiEvent.mockResolvedValue({ supabase: mocks.supabase, authorized: { event: mocks.event } });
    mocks.loadSpogomiEventForOrganizer.mockResolvedValue(mocks.event);
    mocks.createSpogomiEvent.mockResolvedValue({ event: mocks.event });
    mocks.updateSpogomiEvent.mockResolvedValue(mocks.event);
    mocks.loadSpogomiManagementProjection.mockResolvedValue({ event: mocks.event, divisions: [], participants: [], teams: [], route: null, eventAccess: [], categoryRules: [], environmentMappings: [], registrationReadiness: { eventId: "event-1", ready: false, policy: {}, editionItems: [], divisions: [] } });
    mocks.attachOfficialGpx.mockResolvedValue({
      route: { source: "official_reference" },
      synchronization: {
        already_processed: false,
        eventId: "event-1",
        actionId: "action-1",
        routeId: "route-1",
        compositionRevision: 8,
        source: "official_reference",
        fileName: "route.gpx",
        pointCount: 2,
        referenceDistanceKm: 1.25,
        inferredTopology: "point_to_point",
      },
    });
    mocks.autoComposeTeams.mockResolvedValue({ teams: [], unassignedParticipantIds: [], proposalFingerprint: "proposal" });
    mocks.lockSpogomiTeams.mockResolvedValue({ already_processed: false, locked: true, teamCount: 2, compositionRevision: 8 });
    mocks.moveParticipantToTeam.mockResolvedValue({ already_processed: false, participantId: "participant-1", teamId: "team-1", compositionRevision: 8 });
    mocks.renameSpogomiTeam.mockResolvedValue({ id: "team-1", publicName: "Alpha" });
    mocks.previewRosterImportChanges.mockResolvedValue({ importSummary: { created: 1 } });
    mocks.confirmRosterImport.mockResolvedValue({ alreadyImported: false, status: "confirmed" });
    mocks.issueSpogomiIdentityCode.mockResolvedValue({ code: "SPOGOMI-1234567890123456", expiresAt: "2026-06-01T10:00:00.000Z" });
    mocks.loadSpogomiTeamResultForm.mockResolvedValue({ event: { name: "SPOGOMI Paris" }, items: [] });
    mocks.saveSpogomiTeamSubmission.mockResolvedValue({ status: "saved" });
    mocks.loadSpogomiEventResultReviews.mockResolvedValue([]);
    mocks.resolveSpogomiReviewerRole.mockResolvedValue("referee");
    mocks.reviewSpogomiTeamSubmission.mockResolvedValue({ status: "certified" });
    mocks.assignSpogomiReferee.mockResolvedValue({ clerkId: "referee-1" });
    mocks.revokeSpogomiReferee.mockResolvedValue(undefined);
    mocks.assignSpogomiObserver.mockResolvedValue({ clerkId: "observer-1", role: "observer" });
    mocks.revokeSpogomiObserver.mockResolvedValue(undefined);
    mocks.assignSpogomiCheckin.mockResolvedValue({ clerkId: "checkin-1", role: "checkin" });
    mocks.revokeSpogomiCheckin.mockResolvedValue(undefined);
    mocks.buildSpogomiConsolidationPreview.mockResolvedValue({ sourceHash: "a".repeat(64), conflicts: [] });
    mocks.publishSpogomiConsolidation.mockResolvedValue({ sourceHash: "a".repeat(64) });
    mocks.loadSpogomiGalleryEntries.mockResolvedValue([]);
    mocks.upsertSpogomiGalleryPhoto.mockResolvedValue({ id: "photo-1" });
    mocks.withdrawSpogomiGalleryPhoto.mockResolvedValue(true);
    mocks.reconcileSpogomiRecognition.mockResolvedValue({ status: "reconciled" });
    mocks.getSpogomiRecognitionPartialDetails.mockReturnValue(null);
    mocks.loadSpogomiVolunteerEventForUser.mockResolvedValue(null);
    mocks.buildSpogomiVolunteerSourceFingerprint.mockReturnValue("fingerprint");
    mocks.resolveSpogomiVolunteerContributionStatus.mockReturnValue("available");
    mocks.issueSpogomiVolunteerCertificate.mockResolvedValue({ certificateReference: "cert-1", eventId: "event-1", issuedAt: "2026-06-01T10:00:00.000Z" });
    mocks.loadSpogomiCertificateForUser.mockResolvedValue(null);
    mocks.revokeSpogomiVolunteerCertificate.mockResolvedValue(undefined);
    mocks.consumeSpogomiTeamAccessToken.mockResolvedValue({ eventSlug: "paris-2026", sessionToken: "session-1" });
    mocks.issueSpogomiTeamAccessGrant.mockResolvedValue({ token: "grant-token", expiresAt: "2026-06-01T10:00:00.000Z" });
    mocks.revokeSpogomiTeamAccessGrant.mockResolvedValue(undefined);
    mocks.parseSpogomiImportMapping.mockReturnValue({ ok: true, mapping: {} });
    mocks.previewRosterFile.mockResolvedValue({ rows: [], errors: [] });
    mocks.loadPublishedSpogomiEventForAction.mockResolvedValue({ event: { id: "event-1" }, results: {} });
    mocks.buildXlsxWorkbook.mockReturnValue(new Uint8Array([80, 75]));
    mocks.safeXlsxFilename.mockReturnValue("spogomi-export.xlsx");
    mocks.buildPdfReportLines.mockReturnValue(["line"]);
    mocks.buildSimplePdf.mockReturnValue(new Uint8Array([37, 80, 68, 70]));
    mocks.parseJsonBodyWithValidation.mockResolvedValue({ ok: true, data: { expectedPublicName: "Old", publicName: "Alpha" } });
    mocks.validationErrorResponse.mockImplementation((details: unknown) => new Response(JSON.stringify({ details }), { status: 422 }));
    mocks.handleApiError.mockImplementation(() => new Response(JSON.stringify({ error: "Internal error" }), { status: 500 }));
    mocks.query.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.query.single.mockResolvedValue({ data: {}, error: null });
    mocks.supabase.rpc.mockResolvedValue({ data: { public_name: "Alpha" }, error: null });
  });

  it("protects event creation, event updates and team composition mutations", async () => {
    const events = await import("./events/route");
    expect((await events.POST(jsonRequest("http://localhost/api/spogomi/events", {}))).status).toBe(422);
    const created = await events.POST(jsonRequest("http://localhost/api/spogomi/events", {
      idempotencyKey: "idempotency-1",
      name: "SPOGOMI Paris",
      locationLabel: "Paris",
      latitude: 48.8566,
      longitude: 2.3522,
      mode: "casual",
      startsAt: "2026-06-01T08:00:00.000Z",
      casualTeamSize: 3,
    }));
    expect(created.status).toBe(201);
    expect(mocks.createSpogomiEvent).toHaveBeenCalledWith(expect.objectContaining({ userId: "user-1" }));
    expect(mocks.createSpogomiEvent.mock.calls[0]?.[0].input).not.toHaveProperty("casualTeamSize");

    const localCreated = await events.POST(jsonRequest("http://localhost/api/spogomi/events", {
      idempotencyKey: "idempotency-local-1",
      name: "SPOGOMI Lyon",
      locationLabel: "Lyon",
      latitude: 45.7640,
      longitude: 4.8357,
      mode: "casual",
      startsAt: "2026-07-14T10:30",
    }));
    expect(localCreated.status).toBe(201);
    expect(mocks.createSpogomiEvent.mock.calls[1]?.[0].input.startsAt).toBe("2026-07-14T10:30");

    const eventRoute = await import("./events/[eventId]/route");
    expect((await eventRoute.GET(new Request("http://localhost"), eventContext)).status).toBe(200);
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", { name: "SPOGOMI Paris 2" }, "PATCH"), eventContext)).status).toBe(200);
    expect(mocks.updateSpogomiEvent).toHaveBeenCalledWith(expect.objectContaining({ actorClerkId: "user-1" }));

    const auto = await import("./events/[eventId]/teams/auto/route");
    expect((await auto.POST(jsonRequest("http://localhost", {}), eventContext)).status).toBe(200);
    expect((await auto.POST(jsonRequest("http://localhost", { confirm: true, proposalFingerprint: "proposal", expectedRevision: 1 }), eventContext)).status).toBe(200);
    expect((await auto.POST(new Request("http://localhost", { method: "POST", body: "{" }), eventContext)).status).toBe(200);
    expect((await auto.POST(jsonRequest("http://localhost", { confirm: true }), eventContext)).status).toBe(400);
    expect((await auto.POST(jsonRequest("http://localhost", { confirm: true, proposalFingerprint: "proposal", expectedRevision: 1, formation: { teams: "invalid" } }), eventContext)).status).toBe(400);
    mocks.event.mode = "mixed";
    expect((await auto.POST(jsonRequest("http://localhost", {}), eventContext)).status).toBe(400);
    expect((await auto.POST(jsonRequest("http://localhost", { divisionId: "bad" }), eventContext)).status).toBe(400);
    mocks.query.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect((await auto.POST(jsonRequest("http://localhost", { divisionId: "11111111-1111-4111-8111-111111111111" }), eventContext)).status).toBe(404);
    mocks.query.maybeSingle.mockResolvedValueOnce({ data: null, error: new Error("private division query detail") });
    const divisionQueryFailure = await auto.POST(jsonRequest("http://localhost", { divisionId: "11111111-1111-4111-8111-111111111111" }), eventContext);
    expect(divisionQueryFailure.status).toBe(500);
    expect(await divisionQueryFailure.text()).not.toContain("private division query detail");
    mocks.event.mode = "casual";

    const lock = await import("./events/[eventId]/teams/lock/route");
    expect((await lock.POST(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }), eventContext)).status).toBe(200);
    const lockResponse = await lock.POST(jsonRequest("http://localhost", { expectedRevision: 1 }), eventContext);
    expect(lockResponse.status).toBe(200);
    expect(await lockResponse.json()).toEqual({ already_processed: false, locked: true, teamCount: 2, compositionRevision: 8 });
    mocks.lockSpogomiTeams.mockResolvedValueOnce({ already_processed: true, locked: true, teamCount: 2, compositionRevision: 8 });
    const replayLockResponse = await lock.POST(jsonRequest("http://localhost", { expectedRevision: 1 }), eventContext);
    expect(await replayLockResponse.json()).toEqual({ already_processed: true, locked: true, teamCount: 2, compositionRevision: 8 });

    const move = await import("./events/[eventId]/teams/move/route");
    expect((await move.POST(new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }), eventContext)).status).toBe(422);
    const moveResponse = await move.POST(jsonRequest("http://localhost", { participantId: "11111111-1111-4111-8111-111111111111", teamId: "22222222-2222-4222-8222-222222222222", expectedRevision: 1 }), eventContext);
    expect(moveResponse.status).toBe(200);
    expect(await moveResponse.json()).toEqual({ already_processed: false, participantId: "participant-1", teamId: "team-1", compositionRevision: 8 });
    mocks.moveParticipantToTeam.mockResolvedValueOnce({ already_processed: true, participantId: "participant-1", teamId: "team-1", compositionRevision: 8 });
    const replayMoveResponse = await move.POST(jsonRequest("http://localhost", { participantId: "11111111-1111-4111-8111-111111111111", teamId: "22222222-2222-4222-8222-222222222222", expectedRevision: 1 }), eventContext);
    expect(await replayMoveResponse.json()).toEqual({ already_processed: true, participantId: "participant-1", teamId: "team-1", compositionRevision: 8 });

    const rename = await import("./events/[eventId]/teams/[teamId]/route");
    expect((await rename.PATCH(jsonRequest("http://localhost", { expectedPublicName: "Old", publicName: "Alpha" }, "PATCH"), teamContext)).status).toBe(200);
    mocks.requireAuthenticatedAccess.mockResolvedValueOnce({ ok: false });
    expect((await rename.PATCH(jsonRequest("http://localhost", { expectedPublicName: "Alpha", publicName: "Beta" }, "PATCH"), teamContext)).status).toBe(401);
    mocks.loadAuthorizedSpogomiEvent.mockResolvedValueOnce({ supabase: mocks.supabase, authorized: { response: new Response("Forbidden", { status: 403 }) } });
    expect((await rename.PATCH(jsonRequest("http://localhost", { expectedPublicName: "Alpha", publicName: "Beta" }, "PATCH"), teamContext)).status).toBe(403);
    mocks.parseJsonBodyWithValidation.mockResolvedValueOnce({ ok: false, response: new Response(JSON.stringify({ error: "Invalid" }), { status: 422 }) });
    expect((await rename.PATCH(jsonRequest("http://localhost", { expectedPublicName: "Alpha", publicName: "Beta" }, "PATCH"), teamContext)).status).toBe(422);
    mocks.renameSpogomiTeam.mockRejectedValueOnce(new Error("private rename detail"));
    const renameFailure = await rename.PATCH(jsonRequest("http://localhost", { expectedPublicName: "Alpha", publicName: "Beta" }, "PATCH"), teamContext);
    expect(renameFailure.status).toBe(500);
    expect(await renameFailure.text()).not.toContain("private rename detail");

    const teamAccess = await import("./events/[eventId]/teams/[teamId]/access/route");
    expect((await teamAccess.POST(new Request("http://localhost"), teamContext)).status).toBe(201);
    expect((await teamAccess.DELETE(new Request("http://localhost", { method: "DELETE" }), teamContext)).status).toBe(200);
    expect(mocks.issueSpogomiTeamAccessGrant).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", teamId: "team-1" }));
    expect(mocks.revokeSpogomiTeamAccessGrant).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", teamId: "team-1" }));
  });

  it("protects imports, route attachments and identity-code issuance", async () => {
    const file = new File(["name\nAlex"], "roster.csv", { type: "text/csv" });
    const preview = await import("./events/[eventId]/imports/preview/route");
    expect((await preview.POST(formRequest("http://localhost", { file }), eventContext)).status).toBe(200);
    expect((await preview.POST(formRequest("http://localhost", {}), eventContext)).status).toBe(422);
    mocks.parseSpogomiImportMapping.mockReturnValueOnce({ ok: false });
    expect((await preview.POST(formRequest("http://localhost", { file }), eventContext)).status).toBe(422);
    mocks.previewRosterFile.mockRejectedValueOnce(new Error("private roster parse detail"));
    const previewFailure = await preview.POST(formRequest("http://localhost", { file, sheetName: "Participants", headerRow: "1", allowIncompatibleMapping: "true" }), eventContext);
    expect(previewFailure.status).toBe(500);
    expect(await previewFailure.text()).not.toContain("private roster parse detail");

    const confirm = await import("./events/[eventId]/imports/confirm/route");
    expect((await confirm.POST(formRequest("http://localhost", { file, acceptedRowNumbers: "[2]" }), eventContext)).status).toBe(201);
    expect((await confirm.POST(formRequest("http://localhost", {}), eventContext)).status).toBe(422);
    expect((await confirm.POST(formRequest("http://localhost", { file, acceptedRowNumbers: "not-json" }), eventContext)).status).toBe(422);
    expect((await confirm.POST(formRequest("http://localhost", { file, acceptedRowNumbers: "[1]" }), eventContext)).status).toBe(422);
    mocks.confirmRosterImport.mockResolvedValueOnce({ alreadyImported: true, status: "confirmed" });
    expect((await confirm.POST(formRequest("http://localhost", { file }), eventContext)).status).toBe(200);
    mocks.confirmRosterImport.mockRejectedValueOnce(new Error("private import persistence detail"));
    const confirmFailure = await confirm.POST(formRequest("http://localhost", { file }), eventContext);
    expect(confirmFailure.status).toBe(500);
    expect(await confirmFailure.text()).not.toContain("private import persistence detail");

    const gpx = await import("./events/[eventId]/route-gpx/route");
    const gpxResponse = await gpx.POST(formRequest("http://localhost", { file: new File(["<gpx />"], "route.gpx", { type: "application/gpx+xml" }), expectedRevision: "0" }), eventContext);
    expect(gpxResponse.status).toBe(201);
    expect(await gpxResponse.json()).toMatchObject({
      synchronization: { already_processed: false, routeId: "route-1", source: "official_reference" },
    });
    mocks.attachOfficialGpx.mockResolvedValueOnce({
      route: { source: "official_reference" },
      synchronization: { already_processed: true, routeId: "route-1", source: "official_reference" },
    });
    const replayGpxResponse = await gpx.POST(formRequest("http://localhost", { file: new File(["<gpx />"], "route.gpx", { type: "application/gpx+xml" }), expectedRevision: "0" }), eventContext);
    expect(await replayGpxResponse.json()).toMatchObject({
      synchronization: { already_processed: true, routeId: "route-1", source: "official_reference" },
    });

    const identityCode = await import("./events/[eventId]/participants/[participantId]/identity-code/route");
    const response = await identityCode.POST(jsonRequest("http://localhost", {}), participantContext);
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("issued");
  });

  it("covers consolidation, review, ranking, gallery and export behavior", async () => {
    const consolidation = await import("./events/[eventId]/consolidation/route");
    expect((await consolidation.GET(new Request("http://localhost"), eventContext)).status).toBe(200);
    expect((await consolidation.POST(jsonRequest("http://localhost", { action: "preview" }), eventContext)).status).toBe(200);
    expect((await consolidation.POST(jsonRequest("http://localhost", { action: "publish", sourceHash: "a".repeat(64) }), eventContext)).status).toBe(200);
    mocks.enforceServerRateLimitForAuthenticatedUser.mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    expect((await consolidation.GET(new Request("http://localhost"), eventContext)).status).toBe(429);
    expect((await consolidation.POST(new Request("http://localhost", { method: "POST", body: "{" }), eventContext)).status).toBe(422);
    expect((await consolidation.POST(jsonRequest("http://localhost", { action: "publish" }), eventContext)).status).toBe(422);
    mocks.buildSpogomiConsolidationPreview.mockRejectedValueOnce(new Error("private preview detail"));
    const previewFailure = await consolidation.GET(new Request("http://localhost"), eventContext);
    expect(previewFailure.status).toBe(500);
    expect(await previewFailure.text()).not.toContain("private preview detail");
    mocks.publishSpogomiConsolidation.mockRejectedValueOnce(new Error("private publication detail"));
    const publicationFailure = await consolidation.POST(jsonRequest("http://localhost", { action: "publish", sourceHash: "a".repeat(64) }), eventContext);
    expect(publicationFailure.status).toBe(500);
    expect(await publicationFailure.text()).not.toContain("private publication detail");

    const reviewers = await import("./events/[eventId]/reviewers/route");
    expect((await reviewers.POST(jsonRequest("http://localhost", { clerkId: "referee-1" }), eventContext)).status).toBe(201);
    expect((await reviewers.DELETE(jsonRequest("http://localhost", { clerkId: "referee-1" }), eventContext)).status).toBe(200);
    expect((await reviewers.POST(jsonRequest("http://localhost", { clerkId: "observer-1", role: "observer" }), eventContext)).status).toBe(201);
    expect((await reviewers.DELETE(jsonRequest("http://localhost", { clerkId: "observer-1", role: "observer" }), eventContext)).status).toBe(200);
    expect(mocks.assignSpogomiObserver).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", clerkId: "observer-1" }));
    expect(mocks.revokeSpogomiObserver).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", clerkId: "observer-1" }));
    expect((await reviewers.POST(jsonRequest("http://localhost", { clerkId: "checkin-1", role: "checkin" }), eventContext)).status).toBe(201);
    expect((await reviewers.DELETE(jsonRequest("http://localhost", { clerkId: "checkin-1", role: "checkin" }), eventContext)).status).toBe(200);
    expect(mocks.assignSpogomiCheckin).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", clerkId: "checkin-1" }));
    expect(mocks.revokeSpogomiCheckin).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-1", clerkId: "checkin-1" }));
    expect((await reviewers.POST(new Request("http://localhost", { method: "POST", body: "{" }), eventContext)).status).toBe(422);
    mocks.enforceServerRateLimitForAuthenticatedUser.mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    expect((await reviewers.POST(jsonRequest("http://localhost", { clerkId: "referee-2" }), eventContext)).status).toBe(429);
    mocks.revokeSpogomiReferee.mockRejectedValueOnce(new Error("forbidden"));
    expect((await reviewers.DELETE(jsonRequest("http://localhost", { clerkId: "referee-3" }), eventContext)).status).toBe(403);
    mocks.revokeSpogomiReferee.mockRejectedValueOnce(new Error("private provider detail"));
    const reviewerFailure = await reviewers.DELETE(jsonRequest("http://localhost", { clerkId: "referee-4" }), eventContext);
    expect(reviewerFailure.status).toBe(500);
    expect(await reviewerFailure.text()).not.toContain("private provider detail");

    const results = await import("./events/[eventId]/results/route");
    expect((await results.GET(new Request("http://localhost"), eventContext)).status).toBe(200);
    expect((await results.POST(jsonRequest("http://localhost", { teamId: "11111111-1111-4111-8111-111111111111", submissionId: "22222222-2222-4222-8222-222222222222", decision: "certified", reason: null }), eventContext)).status).toBe(200);
    mocks.resolveSpogomiReviewerRole.mockResolvedValueOnce(false);
    expect((await results.POST(jsonRequest("http://localhost", { teamId: "11111111-1111-4111-8111-111111111111", submissionId: "22222222-2222-4222-8222-222222222222", decision: "certified", reason: null }), eventContext)).status).toBe(403);
    mocks.loadSpogomiEventResultReviews.mockResolvedValueOnce(false);
    expect((await results.GET(new Request("http://localhost"), eventContext)).status).toBe(403);
    mocks.loadSpogomiEventResultReviews.mockResolvedValueOnce(null);
    expect((await results.GET(new Request("http://localhost"), eventContext)).status).toBe(404);
    mocks.loadSpogomiEventResultReviews.mockRejectedValueOnce(new Error("private result provider detail"));
    const resultsReadFailure = await results.GET(new Request("http://localhost"), eventContext);
    expect(resultsReadFailure.status).toBe(500);
    expect(await resultsReadFailure.text()).not.toContain("private result provider detail");
    expect((await results.POST(new Request("http://localhost", { method: "POST", body: "{" }), eventContext)).status).toBe(422);
    mocks.resolveSpogomiReviewerRole.mockRejectedValueOnce(new Error("private authorization lookup detail"));
    const roleLookupFailure = await results.POST(jsonRequest("http://localhost", { teamId: "11111111-1111-4111-8111-111111111111", submissionId: "22222222-2222-4222-8222-222222222222", decision: "certified", reason: null }), eventContext);
    expect(roleLookupFailure.status).toBe(500);
    expect(await roleLookupFailure.text()).not.toContain("private authorization lookup detail");

    mocks.event.state = "certified";
    mocks.loadSpogomiResultsProjection.mockResolvedValue({
      event: { name: "SPOGOMI Paris", mode: "casual", startsAt: "2026-06-01", endsAt: null, state: "certified", divisions: [{ id: "division-1", division_type: "casual" }] },
      teams: [{
        teamNumber: 1,
        teamId: "team-1",
        divisionId: "division-1",
        publicName: "Alpha",
        registeredParticipants: 3,
        presentParticipants: 2,
        submissionStatus: "certified",
        submissionVersion: 2,
         closureStatus: "present_measured",
         sportEligible: true,
         environmentalEligibility: "eligible",
         closureDecisionVersion: 1,
        sportRank: 1,
        sportStatus: "certified",
        sportScore: 10,
        buttsRank: 2,
        buttsStatus: "certified",
        buttsCount: 3,
        buttsPerParticipant: 1.5,
        categories: [{
          code: "plastic",
          label: "Plastique",
          measurementKind: "mass",
          unit: "g",
          quantity: 2,
          massGrams: 12,
          objectCount: 3,
          environmentalCategorySlug: "plastic",
          provenance: "field",
          measurementMethod: "scale",
        }],
      }],
      results: {
        regulationComplete: true,
        visibility: "certified",
        sport: { status: "available", entries: [{ teamNumber: 1, teamId: "team-1", divisionId: "division-1", rank: 1, eligible: true, score: 10 }] },
        butts: { status: "available", entries: [{ teamNumber: 1, teamId: "team-1", divisionId: "division-1", rank: 2, eligible: true, ratio: 1.5 }] },
        environmental: { projectionVersion: "v1", sourceHash: "hash", participantsPresent: 2, totalWasteMassGrams: 12, cigaretteButtsCount: 3, cigaretteButtsMassGrams: 1 },
      },
      regulation: { version: "v1", status: "complete", sourceReference: "fixture" },
      sourceSubmissionIds: [],
      publicationSourceSnapshot: { version: "v1" },
    });
    mocks.supabase.rpc.mockResolvedValue({ data: 2, error: null });
    const rankings = await import("./events/[eventId]/rankings/route");
    expect((await rankings.POST(new Request("http://localhost"), eventContext)).status).toBe(200);
    const exportRoute = await import("./events/[eventId]/export.xlsx/route");
    expect((await exportRoute.GET(new Request("http://localhost"), eventContext)).status).toBe(200);

    const gallery = await import("./events/[eventId]/gallery/route");
    expect((await gallery.GET(new Request("http://localhost"), eventContext)).status).toBe(200);
    const photo = { id: "photo-1", url: "https://example.test/photo.jpg", alt: "Photo", caption: null, credit: null, sourceUrl: "https://example.test/source", ownerName: "CleanMyMap", status: "draft" };
    expect((await gallery.POST(jsonRequest("http://localhost", photo), eventContext)).status).toBe(200);
    expect((await gallery.DELETE(new Request("http://localhost?photoId=photo-1", { method: "DELETE" }), eventContext)).status).toBe(200);
  });

  it("publishes mixed rankings with independent UUID-scoped projections and snapshots", async () => {
    mocks.event.state = "certified";
    const casualDivisionId = "11111111-1111-4111-8111-111111111111";
    const worldDivisionId = "22222222-2222-4222-8222-222222222222";
    const casualTeamId = "33333333-3333-4333-8333-333333333333";
    const worldTeamId = "44444444-4444-4444-8444-444444444444";
    const snapshot = (divisionId: string, teamId: string) => ({
      event: { id: "event-1", regulationVersion: "parent", regulationStatus: "complete", regulationSourceReference: null, regulationConfig: {}, teamSizeConfig: {} },
      divisions: [{ id: divisionId, type: divisionId === casualDivisionId ? "casual" : "world_cup", regulationVersion: divisionId === casualDivisionId ? "rules-casual" : "rules-world", regulationStatus: "complete", regulationSourceReference: null, regulationConfig: {}, teamSizeConfig: {} }],
      categories: [], teams: [{ id: teamId, divisionId, teamNumber: 1, compositionState: "locked", certifiedSubmissionId: "55555555-5555-4555-8555-555555555555" }], submissions: [], items: [], participants: [],
    });
    const divisionProjection = (divisionId: string, teamId: string, rank: number, score: number) => ({
      event: { mode: divisionId === casualDivisionId ? "casual" : "world_cup", divisions: [{ id: divisionId, division_type: divisionId === casualDivisionId ? "casual" : "world_cup" }] },
      regulation: { version: divisionId === casualDivisionId ? "rules-casual" : "rules-world", status: "complete", sourceReference: null },
      results: {
        regulationComplete: true,
        sport: { entries: [{ teamId, teamNumber: 1, rank, eligible: true, score }] },
        butts: { entries: [{ teamId, teamNumber: 1, rank: rank + 1, eligible: true }] },
      },
      teams: [{ teamId, divisionId, teamNumber: 1, submissionStatus: "certified", submissionVersion: 1, presentParticipants: 3, closureStatus: "present_measured", sportEligible: true, environmentalEligibility: "eligible", closureDecisionVersion: 1 }],
      publicationSourceSnapshot: snapshot(divisionId, teamId),
    });
    const casual = divisionProjection(casualDivisionId, casualTeamId, 1, 80);
    const world = divisionProjection(worldDivisionId, worldTeamId, 1, 120);
    const projection = {
      event: { mode: "mixed", divisions: [{ id: casualDivisionId, division_type: "casual" }, { id: worldDivisionId, division_type: "world_cup" }] },
      teams: [...casual.teams, ...world.teams],
    };
    mocks.loadSpogomiResultsProjection.mockResolvedValue(projection);
    mocks.getSpogomiDivisionProjections.mockReturnValueOnce([casual, world]);
    mocks.supabase.rpc.mockResolvedValue({ data: 2, error: null });

    const rankings = await import("./events/[eventId]/rankings/route");
    expect((await rankings.POST(new Request("http://localhost"), eventContext)).status).toBe(200);
    expect(mocks.supabase.rpc).toHaveBeenCalledTimes(2);

    const calls = mocks.supabase.rpc.mock.calls;
    const casualCall = calls[0]?.[1] as Record<string, unknown>;
    const worldCall = calls[1]?.[1] as Record<string, unknown>;
    expect(calls[0]?.[0]).toBe("publish_spogomi_official_rankings_for_division_checked_closure");
    expect(casualCall.p_division_id).toBe(casualDivisionId);
    expect(worldCall.p_division_id).toBe(worldDivisionId);
    expect(casualCall.p_rankings).toEqual(expect.arrayContaining([
      expect.objectContaining({ teamId: casualTeamId, divisionId: casualDivisionId }),
    ]));
    expect(worldCall.p_rankings).toEqual(expect.arrayContaining([
      expect.objectContaining({ teamId: worldTeamId, divisionId: worldDivisionId }),
    ]));
    expect(casualCall.p_rankings).not.toEqual(expect.arrayContaining([expect.objectContaining({ teamId: worldTeamId })]));
    expect(worldCall.p_rankings).not.toEqual(expect.arrayContaining([expect.objectContaining({ teamId: casualTeamId })]));
    expect((casualCall.p_source_snapshot as { divisions: unknown[] }).divisions).toHaveLength(1);
    expect((worldCall.p_source_snapshot as { divisions: unknown[] }).divisions).toHaveLength(1);
    expect(casualCall.p_decision_version).not.toBe(worldCall.p_decision_version);

    const firstWorldDecision = worldCall.p_decision_version;
    mocks.supabase.rpc.mockClear();
    mocks.getSpogomiDivisionProjections.mockReturnValueOnce([casual, world]);
    expect((await rankings.POST(new Request("http://localhost"), eventContext)).status).toBe(200);
    const replayCalls = mocks.supabase.rpc.mock.calls;
    expect((replayCalls[0]?.[1] as Record<string, unknown>).p_decision_version).toBe(casualCall.p_decision_version);
    expect((replayCalls[1]?.[1] as Record<string, unknown>).p_decision_version).toBe(firstWorldDecision);

    const changedCasual = {
      ...casual,
      results: { ...casual.results, sport: { ...casual.results.sport, entries: casual.results.sport.entries.map((entry) => ({ ...entry, rank: 2 })) } },
    };
    mocks.supabase.rpc.mockClear();
    mocks.getSpogomiDivisionProjections.mockReturnValueOnce([changedCasual, world]);
    expect((await rankings.POST(new Request("http://localhost"), eventContext)).status).toBe(200);
    const changedCalls = mocks.supabase.rpc.mock.calls;
    expect((changedCalls[0]?.[1] as Record<string, unknown>).p_decision_version).not.toBe(casualCall.p_decision_version);
    expect((changedCalls[1]?.[1] as Record<string, unknown>).p_decision_version).toBe(firstWorldDecision);
  });

  it("publishes an empty ranking for a valid division without inventing a team result", async () => {
    mocks.event.state = "certified";
    const casualDivisionId = "11111111-1111-4111-8111-111111111111";
    const worldDivisionId = "22222222-2222-4222-8222-222222222222";
    const casualTeamId = "33333333-3333-4333-8333-333333333333";
    const emptySnapshot = { event: { id: "event-1" }, divisions: [{ id: worldDivisionId, type: "world_cup" }], categories: [], teams: [], submissions: [], items: [], participants: [] };
    const world = {
      event: { mode: "world_cup", divisions: [{ id: worldDivisionId, division_type: "world_cup" }] },
      regulation: { version: "rules-world", status: "complete", sourceReference: null },
      results: { regulationComplete: true, sport: { entries: [] }, butts: { entries: [] } },
      teams: [],
      publicationSourceSnapshot: emptySnapshot,
    };
    const casual = {
      event: { mode: "casual", divisions: [{ id: casualDivisionId, division_type: "casual" }] },
      regulation: { version: "rules-casual", status: "complete", sourceReference: null },
      results: { regulationComplete: true, sport: { entries: [{ teamId: casualTeamId, rank: 1, eligible: true }] }, butts: { entries: [] } },
      teams: [{ teamId: casualTeamId, divisionId: casualDivisionId, teamNumber: 1, submissionStatus: "certified", submissionVersion: 1, presentParticipants: 3, closureStatus: "present_measured", sportEligible: true, environmentalEligibility: "eligible", closureDecisionVersion: 1 }],
      publicationSourceSnapshot: { event: { id: "event-1" }, divisions: [{ id: casualDivisionId, type: "casual" }], categories: [], teams: [{ id: casualTeamId }], submissions: [], items: [], participants: [] },
    };
    mocks.loadSpogomiResultsProjection.mockResolvedValue({ event: { mode: "mixed" }, teams: casual.teams });
    mocks.getSpogomiDivisionProjections.mockReturnValueOnce([casual, world]);
    mocks.supabase.rpc.mockResolvedValue({ data: 1, error: null });

    const rankings = await import("./events/[eventId]/rankings/route");
    expect((await rankings.POST(new Request("http://localhost"), eventContext)).status).toBe(200);
    expect(mocks.supabase.rpc).toHaveBeenCalledTimes(2);
    expect((mocks.supabase.rpc.mock.calls[1]?.[1] as Record<string, unknown>).p_division_id).toBe(worldDivisionId);
    expect((mocks.supabase.rpc.mock.calls[1]?.[1] as Record<string, unknown>).p_rankings).toEqual([]);
  });

  it("preserves private team, contribution, certificate and public lookup contracts", async () => {
    const teamForm = await import("./team-form/route");
    expect((await teamForm.GET(new Request("http://localhost"))).status).toBe(200);
    expect((await teamForm.POST(jsonRequest("http://localhost", { submissionId: null, idempotencyKey: "submission-idempotency", status: "draft", correctionReason: null, items: [] }))).status).toBe(200);
    expect((await teamForm.POST(new Request("http://localhost", { method: "POST", body: "{" }))).status).toBe(422);
    mocks.loadSpogomiTeamResultForm.mockRejectedValueOnce(new Error("private team-form detail"));
    const teamFormReadFailure = await teamForm.GET(new Request("http://localhost"));
    expect(teamFormReadFailure.status).toBe(500);
    expect(await teamFormReadFailure.text()).not.toContain("private team-form detail");
    mocks.saveSpogomiTeamSubmission.mockRejectedValueOnce(new Error("private team-form write detail"));
    const teamFormSaveFailure = await teamForm.POST(jsonRequest("http://localhost", { submissionId: null, idempotencyKey: "submission-idempotency-2", status: "draft", correctionReason: null, items: [] }));
    expect(teamFormSaveFailure.status).toBe(500);
    expect(await teamFormSaveFailure.text()).not.toContain("private team-form write detail");

    const teamAccess = await import("./team-access/route");
    expect((await teamAccess.GET(new Request("http://localhost/api/spogomi/team-access"))).status).toBe(404);
    const accessUrl = new URL("http://localhost/api/spogomi/team-access");
    accessUrl.searchParams.set("token", "t");
    accessUrl.searchParams.set("eventSlug", "paris");
    const accessResponse = await teamAccess.GET(new Request(accessUrl));
    expect(accessResponse.status).toBe(303);
    expect(accessResponse.headers.get("Referrer-Policy")).toBe("no-referrer");

    const contributions = await import("./events/[eventId]/contributions/route");
    mocks.auth.mockResolvedValueOnce({ userId: null });
    expect((await contributions.GET(new Request("http://localhost"), eventContext)).status).toBe(401);
    expect((await contributions.GET(new Request("http://localhost"), eventContext)).status).toBe(200);
    mocks.loadSpogomiVolunteerEventForUser.mockResolvedValueOnce({ eventName: "SPOGOMI Paris", eventDate: "2027-01-01", locationLabel: "Paris", missions: [
      { id: "certified-1", kind: "collector", status: "certified", evidenceReference: "proof-1" },
      { id: "uncertified-1", kind: "referee", status: "pending", evidenceReference: "proof-2" },
      { id: "empty-proof", kind: "collector", status: "certified", evidenceReference: "  " },
    ] });
    mocks.queryResult.data = [{ certificate_reference: "cert-1", status: "active", source_fingerprint: "fingerprint" }];
    const linkedContribution = await contributions.GET(new Request("http://localhost"), eventContext);
    expect(await linkedContribution.json()).toMatchObject({ event: { missions: [{ id: "certified-1" }] }, certificate: { certificate_reference: "cert-1" } });

    const certificates = await import("./certificates/route");
    expect((await certificates.POST(jsonRequest("http://localhost", {}))).status).toBe(400);
    const certificate = await import("./certificates/[certificateReference]/route");
    expect((await certificate.GET(new Request("http://localhost"), { params: Promise.resolve({ certificateReference: "cert-1" }) })).status).toBe(404);
    mocks.loadSpogomiCertificateForUser.mockResolvedValue({
      certificateReference: "cert-1",
      eventId: "event-1",
      status: "active",
      sourceFingerprint: "fingerprint",
    });
    mocks.loadSpogomiVolunteerEventForUser.mockResolvedValue({
      eventName: "SPOGOMI Paris",
      eventDate: "2026-06-01",
      locationLabel: "Paris",
      eventState: "certified",
      identityVerified: true,
      attendanceStatus: "present",
      actionParticipationConfirmed: true,
      missions: [{ id: "mission-1", kind: "collector", status: "certified", evidenceReference: "evidence", certificationVersion: "v1" }],
    });
    expect((await certificate.GET(new Request("http://localhost"), { params: Promise.resolve({ certificateReference: "cert-1" }) })).status).toBe(200);

    const publicByAction = await import("./public/by-action/[actionId]/route");
    expect((await publicByAction.GET(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-1" }) })).status).toBe(200);
    const callsBeforeEmptyAction = mocks.loadPublishedSpogomiEventForAction.mock.calls.length;
    expect((await publicByAction.GET(new Request("http://localhost"), { params: Promise.resolve({ actionId: "   " }) })).status).toBe(200);
    expect(mocks.loadPublishedSpogomiEventForAction).toHaveBeenCalledTimes(callsBeforeEmptyAction);
    mocks.loadPublishedSpogomiEventForAction.mockRejectedValueOnce(new Error("private provider detail"));
    const publicFailure = await publicByAction.GET(new Request("http://localhost"), { params: Promise.resolve({ actionId: "action-2" }) });
    expect(publicFailure.status).toBe(500);
    expect(await publicFailure.text()).not.toContain("private provider detail");

    const recognition = await import("./events/[eventId]/recognition/reconcile/route");
    expect((await recognition.POST(new Request("http://localhost"), eventContext)).status).toBe(200);

    const attestations = await import("./events/[eventId]/recognition/attestations/route");
    expect((await attestations.POST(jsonRequest("http://localhost", { participantId: "11111111-1111-4111-8111-111111111111", kind: "collector", status: "certified", evidenceReference: "evidence", certificationVersion: "v1" }), eventContext)).status).toBe(200);
  });

  it("covers validation, authorization and provider failure branches of targeted persistence routes", async () => {
    const lock = await import("./events/[eventId]/teams/lock/route");
    expect((await lock.POST(jsonRequest("http://localhost", { expectedRevision: -1 }), eventContext)).status).toBe(422);
    mocks.loadAuthorizedSpogomiEvent.mockResolvedValueOnce({ supabase: mocks.supabase, authorized: { response: new Response("forbidden", { status: 403 }) } });
    expect((await lock.POST(jsonRequest("http://localhost", {}), eventContext)).status).toBe(403);
    mocks.lockSpogomiTeams.mockRejectedValueOnce(new mocks.SpogomiCompositionProtectionError("stale"));
    expect((await lock.POST(jsonRequest("http://localhost", {}), eventContext)).status).toBe(409);
    mocks.lockSpogomiTeams.mockRejectedValueOnce(new Error("private lock detail"));
    const lockFailure = await lock.POST(jsonRequest("http://localhost", {}), eventContext);
    expect(lockFailure.status).toBe(500);
    expect(await lockFailure.text()).not.toContain("private lock detail");

    const move = await import("./events/[eventId]/teams/move/route");
    expect((await move.POST(jsonRequest("http://localhost", { participantId: "bad", teamId: null }), eventContext)).status).toBe(422);
    mocks.moveParticipantToTeam.mockRejectedValueOnce(new mocks.SpogomiCompositionProtectionError("stale"));
    expect((await move.POST(jsonRequest("http://localhost", { participantId: "11111111-1111-4111-8111-111111111111", teamId: null }), eventContext)).status).toBe(409);
    mocks.moveParticipantToTeam.mockRejectedValueOnce(new Error("private move detail"));
    expect((await move.POST(jsonRequest("http://localhost", { participantId: "11111111-1111-4111-8111-111111111111", teamId: null }), eventContext)).status).toBe(500);

    const eventRoute = await import("./events/[eventId]/route");
    mocks.loadSpogomiEventForOrganizer.mockResolvedValueOnce(false);
    expect((await eventRoute.GET(new Request("http://localhost"), eventContext)).status).toBe(403);
    mocks.loadSpogomiEventForOrganizer.mockResolvedValueOnce(null);
    expect((await eventRoute.GET(new Request("http://localhost"), eventContext)).status).toBe(404);
    mocks.loadSpogomiEventForOrganizer.mockRejectedValueOnce(new Error("private read detail"));
    expect((await eventRoute.GET(new Request("http://localhost"), eventContext)).status).toBe(500);
    mocks.loadSpogomiEventForOrganizer.mockResolvedValueOnce(false);
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", {}), eventContext)).status).toBe(403);
    mocks.loadSpogomiEventForOrganizer.mockResolvedValueOnce(null);
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", {}), eventContext)).status).toBe(404);
    mocks.loadSpogomiEventForOrganizer.mockResolvedValueOnce(mocks.event);
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", { registrationPolicy: { enabled: true } }, "PATCH"), eventContext)).status).toBe(400);
    mocks.updateSpogomiEvent.mockClear();
    mocks.loadSpogomiEventForOrganizer.mockResolvedValue(mocks.event);
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", { name: "SPOGOMI Paris 2" }, "PATCH"), eventContext)).status).toBe(200);
    expect(mocks.updateSpogomiEvent).toHaveBeenCalledTimes(1);
    mocks.updateSpogomiEvent.mockClear();
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", { name: "SPOGOMI Paris 2", admin: true }, "PATCH"), eventContext)).status).toBe(400);
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", { registrationPolicy: { enabled: true } }, "PATCH"), eventContext)).status).toBe(400);
    expect(mocks.updateSpogomiEvent).not.toHaveBeenCalled();
    mocks.loadSpogomiEventForOrganizer.mockResolvedValueOnce(false);
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", { name: "SPOGOMI Paris 2" }, "PATCH"), eventContext)).status).toBe(403);
    expect(mocks.updateSpogomiEvent).not.toHaveBeenCalled();
    const oversizedEventPatch = new Request("http://localhost", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "x".repeat(16 * 1024) }) });
    expect((await eventRoute.PATCH(oversizedEventPatch, eventContext)).status).toBe(413);
    expect(mocks.updateSpogomiEvent).not.toHaveBeenCalled();
    const organizerLookupsBeforeUnauthenticatedPatch = mocks.loadSpogomiEventForOrganizer.mock.calls.length;
    mocks.requireAuthenticatedAccess.mockResolvedValueOnce({ ok: false });
    expect((await eventRoute.PATCH(jsonRequest("http://localhost", { name: "SPOGOMI Paris 2" }, "PATCH"), eventContext)).status).toBe(401);
    expect(mocks.loadSpogomiEventForOrganizer).toHaveBeenCalledTimes(organizerLookupsBeforeUnauthenticatedPatch);

    const recognition = await import("./events/[eventId]/recognition/reconcile/route");
    mocks.requireAuthenticatedAccess.mockResolvedValueOnce({ ok: false });
    expect((await recognition.POST(new Request("http://localhost"), eventContext)).status).toBe(401);
    mocks.loadAuthorizedSpogomiEvent.mockResolvedValueOnce({ supabase: mocks.supabase, authorized: { response: new Response("forbidden", { status: 403 }) } });
    expect((await recognition.POST(new Request("http://localhost"), eventContext)).status).toBe(403);
    mocks.reconcileSpogomiRecognition.mockRejectedValueOnce(new Error("partial"));
    mocks.getSpogomiRecognitionPartialDetails.mockReturnValueOnce({ retryable: true });
    expect((await recognition.POST(new Request("http://localhost"), eventContext)).status).toBe(503);
    mocks.reconcileSpogomiRecognition.mockRejectedValueOnce(new Error("provider"));
    expect((await recognition.POST(new Request("http://localhost"), eventContext)).status).toBe(500);

    const attestations = await import("./events/[eventId]/recognition/attestations/route");
    expect((await attestations.POST(jsonRequest("http://localhost", { participantId: "bad", kind: "collector", status: "certified" }), eventContext)).status).toBe(400);
    mocks.supabase.rpc.mockResolvedValueOnce({ data: null, error: new Error("provider") });
    expect((await attestations.POST(jsonRequest("http://localhost", { participantId: "11111111-1111-4111-8111-111111111111", kind: "collector", status: "certified", evidenceReference: "proof", certificationVersion: "v1" }), eventContext)).status).toBe(500);
    mocks.event.state = "certified";
    mocks.supabase.rpc.mockResolvedValueOnce({ data: { id: "attestation" }, error: null });
    mocks.reconcileSpogomiRecognition.mockRejectedValueOnce(new Error("reconcile"));
    expect((await attestations.POST(jsonRequest("http://localhost", { participantId: "11111111-1111-4111-8111-111111111111", kind: "collector", status: "certified", evidenceReference: "proof", certificationVersion: "v1" }), eventContext)).status).toBe(503);

    const certificates = await import("./certificates/route");
    mocks.auth.mockResolvedValueOnce({ userId: null });
    expect((await certificates.POST(jsonRequest("http://localhost", { eventId: "11111111-1111-4111-8111-111111111111" }))).status).toBe(401);
    mocks.issueSpogomiVolunteerCertificate.mockRejectedValueOnce(new Error("private certificate detail"));
    const certificateFailure = await certificates.POST(jsonRequest("http://localhost", { eventId: "11111111-1111-4111-8111-111111111111" }));
    expect(certificateFailure.status).toBe(500);
    expect(await certificateFailure.text()).not.toContain("private certificate detail");
  });
});
