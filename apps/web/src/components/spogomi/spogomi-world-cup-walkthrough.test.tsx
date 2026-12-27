import { act, create } from "react-test-renderer";
import { describe, expect, it } from "vitest";
import { SpogomiWorldCupWalkthrough } from "./spogomi-world-cup-walkthrough";
import { getSpogomiCachanDemoClosureProjection } from "@/lib/spogomi/cachan-closure";

function renderedText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(renderedText).join(" ");
  if (value && typeof value === "object" && "children" in value) {
    return renderedText(value.children);
  }
  return "";
}

function normalizedText(renderer: ReturnType<typeof create>) {
  return renderedText(renderer.toJSON()).replace(/\s+/g, " ").trim();
}

describe("Spogomi World Cup guided demo", () => {
  it("walks through all six fixture-backed stages without mixing in Casual teams", () => {
    const renderers: ReturnType<typeof create>[] = [];
    const projection = getSpogomiCachanDemoClosureProjection();
    act(() => {
      renderers.push(create(
        <SpogomiWorldCupWalkthrough projection={projection} />,
      ));
    });
    const activeRenderer = renderers[0];
    if (!activeRenderer) throw new Error("Walkthrough renderer was not created.");

    const stageNames = [
      "Cadrage & règlement",
      "Commandes de places",
      "Équipes & arbitres",
      "Collecte & pesées",
      "Classement & pénalités",
      "Bilan public",
    ];
    const stageContent = [
      "règlement associé au paquet : aucun",
      "37 places inscrites dans 11 commandes synthétiques",
      "Aucun arbitre ni nom d’arbitre n’est renseigné",
      "WC-03 · au départ : zéro explicite (0 g) · clôture : 0 g au total",
      "WC-05 · brut 809,5 · pénalité 0 · final 809,5",
      "Masse collectée",
    ];

    for (let index = 0; index < stageNames.length; index += 1) {
      const buttons = activeRenderer.root.findAllByType("button");
      act(() => buttons[index].props.onClick());

      const rendered = normalizedText(activeRenderer);
      expect(rendered).toContain(stageNames[index]);
      expect(rendered).toContain(stageContent[index]);
      expect(rendered).toContain("Démonstration / non officiel");
      expect(rendered).not.toContain("CAS-");
      expect(rendered).not.toContain("person_display_name");
      expect(rendered).not.toContain("@");
      expect(rendered).not.toContain("null");
      if (index === 2) {
        expect(rendered).toContain("Jeux distincts : étapes 2–3, paquet d’inscription complet (37 places, 12 équipes TEAM-01 à TEAM-12) ; étapes 4–6, clôture synthétique du scénario mixed (18 places présentes, 6 équipes WC-01 à WC-06).");
        expect(rendered).toContain("TEAM-01");
        expect(rendered).toContain("TEAM-12");
        expect(rendered).toContain("compositions proposées");
      }
      if (index === 3) {
        expect(rendered).toContain("Jeux distincts : étapes 2–3, paquet d’inscription complet (37 places, 12 équipes TEAM-01 à TEAM-12) ; étapes 4–6, clôture synthétique du scénario mixed (18 places présentes, 6 équipes WC-01 à WC-06).");
        expect(rendered).toContain("WC-04 · au départ : non mesuré");
        expect(rendered).toContain("cigarette_butts : 250 g · 250 g de mégots · 55 comptés");
      }
      if (index === 5) {
        const worldCup = projection.divisions.find((division) => division.divisionType === "world_cup");
        const totals = projection.environmentalTotals.byDivision.find((item) => item.divisionRef === worldCup?.divisionRef);
        expect(rendered).toContain("Places présentes 18");
        expect(rendered).toContain(`${totals?.totalMassGrams.toLocaleString("fr-FR")} g`.replace(/\s+/g, " "));
        expect(rendered).toContain(`${totals?.cigaretteButtMassGrams.toLocaleString("fr-FR")} g`.replace(/\s+/g, " "));
        expect(rendered).toContain(`${totals?.directCigaretteButtCount}`);
      }
    }

    const finalMarkup = normalizedText(activeRenderer);
    expect(finalMarkup).not.toContain("PLACE-");
  });
});
