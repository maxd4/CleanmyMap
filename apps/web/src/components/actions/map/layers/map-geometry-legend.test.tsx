import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ACTION_POLLUTION_COLOR_STOPS,
  CLEAN_PLACE_COLOR,
  TRASH_SPOTTER_NEUTRAL_COLOR,
  resolveDynamicColor,
} from "../../map-marker-categories";
import { MapGeometryLegend } from "./map-geometry-legend";

describe("MapGeometryLegend", () => {
  it("explains the final geometry interaction grammar and participant thickness", () => {
    const markup = renderToStaticMarkup(<MapGeometryLegend />);

    expect(markup).toContain(
      "Trait plein : trace GPS enregistrée, trace GPX fournie ou couverture observée",
    );
    expect(markup).toContain(
      "Trait plein : parcours ou zone déclaré manuellement",
    );
    expect(markup).toContain(
      "Pointillé : parcours prévu ou estimé",
    );
    expect(markup).toContain(
      "Contour de repère : zone sans nettoyage enregistré",
    );
    expect(markup).toContain("Point : localisation seule");
    expect(markup).toContain("Les lignes s’épaississent selon le nombre de participants et le zoom.");
    expect(markup).toContain("bg-slate-700");
    expect(markup).toContain("border-dashed border-slate-700");
    expect(markup).toContain("border-slate-700 bg-slate-500/10");
    expect(markup).toContain("border-slate-700 bg-slate-500/60");
    expect(markup).not.toMatch(
      /<span[^>]*class="[^"]*(?:bg|border)-sky-[^"]*"[^>]*aria-hidden="true"/,
    );
  });

  it("defaults to the action-day historical score without mixing estimates", () => {
    const markup = renderToStaticMarkup(<MapGeometryLegend />);

    expect(markup).toContain(
      "Calculé à partir des collectes de cette action, indépendamment des mesures ultérieures.",
    );
    expect(markup).toContain("Lieu propre");
    expect(markup).toContain("Lieu déclaré propre");
    expect(markup).toContain("Signalement · sans score");
    expect(markup).toContain("Mesures absentes · collecte nulle déclarée · référence indisponible");
    expect(markup).toContain("Référence en cours de chargement");
    expect(markup).toContain("Méthode: Maximum · Référence globale · Jour de l’action");
    expect(markup).toContain("Score historique le jour de l’action");
    for (const jargon of ["clean_place", "Trash Spotter", "projection", "ne constitue pas"]) {
      expect(markup).not.toContain(jargon);
    }

    for (const stop of ACTION_POLLUTION_COLOR_STOPS) {
      expect(markup).toContain(`background-color:${resolveDynamicColor(stop.threshold)}`);
    }
    expect(markup).toContain(`background-color:${CLEAN_PLACE_COLOR}`);
    expect(markup).toContain(`background-color:${TRASH_SPOTTER_NEUTRAL_COLOR}`);
  });

  it("exposes the detailed methodology link without duplicating score thresholds", () => {
    const markup = renderToStaticMarkup(<MapGeometryLegend />);

    expect(markup).toContain('href="/methodologie#methodologie-carte-actions"');
    expect(markup).toContain("Comprendre la carte");
    expect(markup).not.toContain("30 + 30");
    expect(markup).not.toContain("28 + 152");
  });

  it("explains the department reference without changing geometry grammar", () => {
    const markup = renderToStaticMarkup(
      <MapGeometryLegend scoreScope="department" />,
    );

    expect(markup).toContain(
      "Les couleurs comparent le score d’une action à la référence de son département.",
    );
    expect(markup).toContain(
      "Trait plein : trace GPS enregistrée, trace GPX fournie ou couverture observée",
    );
    expect(markup).toContain(
      "Trait plein : parcours ou zone déclaré manuellement",
    );
    expect(markup).toContain(
      "Pointillé : parcours prévu ou estimé",
    );
    expect(markup).not.toContain("pollution projetée depuis la dernière action");
  });

  it("describes action-day historical mode without projection language", () => {
    const markup = renderToStaticMarkup(
      <MapGeometryLegend displayMode="observed" />,
    );

    expect(markup).toContain(
      "Calculé à partir des collectes de cette action, indépendamment des mesures ultérieures.",
    );
    expect(markup).not.toContain("projection");
  });

  it("renders an accessible territory toggle in French and English", () => {
    const french = renderToStaticMarkup(<MapGeometryLegend onWorldViewToggle={() => undefined} />);
    expect(french).toContain('type="button"');
    expect(french).toContain('aria-pressed="false"');
    expect(french).toContain("Voir le monde");
    expect(french).toContain('focus-visible:ring-2');

    const frenchActive = renderToStaticMarkup(<MapGeometryLegend worldViewEnabled onWorldViewToggle={() => undefined} />);
    expect(frenchActive).toContain('aria-pressed="true"');
    expect(frenchActive).toContain("Revenir au territoire");

    const english = renderToStaticMarkup(<MapGeometryLegend locale="en" onWorldViewToggle={() => undefined} />);
    expect(english).toContain("View world");
    const englishActive = renderToStaticMarkup(<MapGeometryLegend locale="en" worldViewEnabled onWorldViewToggle={() => undefined} />);
    expect(englishActive).toContain("Return to territory");
  });
});
