import { describe, expect, it } from "vitest";
import type { ActionMapItem } from "../../lib/actions/types";
import {
  ACTION_POLLUTION_COLOR_THRESHOLDS,
  AVAILABLE_INFRASTRUCTURE_CATEGORIES,
  DEFAULT_VISIBLE_CATEGORIES,
  INFRASTRUCTURE_CATEGORY_REGISTRY,
  UNAVAILABLE_INFRASTRUCTURE_CATEGORIES,
  classifyPollutionColor,
  deriveMarkerCategories,
  isVisibleWithCategoryFilter,
  resolveInfrastructureEmoji,
  resolveInfrastructureNeed,
  resolveDynamicColor,
  resolveActionCollectionColorExclusion,
  resolveActionColorReason,
  ACTION_COLOR_REASON_LABELS,
} from "./map-marker-categories";
import type { PollutionScoreReferences } from "@/lib/actions/pollution/pollution-score";

const references: PollutionScoreReferences = {
  global: {
    wastePerVolunteer: 20,
    buttsPerVolunteer: 2_000,
    wasteSourceCount: 1,
    buttsSourceCount: 1,
  },
};

function buildItem(partial: Partial<ActionMapItem>): ActionMapItem {
  return {
    id: "action-1",
    action_date: "2026-08-25",
    location_label: "Lieu test",
    latitude: 48.85,
    longitude: 2.35,
    waste_kg: 0,
    cigarette_butts: 0,
    volunteers_count: 1,
    duration_minutes: 60,
    status: "approved",
    record_type: "action",
    source: "actions",
    ...partial,
  };
}

