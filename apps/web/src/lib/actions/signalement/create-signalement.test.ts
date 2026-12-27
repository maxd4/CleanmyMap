import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidateTagMock = vi.hoisted(() => vi.fn());
const invalidateSnapshotsMock = vi.hoisted(() => vi.fn());
const trackServerEventMock = vi.hoisted(() => vi.fn());
const trackSpotCreatedMock = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({ revalidateTag: revalidateTagMock }));
vi.mock("@/lib/public-surface-snapshots", () => ({
  invalidatePublicSurfaceSnapshotsByRoute: invalidateSnapshotsMock,
}));
vi.mock("@/lib/analytics.server", () => ({
  trackServerEvent: trackServerEventMock,
}));
vi.mock("@/lib/gamification/progression", () => ({
  trackSpotCreated: trackSpotCreatedMock,
}));
vi.mock("@/lib/logging/failure-log", () => ({ logFailure: vi.fn() }));

describe("createSignalement", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    invalidateSnapshotsMock.mockResolvedValue(undefined);
    trackSpotCreatedMock.mockResolvedValue(undefined);
    trackServerEventMock.mockResolvedValue(undefined);
  });

  it("writes only the canonical source and invalidates the unified feeds", async () => {
    const created = {
      id: "spot-1",
      created_at: "2026-08-24T10:00:00Z",
      created_by_clerk_id: "user-1",
      user_id: "user-1",
      label: "Quai de Seine",
      spot_type: "spot",
      latitude: 48.85,
      longitude: 2.35,
      status: "new",
      notes: "[spot-by:Test User] mégots\n[cmm-waste:cigarette_butt,broken_glass]",
    };
    const singleMock = vi.fn().mockResolvedValue({ data: created, error: null });
    const selectMock = vi.fn().mockReturnValue({ single: singleMock });
    const insertMock = vi.fn().mockReturnValue({ select: selectMock });
    const tables: string[] = [];
    const supabase = {
      from: vi.fn((table: string) => {
        tables.push(table);
        if (table !== "trash_spotter_spots") {
          throw new Error(`Unexpected write table: ${table}`);
        }
        return { insert: insertMock };
      }),
    };

    const { createSignalement } = await import("./create-signalement");
    const result = await createSignalement(supabase as never, {
      userId: "user-1",
      type: "spot",
      label: " Quai de Seine ",
      latitude: 48.85,
      longitude: 2.35,
      notes: "mégots",
      wasteCategories: ["cigarette_butt", "broken_glass"],
      actorName: "Test User",
      consentGranted: true,
    });

    expect(result).toEqual(created);
    expect(tables).toEqual(["trash_spotter_spots"]);
    expect(insertMock).toHaveBeenCalledWith({
      created_by_clerk_id: "user-1",
      user_id: "user-1",
      label: "Quai de Seine",
      spot_type: "spot",
      latitude: 48.85,
      longitude: 2.35,
      status: "new",
      notes: "[spot-by:Test User] mégots\n[cmm-waste:cigarette_butt,broken_glass]",
    });
    expect(invalidateSnapshotsMock).toHaveBeenCalledWith([
      "api/actions",
      "api/actions/map",
    ]);
    expect(revalidateTagMock).toHaveBeenCalledWith("spots-map", "max");
    expect(trackSpotCreatedMock).toHaveBeenCalledWith(expect.anything(), {
      userId: "user-1",
      spotId: "spot-1",
    });
    expect(trackServerEventMock).toHaveBeenCalled();
  });

  it("never persists a waste marker for a clean place", async () => {
    const created = {
      id: "clean-place-1",
      created_at: "2026-08-24T10:00:00Z",
      created_by_clerk_id: "user-1",
      user_id: "user-1",
      label: "Place propre",
      spot_type: "clean_place",
      latitude: null,
      longitude: null,
      status: "new",
      notes: "[spot-by:Test User] Note manuelle",
    };
    const singleMock = vi.fn().mockResolvedValue({ data: created, error: null });
    const selectMock = vi.fn().mockReturnValue({ single: singleMock });
    const insertMock = vi.fn().mockReturnValue({ select: selectMock });
    const supabase = {
      from: vi.fn(() => ({ insert: insertMock })),
    };

    const { createSignalement } = await import("./create-signalement");
    await createSignalement(supabase as never, {
      userId: "user-1",
      type: "clean_place",
      label: "Place propre",
      latitude: 48.8566,
      longitude: 2.3522,
      notes: "Note manuelle\n[cmm-waste:plastic,broken_glass]",
      actorName: "Test User",
      consentGranted: false,
    });

    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        spot_type: "clean_place",
        notes: "[spot-by:Test User] Note manuelle",
      }),
    );
    expect(insertMock.mock.calls[0]?.[0]?.notes).not.toContain("cmm-waste");
  });

  it("persists a declared clean-place area and its optional observation date", async () => {
    const singleMock = vi.fn().mockResolvedValue({ data: { id: "clean-area-1" }, error: null });
    const selectMock = vi.fn().mockReturnValue({ single: singleMock });
    const insertMock = vi.fn().mockReturnValue({ select: selectMock });
    const supabase = { from: vi.fn(() => ({ insert: insertMock })) };
    const { createSignalement } = await import("./create-signalement");

    await createSignalement(supabase as never, {
      userId: "user-1",
      type: "clean_place",
      label: "Jardin partagé",
      geometry: { kind: "polygon", coordinates: [[48.85, 2.35], [48.86, 2.35], [48.86, 2.36]] },
      observedAt: "2026-10-12",
      creationRequestId: "clean-place-request-1234",
      actorName: "Test User",
      consentGranted: false,
    });

    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({
      spot_type: "clean_place",
      latitude: null,
      longitude: null,
      observed_at: "2026-10-12",
      derived_geometry_kind: "polygon",
      geometry_source: "manual",
      geometry_confidence: 1,
      creation_request_id: "clean-place-request-1234",
      derived_geometry_geojson: JSON.stringify({ type: "Polygon", coordinates: [[[2.35, 48.85], [2.35, 48.86], [2.36, 48.86], [2.35, 48.85]]] }),
    }));
  });

  it("requires coordinates for every Trash Spotter observation", async () => {
    const { createSignalement, SignalementCreationValidationError } = await import(
      "./create-signalement"
    );

    await expect(
      createSignalement({} as never, {
        userId: "user-1",
        type: "clean_place",
        label: "Place propre",
        actorName: "Test User",
        consentGranted: false,
      }),
    ).rejects.toBeInstanceOf(SignalementCreationValidationError);
  });
});
