import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LearnComprendreSsrContent } from "./learn-comprendre-ssr-content";

describe("learn comprendre SSR content", () => {
  it("shows a plain water-risk estimate and keeps its limits in a closed detail", () => {
    const markup = renderToStaticMarkup(<LearnComprendreSsrContent locale="fr" />);
    const defaultView = markup.split("<details")[0];
    const detail = markup.slice(markup.indexOf("<details"));
    for (const text of ["GIEC", "Limites planétaires", "Objectifs de développement durable", "Ordre de grandeur", "Environ 5 000 L d’eau potentiellement exposés à la pollution de 10 mégots.", "Voir le calcul", "7/9"]) expect(defaultView).toContain(text);
    expect(defaultView).toContain('href="/methodologie"');
    expect(defaultView).not.toContain("proxy");
    expect(defaultView).not.toContain("Ni eau économisée ni eau mesurée");
    expect(detail).not.toMatch(/^<details[^>]*\bopen(?:=|\s|>)/u);
    expect(detail).toContain("Ce n’est ni de l’eau économisée, ni une quantité réellement dépolluée.");
    expect(detail).toContain("Le proxy CleanMyMap exprime un volume potentiel exposé à la pollution.");
    expect(markup).toContain("https://www.ipcc.ch/");
    expect(markup).toContain("https://sdgs.un.org/fr/goals");
    expect(markup).toContain("Ce que l’on sait des mégots abandonnés");
    expect(markup).toContain("https://pubmed.ncbi.nlm.nih.gov/29454497/");
    expect(markup).toContain("https://pubmed.ncbi.nlm.nih.gov/40185183/");
    expect(markup).toContain("https://www.ineris.fr/fr/etude-filieres-recyclage-megots-cigarettes");
    expect(markup).toContain("Les valeurs d’un mégot de cigarette ne s’appliquent pas aux sachets de nicotine.");
    expect(markup).not.toContain("Chargement de l'approfondissement");
  });

  it("keeps the cigarette-butt evidence qualified in English too", () => {
    const markup = renderToStaticMarkup(<LearnComprendreSsrContent locale="en" />);
    expect(markup).toContain("What is known about discarded cigarette butts");
    expect(markup).toContain("do not provide a universal toxicity coefficient");
    const defaultView = markup.split("<details")[0];
    const detail = markup.slice(markup.indexOf("<details"));
    expect(defaultView).toContain("About 5,000 L of water could be exposed to pollution from 10 cigarette butts.");
    expect(defaultView).toContain('href="/methodologie"');
    expect(defaultView).not.toContain("proxy");
    expect(detail).toContain("Cigarette-butt values do not apply to nicotine pouches.");
  });
});
