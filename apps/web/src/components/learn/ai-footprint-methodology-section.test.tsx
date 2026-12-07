import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { AiFootprintMethodologySection } from "./ai-footprint-methodology-section";

describe("AiFootprintMethodologySection", () => {
  it("renders the reference estimate and the V2 collection scenario with explicit limits", () => {
    const markup = renderToStaticMarkup(<AiFootprintMethodologySection isFrench />);
    expect(markup).toContain('id="ai-footprint-methodology-title"');
    expect(markup).toContain("France 2025 (RTE, consommation)");
    expect(markup).toContain("États-Unis (proxy 2024)");
    expect(markup).toContain("Mon empreinte IA : scénario de référence");
    expect(markup).toContain("Objectifs illustratifs de collecte de déchets et de mégots");
    expect(markup).toContain("Minimiser l’effort nécessaire");
    expect(markup).toContain("Maximiser le bénéfice carbone sous plafond horaire");
    expect(markup).toContain("Prioriser les catégories écologiques locales admissibles");
    expect(markup).toContain("Répartir selon mes préférences mégots / autres déchets");
    expect(markup).toContain("Les valeurs sont des sensibilités, non un intervalle de confiance statistique");
    expect(markup).toContain("Eau nette consommée selon ACV");
    expect(markup).toContain("ne mesure pas un volume réellement dépollué");
    expect(markup).toContain("ne constitue jamais une cible d’économie d’eau");
    expect(markup).toContain("Confirmer que le flux verre est identifié et manipulable en sécurité");
    expect(markup).toContain("ne constitue pas une compensation");
    expect(markup).toContain("role=\"status\"");
  });

  it("provides the corresponding English labels", () => {
    const markup = renderToStaticMarkup(<AiFootprintMethodologySection isFrench={false} />);
    expect(markup).toContain("My AI footprint: reference scenario");
    expect(markup).toContain("Illustrative waste and cigarette-butt collection goals");
    expect(markup).toContain("Unknown region");
    expect(markup).toContain("Environmental footprint of your AI use");
    expect(markup).toContain("Operational emissions");
    expect(markup).toContain("CleanMyMap generic fallback");
    expect(markup).toContain("Net water consumed under LCA");
    expect(markup).toContain("not a measured volume remediated");
    expect(markup).toContain("never a water-savings target");
  });

  it("keeps the displayed risk-proxy factor and version tied to the canonical configuration", () => {
    expect(IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt).toBe(500);
    expect(IMPACT_PROXY_CONFIG.effectiveVersion).toMatch(/^impact-proxy-.*\+factors-[a-f0-9]{8}$/);
    expect(IMPACT_PROXY_CONFIG.sources.water).toContain("proxy");
  });
});
