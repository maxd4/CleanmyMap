import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { publicAction } from "@/fixtures/public-action";
import { PLANNER_WEATHER_SNAPSHOT_VERSION } from "@/lib/weather/planner-weather";
import type { requireAuthenticatedAccess } from "@/lib/authz";
import type { loadCanonicalActionOrganizerIdsForAction } from "@/lib/actions/participation/organizers";
import type { readActionRegistrationRecord } from "@/lib/actions/participation/registration-records";
import type { canManageAction } from "@/lib/actions/permissions";

const loadActionByIdMock = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn<() => object>());
const requireAuthenticatedAccessMock = vi.hoisted(() => vi.fn<typeof requireAuthenticatedAccess>());
const getCurrentUserIdentityMock = vi.hoisted(() => vi.fn<() => Promise<{ userId: string; role: "benevole"; activeRole: "benevole" }>>());
const loadCanonicalActionOrganizerIdsForActionMock = vi.hoisted(() => vi.fn<typeof loadCanonicalActionOrganizerIdsForAction>());
const readActionRegistrationRecordMock = vi.hoisted(() => vi.fn<typeof readActionRegistrationRecord>());
const canManageActionMock = vi.hoisted(() => vi.fn<typeof canManageAction>());
const loadParticipantProfilesForUserIdsMock = vi.hoisted(() => vi.fn());
const loadActionBuddyStateMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/actions/store", () => ({ loadActionById: loadActionByIdMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: requireAuthenticatedAccessMock, getCurrentUserIdentity: getCurrentUserIdentityMock }));
vi.mock("@/lib/actions/participation/organizers", () => ({ loadCanonicalActionOrganizerIdsForAction: loadCanonicalActionOrganizerIdsForActionMock }));
vi.mock("@/lib/actions/participation/registration-records", () => ({ readActionRegistrationRecord: readActionRegistrationRecordMock }));
vi.mock("@/lib/actions/permissions", () => ({ canManageAction: canManageActionMock }));
vi.mock("@/lib/actions/participation/group-participation.helpers", () => ({ loadParticipantProfilesForUserIds: loadParticipantProfilesForUserIdsMock }));
vi.mock("@/lib/actions/action-buddy", () => ({ loadActionBuddyState: loadActionBuddyStateMock }));
vi.mock("@/lib/organizations/service", () => ({ canAccessOrganizationAction: vi.fn(async () => false) }));

const dayResponseSchema = z.object({
  access: z.enum(["organizer", "confirmed_volunteer"]),
  action: z.object({
    meetingPoint: z.string().nullable(),
    meetingTime: z.string().nullable(),
    safetyInstructions: z.string().nullable(),
    equipmentProvided: z.array(z.string()),
    equipmentNotProvided: z.array(z.string()),
    refreshmentsProvided: z.array(z.string()),
    volunteerChecklist: z.unknown(),
    route: z.object({ groups: z.array(z.object({
      routeId: z.string(),
      groupIndex: z.number(),
      coordinates: z.array(z.tuple([z.number(), z.number()])),
      meetingPoint: z.object({
        coordinates: z.tuple([z.number(), z.number()]),
        cumulativeDistanceKm: z.number().nullable(),
        progress: z.number().nullable(),
        estimatedDurationMinutes: z.number().nullable(),
        provenance: z.enum(["final_geometry_midpoint", "manual_midpoint", "legacy_midpoint"]),
      }).nullable(),
    })) }).passthrough(),
  }).passthrough(),
}).passthrough();

async function readDayResponse(response: Response) {
  const parsed = dayResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error(parsed.error.message);
  return parsed.data;
}

