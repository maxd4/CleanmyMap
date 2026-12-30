import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";
import { getQuizUiCopy } from "@/lib/learning/quiz/quiz-i18n";
import { QuizSchoolKitPage } from "./quiz-school-kit-page";
import { getQuizSchoolLaunchFormatFacts, getQuizSchoolLaunchHref } from "./school/quiz-school-level-launcher";

describe("QuizSchoolKitPage", () => {
  it("builds shareable level and format URLs without answers", () => {
    expect(getQuizUiCopy("fr", "school.format.cta")).toBe("Lancer la séance");
    expect(getQuizSchoolLaunchFormatFacts("quiz-30", "fr")).toEqual({
      duration: "Séance de 30 min",
      materials: "Matériel minimal : vidéoprojecteur, tableau et vote à main levée.",
      flow: "Fonctionnement : question → vote collectif → révélation → explication courte → question suivante.",
    });
    expect(getQuizSchoolLaunchFormatFacts("atelier-60", "fr").duration).toBe("Séance de 60 min");
    expect(
      ["6e", "5e", "4e", "3e"].map((level) => getQuizSchoolLaunchHref(level as "6e" | "5e" | "4e" | "3e", "quiz-30")),
    ).toEqual([
      "/learn/s-entrainer?mode=ecole&level=6e&format=quiz-30",
      "/learn/s-entrainer?mode=ecole&level=5e&format=quiz-30",
      "/learn/s-entrainer?mode=ecole&level=4e&format=quiz-30",
      "/learn/s-entrainer?mode=ecole&level=3e&format=quiz-30",
    ]);
    expect(getQuizSchoolLaunchHref("3e", "atelier-60")).toBe(
      "/learn/s-entrainer?mode=ecole&level=3e&format=atelier-60",
    );
    expect(getQuizSchoolLaunchHref("3e", "atelier-60")).not.toContain("answer");
  });

  it("keeps all eight public class and format combinations", () => {
    const levels = ["6e", "5e", "4e", "3e"] as const;
    const formats = ["quiz-30", "atelier-60"] as const;
    const links = levels.flatMap((level) => formats.map((format) => getQuizSchoolLaunchHref(level, format)));

    expect(links).toHaveLength(8);
    expect(new Set(links).size).toBe(8);
    for (const level of levels) {
      for (const format of formats) {
        expect(links).toContain(`/learn/s-entrainer?mode=ecole&level=${level}&format=${format}`);
      }
    }
    expect(links.join("\n")).not.toMatch(/answer|response|student|name/i);
  });

  it("renders four accessible panels, with launch first and no duplicate launch actions", () => {
    const markup = renderToStaticMarkup(React.createElement(SitePreferencesProvider, null, React.createElement(QuizSchoolKitPage)));
    expect(markup).toContain("Mode École");
    expect(markup).toContain("Sensibiliser, apprendre et agir ensemble");
    expect(markup).toContain("Une vingtaine d’ateliers en cours de conception");
    expect(markup).toContain("Ressources numériques : Mode École");
    expect(markup).toContain('href="/contact"');
    expect(markup).toContain('href="/learn/ateliers"');
    expect(markup).toContain("cleanwalk");
    expect(markup.match(/role="tab"/g)).toHaveLength(4);
    expect(markup.match(/role="tabpanel"/g)).toHaveLength(4);
    expect(markup.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(markup).toContain('id="choisir-niveau"');
    expect(markup).toContain('id="fiche-enseignant"');
    expect(markup).toContain('id="fiche-eleve"');
    expect(markup).toContain('id="banque-questions"');
    expect(markup).toContain("Configurer la séance");
    expect(markup).toContain("Quiz 30 min");
    expect(markup).toContain("Atelier 60 min");
    expect(markup).toContain("Sélectionnez d’abord une classe.");
    expect(markup).toContain("Lancer la séance");
    expect(markup).not.toContain('href="/learn/s-entrainer?mode=ecole');
    expect(markup.match(/href="\/learn\/s-entrainer\?mode=demo"/g)).toHaveLength(1);
    expect(markup).toContain('href="/learn/bonnes-pratiques"');
    expect(markup).not.toContain("3 repères rapides");
    expect(markup).toContain("20 questions de support");
    expect(markup).toContain("Ce support est distinct des questions sélectionnées automatiquement");
    expect(markup).toContain("À vérifier · hors séance publique");
    expect(markup).toContain("Réponse attendue");
    expect(markup).toContain("sans nom ni saisie sur le site");
    expect(markup).toContain("Fiche enseignant");
    expect(markup).not.toContain("/learn/ressources");
    expect(markup.indexOf("Configurer la séance")).toBeLessThan(markup.indexOf("Fiche enseignant"));
  });

  it("keeps the support bank visibly French in the English interface", () => {
    const markup = renderToStaticMarkup(
      React.createElement(SitePreferencesProvider, {
        initialLocale: "en",
      } as React.ComponentProps<typeof SitePreferencesProvider>, React.createElement(QuizSchoolKitPage)),
    );

    expect(markup).toContain("Launch a session");
    expect(markup).toContain("Around twenty workshops in development");
    expect(markup).toContain("Discuss the educational project");
    expect(markup).toContain("Prepare the session");
    expect(markup).toContain("Student sheet");
    expect(markup).toContain("Question bank");
    expect(markup).toContain('lang="fr"');
    expect(markup).toContain("Needs review · excluded from public sessions");
  });
});
