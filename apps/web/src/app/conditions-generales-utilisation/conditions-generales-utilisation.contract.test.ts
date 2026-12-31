import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ConditionsGeneralesUtilisationPage from "./page";

const publicPage = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const legalDocumentation = readFileSync(
  new URL("../../../../../documentation/legal/conditions-generales-utilisation.md", import.meta.url),
  "utf8",
);

describe("CGU funding shutdown contract", () => {
  it("documents disabled new contributions without inventing a tax benefit", () => {
    const markup = renderToStaticMarkup(createElement(ConditionsGeneralesUtilisationPage));
    const renderedText = markup.replaceAll("&#x27;", "'");

    for (const source of [publicPage, legalDocumentation]) {
      expect(source).toContain("Stripe");
      expect(source).toContain("OnParticipe");
      expect(source).toMatch(/financement en ligne est désactivé/iu);
      expect(source).toMatch(/aucune nouvelle\s+contribution financière/iu);
      expect(source).toMatch(/reçu\s+fiscal/iu);
      expect(source).toMatch(/réduction\s+fiscale/iu);
      expect(source).toMatch(/mécénat\s+fiscal/iu);
    }

    expect(publicPage).not.toMatch(/réduction\s+fiscale[^.]{0,80}(possible|disponible|bénéficier)/iu);
    expect(legalDocumentation).not.toMatch(/réduction\s+fiscale[^.]{0,80}(possible|disponible|bénéficier)/iu);
    expect(renderedText).toContain("OnParticipe reste une plateforme distincte");
    expect(renderedText).toContain("serait traité par OnParticipe et non par CleanMyMap");
    expect(renderedText).toContain("n'est reliée par aucun lien actif");
    expect(renderedText).toContain("Aucun reçu fiscal n'est émis ni promis");
    expect(renderedText).not.toMatch(/reçu fiscal (?:garanti|disponible|sera délivré)/iu);
    expect(renderedText).toContain("/api/funding/checkout");
    expect(renderedText).toContain("renvoie 410");
  });

  it("keeps the refund wording aligned with the implemented boundary", () => {
    for (const source of [publicPage, legalDocumentation]) {
      expect(source).toContain("remboursement");
      expect(source).toContain("webhook");
      expect(source).toContain("contact");
      expect(source).toContain("historiques");
    }
  });

  it("gives the French version precedence while preserving mandatory local rights", () => {
    const normalize = (value: string) => value.replaceAll("&#x27;", "'").replace(/\s+/gu, " ");
    const markup = normalize(renderToStaticMarkup(createElement(ConditionsGeneralesUtilisationPage)));
    const documented = normalize(legalDocumentation);

    expect(markup).toContain("version française fait foi");
    expect(markup).toContain("droits impératifs applicables dans son territoire");
    expect(documented).toContain("version française fait foi");
    expect(documented).toContain("droits impératifs applicables");
  });
});
