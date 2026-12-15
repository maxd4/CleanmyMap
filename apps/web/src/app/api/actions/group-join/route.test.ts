import { beforeEach, describe, expect, it, vi } from "vitest";
import { appendActionMetadataToNotes } from "@/lib/actions/metadata";
import { PLANNER_WEATHER_SNAPSHOT_VERSION } from "@/lib/weather/planner-weather";

const readOrganizationMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/organizations/service", () => ({
  readOrganization: readOrganizationMock,
  OrganizationServiceError: class OrganizationServiceError extends Error { constructor(public status = 403) { super("Organization operation unavailable"); } },
}));

import {
  createSupabaseMock,
  getCurrentUserIdentityMock,
  requireAuthenticatedAccessMock,
  rebuildUserGamificationBadgesMock,
  getSupabaseServerClientMock,
  makeVisibleGroupAction,
  refreshProgressionProfileMock,
} from "@/__tests__/support/group-join-action-route";

describe("GET /api/actions/group-join", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "user-1" });
    refreshProgressionProfileMock.mockResolvedValue(undefined);
  });

  it("returns an empty authorized organization collection without issuing an unfiltered request", async () => {
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "member-1" });
    readOrganizationMock.mockResolvedValue({ actions: [] });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?organizationId=00000000-0000-4000-8000-000000000071&limit=100"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ count: 0, items: [], history: [] });
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("rejects client action IDs combined with an organization scope", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?organizationId=00000000-0000-4000-8000-000000000071&actionIds=00000000-0000-4000-8000-000000000051&limit=100"));
    expect(response.status).toBe(422);
    expect(readOrganizationMock).not.toHaveBeenCalled();
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("keeps organization authorization isolated and rejects a revoked membership", async () => {
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "former-member" });
    const { OrganizationServiceError } = await import("@/lib/organizations/service");
    readOrganizationMock.mockRejectedValue(new OrganizationServiceError(403));
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?organizationId=00000000-0000-4000-8000-000000000072&limit=100"));
    expect(response.status).toBe(403);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("returns approved actions with participation state", async () => {
    const supabase = createSupabaseMock({
      actions: [
        makeVisibleGroupAction({
          id: "action-1",
          created_at: "2027-05-01T10:00:00Z",
          action_date: "2027-05-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "approved",
          preparation_data: {
            accessibility: "Accès sans escalier.",
            safetyInstructions: "Rester en binôme.",
            recommendedMaterials: "Gants et sacs.",
            participantMessage: "Rendez-vous à 9 h.",
            expectedWasteCategories: ["battery"],
            logisticsNotes: "Note privée non exposée.",
            checklistBeforeDeparture: "Checklist interne non exposée.",
            routeVersioning: {
              active: {
                calculation: {
                  weatherContext: {
                    version: PLANNER_WEATHER_SNAPSHOT_VERSION,
                    provider: "open-meteo",
                    source: "forecast",
                    fetchedAt: "2026-05-01T08:00:00.000Z",
                    coveredWindow: { startAt: "2026-05-10T09:00", endAt: "2026-05-10T11:00" },
                    status: "available",
                    weatherStatus: "available",
                    location: { latitude: 48.85, longitude: 2.35, timezone: "Europe/Paris" },
                    hourly: [],
                    summary: null,
                    operationalRisk: { status: "nominal", riskLevel: "vert", reasons: ["internal-planner-context"], ruleVersion: "weather-operational-rules-v1", ruleSource: "apps/web/src/lib/weather/ops-weather", operationalLimitMinutes: null },
                  },
                },
              },
            } as never,
          },
        }),
        {
          id: "action-2",
          created_at: "2026-05-02T10:00:00Z",
          action_date: "2026-05-11",
          location_label: "Quai Est",
          volunteers_count: 8,
          duration_minutes: 30,
          status: "pending",
        },
      ],
      participants: [
        {
          id: "participant-1",
          created_at: "2026-05-03T10:00:00Z",
          action_id: "action-1",
          user_id: "user-1",
        },
        {
          id: "participant-2",
          created_at: "2026-05-03T11:00:00Z",
          action_id: "action-1",
          user_id: "user-2",
        },
      ],
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?limit=6"));
    const body = (await response.json()) as {
      authenticated?: boolean;
      count?: number;
      items?: Array<{
        id: string;
        participantsCount: number;
        joined: boolean;
        practicalInfo?: {
          accessibility: string | null;
          safetyInstructions: string | null;
          derivedSafetyRecommendations: string[];
          materialsToBring: string | null;
          derivedMaterials: string[];
          materialsProvided: string | null;
          participantMessage: string | null;
        };
        preparation_data?: unknown;
        notes?: unknown;
      }>;
    };

    expect(response.status).toBe(200);
    expect(body.authenticated).toBe(true);
    expect(body.count).toBe(1);
    expect(body.items?.[0]).toMatchObject({
      id: "action-1",
      participantsCount: 2,
      joined: true,
    });
    expect(body.items?.[0]?.practicalInfo).toMatchObject({
      accessibility: "Accès sans escalier.",
      safetyInstructions: "Rester en binôme.",
      materialsToBring: "Gants et sacs.",
      participantMessage: "Rendez-vous à 9 h.",
    });
    expect(body.items?.[0]).not.toHaveProperty("preparation_data");
    expect(body.items?.[0]).not.toHaveProperty("notes");
    expect(JSON.stringify(body.items?.[0])).not.toContain("Note privée non exposée");
    const serialized = JSON.stringify(body.items?.[0]);
    expect(serialized).not.toContain("internal-planner-context");
    expect(serialized).not.toContain("routeVersioning");
    expect(serialized).not.toContain("weatherContext");
  }, 15000);

  it("keeps the list available when Clerk auth cannot resolve the session", async () => {
    getCurrentUserIdentityMock.mockRejectedValueOnce(new Error("Clerk auth unavailable"));

    const supabase = createSupabaseMock({
      actions: [
        makeVisibleGroupAction({
          id: "action-1",
          created_at: "2026-05-01T10:00:00Z",
          action_date: "2026-05-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "approved",
        }),
      ],
      participants: [],
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?limit=6"));
    const body = (await response.json()) as {
      authenticated?: boolean;
      count?: number;
      items?: Array<{ id: string }>;
    };

    expect(response.status).toBe(200);
    expect(body.authenticated).toBe(false);
    expect(body.count).toBe(1);
    expect(body.items?.[0]?.id).toBe("action-1");
  }, 15000);

  it("filters a bounded collection-ID request through the canonical public eligibility query", async () => {
    const includedId = "00000000-0000-4000-8000-000000000051";
    const excludedId = "00000000-0000-4000-8000-000000000052";
    const supabase = createSupabaseMock({
      actions: [
        makeVisibleGroupAction({ id: includedId, created_at: "2026-05-01T10:00:00Z", action_date: "2026-05-10", location_label: "North park", volunteers_count: 8, duration_minutes: 30, status: "approved" }),
        makeVisibleGroupAction({ id: excludedId, created_at: "2026-05-02T10:00:00Z", action_date: "2026-05-11", location_label: "East bank", volunteers_count: 7, duration_minutes: 30, status: "approved" }),
      ],
      participants: [],
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { GET } = await import("./route");
    const response = await GET(new Request(`http://localhost/api/actions/group-join?limit=100&actionIds=${includedId},${excludedId}`));
    const body = await response.json() as { items?: Array<{ id: string }> };

    expect(response.status).toBe(200);
    expect(body.items?.map(({ id }) => id)).toEqual([includedId, excludedId]);
  }, 15000);

  it("rejects malformed or oversized collection-ID filters", async () => {
    const { GET } = await import("./route");
    const malformed = await GET(new Request("http://localhost/api/actions/group-join?actionIds=not-a-uuid"));
    const oversized = await GET(new Request(`http://localhost/api/actions/group-join?actionIds=${Array.from({ length: 101 }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`).join(",")}`));
    const conflicting = await GET(new Request("http://localhost/api/actions/group-join?actionId=00000000-0000-4000-8000-000000000051&actionIds=00000000-0000-4000-8000-000000000051"));

    expect(malformed.status).toBe(422);
    expect(oversized.status).toBe(422);
    expect(conflicting.status).toBe(422);
  });

  it("includes approved actions even when the organizer has not opened participation", async () => {
    const supabase = createSupabaseMock({
      actions: [
        makeVisibleGroupAction({
          id: "action-open",
          created_at: "2026-05-01T10:00:00Z",
          action_date: "2026-05-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "approved",
        }),
        {
          id: "action-closed",
          created_at: "2027-05-02T10:00:00Z",
          action_date: "2027-05-09",
          location_label: "Quai Est",
          volunteers_count: 8,
          duration_minutes: 30,
          status: "approved",
          notes: appendActionMetadataToNotes("Fermée", { groupJoinEnabled: false }),
        },
      ],
      participants: [],
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?limit=6"));
    const body = (await response.json()) as {
      count?: number;
      items?: Array<{ id: string }>;
    };

    expect(response.status).toBe(200);
    expect(body.count).toBe(1);
    expect(body.items?.[0]?.id).toBe("action-open");
    expect(body.items?.some((item) => item.id === "action-closed")).toBe(false);
  }, 15000);

  it("prioritizes a requested approved action even when it is outside the default slice", async () => {
    const supabase = createSupabaseMock({
      actions: [
        makeVisibleGroupAction({
          id: "action-1",
          created_at: "2026-05-01T10:00:00Z",
          action_date: "2026-05-10",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "approved",
        }),
        makeVisibleGroupAction({
          id: "action-2",
          created_at: "2026-05-02T10:00:00Z",
          action_date: "2026-05-09",
          location_label: "Quai Est",
          volunteers_count: 8,
          duration_minutes: 30,
          status: "approved",
        }),
        makeVisibleGroupAction({
          id: "action-3",
          created_at: "2027-05-03T10:00:00Z",
          action_date: "2027-05-08",
          location_label: "Place Sud",
          volunteers_count: 6,
          duration_minutes: 25,
          status: "approved",
        }),
        makeVisibleGroupAction({
          id: "action-4",
          created_at: "2027-05-04T10:00:00Z",
          action_date: "2027-05-07",
          location_label: "Bois Ouest",
          volunteers_count: 5,
          duration_minutes: 35,
          status: "approved",
        }),
        makeVisibleGroupAction({
          id: "action-5",
          created_at: "2027-05-05T10:00:00Z",
          action_date: "2027-05-06",
          location_label: "Canal",
          volunteers_count: 10,
          duration_minutes: 40,
          status: "approved",
        }),
        makeVisibleGroupAction({
          id: "action-6",
          created_at: "2027-05-06T10:00:00Z",
          action_date: "2027-05-05",
          location_label: "Rive",
          volunteers_count: 9,
          duration_minutes: 20,
          status: "approved",
        }),
        makeVisibleGroupAction({
          id: "action-7",
          created_at: "2027-04-01T10:00:00Z",
          action_date: "2027-05-11",
          location_label: "Zone ciblée",
          volunteers_count: 4,
          duration_minutes: 15,
          status: "approved",
        }),
      ],
      participants: [],
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { GET } = await import("./route");
    const response = await GET(
      new Request("http://localhost/api/actions/group-join?limit=6&actionId=action-7"),
    );
    const body = (await response.json()) as {
      count?: number;
      items?: Array<{ id: string }>;
    };

    expect(response.status).toBe(200);
    expect(body.count).toBe(1);
    expect(body.items?.[0]?.id).toBe("action-7");
    expect(body.items?.map((item) => item.id)).toContain("action-7");
  }, 15000);

  it("returns a personal history of joined actions for the authenticated user", async () => {
    const supabase = createSupabaseMock({
      actions: [
        {
          id: "action-open",
          created_at: "2026-05-01T10:00:00Z",
          action_date: "2026-05-14",
          location_label: "Parc Nord",
          volunteers_count: 12,
          duration_minutes: 45,
          status: "approved",
          notes: appendActionMetadataToNotes("Ouverte", { groupJoinEnabled: true }),
        },
        {
          id: "action-closed",
          created_at: "2026-04-01T10:00:00Z",
          action_date: "2026-04-11",
          location_label: "Quai Est",
          volunteers_count: 8,
          duration_minutes: 30,
          status: "approved",
          notes: appendActionMetadataToNotes("Fermée", { groupJoinEnabled: false }),
        },
      ],
      participants: [
        {
          id: "participant-1",
          created_at: "2026-05-03T10:00:00Z",
          action_id: "action-open",
          user_id: "user-1",
        },
        {
          id: "participant-2",
          created_at: "2026-04-03T10:00:00Z",
          action_id: "action-closed",
          user_id: "user-1",
        },
      ],
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/group-join?limit=6&historyLimit=8"));
    const body = (await response.json()) as {
      history?: Array<{ id: string; joined: boolean; joinedAt: string }>;
    };

    expect(response.status).toBe(200);
    expect(body.history).toHaveLength(2);
    expect(body.history?.[0]?.id).toBe("action-open");
    expect(body.history?.[0]?.joined).toBe(true);
    expect(body.history?.[1]?.id).toBe("action-closed");
  }, 15000);
});

describe("POST /api/actions/group-join", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("refuses an action outside the active organization's authorized collection", async () => {
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "member-1" });
    readOrganizationMock.mockResolvedValue({ actions: [] });
    const participation = await import("@/lib/actions/participation/group-participation");
    const join = vi.spyOn(participation, "joinActionParticipation");
    getSupabaseServerClientMock.mockReturnValue({} as never);
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/group-join", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actionId: "00000000-0000-4000-8000-000000000091", organizationId: "00000000-0000-4000-8000-000000000092" }),
    }));
    expect(response.status).toBe(404);
    expect(join).not.toHaveBeenCalled();
  });

  it("refuses a private invitation action through the public API", async () => {
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
    const supabase = createSupabaseMock({
      actions: [makeVisibleGroupAction({
        id: "00000000-0000-4000-8000-000000000081",
        created_at: "2026-05-01T10:00:00Z", action_date: "2026-05-10", location_label: "Private place",
        volunteers_count: 2, duration_minutes: 30, status: "approved", access_mode: "invite_link",
      })],
      participants: [],
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/group-join", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actionId: "00000000-0000-4000-8000-000000000081" }),
    }));
    expect(response.status).toBe(404);
  });

  it("requires authentication before parsing or persisting a registration", async () => {
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: false });
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/group-join", { method: "POST", body: "{}" }));
    expect(response.status).toBe(401);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON and invalid action payloads", async () => {
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
    const { POST } = await import("./route");
    const malformed = await POST(new Request("http://localhost/api/actions/group-join", { method: "POST", body: "{" }));
    const invalid = await POST(new Request("http://localhost/api/actions/group-join", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    expect(malformed.status).toBe(400);
    expect(invalid.status).toBe(422);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("returns the canonical registration result and refreshes confirmed participation", async () => {
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
    const participation = await import("@/lib/actions/participation/group-participation");
    vi.spyOn(participation, "joinActionParticipation").mockResolvedValue({
      alreadyJoined: false, joinedAt: "2026-11-29T12:00:00.000Z", participationStatus: "confirmed",
      participationSource: "group_form", participationUpdatedAt: "2026-11-29T12:00:00.000Z", participantsCount: 4,
    });
    rebuildUserGamificationBadgesMock.mockResolvedValue(undefined);
    refreshProgressionProfileMock.mockResolvedValue(undefined);
    getSupabaseServerClientMock.mockReturnValue({} as never);
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/group-join", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actionId: "action-1" }),
    }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.participationStatus).toBe("confirmed");
    expect(rebuildUserGamificationBadgesMock).toHaveBeenCalledWith({}, "user-1");
    expect(refreshProgressionProfileMock).toHaveBeenCalledWith({}, "user-1");
  });

  it("continues after best-effort progression refreshes fail", async () => {
    requireAuthenticatedAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
    const participation = await import("@/lib/actions/participation/group-participation");
    vi.spyOn(participation, "joinActionParticipation").mockResolvedValue({
      alreadyJoined: false, joinedAt: "2026-11-29T12:00:00.000Z", participationStatus: "confirmed",
      participationSource: "group_form", participationUpdatedAt: "2026-11-29T12:00:00.000Z", participantsCount: 4,
    });
    rebuildUserGamificationBadgesMock.mockRejectedValue(new Error("badge refresh unavailable"));
    refreshProgressionProfileMock.mockRejectedValue(new Error("profile refresh unavailable"));
    getSupabaseServerClientMock.mockReturnValue({} as never);
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/actions/group-join", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actionId: "action-1" }),
    }));
    expect(response.status).toBe(200);
  });
});
