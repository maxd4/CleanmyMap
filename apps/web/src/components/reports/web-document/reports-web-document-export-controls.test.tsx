import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportsWebDocumentExportControls } from "./reports-web-document-export-controls";

const configuration = {
  actionCount: 3,
  scope: "Global",
  period: "Année civile courante",
  detailLevel: "Par défaut",
  style: "Coloré",
  includedParts: ["Synthèse obligatoire", "Collecte et déchets"],
  omissions: ["Cartographie décochée"],
};

describe("ReportsWebDocumentExportControls", () => {
  it("keeps integrated PDF unavailable without a generation action and shows Markdown guidance", () => {
    const markup = renderToStaticMarkup(React.createElement(ReportsWebDocumentExportControls, {
      request: {
        input: { type: "multi_action", period: { id: "current_year" }, scope: { kind: "global" } },
        detailLevel: "default",
        modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
        theme: "impact",
      },
      fallbackFilename: "cleanmymap-multi-action-rapport-ia.md",
      disabled: false,
      reportRole: "admin",
      locale: "fr",
      effectiveConfiguration: configuration,
    }));

    expect(markup).toContain("PDF indisponible ici");
    expect(markup).toContain("disabled=\"\"");
    expect(markup).toContain("Le moteur PDF reste disponible pour ses autres usages");
    expect(markup).toContain("aucun quota PDF n’est consommé ici");
    expect(markup).toContain("Générer le rapport Markdown");
    expect(markup).toContain("Comment utiliser le générateur Markdown");
    expect(markup).toContain("Le service externe peut ne pas produire de PDF");
    expect(markup).not.toContain("<details open");
    expect(markup).not.toContain("Étape 3");
  });
});
