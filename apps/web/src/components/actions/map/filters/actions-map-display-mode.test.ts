import { describe, expect, it } from "vitest";
import { ACTIONS_MAP_DISPLAY_MODE_OPTIONS, ACTIONS_MAP_SCORE_METHODS, isMapProjectionAvailable } from "./actions-map-display-mode";

describe("actions map display mode", () => {
  it("keeps the compact control labels and canonical order", () => {
    expect(ACTIONS_MAP_DISPLAY_MODE_OPTIONS).toEqual([
      { value: "observed", label: { fr: "Score de pollution le jour de l’action", en: "Pollution score on the action day" } },
      { value: "projected_today", label: { fr: "Score projeté aujourd’hui", en: "Projected score today" } },
    ]);
    expect(ACTIONS_MAP_SCORE_METHODS.map(({ value }) => value)).toEqual([
      "maximum", "average", "butts", "waste",
    ]);
  });

  it("allows projection only for the global maximum method", () => {
    expect(isMapProjectionAvailable("global", "maximum")).toBe(true);
    expect(isMapProjectionAvailable("global", "average")).toBe(false);
    expect(isMapProjectionAvailable("department", "maximum")).toBe(false);
  });
});
