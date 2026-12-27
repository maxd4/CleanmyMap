import { beforeEach, describe, expect, it, vi } from "vitest";

const upsertLocalRecordsMock = vi.hoisted(() => vi.fn());
const readSignalementForModerationMock = vi.hoisted(() => vi.fn());
const runSingleActionQueryMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/data/local-store", () => ({
  LOCAL_DB_FILES: { validated: "validated.json" },
  upsertLocalRecords: upsertLocalRecordsMock,
}));

vi.mock("@/lib/admin/moderation/signalement-moderation", () => ({
  readSignalementForModeration: readSignalementForModerationMock,
}));
vi.mock("@/lib/actions/query", () => ({
  runSingleActionQuery: runSingleActionQueryMock,
}));

describe("validated signalement local sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("copies the canonical action projection with measured values and provenance", async () => {
    runSingleActionQueryMock.mockResolvedValue({
      id: "action-1",
      created_at: "2026-08-25T10:00:00Z",
      action_date: "2026-08-24",
      actor_name: "Collectif test",
      location_label: "Quai de test",
      latitude: 48.85,
      longitude: 2.35,
      waste_kg: 4.5,
      cigarette_butts: 20,
      volunteers_count: 3,
      duration_minutes: null,
      notes: "note",
      status: "cleaned",
    });

    const { copyValidatedActionToLocalStore } = await import("./local-sync");
    await expect(copyValidatedActionToLocalStore({} as never, "action-1", "admin-1"))
      .resolves.toEqual({ source: "actions", copied: true });

    expect(upsertLocalRecordsMock).toHaveBeenCalledWith(
      "validated.json",
      [expect.objectContaining({
        id: "validated-action-action-1",
        status: "pending",
        source: "admin_validation",
        title: "Collectif test",
        metrics: expect.objectContaining({ durationMinutes: 0 }),
        map: { displayable: true, lat: 48.85, lon: 2.35 },
        trace: expect.objectContaining({ externalId: "action-1", validatedBy: "admin-1" }),
      })],
    );
  });

  it("falls back to a legacy submission and refuses absent legacy records", async () => {
    runSingleActionQueryMock.mockResolvedValue(null);
    const legacyQuery = {
      select: vi.fn(() => legacyQuery),
      eq: vi.fn(() => legacyQuery),
      maybeSingle: vi.fn(),
    };
    const supabase = { from: vi.fn(() => legacyQuery) };

    legacyQuery.maybeSingle.mockResolvedValueOnce({
      data: {
        id: "legacy-1",
        created_at: "2026-08-25T10:00:00Z",
        nom: null,
        adresse: "Rue legacy",
        date: null,
        lat: 48.8,
        lon: null,
        dechets_kg: null,
        megots: null,
        benevoles: null,
        temps_min: null,
        commentaire: null,
        status: "pending",
        est_propre: false,
      },
      error: null,
    });
    const { copyValidatedActionToLocalStore } = await import("./local-sync");
    await expect(copyValidatedActionToLocalStore(supabase as never, "legacy-1", "admin-1"))
      .resolves.toEqual({ source: "submissions", copied: true });
    expect(upsertLocalRecordsMock).toHaveBeenCalledWith(
      "validated.json",
      [expect.objectContaining({
        id: "validated-submission-legacy-1",
        status: "pending",
        map: { displayable: false, lat: null, lon: null },
        metrics: expect.objectContaining({ volunteersCount: 0, durationMinutes: 0 }),
      })],
    );

    legacyQuery.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: "missing" } });
    await expect(copyValidatedActionToLocalStore(supabase as never, "missing", "admin-1"))
      .resolves.toEqual({ source: "submissions", copied: false });
    expect(upsertLocalRecordsMock).toHaveBeenCalledTimes(1);
  });

  it("does not write a missing moderated spot and maps pending statuses", async () => {
    const { copyValidatedSpotToLocalStore } = await import("./local-sync");
    readSignalementForModerationMock.mockResolvedValueOnce(null);
    await expect(copyValidatedSpotToLocalStore({} as never, "missing", "admin-1"))
      .resolves.toBe(false);

    readSignalementForModerationMock.mockResolvedValueOnce({
      id: "spot-1",
      label: "Spot en attente",
      latitude: null,
      longitude: null,
      status: "pending",
      spot_type: null,
      notes: null,
      sourceTable: "trash_spotter_spots",
      validated_at: null,
    });
    await expect(copyValidatedSpotToLocalStore({} as never, "spot-1", "admin-1"))
      .resolves.toBe(true);
    expect(upsertLocalRecordsMock).toHaveBeenCalledWith(
      "validated.json",
      [expect.objectContaining({
        id: "validated-spot-spot-1",
        status: "pending",
        recordType: "other",
        map: { displayable: false, lat: null, lon: null },
      })],
    );
  });

  const canonicalRow = (spotType?: string | null) => ({
    id: "canonical-1",
    created_at: "2026-08-25T10:00:00Z",
    created_by_clerk_id: "user-1",
    label: "Zone propre",
    observed_at: spotType === "clean_place" ? "2026-08-20" : null,
    derived_geometry_kind: spotType === "clean_place" ? "polygon" as const : null,
    derived_geometry_geojson: spotType === "clean_place" ? "{\"type\":\"Polygon\"}" : null,
    geometry_confidence: spotType === "clean_place" ? 0.72 : null,
    geometry_source: spotType === "clean_place" ? "reference" as const : null,
    latitude: 48.85,
    longitude: 2.35,
    status: "validated",
    notes: "note",
    sourceTable: "trash_spotter_spots",
    ...(spotType === undefined ? {} : { spot_type: spotType }),
    waste_type: null,
    validated_at: "2026-08-25T11:00:00Z",
    cleaned_at: null,
  });

  async function copyCanonicalRow(row: ReturnType<typeof canonicalRow>) {
    readSignalementForModerationMock.mockResolvedValueOnce(row);

    const { copyValidatedSpotToLocalStore } = await import("./local-sync");
    const copied = await copyValidatedSpotToLocalStore(
      {} as never,
      "canonical-1",
      "admin-1",
    );

    expect(copied).toBe(true);
    expect(readSignalementForModerationMock).toHaveBeenCalledWith(
      expect.anything(),
      "canonical-1",
    );
    expect(upsertLocalRecordsMock).toHaveBeenCalledWith(
      "validated.json",
      [expect.any(Object)],
    );

    return upsertLocalRecordsMock.mock.calls[0]?.[1][0];
  }

  it("keeps clean_place and canonical provenance when copying a clean place", async () => {
    const record = await copyCanonicalRow(canonicalRow("clean_place"));

    expect(record).toMatchObject({
      id: "validated-spot-canonical-1",
      recordType: "clean_place",
      status: "validated",
      eventDate: "2026-08-20",
      geometryKind: "polygon",
      geometryGeoJson: "{\"type\":\"Polygon\"}",
      geometryConfidence: 0.72,
      geometrySource: "reference",
      location: {
        latitude: 48.85,
        longitude: 2.35,
      },
      trace: {
        externalId: "canonical-1",
        originTable: "trash_spotter_spots",
        validatedAt: "2026-08-25T11:00:00Z",
      },
    });
  });

  it("normalizes a canonical spot to other while preserving its identity and provenance", async () => {
    const record = await copyCanonicalRow(canonicalRow("spot"));

    expect(record).toMatchObject({
      id: "validated-spot-canonical-1",
      recordType: "other",
      status: "validated",
      location: {
        latitude: 48.85,
        longitude: 2.35,
      },
      trace: {
        externalId: "canonical-1",
        originTable: "trash_spotter_spots",
        validatedAt: "2026-08-25T11:00:00Z",
      },
    });
  });

  it.each(["unknown", null, undefined])(
    "normalizes an absent or unknown spot_type (%s) to other",
    async (spotType) => {
      const record = await copyCanonicalRow(canonicalRow(spotType));

      expect(record).toMatchObject({
        recordType: "other",
        trace: { originTable: "trash_spotter_spots" },
      });
    },
  );
});
