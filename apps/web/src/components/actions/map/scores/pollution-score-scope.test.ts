import { describe, expect, it } from "vitest";
import type { ActionMapItem } from "@/lib/actions/types";
import { buildActionDataContract, toActionMapItem } from "@/lib/actions/data-contract";
import {
  POLLUTION_SCORE_UNAVAILABLE_COLOR,
  resolveActionPollutionScore,
} from "./pollution-score-scope";
import { resolvePointColor } from "../layers/map-layers.shared";
import {
  classifyPollutionColor,
  resolveDynamicColor,
} from "@/components/actions/map-marker-categories";
import type { PollutionScoreReferences } from "@/lib/actions/pollution/pollution-score";
import type { CurrentPlaceState } from "@/lib/actions/pollution/current-place-state";
import { presentActionPollutionProjection } from "@/lib/actions/pollution/revisit-priority";

const references: PollutionScoreReferences = {
  global: {
    wastePerVolunteer: 20,
    buttsPerVolunteer: 400,
    wasteSourceCount: 3,
    buttsSourceCount: 3,
  },
  regionalReferences: {
    "FR:01": {
      countryCode: "FR", regionCode: "01",
      regionName: "Ain",
      wastePerVolunteer: 20,
      buttsPerVolunteer: 400,
      wasteSourceCount: 2,
      buttsSourceCount: 2,
      eligibleActionCount: 2,
    },
    "FR:94": {
      countryCode: "FR", regionCode: "94",
      regionName: "Corse",
      wastePerVolunteer: 40,
      buttsPerVolunteer: 800,
      wasteSourceCount: 2,
      buttsSourceCount: 2,
      eligibleActionCount: 2,
    },
    "FR:11": {
      countryCode: "FR", regionCode: "11",
      regionName: "Corse",
      wastePerVolunteer: null,
      buttsPerVolunteer: 400,
      wasteSourceCount: 0,
      buttsSourceCount: 2,
      eligibleActionCount: 2,
    },
    "FR:04": {
      countryCode: "FR", regionCode: "04",
      regionName: "Guadeloupe",
      wastePerVolunteer: 40,
      buttsPerVolunteer: 800,
      wasteSourceCount: 1,
      buttsSourceCount: 1,
      eligibleActionCount: 1,
    },
  },
};

function buildAction(regionCode?: string | null): ActionMapItem {
  return toActionMapItem(
    buildActionDataContract({
      id: `action-${regionCode ?? "none"}`,
      type: "action",
      status: "approved",
      source: "actions",
      observedAt: "2026-09-13",
      locationLabel: "Lieu test",
      latitude: 48.85,
      longitude: 2.35,
      regionCode,
      regionCountryCode: "FR",
      wasteKg: 40,
      cigaretteButts: 800,
      volunteersCount: 2,
      durationMinutes: 120,
    }),
    undefined,
    references,
  );
}

