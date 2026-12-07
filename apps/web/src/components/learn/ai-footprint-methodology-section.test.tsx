import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiFootprintMethodologySection } from "./ai-footprint-methodology-section";

describe("AiFootprintMethodologySection", () => {
  it("renders the reference estimate and the V2 collection scenario with explicit limits", () => {
    const markup = renderToStaticMarkup(<AiFootprintMethodologySection isFrench />);
    expect(markup).toContain('id="ai-footprint-methodology-title"');
    expect(markup).toContain("France 2025 (RTE, consommation)");
    expect(markup).toContain("États-Unis (proxy 2024)");
    expect(markup).toContain("Mon empreinte IA : scénario de référence");
    expect(markup).toContain("Objectifs illustratifs de collecte de déchets et de mégots");
    expect(markup).toContain("Les valeurs sont des sensibilités, non un intervalle de confiance statistique");
    expect(markup).toContain("Le proxy de risque 500 L/mégot n’est jamais une cible d’économie d’eau");
    expect(markup).toContain("Confirmer que le flux verre est identifié et manipulable en sécurité");
    expect(markup).toContain("ne constitue pas une compensation");
    expect(markup).toContain("role=\"status\"");
  });

  it("provides the corresponding English labels", () => {
    const markup = renderToStaticMarkup(<AiFootprintMethodologySection isFrench={false} />);
    expect(markup).toContain("My AI footprint: reference scenario");
    expect(markup).toContain("Illustrative waste and cigarette-butt collection goals");
    expect(markup).toContain("Unknown region");
    expect(markup).toContain("The 500 L/butt risk proxy is never a water-savings target");
  });
});
