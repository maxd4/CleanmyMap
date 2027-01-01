import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionMapItem } from "@/lib/actions/types";
import type { PollutionScoreReferences } from "@/lib/actions/pollution/pollution-score";

const referenceState = vi.hoisted(() => ({
  references: null as PollutionScoreReferences | null,
  isLoading: false,
  error: null as string | null,
}));

vi.mock("../scores/action-pollution-score-references-context", () => ({
  useActionPollutionScoreReferences: () => referenceState,
}));

import { useActionPopupScores } from "./use-action-popup-scores";

const references: PollutionScoreReferences = {
  global: {
    wastePerVolunteer: 1_000,
    buttsPerVolunteer: 1_000,
    wasteSourceCount: 3,
    buttsSourceCount: 3,
  },
};

function actionItem(wasteKg: number | null, cigaretteButts: number | null): ActionMapItem {
  return {
    id: `action-${wasteKg ?? "null"}-${cigaretteButts ?? "null"}`,
    action_date: "2026-01-01",
    location_label: "Lieu test",
    latitude: 48.85,
    longitude: 2.35,
    waste_kg: wasteKg,
    cigarette_butts: cigaretteButts,
    volunteers_count: 1,
    duration_minutes: 30,
    status: "approved",
    record_type: "action",
    source: "actions",
  } as ActionMapItem;
}

function runPopupScores(item: ActionMapItem, options: { isLoading?: boolean; hasPollution?: boolean; scoreMethod?: "maximum" | "average" | "butts" | "waste" } = {}) {
  referenceState.isLoading = options.isLoading ?? false;
  const result: { current?: ReturnType<typeof useActionPopupScores> } = {};
  function HookProbe() {
    result.current = useActionPopupScores({
      item,
      hasPollution: options.hasPollution ?? true,
      wasteKg: item.waste_kg ?? 0,
      cigaretteButts: item.cigarette_butts ?? 0,
      volunteersCount: item.volunteers_count ?? null,
      displayMode: "observed",
      scoreMethod: options.scoreMethod,
    });
    return null;
  }
  renderToStaticMarkup(React.createElement(HookProbe));
  if (!result.current) throw new Error("Popup score hook did not render");
  return result.current;
}

describe("useActionPopupScores collection availability", () => {
  beforeEach(() => {
    referenceState.references = references;
    referenceState.isLoading = false;
    referenceState.error = null;
  });

  it.each([
    [0, 0],
    [0, null],
  ] as const)("hides a declared zero collection %s / %s despite loaded references", (wasteKg, cigaretteButts) => {
    const result = runPopupScores(actionItem(wasteKg, cigaretteButts));

    expect(result.scoreUnavailable).toBe(true);
    expect(result.scoreUnavailableReason).toBe("Collecte nulle déclarée");
    expect(result.score).toBe(0);
  });

  it("hides a score calculated as zero when every measurement is absent", () => {
    const result = runPopupScores(actionItem(null, null));

    expect(result.scoreUnavailable).toBe(true);
    expect(result.scoreUnavailableReason).toBe("Mesures absentes");
    expect(result.score).toBe(0);
  });

  it("keeps a strictly positive measurement whose score rounds to zero", () => {
    const result = runPopupScores(actionItem(0.001, null));

    expect(result.score).toBe(0);
    expect(result.scoreUnavailable).toBe(false);
    expect(result.scoreUnavailableReason).toBeNull();
  });

  it("keeps a positive action loading while references are absent", () => {
    referenceState.references = null;
    const result = runPopupScores(actionItem(0.001, null), { isLoading: true });

    expect(result.scoreLoading).toBe(true);
    expect(result.scoreUnavailableReason).toBe("Référence en cours de chargement");
    expect(result.scoreUnavailable).toBe(false);
  });

  it("keeps an explicit zero collection unavailable while references are loading", () => {
    referenceState.references = null;
    const result = runPopupScores(actionItem(0, null), { isLoading: true });

    expect(result.scoreLoading).toBe(false);
    expect(result.scoreUnavailableReason).toBe("Collecte nulle déclarée");
    expect(result.scoreUnavailable).toBe(true);
  });

  it("uses the reference-unavailable reason for a positive action after loading ends", () => {
    referenceState.references = null;
    const result = runPopupScores(actionItem(1, null));

    expect(result.scoreLoading).toBe(false);
    expect(result.scoreUnavailable).toBe(true);
    expect(result.scoreUnavailableReason).toBe("Référence indisponible");
  });

  it("keeps method component availability explicit in popup scores", () => {
    const result = runPopupScores(actionItem(1, null), { scoreMethod: "average" });
    expect(result.scoreUnavailable).toBe(true);
    expect(result.scoreUnavailableReason).toBe("Donnée requise par cette méthode indisponible");
    expect(result.score).toBe(0);

    const wasteOnly = runPopupScores(actionItem(1, null), { scoreMethod: "waste" });
    expect(wasteOnly.scoreUnavailable).toBe(false);
    expect(wasteOnly.scoreUnavailableReason).toBeNull();
  });
});
