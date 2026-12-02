/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import frMessages from "@/locales/fr.json";
import enMessages from "@/locales/en.json";
import {
  SpogomiInternational,
  SpogomiPublicEvents,
  SpogomiRegulationsLibrary,
  SpogomiUnderstanding,
} from "./spogomi-index-sections";
import { SpogomiUnderstandingTabs } from "./spogomi-understanding-tabs";

const copy: Record<string, string> = {
  "understanding.howItWorksTitle": "Qu’est-ce qu’une compétition SPOGOMI ?",
  "understanding.howItWorksDescription": "Le déroulé commun.",
  "understanding.stepTeamsTitle": "Constituer les équipes",
  "understanding.stepTeamsDescription": "Les équipes se forment.",
  "understanding.stepCollectTitle": "Collecter les déchets",
  "understanding.stepCollectDescription": "La collecte commence.",
  "understanding.stepReturnTitle": "Retourner au point prévu",
  "understanding.stepReturnDescription": "Le retour est effectué.",
  "understanding.stepSortTitle": "Trier et peser",
  "understanding.stepSortDescription": "Les déchets sont triés.",
  "understanding.stepPointsTitle": "Calculer les points",
  "understanding.stepPointsDescription": "Le score suit le règlement.",
  "understanding.formatsTitle": "Formats et règlements",
  "understanding.formatsDescription":
    "Les éditions précisent leurs paramètres.",
  "understanding.compositionLabel": "Composition",
  "understanding.processLabel": "Déroulement",
  "understanding.pointsLabel": "Points et classement",
  "understanding.casualComposition": "Casual, deux à cinq.",
  "understanding.casualProcess": "Collecte puis tri.",
  "understanding.casualPoints": "Points selon l’édition.",
  "understanding.casualDifference": "Événement non officiel avec un règlement allégé",
  "understanding.worldCupDifference": "Événement compétitif officiel issu du programme SPOGOMI World Cup avec règlement strict",
  "understanding.worldCupComposition": "World Cup, trois.",
  "understanding.worldCupProcess": "Collecte puis tri compétitif.",
  "understanding.worldCupPoints": "Points selon les catégories.",
  "understanding.commonRulesTitle": "Règles communes et détails sourcés",
  "understanding.rulesDescription": "Une épreuve est délimitée.",
  "understanding.rulesCasual": "Casual : équipes de 2 à 5.",
  "understanding.rulesWorldCup": "World Cup : équipes de 3.",
  "understanding.rulesSafety": "Sécurité : marche obligatoire.",
  "understanding.rulesSanctions": "Sanctions selon le règlement.",
  "understanding.rulesHistoricalExamplesTitle": "Exemples historiques sourcés",
  "understanding.rulesHistoricalExampleNice": "Nice — exemple.",
  "understanding.rulesHistoricalExampleParis": "Paris — exemple.",
  "understanding.rulesHistoricalExampleBobigny": "Bobigny — exemple.",
  "understanding.rulesPrivacyNote": "Les données nominatives restent privées.",
  "international.casualTitle": "Casual",
  "international.casualDescription": "Format général Casual.",
  "international.worldCupTitle": "World Cup",
  "international.worldCupDescription": "Format compétitif World Cup.",
  "international.worldTitle": "SPOGOMI dans le monde",
  "international.worldDescription": "Présentation du mouvement.",
  "international.cleanMyMapRole": "Rôle local de CleanMyMap.",
  "international.officialSources": "Sources officielles.",
  "international.verifiedOn": "Vérifié le",
  "international.newsTitle": "Actualités officielles",
  "international.confirmed": "Confirmé",
  "international.planned": "Prévisionnel",
  "international.dateSet": "Date fixée",
  "international.eventsTitle": "Événements internationaux",
  "international.year": "Année",
  "international.country": "Pays",
  "international.allYears": "Toutes les années",
  "international.allCountries": "Tous les pays",
  "international.externalEvent": "Références externes.",
  "international.source": "Source",
  "international.noExternalEvents": "Aucun événement.",
};

const t = (key: string) => copy[key] ?? key;

