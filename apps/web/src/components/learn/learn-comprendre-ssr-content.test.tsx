import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { LearnComprendreSsrContent } from "./learn-comprendre-ssr-content";

describe("learn comprendre SSR content", () => {
  it("renders actual reference summaries and distinguishes proxy from saved water", () => {
    const markup = renderToStaticMarkup(<LearnComprendreSsrContent locale="fr" />);
    for (const text of ["GIEC", "Limites planétaires", "Objectifs de développement durable", "Ordre de grandeur", "Ni eau économisée ni eau mesurée", IMPACT_PROXY_CONFIG.version, "7/9"]) expect(markup).toContain(text);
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
    expect(markup).toContain("Cigarette-butt values do not apply to nicotine pouches.");
  });
});
