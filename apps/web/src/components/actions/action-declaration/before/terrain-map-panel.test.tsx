import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createInitialFormState } from "../payload";
import { TerrainMapPanel } from "./terrain-map-panel";

describe("TerrainMapPanel", () => {
  it("keeps the empty map compact and links to the canonical address field", () => {
    const form = createInitialFormState("Organisateur");
    form.departureLocationLabel = "Place du rendez-vous";

    const markup = renderToStaticMarkup(
      React.createElement(TerrainMapPanel, {
        form,
        onEditDefinition: () => undefined,
      }),
    );

    expect(markup).toContain("Emplacement à confirmer");
    expect(markup).toContain("Modifier le lieu");
    expect(markup).toContain('aria-label="Carte du secteur d’intervention"');
    expect(markup).toContain("h-40");
    expect(markup).toContain("sm:h-48");
    expect(markup).not.toContain("h-[360px]");
  });
});