describe("SpogomiUnderstanding", () => {
  it("renders the process and both formats without tab systems", () => {
    const markup = renderToStaticMarkup(
      <SpogomiUnderstanding locale="fr" t={t} />,
    );

    expect(markup).not.toContain('role="tablist"');
    expect(markup).not.toContain('role="tab"');
    expect(markup).toContain('id="spogomi-how-it-works"');
    expect(markup).toContain('id="spogomi-formats-rules"');
    expect(markup).toContain("Constituer les équipes");
    expect(markup).toContain("Trier et peser");
    expect(markup).toContain("Casual");
    expect(markup).toContain("World Cup");
    expect(markup).toContain('href="/spogomi/reglements-documents"');
    expect(markup).not.toContain("Règles communes et détails sourcés");
    expect(markup.indexOf("spogomi-how-it-works")).toBeLessThan(
      markup.indexOf("spogomi-formats-rules"),
    );
    expect(markup).toContain('data-testid="spogomi-process-timeline"');
    expect(markup.match(/data-testid="spogomi-process-step-/g)).toHaveLength(5);
    expect(markup).toContain('data-testid="spogomi-format-summary-casual"');
    expect(markup).toContain('data-testid="spogomi-format-summary-world-cup"');
    expect(markup).toContain('href="/spogomi/reglements-documents"');
    expect(markup).not.toContain("rulesSafety");
    expect(markup).toContain("Événement non officiel avec un règlement allégé");
    expect(markup).toContain("Événement compétitif officiel issu du programme SPOGOMI World Cup avec règlement strict");
    expect(markup).not.toContain("repère général");
    expect(markup).not.toContain("circuit compétitif");
  });

  it("keeps the international content in its own secondary section", () => {
    const markup = renderToStaticMarkup(
      <SpogomiInternational locale="fr" t={t} />,
    );

    expect(markup).toContain('id="spogomi-world"');
    expect(markup).toContain('id="spogomi-international"');
    expect(markup).toContain("SPOGOMI dans le monde");
    expect(markup).toContain("Actualités officielles");
    expect(markup).toContain("Événements internationaux");
  });
});

describe("SpogomiPublicEvents", () => {
  it("groups active editions before finished editions and exposes a separate Cachan demonstration", () => {
    const events = [
      {
        id: "active",
        slug: "active",
        name: "SPOGOMI en cours",
        locationLabel: "Paris",
        mode: "casual",
        state: "in_progress",
        lifecycle: "in_progress",
        calendarStatus: "in_progress",
        registrationStatus: "open",
        resultsStatus: "unavailable",
        provenance: "published_event",
        startsAt: "2026-11-08T08:00:00.000Z",
        endsAt: null,
        officialTimezone: "Europe/Paris",
        actionHref: null,
        divisions: [],
        teams: [],
        route: null,
        results: null,
        organizer: null,
        gallery: [],
      },
      {
        id: "finished",
        slug: "finished",
        name: "SPOGOMI terminée",
        locationLabel: "Nice",
        mode: "world_cup",
        state: "in_progress",
        lifecycle: "finished",
        calendarStatus: "finished",
        registrationStatus: "closed",
        resultsStatus: "unavailable",
        provenance: "published_event",
        startsAt: "2026-10-08T08:00:00.000Z",
        endsAt: "2026-10-08T12:00:00.000Z",
        officialTimezone: "Europe/Paris",
        actionHref: null,
        divisions: [],
        teams: [],
        route: null,
        results: null,
        organizer: null,
        gallery: [],
      },
    ] as Parameters<typeof SpogomiPublicEvents>[0]["events"];
    const markup = renderToStaticMarkup(
      <SpogomiPublicEvents events={events} loadError={false} />,
    );

    expect(markup).toContain("03");
    expect(markup).toContain("Compétitions disponibles");
    expect(markup).toContain("À venir et en cours");
    expect(markup).toContain("Éditions terminées");
    expect(markup.indexOf("À venir et en cours")).toBeLessThan(
      markup.indexOf("Éditions terminées"),
    );
    expect(
      markup.match(/data-testid="spogomi-published-event-card"/g),
    ).toHaveLength(2);
    expect(markup).toContain("Voir la démonstration Cachan");
    expect(markup).toContain("/spogomi/demonstration/cachan");
    expect(markup).toContain('data-testid="spogomi-cachan-demo-stats"');
    expect(markup).toContain("Casual et World Cup");
    expect(markup).toContain(">Formats</dd>");
    expect(markup).toContain(">11</dt>");
    expect(markup).toContain(">37</dt>");
    expect(markup).toContain("Résultats indisponibles");
    expect(markup).toContain("Édition publiée · données de l’organisateur");
  });

  it("opens the published competition card information panel through the shared portal", () => {
    const event = {
      id: "published-card",
      slug: "published-card",
      name: "SPOGOMI publiée",
      locationLabel: "Paris",
      mode: "casual",
      state: "registration_open",
      lifecycle: "upcoming",
      calendarStatus: "upcoming",
      registrationStatus: "open",
      resultsStatus: "unavailable",
      provenance: "published_event",
      startsAt: "2026-12-08T08:00:00.000Z",
      endsAt: null,
      officialTimezone: "Europe/Paris",
      actionHref: "/spogomi/published-card",
      divisions: [],
      teams: [],
      route: null,
      results: null,
      organizer: null,
      gallery: [],
    } as Parameters<typeof SpogomiPublicEvents>[0]["events"][number];
    const container = document.createElement("div");
    document.body.appendChild(container);
    let root: ReturnType<typeof createRoot>;

    act(() => {
      root = createRoot(container);
      root.render(<SpogomiPublicEvents events={[event]} loadError={false} />);
    });
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Informations sur SPOGOMI publiée"]',
    );
    expect(trigger).not.toBeNull();
    act(() => {
      trigger?.click();
    });
    const panel = document.body.querySelector<HTMLElement>(
      "#spogomi-event-info-published-card",
    );
    expect(panel?.parentElement).toBe(document.body);
    expect(panel?.getAttribute("role")).toBe("dialog");
    expect(panel?.textContent).toContain(
      "Ouvrir la fiche publique de cette compétition",
    );
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(
      document.body.querySelector("#spogomi-event-info-published-card"),
    ).toBeNull();
    act(() => root.unmount());
    container.remove();
  });

  it("keeps the creation button after an empty catalog", () => {
    const markup = renderToStaticMarkup(
      <SpogomiPublicEvents events={[]} loadError={false} canCreate />,
    );
    expect(markup).toContain('href="/spogomi/nouveau"');
    expect(markup).toContain("Créer un événement");
    expect(markup.indexOf("Créer un événement")).toBeGreaterThan(
      markup.indexOf("Aucune compétition SPOGOMI publiée"),
    );
  });

  it("does not render a creation action without the server permission", () => {
    const markup = renderToStaticMarkup(
      <SpogomiPublicEvents events={[]} loadError={false} />,
    );
    expect(markup).not.toContain("/spogomi/nouveau");
    expect(markup).not.toContain("Créer un événement");
  });

  it("renders the 5 interactive pedagogical steps in FR and EN with safe contextual links and removes redundant paragraphs", () => {
    const createTranslator = (messages: Record<string, unknown>) => (key: string) => key.split(".").reduce<unknown>((value, part) => value && typeof value === "object" ? (value as Record<string, unknown>)[part] : undefined, messages.spogomi) as string ?? key;

    const frAnonMarkup = renderToStaticMarkup(
      <SpogomiRegulationsLibrary locale="fr" t={createTranslator(frMessages)} />,
    );
    expect(frAnonMarkup).toContain("S’inscrire &amp; Se préparer à un événement SPOGOMI");
    expect(frAnonMarkup).toContain("Avant l’événement");
    expect(frAnonMarkup).toContain("Briefing &amp; Ramassage des déchets le jour J");
    expect(frAnonMarkup).toContain("Tri et pesée");
    expect(frAnonMarkup).toContain("Calcul des points, Classements et Récompenses");
    expect(frAnonMarkup).toContain("md:grid-cols-2 xl:grid-cols-3");
    expect(frAnonMarkup).toContain('href="#participants"');
    expect(frAnonMarkup).toContain('href="#arbitres"');
    expect(frAnonMarkup).toContain('href="#casual"');
    expect(frAnonMarkup).toContain('href="#world-cup"');
    expect(frAnonMarkup).toContain('href="#documents"');
    expect(frAnonMarkup).not.toContain("xl:grid-cols-5");
    expect(frAnonMarkup).toContain('href="/spogomi/reglements-documents#participants"');
    expect(frAnonMarkup).toContain('href="/spogomi#spogomi-events"');
    expect(frAnonMarkup).toContain('href="/sign-in?redirect_url=%2Fspogomi"');
    expect(frAnonMarkup).not.toContain('href="/spogomi/mes-evenements?parcours=referees"');
    expect(frAnonMarkup).toContain("modalités d’accompagnement arbitral et les éventuelles sanctions dépendent du règlement applicable à l’édition");
    expect(frAnonMarkup).toContain("numérique et/ou papier selon l’organisation de l’édition");
    expect(frAnonMarkup).toContain("consolider manuellement les résultats");
    expect(frAnonMarkup).toContain("Le parcours proposé sur CleanMyMap comprend une candidature, un quiz théorique, une validation pratique");
    expect(frAnonMarkup).toContain("Exemples de catégories présentées par la Fédération japonaise");
    expect(frAnonMarkup).toContain("Ces pages sont des guides pédagogiques CleanMyMap");
    expect(frAnonMarkup).toContain("Le règlement applicable est celui que l’organisateur publie pour l’édition concernée");
    expect(frAnonMarkup).toContain("contact et l’assistance de l’édition");
    expect(frAnonMarkup).toContain("ne fixe pas de nombre maximal de tentatives");
    expect(frAnonMarkup).toContain("10 par heure");
    expect(frAnonMarkup).toContain("les réponses correctes ne sont pas publiées");
    expect(frAnonMarkup).toContain("https://spogomi.or.jp/rule/");
    expect(frAnonMarkup).toContain("Aucun PDF n’est hébergé dans cette rubrique");
    expect(frAnonMarkup).toContain('href="/sections/messagerie?tab=discussions&amp;channel=community"');
    expect(frAnonMarkup).toContain("underline decoration-2");
    expect(frAnonMarkup).toContain("focus-visible:ring-2");
    // No redundant description paragraphs under 01 and 02
    expect(frAnonMarkup).not.toContain("Une édition suit un déroulé commun");
    expect(frAnonMarkup).not.toContain("Les paramètres variables restent ceux de chaque édition publiée");
    // No invented private links on /spogomi when no event/authorization is passed
    expect(frAnonMarkup).not.toContain("/gestion");
    expect(frAnonMarkup).not.toContain("/actions/");

    const frSignedMarkup = renderToStaticMarkup(
      <SpogomiRegulationsLibrary locale="fr" t={createTranslator(frMessages)} isSignedIn={true} />,
    );
    expect(frSignedMarkup).toContain('href="/spogomi/mes-evenements"');

    const enMarkup = renderToStaticMarkup(
      <SpogomiRegulationsLibrary locale="en" t={createTranslator(enMessages)} />,
    );
    expect(enMarkup).toContain("Register &amp; Prepare for a SPOGOMI Event");
    expect(enMarkup).toContain("Points Calculation, Rankings &amp; Rewards");
    expect(enMarkup).toContain("Official documents and archives");
    expect(enMarkup).toContain("CleanMyMap educational guides based on public references");
    expect(enMarkup).toContain("No PDF is hosted in this section");
    expect(enMarkup).toContain("The current contract sets no maximum number of attempts");
    expect(enMarkup).toContain("limits attempts to 10 per hour");

    // Authorized operationsHref and publicActionHref are rendered only when explicitly provided
    const contextualMarkup = renderToStaticMarkup(
      <SpogomiUnderstandingTabs
        copy={{
          ...((frMessages.spogomi as unknown as Record<string, Record<string, string>>).understanding as unknown as Parameters<typeof SpogomiUnderstandingTabs>[0]["copy"]),
          casualTitle: "Casual",
          casualDescription: "Casual desc",
          worldCupTitle: "World Cup",
          worldCupDescription: "WC desc",
          examples: [],
          officialSources: [],
          stepSegments: {
            step1: {
              beforeRules: "Lire ",
              rulesLink: "règlement",
              beforeEvent: " puis ",
              eventLink: "événement",
              beforeAccount: " et ",
              accountLink: "compte",
              beforeQuiz: " : ",
              quizLink: "quiz",
              beforeTeam: " ou ",
              teamLink: "équipe",
              beforePath: " ou ",
              refereeLink: "arbitre",
              after: ".",
            },
            step4: { beforeForm: "Remplit ", formLink: "formulaire de collecte", after: "." },
            step5: { beforeResults: "Voir ", resultsLink: "classement", beforeAction: " puis ", actionLink: "action globale", after: "." },
          },
        }}
        context={{
          isSignedIn: true,
          eventSlug: "paris-2026",
          hasLinkedParticipation: true,
          operationsHref: "/spogomi/paris-2026/espace?section=operations",
          publicActionHref: "/actions/action-1",
        }}
      />,
    );
    expect(contextualMarkup).toContain('href="/spogomi/paris-2026#spogomi-referee-application"');
    expect(contextualMarkup).toContain('href="/spogomi/paris-2026/espace?section=operations"');
    expect(contextualMarkup).toContain('href="/actions/action-1"');
    expect(contextualMarkup).toContain('href="/spogomi/paris-2026?focus=results#spogomi-public-results"');

    // Section 03 removes redundant catalog & Cachan paragraphs while preserving unofficial badge without Supabase mention
    const eventsMarkup = renderToStaticMarkup(
      <SpogomiPublicEvents events={[]} loadError={false} />,
    );
    expect(eventsMarkup).not.toContain("Les éditions publiées sont classées par calendrier");
    expect(eventsMarkup).not.toContain("rien n’est créé dans Supabase");
    expect(eventsMarkup).toContain("DEMONSTRATION / NON OFFICIEL");
  });
});