describe("pollution score scope", () => {
  it("calculates the five public map actions from their measured values", () => {
    const publicActions = [
      { wasteKg: 20, cigaretteButts: 1250, volunteersCount: 10, wasteScore: 100, buttsScore: 40 },
      { wasteKg: null, cigaretteButts: 1875, volunteersCount: 10, wasteScore: null, buttsScore: 60 },
      { wasteKg: 20, cigaretteButts: 6250, volunteersCount: 20, wasteScore: 50, buttsScore: 100 },
      { wasteKg: null, cigaretteButts: 750, volunteersCount: 10, wasteScore: null, buttsScore: 24 },
      { wasteKg: null, cigaretteButts: 3750, volunteersCount: 15, wasteScore: null, buttsScore: 80 },
    ] as const;

    for (const [index, values] of publicActions.entries()) {
      const item = toActionMapItem(
        buildActionDataContract({
          id: `public-map-action-${index + 1}`,
          type: "action",
          status: "approved",
          source: "actions",
          observedAt: "2026-04-01",
          locationLabel: `Action publique ${index + 1}`,
          latitude: 48.85,
          longitude: 2.35,
          wasteKg: values.wasteKg,
          cigaretteButts: values.cigaretteButts,
          volunteersCount: values.volunteersCount,
        }),
      );
      const result = resolveActionPollutionScore(item, {
        global: {
          wastePerVolunteer: 2,
          buttsPerVolunteer: 312.5,
          wasteSourceCount: 2,
          buttsSourceCount: 5,
        },
      }, { displayMode: "observed" });

      expect(item.waste_kg).toBe(values.wasteKg);
      expect(item.cigarette_butts).toBe(values.cigaretteButts);
      expect(item.volunteers_count).toBe(values.volunteersCount);
      expect(result).toMatchObject({
        score: Math.max(values.wasteScore ?? 0, values.buttsScore ?? 0),
        wasteScore: values.wasteScore,
        buttsScore: values.buttsScore,
        availability: "available",
      });
      expect(resolvePointColor(
        item,
        {
          global: {
            wastePerVolunteer: 2,
            buttsPerVolunteer: 312.5,
            wasteSourceCount: 2,
            buttsSourceCount: 5,
          },
        },
        "2026-04-01",
        "observed",
      )).toBe(resolveDynamicColor(result.score ?? 0));
      expect(resolvePointColor(item, null, "2026-04-01", "observed")).not.toBe(
        resolveDynamicColor(result.score ?? 0),
      );
    }
  });

  it.each([[null, null], [0, null], [null, 0], [0, 0]] as const)(
    "aligns point and shape colors with marker categories for %s / %s",
    (wasteKg, cigaretteButts) => {
      const item = toActionMapItem(buildActionDataContract({
        id: "action-unclassified",
        type: "action",
        status: "approved",
        source: "actions",
        observedAt: "2026-09-13",
        locationLabel: "Lieu test",
        latitude: 48.85,
        longitude: 2.35,
        regionCode: "01",
        wasteKg,
        cigaretteButts,
        volunteersCount: 1,
      }));
      for (const scope of ["global", "region"] as const) {
        expect(classifyPollutionColor(item, references, { scoreScope: scope, displayMode: "observed" })).toBe("unavailable");
        expect(resolvePointColor(item, references, "2026-09-13", "observed", null, scope)).toBe(POLLUTION_SCORE_UNAVAILABLE_COLOR);
        expect(resolvePointColor(item, null, "2026-09-13", "observed", null, scope, true)).toBe(POLLUTION_SCORE_UNAVAILABLE_COLOR);
      }
    },
  );

  it("uses the authorized global score and keeps the temporal projection input global", () => {
    const result = resolveActionPollutionScore(buildAction("75"), references, {
      now: "2026-09-13",
    });

    expect(result.source).toBe("global");
    expect(result.historicalScore).toBe(100);
    expect(result.wasteScore).toBe(100);
    expect(result.buttsScore).toBe(100);
  });

  it("keeps all four coloring methods on historical components unless Maximum projection is explicitly selected", () => {
    const mixed = toActionMapItem(buildActionDataContract({
      id: "method-action",
      type: "action",
      status: "approved",
      source: "actions",
      observedAt: "2026-09-13",
      locationLabel: "Lieu méthode",
      latitude: 48.85,
      longitude: 2.35,
      regionCountryCode: "FR",
      regionCode: "01",
      wasteKg: 10,
      cigaretteButts: 200,
      volunteersCount: 2,
      durationMinutes: 45,
    }));
    const historicalWithLaterObservation = {
      source: "observed",
      date: "2026-09-14",
      score: 7,
      scoreKind: "measured",
      stateLabel: "Pollution observée",
    } as CurrentPlaceState;
    const scoreFor = (method: "maximum" | "average" | "butts" | "waste", displayMode: "observed" | "projected_today" = "observed", currentPlaceState: CurrentPlaceState | null = null) =>
      resolveActionPollutionScore(mixed, references, { method, displayMode, currentPlaceState, now: "2026-10-13" });

    const maximum = scoreFor("maximum");
    expect(maximum.score).toBe(maximum.historicalScore);
    expect(maximum.wasteScore).not.toBeNull();
    expect(maximum.buttsScore).not.toBeNull();
    const wasteScore = maximum.wasteScore ?? Number.NaN;
    const buttsScore = maximum.buttsScore ?? Number.NaN;
    expect(scoreFor("average").score).toBe((wasteScore + buttsScore) / 2);
    expect(scoreFor("waste").score).toBe(maximum.wasteScore);
    expect(scoreFor("butts").score).toBe(maximum.buttsScore);
    expect(scoreFor("maximum", "observed", historicalWithLaterObservation).score).toBe(maximum.historicalScore);
    expect(scoreFor("maximum", "projected_today", historicalWithLaterObservation).score).toBe(7);

    const missingWaste = toActionMapItem(buildActionDataContract({
      id: "method-missing-waste", type: "action", status: "approved", source: "actions",
      observedAt: "2026-09-13", locationLabel: "Lieu méthode", latitude: 48.85, longitude: 2.35,
      wasteKg: null, cigaretteButts: 200, volunteersCount: 2, durationMinutes: 45,
    }));
    expect(resolveActionPollutionScore(missingWaste, references, { method: "average", displayMode: "observed" }).score).toBeNull();
    expect(resolveActionPollutionScore(missingWaste, references, { method: "butts", displayMode: "observed" }).score).not.toBeNull();
  });

  it("keeps an unknown region explicitly unavailable", () => {
    const result = resolveActionPollutionScore(buildAction("99"), references, {
      scope: "region",
    });

    expect(result.score).toBeNull();
    expect(result.availability).toBe("region_unavailable");
    expect(
      resolvePointColor(
        buildAction("99"),
        references,
        new Date(),
        "projected_today",
        null,
        "region",
      ),
    ).toBe(POLLUTION_SCORE_UNAVAILABLE_COLOR);
  });

  it("uses distinct relative references without changing the global score", () => {
    const globalWithRegions = resolveActionPollutionScore(buildAction("01"), references, {
      now: "2026-09-13",
    });
    const globalWithoutRegions = resolveActionPollutionScore(
      buildAction("01"),
      { global: references.global },
      { now: "2026-09-13" },
    );
    const ain = resolveActionPollutionScore(buildAction("01"), references, {
      scope: "region",
    });
    const corse = resolveActionPollutionScore(buildAction("94"), references, {
      scope: "region",
    });
    const corseLowercase = resolveActionPollutionScore(buildAction("94"), references, {
      scope: "region",
    });

    expect(globalWithRegions).toMatchObject({ source: "global", historicalScore: 100 });
    expect(globalWithRegions).toEqual(globalWithoutRegions);
    expect(ain).toMatchObject({ score: 100, regionRelativeScore: 100 });
    expect(corse).toMatchObject({ score: 50, regionRelativeScore: 50 });
    expect(corseLowercase).toEqual(corse);
    expect(corse.historicalScore).toBe(50);
  });

  it("feeds the temporal model from the regional historical score even in Global comparison", () => {
    const item = buildAction("01");
    const referencesWithDifferentMaxima: PollutionScoreReferences = {
      ...references,
      regionalReferences: {
        ...references.regionalReferences,
        "FR:01": {
          ...references.regionalReferences!["FR:01"],
          wastePerVolunteer: 80,
          buttsPerVolunteer: 1_600,
        },
      },
    };
    const globalProjection = resolveActionPollutionScore(item, referencesWithDifferentMaxima, {
      scope: "global",
      displayMode: "projected_today",
      now: "2026-10-13",
    });
    const regionProjection = resolveActionPollutionScore(item, referencesWithDifferentMaxima, {
      scope: "region",
      displayMode: "projected_today",
      now: "2026-10-13",
    });
    const expectedRegionalProjection = presentActionPollutionProjection(
      25,
      "2026-09-13",
      "2026-10-13",
    ).projectedPollutionScore;

    expect(globalProjection.historicalScore).toBe(100);
    expect(globalProjection.score).toBe(expectedRegionalProjection);
    expect(regionProjection.score).toBe(expectedRegionalProjection);
  });

  it("keeps the maximum regional component and clamps above-reference values", () => {
    const relative = resolveActionPollutionScore(
      buildAction("01"),
      {
        ...references,
        regionalReferences: {
          ...references.regionalReferences,
          "FR:01": {
            ...references.regionalReferences!["FR:01"],
            wastePerVolunteer: 10,
            buttsPerVolunteer: 400,
          },
        },
      },
      { scope: "region" },
    );

    expect(relative.wasteScore).toBe(100);
    expect(relative.buttsScore).toBe(100);
    expect(relative.regionRelativeScore).toBe(100);
  });

  it("keeps one positive source available without a regional sample minimum", () => {
    const oneComponent = resolveActionPollutionScore(buildAction("11"), references, {
      scope: "region",
    });
    const insufficient = resolveActionPollutionScore(buildAction("04"), references, {
      scope: "region",
    });

    expect(oneComponent).toMatchObject({
      score: 100,
      wasteScore: null,
      buttsScore: 100,
      availability: "available",
    });
    expect(insufficient).toMatchObject({
      score: 50,
      regionRelativeScore: 50,
      availability: "available",
    });
  });

  it("returns an explicit global unavailable state without a V2 reference", () => {
    const result = resolveActionPollutionScore(buildAction("11"), null);

    expect(result.score).toBeNull();
    expect(result.availability).toBe("global_unavailable");
  });

  it("keeps Global/Region x Observed/Projected aligned for unavailable scores", () => {
    const item = buildAction("99");

    for (const scope of ["global", "region"] as const) {
      for (const displayMode of ["observed", "projected_today"] as const) {
        const resolved = resolveActionPollutionScore(item, references, {
          scope,
          displayMode,
          now: "2026-09-17",
        });
        const category = classifyPollutionColor(item, references, {
          scoreScope: scope,
          displayMode,
          now: "2026-09-17",
        });
        const color = resolvePointColor(
          item,
          references,
          "2026-09-17",
          displayMode,
          null,
          scope,
        );

        if (scope === "region" || displayMode === "projected_today") {
          expect(resolved.score).toBeNull();
          expect(category).toBe("unavailable");
          expect(color).toBe(POLLUTION_SCORE_UNAVAILABLE_COLOR);
        } else {
          expect(resolved.score).not.toBeNull();
          expect(category).not.toBe("unavailable");
          expect(color).not.toBe(POLLUTION_SCORE_UNAVAILABLE_COLOR);
        }
      }
    }
  });
});
