import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LearnPracticeThemeTabs } from "./learn-practice-theme-tabs";
import { ThemeVisualBlock } from "./learn-practice-theme-tabs.visuals";
import { LEARN_PRACTICE_THEME_ORDER } from "@/lib/learning/practice/themes";

describe("LearnPracticeThemeTabs", () => {
  it("renders accessible tabs and the four visual schemas", () => {
    const triMarkup = renderToStaticMarkup(
      React.createElement(LearnPracticeThemeTabs, {
        locale: "fr",
        activeTheme: "tri",
        onThemeChange: () => undefined,
      }),
    );
    const compostMarkup = renderToStaticMarkup(
      React.createElement(LearnPracticeThemeTabs, {
        locale: "fr",
        activeTheme: "compost",
        onThemeChange: () => undefined,
      }),
    );
    const reduireMarkup = renderToStaticMarkup(
      React.createElement(LearnPracticeThemeTabs, {
        locale: "fr",
        activeTheme: "reduire",
        onThemeChange: () => undefined,
      }),
    );
    const numeriqueMarkup = renderToStaticMarkup(
      React.createElement(LearnPracticeThemeTabs, {
        locale: "fr",
        activeTheme: "numerique",
        onThemeChange: () => undefined,
      }),
    );
    const numeriqueEnglishMarkup = renderToStaticMarkup(
      React.createElement(LearnPracticeThemeTabs, {
        locale: "en",
        activeTheme: "numerique",
        onThemeChange: () => undefined,
      }),
    );

    expect(LEARN_PRACTICE_THEME_ORDER).toEqual(["tri", "compost", "reduire", "numerique"]);
    expect(triMarkup).toContain("role=\"tablist\"");
    expect(triMarkup).toContain("role=\"tab\"");
    expect(triMarkup).toContain("aria-selected=\"true\"");
    expect(triMarkup).toContain("aria-selected=\"false\"");
    expect(triMarkup).toContain("role=\"tabpanel\"");
    expect(triMarkup).toContain("aria-controls=");
    expect(triMarkup).toContain("aria-labelledby=");
    expect(triMarkup).toContain("Bien trier");
    expect(triMarkup).toContain("Catégories utiles");
    expect(triMarkup).toContain('id="guides-courts"');
    expect(triMarkup).toContain("Emballages en verre");
    expect(triMarkup).toContain("Déchets dangereux");
    expect(triMarkup).toContain("Contexte de tri");
    expect(triMarkup).not.toContain("Pictogramme");
    expect(triMarkup.match(/role="tabpanel"/g)).toHaveLength(4);
    expect(triMarkup.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(triMarkup).toContain("À éviter");
    expect(triMarkup).toContain("Éclairages Gestes Propres");
    expect(triMarkup).toContain("Que Faire de Mes Objets");

    expect(compostMarkup).toContain("Équilibrer les apports");
    expect(compostMarkup).toContain("Matières humides");
    expect(compostMarkup).toContain("Matières sèches");
    expect(compostMarkup).toContain("humidité");
    expect(compostMarkup).toContain("Aération");
    expect(compostMarkup).toContain("Trier ses biodéchets");
    expect(compostMarkup).not.toContain("Organiser une collecte");
    expect(compostMarkup).toContain("Trop sec");
    expect(compostMarkup).not.toContain("Contexte de tri");
    expect(compostMarkup).not.toContain("Éclairages Gestes Propres");

    expect(reduireMarkup).toContain("Campagne à la une");
    expect(reduireMarkup).toContain("Ça va pas s’faire tout seul !");
    expect(reduireMarkup).toContain("Campagne Gestes Propres · 2025–2026");
    expect(reduireMarkup).toContain("Baromètre national 2025");
    expect(reduireMarkup).toContain("Déclarations contre pratiques");
    expect(reduireMarkup).toContain("Idées reçues à corriger");
    expect(reduireMarkup).toContain("Méthodologie et source");
    expect(reduireMarkup).toContain("Action collective");
    expect(reduireMarkup).toContain("Le bon geste devient visible et collectif");
    expect(reduireMarkup).toContain("Mégot");
    expect(reduireMarkup).toContain("Canette");
    expect(reduireMarkup).toContain("Bouteille");
    expect(reduireMarkup).toContain("Armoire / encombrant");
    expect(reduireMarkup).toContain("Signaler un dépôt");
    expect(reduireMarkup).toContain("Carte des actions");
    expect(reduireMarkup).toContain("Organiser une collecte");
    expect(reduireMarkup).not.toContain("Contexte de tri");
    expect(reduireMarkup).toContain("Consulter le baromètre complet");
    expect(reduireMarkup.indexOf("Guides essentiels")).toBeLessThan(
      reduireMarkup.indexOf("Campagne à la une"),
    );
    expect(reduireMarkup.indexOf("Guides essentiels")).toBeLessThan(
      reduireMarkup.indexOf("Baromètre national 2025"),
    );
    expect(reduireMarkup.indexOf("Campagne à la une")).toBeLessThan(
      reduireMarkup.indexOf("Baromètre national 2025"),
    );

    expect(numeriqueMarkup).toContain("Sobriété numérique");
    expect(numeriqueMarkup).toContain("Plus &gt; Gérer les abonnements");
    expect(numeriqueMarkup).toContain("/#sub");
    expect(numeriqueMarkup).toContain("déployée progressivement");
    expect(numeriqueMarkup).toContain("Se désabonner");
    expect(numeriqueMarkup).toContain("Supprimer tous les messages de spam");
    expect(numeriqueMarkup).toContain("Vider définitivement la corbeille");
    expect(numeriqueMarkup).toContain("has:attachment");
    expect(numeriqueMarkup).toContain("1 000 futurs spams évités");
    expect(numeriqueMarkup).toContain("100 Go stockés pendant un an");
    expect(numeriqueMarkup).toContain("ne fait pas disparaître les émissions");
    expect(numeriqueMarkup).toContain("n’économise donc pas 22 km");
    expect(numeriqueMarkup).not.toContain("1 000 spams déjà reçus économise 22 km");
    expect(numeriqueMarkup).toContain("Sources et méthode");
    expect(numeriqueMarkup.indexOf("Quatre gestes courts")).toBeLessThan(numeriqueMarkup.indexOf("Futurs spams évités"));
    expect(numeriqueMarkup).not.toContain("Contexte de tri");
    expect(numeriqueMarkup).toMatch(/3[\s\u202f]740 gCO₂e ; 3[\s\u202f]740 gCO₂e ÷ 170 gCO₂e\/km/);
    expect(numeriqueMarkup).toContain("24 gCO₂e ; 24 gCO₂e ÷ 170 gCO₂e/km");
    expect(numeriqueEnglishMarkup).toContain("Digital sobriety");
    expect(numeriqueEnglishMarkup).toContain("Manage subscriptions");
    expect(numeriqueEnglishMarkup).toContain("Empty Spam");

    const sortingEnglishMarkup = renderToStaticMarkup(
      React.createElement(ThemeVisualBlock, { locale: "en", theme: "tri" }),
    );
    const compostEnglishMarkup = renderToStaticMarkup(
      React.createElement(ThemeVisualBlock, { locale: "en", theme: "compost" }),
    );
    const reductionMarkup = renderToStaticMarkup(
      React.createElement(ThemeVisualBlock, { locale: "en", theme: "reduire" }),
    );
    const numericMarkup = renderToStaticMarkup(
      React.createElement(ThemeVisualBlock, { locale: "en", theme: "numerique" }),
    );

    expect(sortingEnglishMarkup).toContain("Useful categories");
    expect(sortingEnglishMarkup).toContain("Sorting guidance · ADEME");
    expect(compostEnglishMarkup).toContain("Balance compost inputs");
    expect(compostEnglishMarkup).toContain("Airflow and moisture: mix and monitor");
    expect(reductionMarkup).toBe("");
    expect(numericMarkup).toBe("");
  });
});
