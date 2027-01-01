import { describe, expect, it } from "vitest";
import type { ActionMapItem } from "@/lib/actions/types";
import type { PollutionScoreReferences } from "@/lib/actions/pollution/pollution-score";
import { buildActionDataContract, toActionMapItem } from "@/lib/actions/data-contract";
import {
  resolveShapeLayerFitPositions,
  resolveShapeLayerScoreModel,
} from "./map-layers-shape-item-model";

const references: PollutionScoreReferences = {
  global: {
    wastePerVolunteer: 1_000,
    buttsPerVolunteer: 1_000,
    wasteSourceCount: 3,
    buttsSourceCount: 3,
  },
};

function item(wasteKg: number | null, cigaretteButts: number | null): ActionMapItem {
  return toActionMapItem(buildActionDataContract({
    id: "shape-action",
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: "2026-01-01T00:00:00.000Z",
    locationLabel: "Lieu test",
    latitude: 48.85,
    longitude: 2.35,
    wasteKg,
    cigaretteButts,
    volunteersCount: 1,
    durationMinutes: 30,
    actionPhase: "post_action_complete",
  }), undefined, undefined);
}

function tooltipReading(action: ActionMapItem, loading: boolean) {
  return resolveShapeLayerScoreModel({
    item: action,
    geometry: { confidence: 1 } as never,
    currentPlaceStateViews: [],
    displayMode: "observed",
    scoreScope: "global",
    scoreMethod: "maximum",
    basemapMode: "light",
    references: loading ? null : references,
    referencesLoading: loading,
    now: new Date("2026-01-02T00:00:00.000Z"),
  }).actionTooltipReading;
}

describe("shape layer geometry framing", () => {
  it("flattens every observed line when multiline positions are the canonical geometry", () => {
    expect(resolveShapeLayerFitPositions({
      positions: [],
      multiLinePositions: [
        [[48.85, 2.35], [48.86, 2.36]],
        [[48.87, 2.37], [48.88, 2.38]],
      ],
    })).toEqual([
      [48.85, 2.35], [48.86, 2.36], [48.87, 2.37], [48.88, 2.38],
    ]);
  });

  it("keeps the primary polygon/polyline framing when positions are available", () => {
    const positions: [number, number][] = [[48.85, 2.35], [48.86, 2.36]];
    expect(resolveShapeLayerFitPositions({
      positions,
      multiLinePositions: [[[49, 3], [49.1, 3.1]]],
    })).toBe(positions);
  });
});

describe("shape layer score availability", () => {
  it.each([
    [0, 0],
    [0, null],
    [null, null],
  ] as const)("shows a definitive unavailable state for %s / %s", (wasteKg, cigaretteButts) => {
    const reading = tooltipReading(item(wasteKg, cigaretteButts), false);

    expect(reading?.displayedScoreKind).toBe("unavailable");
    expect(reading?.displayedStateLabel).toBe(wasteKg === null && cigaretteButts === null
      ? "Mesures absentes"
      : "Collecte nulle déclarée");
  });

  it("keeps positive measurements in loading state until references arrive", () => {
    const reading = tooltipReading(item(1, null), true);

    expect(reading?.displayedScoreKind).toBe("loading");
    expect(reading?.displayedStateLabel).toBe("Référence en cours de chargement");
  });

  it("keeps a zero collection unavailable while references are loading", () => {
    const reading = tooltipReading(item(0, null), true);

    expect(reading?.displayedScoreKind).toBe("unavailable");
    expect(reading?.displayedStateLabel).toBe("Collecte nulle déclarée");
  });

  it("keeps a positive score rounded to zero classified", () => {
    const reading = tooltipReading(item(0.001, null), false);

    expect(reading?.displayedScore).toBe(0);
    expect(reading?.displayedScoreKind).toBe("measured");
    expect(reading?.displayedStateLabel).toBe("Score de pollution le jour de l’action");
  });
});
