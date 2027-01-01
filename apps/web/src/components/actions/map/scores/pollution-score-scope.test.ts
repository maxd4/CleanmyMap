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

const references: PollutionScoreReferences = {
  global: {
    wastePerVolunteer: 20,
    buttsPerVolunteer: 400,
    wasteSourceCount: 3,
    buttsSourceCount: 3,
  },
  departmentReferences: {
    "01": {
      departmentName: "Ain",
      wastePerVolunteer: 20,
      buttsPerVolunteer: 400,
      wasteSourceCount: 2,
      buttsSourceCount: 2,
      eligibleActionCount: 2,
    },
    "2A": {
      departmentName: "Corse-du-Sud",
      wastePerVolunteer: 40,
      buttsPerVolunteer: 800,
      wasteSourceCount: 2,
      buttsSourceCount: 2,
      eligibleActionCount: 2,
    },
    "2B": {
      departmentName: "Haute-Corse",
      wastePerVolunteer: null,
      buttsPerVolunteer: 400,
      wasteSourceCount: 0,
      buttsSourceCount: 2,
      eligibleActionCount: 2,
    },
    "974": {
      departmentName: "La Réunion",
      wastePerVolunteer: 40,
      buttsPerVolunteer: 800,
      wasteSourceCount: 1,
      buttsSourceCount: 1,
      eligibleActionCount: 1,
    },
  },
};

function buildAction(departmentCode?: string | null): ActionMapItem {
  return toActionMapItem(
    buildActionDataContract({
      id: `action-${departmentCode ?? "none"}`,
      type: "action",
      status: "approved",
      source: "actions",
      observedAt: "2026-09-13",
      locationLabel: "Lieu test",
      latitude: 48.85,
      longitude: 2.35,
      departmentCode,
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
        departmentCode: "01",
        wasteKg,
        cigaretteButts,
        volunteersCount: 1,
      }));
      for (const scope of ["global", "department"] as const) {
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

  it("keeps an unknown department explicitly unavailable", () => {
    const result = resolveActionPollutionScore(buildAction("99"), references, {
      scope: "department",
    });

    expect(result.score).toBeNull();
    expect(result.availability).toBe("department_unavailable");
    expect(
      resolvePointColor(
        buildAction("99"),
        references,
        new Date(),
        "projected_today",
        null,
        "department",
      ),
    ).toBe(POLLUTION_SCORE_UNAVAILABLE_COLOR);
  });

  it("uses distinct relative references without changing the global score", () => {
    const globalWithDepartments = resolveActionPollutionScore(buildAction("01"), references, {
      now: "2026-09-13",
    });
    const globalWithoutDepartments = resolveActionPollutionScore(
      buildAction("01"),
      { global: references.global },
      { now: "2026-09-13" },
    );
    const ain = resolveActionPollutionScore(buildAction("01"), references, {
      scope: "department",
    });
    const corse = resolveActionPollutionScore(buildAction("2A"), references, {
      scope: "department",
    });
    const corseLowercase = resolveActionPollutionScore(buildAction("2a"), references, {
      scope: "department",
    });

    expect(globalWithDepartments).toMatchObject({ source: "global", historicalScore: 100 });
    expect(globalWithDepartments).toEqual(globalWithoutDepartments);
    expect(ain).toMatchObject({ score: 100, departmentRelativeScore: 100 });
    expect(corse).toMatchObject({ score: 50, departmentRelativeScore: 50 });
    expect(corseLowercase).toEqual(corse);
    expect(corse.historicalScore).toBeNull();
  });

  it("keeps the maximum departmental component and clamps above-reference values", () => {
    const relative = resolveActionPollutionScore(
      buildAction("01"),
      {
        ...references,
        departmentReferences: {
          ...references.departmentReferences,
          "01": {
            ...references.departmentReferences!["01"],
            wastePerVolunteer: 10,
            buttsPerVolunteer: 400,
          },
        },
      },
      { scope: "department" },
    );

    expect(relative.wasteScore).toBe(100);
    expect(relative.buttsScore).toBe(100);
    expect(relative.departmentRelativeScore).toBe(100);
  });

  it("keeps one documented component available and marks one-action departments insufficient", () => {
    const oneComponent = resolveActionPollutionScore(buildAction("2B"), references, {
      scope: "department",
    });
    const insufficient = resolveActionPollutionScore(buildAction("974"), references, {
      scope: "department",
    });

    expect(oneComponent).toMatchObject({
      score: 100,
      wasteScore: null,
      buttsScore: 100,
      availability: "available",
    });
    expect(insufficient).toMatchObject({
      score: null,
      departmentRelativeScore: null,
      availability: "department_insufficient_data",
    });
  });

  it("returns an explicit global unavailable state without a V2 reference", () => {
    const result = resolveActionPollutionScore(buildAction("2B"), null);

    expect(result.score).toBeNull();
    expect(result.availability).toBe("global_unavailable");
  });

  it("keeps Global/Department x Observed/Projected aligned for unavailable scores", () => {
    const item = buildAction("99");

    for (const scope of ["global", "department"] as const) {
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

        if (scope === "department") {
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
