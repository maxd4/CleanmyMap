import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TerrainSpecializationProgression } from "@/lib/gamification/progression/terrain-specializations";
import { TerrainSpecializationsPanel } from "./terrain-specializations-panel";

const specialization: TerrainSpecializationProgression = {
  id: "group_lead",
  roleCode: "group_lead",
  label: "Responsable de groupe",
  description: "Coordonne les bénévoles sur le terrain.",
  parentProgressionId: "participation",
  badgeId: "terrain-specialization-group-lead",
  verifiedActionCount: 3,
  currentTier: 3,
  currentGrade: 2,
  nextGrade: 3,
  nextThreshold: 5,
  actionsRemaining: 2,
  xpObtained: 1.25,
  started: true,
};

describe("TerrainSpecializationsPanel", () => {
  it("shows verified action count and actually obtained XP", () => {
    const markup = renderToStaticMarkup(createElement(TerrainSpecializationsPanel, {
      specializations: [specialization],
      locale: "fr",
    }));

    expect(markup).toContain("Spécialisations terrain");
    expect(markup).toContain("Responsable de groupe");
    expect(markup).toContain("Actions vérifiées");
    expect(markup).toContain(">3</dd>");
    expect(markup).toContain("XP réellement obtenue");
    expect(markup).toContain("1,25 XP");
  });
});