describe("GET /api/actions/[actionId]/day", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "owner-1", role: "benevole", activeRole: "benevole" });
    getSupabaseServerClientMock.mockReturnValue({});
    loadCanonicalActionOrganizerIdsForActionMock.mockResolvedValue([]);
    canManageActionMock.mockReturnValue(true);
    loadParticipantProfilesForUserIdsMock.mockResolvedValue(new Map());
    loadActionBuddyStateMock.mockResolvedValue({ matchedPartner: null });
  });

  it("returns a briefing projection without creating attendance or claim data", async () => {
    loadActionByIdMock.mockResolvedValue({
      ...publicAction,
      preparation_data: {
        ...publicAction.preparation_data,
        pointDeRendezVous: "Entrée nord",
        meetingTime: "09:45",
        safetyInstructions: "Rester avec le groupe.",
        recommendedMaterials: "Gants",
        materialsProvided: "Sacs",
        equipmentInventory: { glovesPairs: 0, grabbers: 2, firstAidKitAvailable: true },
        refreshmentsProvided: { waterDuringAction: true, snackAfterAction: true },
        preparationChecklist: [{ key: "internal-preparation-key", label: "INTERNAL_ONLY_PREP_CHECKLIST_LABEL", checked: false }],
        routeCalibrationContext: {
          plannerSnapshot: {
            weatherContext: {
              version: PLANNER_WEATHER_SNAPSHOT_VERSION,
              provider: "open-meteo",
              source: "forecast",
              fetchedAt: "2026-10-19T08:00:00.000Z",
              coveredWindow: { startAt: "2026-10-20T09:00", endAt: "2026-10-20T11:00" },
              status: "available",
              weatherStatus: "available",
              location: { latitude: 48.85, longitude: 2.35, timezone: "Europe/Paris" },
              hourly: [],
              summary: null,
              operationalRisk: { status: "nominal", riskLevel: "vert", reasons: ["day-private-planner-context"], ruleVersion: "weather-operational-rules-v1", ruleSource: "apps/web/src/lib/weather/ops-weather", operationalLimitMinutes: null },
            },
          },
        },
        operationalRoute: {
          version: "operational-route-v1",
          initializedAt: "2026-10-19T08:00:00.000Z",
          updatedAt: "2026-10-19T08:00:00.000Z",
          source: "planner",
          state: "planner_copy",
          plannerGroupCount: 2,
          routes: [
            { routeId: "group-1", groupIndex: 1, geometry: { type: "LineString", coordinates: [[48.85, 2.35], [48.86, 2.36]] }, plannerTechnicalStops: [] },
            { routeId: "group-2", groupIndex: 2, geometry: { type: "LineString", coordinates: [[48.85, 2.37], [48.86, 2.38]] }, plannerTechnicalStops: [] },
          ],
          zones: { departure: { label: "Départ", coordinate: null }, midpoint: { label: "Rendez-vous", coordinate: null }, arrival: { label: "Arrivée", coordinate: null } },
        },
      },
    });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/a/day"), { params: Promise.resolve({ actionId: publicAction.id }) });
    const body = await readDayResponse(response);
    expect(response.status).toBe(200);
    expect(body.access).toBe("organizer");
    expect(body.action).toMatchObject({ meetingPoint: "Entrée nord", meetingTime: "09:45", safetyInstructions: "Rester avec le groupe." });
    expect(body.action.route.groups).toMatchObject([
      {
        routeId: "group-1",
        groupIndex: 1,
        coordinates: [[48.85, 2.35], [48.86, 2.36]],
        meetingPoint: { coordinates: [expect.any(Number), expect.any(Number)], provenance: "final_geometry_midpoint" },
      },
      {
        routeId: "group-2",
        groupIndex: 2,
        coordinates: [[48.85, 2.37], [48.86, 2.38]],
        meetingPoint: { coordinates: [expect.any(Number), expect.any(Number)], provenance: "final_geometry_midpoint" },
      },
    ]);
    expect(body.action.route.groups[0]?.meetingPoint?.coordinates).not.toEqual(body.action.route.groups[1]?.meetingPoint?.coordinates);
    expect(body.action.equipmentProvided).toEqual(["Pinces de ramassage : 2", "Trousse de premiers secours"]);
    expect(body.action.equipmentNotProvided).toEqual(["Paires de gants : aucune unité fournie"]);
    expect(body.action.refreshmentsProvided).toEqual(["Eau fournie pendant l'action", "Collation prévue après l'action"]);
    expect(body.action.preparationReadiness).toMatchObject({
      confirmedChecks: 0,
      unconfirmedChecks: 1,
    });
    expect(body.action.preparationReadiness).not.toHaveProperty("checklist");
    expect(body.action).not.toHaveProperty("participantAccounts");
    expect(body.action).not.toHaveProperty("checklist");
    expect(body.action).not.toHaveProperty("preparationChecklist");
    expect(body.action.volunteerChecklist).toBeDefined();
    const serialized = JSON.stringify(body.action);
    expect(serialized).not.toContain("internal-preparation-key");
    expect(serialized).not.toContain("INTERNAL_ONLY_PREP_CHECKLIST_LABEL");
    expect(serialized).not.toContain("logisticsNotes");
    expect(serialized).not.toContain('"checked"');
    expect(serialized).not.toContain("day-private-planner-context");
    expect(serialized).not.toContain("routeCalibrationContext");
    expect(serialized).not.toContain("plannerSnapshot");
    expect(serialized).not.toContain("weatherContext");
    expect(readActionRegistrationRecordMock).toHaveBeenCalledWith(expect.anything(), { actionId: publicAction.id, userId: "owner-1" });
  }, 15000);

  it("denies an authenticated requester whose future registration is only pending", async () => {
    loadActionByIdMock.mockResolvedValue(publicAction);
    canManageActionMock.mockReturnValue(false);
    readActionRegistrationRecordMock.mockResolvedValue({
      action_id: publicAction.id,
      created_at: "2026-10-19T08:00:00.000Z",
      registered_at: "2026-10-19T08:00:00.000Z",
      updated_at: "2026-10-19T08:00:00.000Z",
      registration_status: "pending",
      registration_source: "invite_link",
      registration_cancellation_reason: null,
    });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/a/day"), { params: Promise.resolve({ actionId: publicAction.id }) });
    expect(response.status).toBe(403);
    expect(readActionRegistrationRecordMock).toHaveBeenCalledWith(expect.anything(), { actionId: publicAction.id, userId: "owner-1" });
  });

  it("allows a confirmed registrant to read the private action briefing without treating the action as public", async () => {
    loadActionByIdMock.mockResolvedValue({
      ...publicAction,
      access_mode: "invite_link",
      preparation_data: {
        ...publicAction.preparation_data,
        participantMessage: "Rendez-vous sur place.",
        preparationChecklist: [{ key: "private-internal-key", label: "PRIVATE_INTERNAL_LABEL", checked: true }],
      },
    });
    canManageActionMock.mockReturnValue(false);
    readActionRegistrationRecordMock.mockResolvedValue({
      action_id: publicAction.id,
      created_at: "2026-10-19T08:00:00.000Z",
      registered_at: "2026-10-19T08:00:00.000Z",
      updated_at: "2026-10-19T08:00:00.000Z",
      registration_status: "confirmed",
      registration_source: "invite_link",
      registration_cancellation_reason: null,
      manual_invitation_version: 1,
    });
    loadActionBuddyStateMock.mockResolvedValue({ matchedPartner: { userId: "private-id", displayName: "Binôme accepté", handle: null } });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/private/day"), { params: Promise.resolve({ actionId: publicAction.id }) });
    const body = await readDayResponse(response);
    expect(response.status).toBe(200);
    expect(body.access).toBe("confirmed_volunteer");
    expect(body.action.participantMessage).toBe("Rendez-vous sur place.");
    expect(body.action.preparationReadiness).toMatchObject({ confirmedChecks: 1, unconfirmedChecks: 0 });
    expect(body.action).not.toHaveProperty("logisticsNotes");
    expect(body.action).not.toHaveProperty("checklist");
    expect(JSON.stringify(body.action)).not.toContain("preparationChecklist");
    expect(JSON.stringify(body.action)).not.toContain("private-internal-key");
    expect(JSON.stringify(body.action)).not.toContain("PRIVATE_INTERNAL_LABEL");
    expect(JSON.stringify(body.action)).not.toContain('"checked"');
    expect(body.action.volunteerChecklist).toBeDefined();
    expect(body.action.acceptedBuddyLabel).toBe("Binôme accepté");
    expect(JSON.stringify(body.action)).not.toContain("private-id");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("keeps the accepted buddy visible to an organizer who is also a confirmed participant", async () => {
    loadActionByIdMock.mockResolvedValue({ ...publicAction, access_mode: "public" });
    canManageActionMock.mockReturnValue(true);
    readActionRegistrationRecordMock.mockResolvedValue({
      action_id: publicAction.id,
      created_at: "2026-10-19T08:00:00.000Z",
      registered_at: "2026-10-19T08:00:00.000Z",
      updated_at: "2026-10-19T08:00:00.000Z",
      registration_status: "confirmed",
      registration_source: "invite_link",
      registration_cancellation_reason: null,
      manual_invitation_version: 1,
    });
    loadActionBuddyStateMock.mockResolvedValue({ matchedPartner: { userId: "secret-partner-id", displayName: "Binôme confirmé", handle: null } });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/a/day"), { params: Promise.resolve({ actionId: publicAction.id }) });
    const body = await readDayResponse(response);
    expect(body.access).toBe("organizer");
    expect(body.action.acceptedBuddyLabel).toBe("Binôme confirmé");
    expect(JSON.stringify(body.action)).not.toContain("secret-partner-id");
  });

  it("does not let a private actionId bypass a pending registration", async () => {
    loadActionByIdMock.mockResolvedValue({ ...publicAction, access_mode: "invite_link" });
    canManageActionMock.mockReturnValue(false);
    readActionRegistrationRecordMock.mockResolvedValue({
      action_id: publicAction.id,
      created_at: "2026-10-19T08:00:00.000Z",
      registered_at: "2026-10-19T08:00:00.000Z",
      updated_at: "2026-10-19T08:00:00.000Z",
      registration_status: "pending",
      registration_source: "invite_link",
      registration_cancellation_reason: null,
    });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/private/day"), { params: Promise.resolve({ actionId: publicAction.id }) });
    expect(response.status).toBe(403);
  });
});