describe("map marker categories", () => {
  it("shows all categories by default for exhaustive map", () => {
    expect(Object.values(DEFAULT_VISIBLE_CATEGORIES).every(Boolean)).toBe(true);
  });

  it("uses the global V2 reference and the maximum component score", () => {
    expect(
      classifyPollutionColor(
        buildItem({ waste_kg: 16, cigarette_butts: 1_500 }),
        references,
        { displayMode: "observed" },
      ),
    ).toBe("violet");
    expect(
      resolveInfrastructureNeed(
        buildItem({ waste_kg: 16, cigarette_butts: 0 }),
        references,
      ),
    ).toBe("bin");
    expect(
      resolveInfrastructureNeed(
        buildItem({ waste_kg: 0, cigarette_butts: 1_500 }),
        references,
      ),
    ).toBe("ashtray");
    expect(
      resolveInfrastructureEmoji(
        buildItem({ waste_kg: 18, cigarette_butts: 1_800 }),
        references,
      ),
    ).toBe("💰");
  });

  it("keeps estimated infrastructure needs separate from pollution-color categories", () => {
    const categories = deriveMarkerCategories(
      buildItem({ waste_kg: 16, cigarette_butts: 1_500 }),
      references,
      { scoreMethod: "waste", displayMode: "observed" },
    );

    expect(categories).toContain("violet");
    expect(categories).toContain("combo");
    expect(AVAILABLE_INFRASTRUCTURE_CATEGORIES.map(({ value }) => value)).toEqual([
      "bin",
      "ashtray",
      "combo",
    ]);
    expect(UNAVAILABLE_INFRASTRUCTURE_CATEGORIES.map(({ id }) => id)).toEqual([
      "explicit_reports",
      "registered_bins",
      "registered_ashtrays",
    ]);
    const registeredBins = UNAVAILABLE_INFRASTRUCTURE_CATEGORIES.find(({ id }) => id === "registered_bins");
    expect(registeredBins?.source).toBe("paris_data_pvp");
    expect(registeredBins?.available).toBe(false);
    expect(registeredBins?.reason).toContain("lib_classe est nul");
    expect(INFRASTRUCTURE_CATEGORY_REGISTRY.every(({ source }) => source.length > 0)).toBe(true);
  });

  it("does not infer infrastructure from missing measurements or non-action records", () => {
    expect(resolveInfrastructureNeed(buildItem({ waste_kg: null, cigarette_butts: null }), references)).toBeNull();
    expect(resolveInfrastructureNeed(buildItem({ record_type: "clean_place" }), references)).toBeNull();
    expect(resolveInfrastructureNeed(buildItem({ record_type: "other", source: "trash_spotter" }), references)).toBeNull();
  });

  it.each([
    [null, null, "measurements_missing"],
    [0, null, "zero_collection"],
    [null, 0, "zero_collection"],
    [0, 0, "zero_collection"],
  ] as const)("keeps collection %s / %s unclassified (%s)", (waste_kg, cigarette_butts, reason) => {
    const item = buildItem({ waste_kg, cigarette_butts });
    expect(resolveActionCollectionColorExclusion(item)).toBe(reason);
    expect(classifyPollutionColor(item, references, { displayMode: "observed" })).toBe("unavailable");
    expect(classifyPollutionColor(item, references, { displayMode: "projected_today" })).toBe("unavailable");
  });

  it("does not exclude a positive measurement even if its score rounds to zero", () => {
    const item = buildItem({ waste_kg: 0.001, cigarette_butts: null });
    expect(resolveActionCollectionColorExclusion(item)).toBeNull();
    expect(classifyPollutionColor(item, references, { displayMode: "observed" })).toBe("blue");
  });

  it("keeps loading distinct from absent references and explicit collection exclusions", () => {
    const positive = buildItem({ waste_kg: 0.001, cigarette_butts: null });
    expect(resolveActionColorReason(positive, null, { referencesLoading: true })).toBe("loading");
    expect(deriveMarkerCategories(positive, null, { referencesLoading: true })).toEqual([]);
    expect(isVisibleWithCategoryFilter(positive, { ...DEFAULT_VISIBLE_CATEGORIES, unavailable: false }, null, { referencesLoading: true })).toBe(true);
    expect(resolveActionColorReason(buildItem({ waste_kg: 0, cigarette_butts: null }), null, { referencesLoading: true })).toBe("zero_collection");
    expect(resolveActionColorReason(positive)).toBe("reference_unavailable");
    expect(ACTION_COLOR_REASON_LABELS.measurements_missing).toBe("Mesures absentes");
    expect(ACTION_COLOR_REASON_LABELS.zero_collection).toBe("Collecte nulle déclarée");
    expect(ACTION_COLOR_REASON_LABELS.reference_unavailable).toBe("Référence indisponible");
  });

  it("keeps missing method components unavailable without changing collection measurements", () => {
    const item = buildItem({ waste_kg: 2, cigarette_butts: null });
    expect(resolveActionColorReason(item, references, { scoreMethod: "average" })).toBe("method_data_unavailable");
    expect(resolveActionColorReason(item, references, { scoreMethod: "butts" })).toBe("method_data_unavailable");
    expect(resolveActionColorReason(item, references, { scoreMethod: "waste" })).toBeNull();
    expect(resolveActionColorReason(item, references, { scoreMethod: "maximum" })).toBeNull();
    expect(resolveActionColorReason(item, null, { scoreMethod: "average", referencesLoading: true })).toBe("method_data_unavailable");
  });

  it("keeps a missing V2 reference explicitly unavailable", () => {
    expect(classifyPollutionColor(buildItem({ waste_kg: 20 }))).toBe("unavailable");
    expect(deriveMarkerCategories(buildItem({ waste_kg: 20 }))).toContain("unavailable");
    expect(resolveInfrastructureNeed(buildItem({ waste_kg: 20 }))).toBeNull();
  });

  it("keeps the score scope and display mode matrix on the same resolver", () => {
    const item = buildItem({
      action_date: "2026-01-01",
      waste_kg: 20,
      cigarette_butts: 800,
      contract: {
        type: "action",
        id: "action-1",
        status: "approved",
        source: "actions",
        dates: { observedAt: "2026-01-01" },
        location: { regionCode: "99" },
        metadata: {
          wasteKg: 20,
          cigaretteButts: 800,
          volunteersCount: 1,
        },
      } as never,
    });

    for (const scoreScope of ["global", "region"] as const) {
      for (const displayMode of ["observed", "projected_today"] as const) {
        const category = classifyPollutionColor(item, references, {
          scoreScope,
          displayMode,
          now: "2026-09-17",
        });

        if (scoreScope === "region") {
          expect(category).toBe("unavailable");
        } else if (displayMode === "projected_today") {
          expect(category).toBe("unavailable");
        } else {
          expect(category).not.toBe("unavailable");
          expect(["orange", "red", "violet", "black"]).toContain(category);
        }
      }
    }
  });

  it("keeps the observed RED/VIOLET boundary explicit", () => {
    expect(
      classifyPollutionColor(
        buildItem({ waste_kg: 12, cigarette_butts: 0 }),
        references,
        { displayMode: "observed" },
      ),
    ).toBe("red");
    expect(
      classifyPollutionColor(
        buildItem({ waste_kg: 16, cigarette_butts: 0 }),
        references,
        { displayMode: "observed" },
      ),
    ).toBe("violet");
    expect(ACTION_POLLUTION_COLOR_THRESHOLDS.RED).toBe(60);
    expect(ACTION_POLLUTION_COLOR_THRESHOLDS.VIOLET).toBe(80);
  });

  it("applies visibility filters to derived pollution categories", () => {
    const item = buildItem({ waste_kg: 16, cigarette_butts: 0 });
    expect(isVisibleWithCategoryFilter(item, DEFAULT_VISIBLE_CATEGORIES, references)).toBe(true);
    expect(
      isVisibleWithCategoryFilter(
        item,
        {
          ...DEFAULT_VISIBLE_CATEGORIES,
          orange: false,
          red: false,
          violet: false,
          black: false,
          blue: false,
          green: false,
          bin: false,
        },
        references,
      ),
    ).toBe(false);
  });

  it("keeps green exclusive to explicit clean places", () => {
    expect(
      classifyPollutionColor(
        buildItem({ record_type: "clean_place", waste_kg: 1 }),
        references,
      ),
    ).toBe("green");
    expect(
      resolveDynamicColor(ACTION_POLLUTION_COLOR_THRESHOLDS.BLACK),
    ).toContain("0%, 8%");
  });

  it("keeps the pre-77 score population independent from duration", () => {
    expect(
      deriveMarkerCategories(
        buildItem({ duration_minutes: 0, waste_kg: 20 }),
        references,
        { displayMode: "observed" },
      ),
    ).toEqual(["black", "bin"]);
  });
});
