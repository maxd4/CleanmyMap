import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActionRouteEntryPanel } from "./action-route-entry-panel";

const props = { description: "Boucle du parc", onDescriptionChange: vi.fn(), gpxContent: <p>Import GPX</p>, imageContent: <p>Référence privée</p> };

describe("ActionRouteEntryPanel", () => {
  it("renders the three historical entry methods and the controlled description", () => {
    const markup = renderToStaticMarkup(<ActionRouteEntryPanel intent="planned" {...props} />);
    expect(markup).toContain("Décrire");
    expect(markup).toContain("Importer GPX");
    expect(markup).toContain("Ajouter une image");
    expect(markup).toContain("Boucle du parc");
    expect(markup).not.toContain("Générer");
  });
  it("offers the fourth method but mounts its content only when selected", () => {
    const generatorContent = <p>Planificateur actif</p>;
    const inactive = renderToStaticMarkup(<ActionRouteEntryPanel intent="planned" {...props} generatorContent={generatorContent} />);
    expect(inactive).toContain("Générer");
    expect(inactive).not.toContain("Planificateur actif");
    const active = renderToStaticMarkup(<ActionRouteEntryPanel intent="planned" {...props} generatorContent={generatorContent} initialMode="generate" />);
    expect(active).toContain("Planificateur actif");
    expect(active).not.toContain("Boucle du parc");
  });
  it("never shows a generator in observed-geometry declarations", () => {
    const markup = renderToStaticMarkup(<ActionRouteEntryPanel intent="observed" {...props} initialMode="generate" generatorContent={<p>Planificateur actif</p>} />);
    expect(markup).not.toContain("Générer");
    expect(markup).not.toContain("Planificateur actif");
    expect(markup).toContain("Boucle du parc");
  });
});
