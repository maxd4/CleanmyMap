import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicAction } from "@/fixtures/public-action";

const loadActionByIdMock = vi.hoisted(() => vi.fn());
const fetchActionsMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const loadRetrospectiveMock = vi.hoisted(() => vi.fn());
const loadRecommendationsMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/actions/store", () => ({ loadActionById: loadActionByIdMock, fetchActions: fetchActionsMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));
vi.mock("@/lib/actions/action-retrospectives", () => ({ loadPublicActionRetrospective: loadRetrospectiveMock }));
vi.mock("@/lib/actions/public-action-recommendations.server", () => ({ loadPublicActionRecommendations: loadRecommendationsMock }));

const action = publicAction;

describe("GET /api/actions/[actionId]/public", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchActionsMock.mockResolvedValue([]);
    loadRetrospectiveMock.mockResolvedValue(null);
    loadRecommendationsMock.mockResolvedValue([]);
    getSupabaseServerClientMock.mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      })),
    });
  });

  it("returns only the current public action projection", async () => {
    loadActionByIdMock.mockResolvedValue(action);
    const rpc = vi.fn().mockResolvedValue({
      data: [{ registered_count: 2, profiles: [{ displayName: "Membre", handle: "membre", previousHandle: "ancien_membre", previousHandleExpiresAt: "2099-01-09T12:00:00.000Z", avatarUrl: null, id: "private-id" }] }],
      error: null,
    });
    getSupabaseServerClientMock.mockReturnValue({ rpc, from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    })) });
    const { GET } = await import("./route");
    const response = await GET(
      new Request("http://localhost/api/actions/11111111-1111-4111-8111-111111111111/public"),
      { params: Promise.resolve({ actionId: action.id }) },
    );
    const body = (await response.json()) as { reference?: Record<string, unknown> };
    expect(response.status).toBe(200);
    expect(body.reference).toMatchObject({ id: action.id, title: "Nettoyage des berges" });
    expect(body.reference).not.toHaveProperty("preparationData");
    expect(body.reference).not.toHaveProperty("waste_kg");
    expect(body.reference?.participantVisibility).toEqual({
      registeredCount: 2,
      profiles: [{ displayName: "Membre", handle: "membre", previousHandle: "ancien_membre", avatarUrl: null }],
    });
    expect(JSON.stringify(body)).not.toContain("private-id");
    expect(rpc).toHaveBeenCalledWith("load_public_action_participant_visibility", { p_action_id: action.id });
  });

  it("adds only derived public recommendations to a completed action", async () => {
    const completed = {
      ...action,
      id: "completed-action",
      action_date: "2020-01-01",
      location_label: "11e arrondissement",
      department_code: "75",
      department_name: "Paris",
      action_phase: "post_action_complete" as const,
    };
    const candidate = {
      ...action,
      id: "future-action",
      action_date: "2099-01-02",
      location_label: "11e arrondissement",
      department_code: "75",
      department_name: "Paris",
    };
    loadActionByIdMock.mockResolvedValue(completed);
    fetchActionsMock.mockResolvedValue([candidate]);
    loadRecommendationsMock.mockResolvedValueOnce([{ id: "future-action", title: "Nettoyage des berges", actionDate: "2099-01-02", eventStartTime: "10:00", sector: "11e arrondissement" }]);
    const { GET } = await import("./route");
    const response = await GET(
      new Request("http://localhost/api/actions/completed-action/public"),
      { params: Promise.resolve({ actionId: completed.id }) },
    );
    const body = (await response.json()) as { reference?: { recommendations?: Array<{ id: string }> } };
    expect(response.status).toBe(200);
    expect(body.reference?.recommendations).toEqual([{ id: "future-action", title: "Nettoyage des berges", actionDate: "2099-01-02", eventStartTime: "10:00", sector: "11e arrondissement" }]);
  });

  it("returns a neutral HTTP absence for an unpublished or hidden action", async () => {
    loadActionByIdMock.mockResolvedValue({ ...action, published_at: null });
    const { GET } = await import("./route");
    const response = await GET(
      new Request("http://localhost/api/actions/11111111-1111-4111-8111-111111111111/public"),
      { params: Promise.resolve({ actionId: action.id }) },
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Action indisponible" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(loadRetrospectiveMock).not.toHaveBeenCalled();
  });

  it("does not return a private action projection or query retrospective data for a missing action", async () => {
    loadActionByIdMock.mockResolvedValue(null);

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/missing/public"), { params: Promise.resolve({ actionId: "missing" }) });

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "Action indisponible" });
    expect(loadRetrospectiveMock).not.toHaveBeenCalled();
    expect(loadRecommendationsMock).not.toHaveBeenCalled();
  });

  it("does not request or expose participant data for a private action", async () => {
    loadActionByIdMock.mockResolvedValue({ ...action, access_mode: "invite_link" });
    const rpc = vi.fn();
    getSupabaseServerClientMock.mockReturnValue({ rpc, from: vi.fn() });
    const { GET } = await import("./route");
    const response = await GET(new Request("https://example.test/api/actions/private/public"), {
      params: Promise.resolve({ actionId: action.id }),
    });

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(rpc).not.toHaveBeenCalled();
    expect(loadRetrospectiveMock).not.toHaveBeenCalled();
  });

  it("does not expose an internal action through the public reference route", async () => {
    loadActionByIdMock.mockResolvedValue({ ...action, access_mode: "internal" });
    const rpc = vi.fn();
    getSupabaseServerClientMock.mockReturnValue({ rpc, from: vi.fn() });
    const { GET } = await import("./route");
    const response = await GET(new Request("https://example.test/api/actions/internal/public"), {
      params: Promise.resolve({ actionId: action.id }),
    });
    expect(response.status).toBe(404);
    expect(rpc).not.toHaveBeenCalled();
    expect(loadRetrospectiveMock).not.toHaveBeenCalled();
  });

  it("exposes only editorial retrospective fields and keeps the public response uncached", async () => {
    loadActionByIdMock.mockResolvedValue({ ...action, action_phase: "post_action_complete" });
    loadRetrospectiveMock.mockResolvedValue({
      thanksMessage: "Merci aux bénévoles",
      workedWell: "Organisation fluide",
      blockers: null,
      improveNextTime: null,
      publishedAt: "2026-11-01T12:00:00.000Z",
      updatedAt: "2026-11-01T12:00:00.000Z",
    });

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/result/public"), { params: Promise.resolve({ actionId: "result" }) });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.reference.retrospective).toMatchObject({ thanksMessage: "Merci aux bénévoles", workedWell: "Organisation fluide" });
    expect(Object.keys(body.reference.retrospective).sort()).toEqual([
      "blockers", "improveNextTime", "publishedAt", "thanksMessage", "updatedAt", "workedWell",
    ]);
    expect(body.reference).not.toHaveProperty("created_by_clerk_id");
    expect(loadRetrospectiveMock).toHaveBeenCalledWith(expect.anything(), action.id);
  });

  it("keeps public recommendations best-effort and maps unexpected failures to a generic error", async () => {
    const completed = { ...action, action_phase: "post_action_complete" as const };
    loadActionByIdMock.mockResolvedValue(completed);
    loadRecommendationsMock.mockRejectedValueOnce(new Error("private provider detail"));

    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/actions/result/public"), { params: Promise.resolve({ actionId: "result" }) });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.reference.recommendations).toEqual([]);

    loadActionByIdMock.mockRejectedValueOnce(new Error("private database detail"));
    const failed = await GET(new Request("http://localhost/api/actions/result/public"), { params: Promise.resolve({ actionId: "result" }) });
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("private database detail");
  });
});
