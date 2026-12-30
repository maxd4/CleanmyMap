import { describe, expect, it } from "vitest";
import { buildActionDataContract } from "@/lib/actions/data-contract";
import {
  buildTerritorialIndicators,
  filterTerritorialIndicatorsForMandates,
  projectTerritorialIndicatorsCsv,
} from "./territorial-indicators";

const PERIOD = { start: "2026-01-01", end: "2026-12-31" };

function action(
  id: string,
  fields: Partial<{
    status: "pending" | "approved" | "rejected" | "cancelled";
    phase: "pre_action" | "post_action_draft" | "post_action_complete";
    coordinates: [number, number][];
    latitude: number | null;
    longitude: number | null;
    wasteKg: number | null;
    volunteersCount: number | null;
    actionContext: "citizen" | "company" | "school" | null;
    origin: "manual" | "gpx_import" | "gps_tracking" | "reference" | "routed" | "estimated_route" | "estimated_area" | "fallback_point";
    equipmentInventory: Record<string, number | boolean> | null;
  }> = {},
  programId?: string | null,
  qualifiedTerritoryCode?: string | null,
){
  const coordinates = fields.coordinates ?? [];
  const contract = buildActionDataContract({
    id,
    type: "action",
    status: fields.status ?? "approved",
    source: "web_form",
    observedAt: "2026-02-01",
    locationLabel: "",
    latitude: fields.latitude ?? coordinates[0]?.[0] ?? null,
    longitude: fields.longitude ?? coordinates[0]?.[1] ?? null,
    wasteKg: fields.wasteKg ?? null,
    volunteersCount: fields.volunteersCount ?? null,
    actionContext: fields.actionContext ?? null,
    actionPhase: fields.phase ?? "post_action_complete",
    geometrySource: fields.origin ?? "manual",
    ...(coordinates.length > 1 ? {
      derivedGeometryKind: "polyline" as const,
      derivedGeometryGeoJson: JSON.stringify({
        type: "LineString",
        coordinates: coordinates.map(([lat, lng]) => [lng, lat]),
      }),
    } : {}),
    ...(fields.equipmentInventory ? { preparationData: { equipmentInventory: fields.equipmentInventory } } : {}),
  });
  return { contract, programId, qualifiedTerritoryCode };
}

describe("territorial indicators", () => {
  it("proves a crossing from Paris Data contours and counts it once in the parent", () => {
    const crossing = action("crossing", {
      coordinates: [[48.862, 2.34], [48.862, 2.37]],
      wasteKg: 4,
      volunteersCount: 3,
    });
    const result = buildTerritorialIndicators({ actions: [crossing], period: PERIOD });
    expect(result.actions[0]).toMatchObject({
      primaryTerritory: "FR-75-75101",
      territoryProof: "boundary_verified",
    });
    expect(result.actions[0]?.intersectedTerritories.length).toBeGreaterThanOrEqual(2);
    expect(result.territories.find((item) => item.territoryCode === "FR-PARIS")?.totals.actionCount).toBe(1);
    expect(result.territories.filter((item) => item.territoryCode !== "FR-PARIS").length).toBeGreaterThanOrEqual(2);
  });

  it("keeps missing values distinct from zero and leaves unqualified actions unassigned", () => {
    const missing = action("missing", { coordinates: [[48.862, 2.34]], wasteKg: null });
    const zero = action("zero", { coordinates: [[48.862, 2.34]], wasteKg: 0 });
    const unknown = action("unknown");
    const result = buildTerritorialIndicators({ actions: [missing, zero, unknown], period: PERIOD });
    const paris = result.territories.find((item) => item.territoryCode === "FR-PARIS");
    expect(paris?.totals).toMatchObject({ actionCount: 2, wasteKg: 0, wasteKgKnownActions: 1, wasteKgCoverage: 0.5 });
    expect(result.actions.find((item) => item.actionId === "unknown")).toMatchObject({
      primaryTerritory: null,
      intersectedTerritories: [],
      territoryProof: "unqualified",
    });
  });

  it("keeps global citizen activity separate from an empty program", () => {
    const citizen = action("citizen", { coordinates: [[48.862, 2.34]], actionContext: "citizen", volunteersCount: 2 });
    const result = buildTerritorialIndicators({ actions: [citizen], period: PERIOD, programId: "program-empty" });
    expect(result.globalCitizenActivity).toMatchObject({ actionCount: 1, declaredParticipations: 2 });
    expect(result.programActivity).toMatchObject({ actionCount: 0, declaredParticipations: null, wasteKg: null });
  });

  it("uses the same aggregate values and provenance in structured output and CSV", () => {
    const item = action("scheduled", {
      coordinates: [[48.862, 2.34]],
      status: "pending",
      phase: "pre_action",
      wasteKg: 0,
      equipmentInventory: { grabbers: 2 },
    });
    const result = buildTerritorialIndicators({ actions: [item], period: PERIOD });
    const aggregate = result.territories.find((territory) => territory.territoryCode === "FR-PARIS");
    const csv = projectTerritorialIndicatorsCsv(result);
    expect(aggregate?.totals).toMatchObject({ scheduledActions: 1, wasteKg: 0, materialConfirmedActions: 1 });
    expect(csv).toContain("FR-PARIS,FR-PARIS,2026-01-01,2026-12-31,canonical_action_contract,anchor_only,1,0,0,,0,1,1,1");
  });

  it("rejects missing and non-matching mandates without falling back to global totals", () => {
    const result = buildTerritorialIndicators({
      actions: [action("a", { coordinates: [[48.862, 2.34]], wasteKg: 9 })],
      period: PERIOD,
    });
    expect(filterTerritorialIndicatorsForMandates(result, "FR-75-75102", null)).toEqual({ ok: false, status: 403, indicators: null });
    expect(filterTerritorialIndicatorsForMandates(result, "FR-75-75102", [
      { territoryType: "paris_arrondissement", territoryCode: "1" },
    ])).toEqual({ ok: false, status: 403, indicators: null });
    const granted = filterTerritorialIndicatorsForMandates(result, "FR-75-75101", [
      { territoryType: "paris_arrondissement", territoryCode: "1" },
    ]);
    expect(granted.ok).toBe(true);
    if (granted.ok) expect(granted.indicators.territories.map((item) => item.territoryCode)).toEqual(["FR-75-75101"]);
  });
});
