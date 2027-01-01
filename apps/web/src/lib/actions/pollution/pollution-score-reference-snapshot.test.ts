import { describe, expect, it, vi } from "vitest";
import {
  buildPollutionScoreReferenceSnapshot,
  MAP_POLLUTION_REFERENCES_VERSION,
  loadPollutionScoreReferencesForMap,
  runPollutionScoreReferencesJob,
} from "./pollution-score-reference-snapshot";
import { POLLUTION_SCORE_REFERENCE_FORMULA_VERSION } from "@/lib/impact/scientific-projection-versions";

const global = {
  wastePerVolunteer: 12,
  buttsPerVolunteer: 345,
  wasteSourceCount: 7,
  buttsSourceCount: 6,
};
const region = {
  countryCode: "FR",
  regionCode: "01",
  regionName: "Ain",
  wastePerVolunteer: 10,
  buttsPerVolunteer: 300,
  wasteSourceCount: 2,
  buttsSourceCount: 2,
  eligibleActionCount: 2,
};
const references = {
  global,
  regionalReferences: { "FR:01": region },
  formulaVersion: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
};

function snapshot(date = "2026-09-07") {
  return {
    id: `map-pollution-score-references:${date}`,
    snapshotKey: "map-pollution-score-references",
    snapshotDate: date,
    generatedAt: `${date}T03:00:00.000Z`,
    version: MAP_POLLUTION_REFERENCES_VERSION,
    title: "Référence hebdomadaire du score pollution",
    payload: {
      references: { global, regions: references.regionalReferences },
      formulaVersion: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
      source: "action_pollution_score_references_v3" as const,
      weekStart: date,
    },
    meta: {},
  };
}

describe("pollution score reference snapshot V2", () => {
  it("captures once and reuses the same weekly V2 snapshot", async () => {
    const loadReferences = vi.fn(async () => references);
    const writeSnapshot = vi.fn(async () => undefined);
    const first = await runPollutionScoreReferencesJob({
      now: new Date("2026-09-08T10:00:00.000Z"),
      loadReferences,
      readSnapshot: async () => null,
      writeSnapshot,
    });
    const second = await runPollutionScoreReferencesJob({
      now: new Date("2026-09-08T11:00:00.000Z"),
      loadReferences,
      readSnapshot: async () => first.snapshot,
      writeSnapshot,
    });

    expect(first.status).toBe("captured");
    expect(second.status).toBe("reused");
    expect(loadReferences).toHaveBeenCalledOnce();
    expect(writeSnapshot).toHaveBeenCalledOnce();
    expect(first.snapshot.snapshotDate).toBe("2026-09-07");
    expect(first.snapshot.version).toBe(MAP_POLLUTION_REFERENCES_VERSION);
    expect(first.snapshot.payload.source).toBe("action_pollution_score_references_v3");
    expect(first.snapshot.payload.references).toEqual({
      global,
      regions: references.regionalReferences,
    });
    expect(first.snapshot.meta.population).toBe(
      "status=approved AND moderation_visibility=visible",
    );
  });

  it("persists only calibration references, never per-action scores, colors or projections", () => {
    const snapshot = buildPollutionScoreReferenceSnapshot({
      now: new Date("2026-09-14T03:20:00.000Z"),
      references,
    });

    expect(snapshot.payload).toEqual({
      references: { global, regions: references.regionalReferences },
      formulaVersion: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
      source: "action_pollution_score_references_v3",
      weekStart: "2026-09-14",
    });
    expect(JSON.stringify(snapshot.payload)).not.toMatch(/"(?:actionId|score|color|projection)"/i);
  });

  it("uses the V2 RPC fallback when the weekly snapshot is missing", async () => {
    const result = await loadPollutionScoreReferencesForMap({
      readSnapshot: async () => null,
      loadFallback: async () => references,
    });

    expect(result).toEqual({
      references,
      source: "rpc_fallback",
      snapshotDate: null,
      generatedAt: null,
      warning: "Référence hebdomadaire indisponible : fallback RPC V2 utilisé.",
    });
  });

  it("reads one valid V6 payload and exposes global and region references", async () => {
    const loadFallback = vi.fn();
    const result = await loadPollutionScoreReferencesForMap({
      readSnapshot: async () => snapshot(),
      loadFallback,
    });

    expect(result.source).toBe("weekly_snapshot");
    expect(result.references).toEqual({
      global,
      regionalReferences: references.regionalReferences,
      formulaVersion: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
    });
    expect(loadFallback).not.toHaveBeenCalled();
  });

  it("does not reuse a prior payload from the superseded V5 population", async () => {
    const loadFallback = vi.fn(async () => references);
    const legacySnapshot = {
      ...snapshot(),
      version: "map-pollution-score-references-2026.09-v5-authorized-per-volunteer",
      payload: {
        ...snapshot().payload,
        references: { global },
      },
    };

    const result = await loadPollutionScoreReferencesForMap({
      readSnapshot: async () => legacySnapshot as never,
      loadFallback,
    });

    expect(result.source).toBe("rpc_fallback");
    expect(result.references).toEqual(references);
    expect(loadFallback).toHaveBeenCalledOnce();
  });

  it("keeps the map score unavailable when neither V2 source is valid", async () => {
    const result = await loadPollutionScoreReferencesForMap({
      readSnapshot: async () => null,
      loadFallback: async () => null,
    });

    expect(result.references).toBeNull();
    expect(result.warning).toContain("indisponible");
  });

  it("does not write an invalid weekly snapshot", async () => {
    const writeSnapshot = vi.fn(async () => undefined);

    await expect(
      runPollutionScoreReferencesJob({
        now: new Date("2026-09-08T10:00:00.000Z"),
        loadReferences: async () => null,
        readSnapshot: async () => null,
        writeSnapshot,
      }),
    ).rejects.toThrow("Aucune référence globale V3 valide");
    expect(writeSnapshot).not.toHaveBeenCalled();
  });

  it("échoue si une écriture ignorée ne laisse aucune référence persistante relisible", async () => {
    const writeSnapshot = vi.fn(async () => "ignored_older");

    await expect(
      runPollutionScoreReferencesJob({
        now: new Date("2026-09-08T10:00:00.000Z"),
        loadReferences: async () => references,
        readSnapshot: async () => null,
        writeSnapshot,
      }),
    ).rejects.toMatchObject({
      name: "PublicSurfaceSnapshotWriteConflictError",
      code: "PUBLIC_SURFACE_SNAPSHOT_WRITE_CONFLICT",
    });
  });
});
