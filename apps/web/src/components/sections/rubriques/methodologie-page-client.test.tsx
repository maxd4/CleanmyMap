import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ACTION_POLLUTION_COLOR_STOPS } from "@/components/actions/map-marker-categories";
import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";
import {
  LOCAL_REPOLLUTION_CALIBRATION_CONSTANTS,
} from "@/lib/actions/pollution/local-repollution-calibration";
import { aggregatePublicActionMetrics } from "@/lib/accueil/action-participant-aggregation";
import { buildActionPollutionProjectionMethodology } from "@/lib/actions/pollution/revisit-priority";
import { getNavigationSpacesForProfile } from "@/lib/navigation";
import {
  ActionMapMethodologySection,
} from "./methodologie-page-client";
import { MethodologiePageClient } from "./methodologie-page-composition";
import { setMethodologySpaceOpen } from "./methodologie-page-navigation";

import { RouteMethodologySection } from "./route-methodology-section";

const currentUser = vi.hoisted(() => ({
  value: null as { publicMetadata?: Record<string, unknown> } | null,
}));

vi.mock("@clerk/nextjs", () => ({
  useUser: () => ({ user: currentUser.value }),
}));

function renderMethodologyPage(
  currentProfile: "benevole" | "admin" = "benevole",
  locale: "fr" | "en" = "fr",
) {
  return renderToStaticMarkup(
    <SitePreferencesProvider initialLocale={locale}>
      <MethodologiePageClient
        currentProfile={currentProfile}
        freePlanServices={[]}
        impactTotals={{
          monthlyKgCo2eProxy: null,
          annualKgCo2eProxy: null,
          totalKgCo2eProxy: null,
          generatedAt: null,
        }}
        impactSnapshots={[]}
        impactGeneratedAt={null}
        impactLaunchedAt={null}
        githubStats={null}
      />
    </SitePreferencesProvider>,
  );
}

function methodologyRouteIds(markup: string): string[] {
  return [...markup.matchAll(/data-methodology-route-id="([^"]+)"/g)].map(
    ([, routeId]) => routeId,
  );
}

function methodologyDisclosureSegment(markup: string, routeId: string): string {
  const start = markup.indexOf(`data-methodology-route-id="${routeId}"`);
  const next = markup.indexOf("data-methodology-route-id=", start + 1);
  return markup.slice(start, next === -1 ? undefined : next);
}

describe("MethodologiePageClient profile personalization", () => {
  it("uses the Clerk active role on the client without changing the public fallback", () => {
    currentUser.value = {
      publicMetadata: { role: "admin", activeRole: "admin" },
    };

    try {
      const markup = renderMethodologyPage("benevole");
      expect(methodologyRouteIds(markup)).toContain("admin");
    } finally {
      currentUser.value = null;
    }
  });
});

describe("RouteMethodologySection", () => {
  it("présente les cinq étapes sans exposer les détails de calcul", () => {
    const markup = renderToStaticMarkup(
      <SitePreferencesProvider initialLocale="fr">
        <RouteMethodologySection />
      </SitePreferencesProvider>,
    );

    expect(markup).toContain('id="methodologie-itineraire"');
    expect(markup).toContain("Méthodologie de création d’itinéraire");
    for (const title of [
      "Données d’entrée",
      "Candidats",
      "Priorisation",
      "Contraintes du planner",
      "Itinéraire final et explicabilité",
    ]) {
      expect(markup).toContain(title);
    }
    expect(markup).toContain('href="/actions/new?panel=itineraire"');
    expect(markup).toContain("Créer un itinéraire");
    expect(markup).toContain('href="/docs/architecture/methodologie-creation-itineraire.md"');

    const section = markup.slice(markup.indexOf('id="methodologie-itineraire"'));
    expect(section).not.toMatch(/coefficient|pondération|formule|\b\d+\s*%/i);
  });

  it("publie le même contrat pédagogique en anglais", () => {
    const markup = renderToStaticMarkup(
      <SitePreferencesProvider initialLocale="en">
        <RouteMethodologySection />
      </SitePreferencesProvider>,
    );

    expect(markup).toContain("How an itinerary is created");
    expect(markup).toContain("Input data");
    expect(markup).toContain("Final itinerary and explainability");
    expect(markup).toContain("Create an itinerary");
  });
});

describe("ActionMapMethodologySection", () => {
  it("publishes the action history/projection distinction and methodology anchor", () => {
    const markup = renderToStaticMarkup(
      <ActionMapMethodologySection isFrench />,
    );
    const projection = buildActionPollutionProjectionMethodology();

    expect(markup).toContain('id="methodologie-carte-actions"');
    expect(markup).toContain("Par défaut, le score de pollution est historique");
    expect(markup).toContain("Trash Spotter reste la lecture opérationnelle");
    expect(markup).toContain("Score le jour de l’action");
    expect(markup).toContain("Pollution projetée");
    expect(markup).toContain("Dernière action");
    expect(markup).toContain("État courant par lieu");
    expect(markup).toContain("Pollution observée · niveau non quantifié");
    expect(markup).toContain("scoreKind measured|projected|unavailable");
    expect(markup).toContain("Un spot ponctuel ne recolore jamais une polyline");
    expect(markup).toContain("aucun score n’est fabriqué");
    expect(markup).toContain(projection.t80Formula);
    expect(markup).toContain(projection.projectionFormula);
    expect(markup).toContain("pas une mesure en temps réel");
    expect(markup).toContain("Heuristique versionnée");
    expect(markup).toContain("Calibration locale");
    expect(markup).toContain("Confiance de la projection");
    expect(markup).toContain("robustesse des données");
    expect(markup).toContain("ne remplace pas une mesure réelle");
    expect(markup).toContain("historique complet");
    expect(markup).toContain("derivedPlaceKey");
    expect(markup).toContain("identifiant canonique de lieu");
    expect(markup).toContain("Une source partielle");
    expect(markup).toContain("aucun score n’est fabriqué");
    expect(markup).toContain("ne remplace pas une mesure réelle");
    expect(markup).not.toContain("contrat futur");
    expect(markup).not.toContain("ledger d'erreur futur");
    expect(markup).toContain(
      `≤ ${LOCAL_REPOLLUTION_CALIBRATION_CONSTANTS.nearDistanceMeters} m`,
    );
    expect(markup).toContain(
      `à partir de ${LOCAL_REPOLLUTION_CALIBRATION_CONSTANTS.minimumIntervalsForOverride}`,
    );
    expect(markup).toContain('href="/docs/product/methodologie-carte-actions.md"');
    expect(markup).toContain('href="#methodologie-carte-actions"');
  });

  it("uses the runtime color stops and reserves green for explicit clean places", () => {
    const markup = renderToStaticMarkup(
      <ActionMapMethodologySection isFrench />,
    );

    for (const stop of ACTION_POLLUTION_COLOR_STOPS) {
      expect(markup).toContain(stop.label);
      expect(markup).toContain(`repère ${stop.threshold}`);
    }
    expect(markup).toContain("Le vert est réservé aux lieux explicitement propres");
    expect(markup).not.toContain("Vert · faible");
  });

  it("keeps experimental and future-facing sections out of the public page", () => {
    const markup = renderMethodologyPage();

    expect(markup).toContain("Méthode de calcul");
    expect(markup).toContain('id="methodologie-collecte"');
    expect(markup).toContain("Références mensuelles et jauges de collecte");
    expect(markup).toContain("unités opérationnelles pondérées");
    expect(markup).toContain("remplissage = clamp");
    expect(markup).toContain('id="indicateurs-impact-terrain"');
    expect(markup).toContain("Les 6 KPI Impact terrain 2026");
    expect(markup.indexOf('id="methodologie-carte-actions"')).toBeLessThan(
      markup.indexOf('id="indicateurs-impact-terrain"'),
    );
    for (const title of [
      "Déchets récoltés",
      "Mégots retirés",
      "Bénévoles mobilisés",
      "CO₂ évité",
      "Eau préservée",
      "Économie de voirie",
    ]) {
      expect(markup).toContain(title);
    }
    expect(markup).toContain("Donnée terrain mesurée ou déclarée");
    expect(markup).toContain("Résultat ou proxy calculé");
    expect(markup).toContain("Conversions pédagogiques");
    expect(markup).toContain("Hypothèses / références");
    expect(markup).toContain("Les valeurs dynamiques restent produites par le runtime");
    expect(markup).toContain('id="methodologie-carte-actions"');
    expect(markup).toContain('id="methodologie-itineraire"');
    expect(markup).toContain('id="modes-affichage"');
    expect(markup).toContain("Modes d’affichage");
    expect(markup).toContain("Présentation complète avec couleurs de famille et transitions utiles. Mêmes fonctionnalités et données.");
    expect(markup).toContain("Surfaces décoratives neutres, sans dégradé, ombre ni flou. Transitions utiles courtes.");
    expect(markup).toContain("Palette neutre, surfaces unies, police système et présentation statique.");
    expect(markup).toContain("Le mode change la présentation, jamais les fonctionnalités, permissions ou données.");
    expect(markup).toContain("Plans et quotas");
    expect(markup).toContain("Empreinte technique des services suivis");
    expect(markup).not.toContain("Terraink");
    expect(markup).not.toContain("Gamification");
    expect(markup).not.toContain("restez à l’écoute");
    expect(markup).not.toContain("COMING SOON");
  });

  it("publie le shell clair et les libellés de l’en-tête de la méthodologie", () => {
    const markup = renderMethodologyPage();

    expect(markup).toContain('class="methodology-page relative');
    expect(markup).not.toContain('class="methodology-page__ambient');
    expect(markup).toContain("Données, méthodes de calcul, sources et limites des rubriques CleanMyMap.");
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('role="tabpanel"');
    for (const command of ["Tout ouvrir", "Tout fermer", "Aller en haut", "Aller en bas"]) expect(markup).toContain(command);
    expect(markup).toContain('class="cmm-disclosure methodology-page__disclosure"');
  });

  it("dérive l’ordre des bulles et des pages de la navigation exhaustive", () => {
    const markup = renderMethodologyPage();
    const spaces = getNavigationSpacesForProfile("benevole", "exhaustif", "fr");

    expect(markup).toContain('data-methodology-display-mode="exhaustif"');
    expect([...markup.matchAll(/data-methodology-space-id="([^"]+)"/g)].map(([, id]) => id)).toEqual(
      spaces.map((space) => space.id),
    );
    expect(methodologyRouteIds(markup)).toEqual(
      spaces.flatMap((space) => space.items.map((item) => item.routeId)),
    );
    expect(new Set(methodologyRouteIds(markup)).size).toBe(
      methodologyRouteIds(markup).length,
    );
    expect(
      (
        markup.match(
          /data-methodology-content="(?:empty|present)">\s*<details/g,
        ) ?? []
      ).length,
    ).toBe(
      methodologyRouteIds(markup).length,
    );
  });

  it("conserve le profil courant, sans ajouter les routes hors navigation", () => {
    const markup = renderMethodologyPage("admin");
    const routeIds = methodologyRouteIds(markup);
    const expectedRouteIds = getNavigationSpacesForProfile(
      "admin",
      "exhaustif",
      "fr",
    ).flatMap((space) => space.items.map((item) => item.routeId));

    expect(routeIds).toEqual(expectedRouteIds);
    expect(routeIds).toContain("admin");
    expect(routeIds).not.toContain("sign-in");
    expect(routeIds).not.toContain("conditions-generales-utilisation");
    expect(routeIds).not.toContain("reglages");
  });

  it("documente chaque rubrique actuelle au lieu de rendre des disclosures vides", () => {
    const markup = renderMethodologyPage();

    expect(markup).not.toContain('data-methodology-content="empty"');
    for (const id of methodologyRouteIds(markup)) expect(methodologyDisclosureSegment(markup, id)).toContain('data-methodology-content="present"');
    const dashboard = methodologyDisclosureSegment(markup, "dashboard");
    expect(dashboard).toContain("Données utilisées");
    expect(dashboard).toContain("Méthode de lecture");
    expect(dashboard).toContain("Limites et précautions");
    expect(dashboard).toContain("dashboard-README.md");
    expect(markup.match(/id="ai-footprint-methodology-title"/g)).toHaveLength(1);
    expect(markup).toContain(
      'data-methodology-route-id="methodologie" data-methodology-content="present"',
    );
    expect(markup).toContain(
      'data-methodology-route-id="map" data-methodology-content="present"',
    );
    expect(markup).not.toContain("À venir");
    expect(markup).not.toContain("Coming soon");
  });

  it("transfère les dix sujets explicatifs du formulaire vers leur accordéon avec les sources canoniques", () => {
    const createAction = methodologyDisclosureSegment(renderMethodologyPage(), "new");
    const transferIds = [
      "butts-measures",
      "butts-provenance",
      "waste-sorting",
      "gauges-comparisons",
      "participants-presence",
      "location-traces",
      "duration-schedule",
      "preparation-safety",
      "identity-access",
      "review-confirmation",
    ];

    expect(createAction.match(/id="methodology-transfer-[^"]+"/g)).toHaveLength(10);
    for (const id of transferIds) {
      expect(createAction).toContain(`id="methodology-transfer-${id}"`);
    }
    expect(createAction).toContain('href="/docs/product/SCIENTIFIC_PROTOCOL.md"');
    expect(createAction).toContain('href="/docs/product/methodologie-carte-actions.md"');
    expect(createAction).toContain("time-contract.ts");
    expect(createAction).not.toContain("0,22 g/mégot");
    expect(createAction).not.toContain("sacs_50L");
  });

  it("keeps transfer foundations and canonical links in English", () => {
    const createAction = methodologyDisclosureSegment(renderMethodologyPage("benevole", "en"), "new");

    expect(createAction).toContain("Action form explanations");
    expect(createAction).toContain("Cigarette butts: measurements, moisture and batches");
    expect(createAction).toContain("Safety alerts, missing or zero values");
    expect(createAction).toContain('href="/docs/product/SCIENTIFIC_PROTOCOL.md"');
  });

  it("preserves independent open states across families", () => {
    const spaces = getNavigationSpacesForProfile("benevole", "exhaustif", "fr");
    const home = spaces.find((space) => space.id === "home")!;
    const impact = spaces.find((space) => space.id === "visualize")!;
    const openedHome = setMethodologySpaceOpen({}, home, true);
    const openedBoth = setMethodologySpaceOpen(openedHome, impact, true);
    const closedImpact = setMethodologySpaceOpen(openedBoth, impact, false);
    for (const item of home.items) expect(closedImpact[item.routeId]).toBe(true);
    for (const item of impact.items) expect(closedImpact[item.routeId]).toBe(false);
    expect(openedHome.map).toBeUndefined();
    expect(spaces).toHaveLength(5);
  });

  it("rattache les contenus existants au bon disclosure sans recopier les formules", () => {
    const markup = renderMethodologyPage();
    const map = methodologyDisclosureSegment(markup, "map");
    const createAction = methodologyDisclosureSegment(markup, "new");
    const reports = methodologyDisclosureSegment(markup, "reports");
    const methodology = methodologyDisclosureSegment(markup, "methodologie");

    expect(map).toContain("Score le jour de l’action");
    expect(map).toContain("Pollution projetée");
    expect(map).toContain("géométrie");
    expect(map).toContain('href="/docs/product/methodologie-carte-actions.md"');

    expect(createAction).toContain("Méthodologie de création d’itinéraire");
    expect(createAction).toContain('href="/actions/new?panel=itineraire"');
    expect(createAction).toContain(
      'href="/docs/architecture/methodologie-creation-itineraire.md"',
    );

    expect(reports).toContain("Les 6 KPI Impact terrain 2026");
    expect(reports).toContain("Déchets récoltés");
    expect(reports).toContain("Courbe de pollution et impact IA de développement");
    expect(reports).toContain("Proxy d’impact");
    expect(reports).toContain('id="impact-history"');

    expect(methodology).toContain('id="modes-affichage"');
    expect(methodology).toContain("Proxy versionné");
    expect(methodology).toContain("Plans et quotas");
    expect(methodology).not.toContain("Les 6 KPI Impact terrain 2026");
    expect(methodology).not.toContain("Pollution projetée");
  });

  it("keeps rendered disclosure content free of legacy dark surfaces", () => {
    const markup = renderMethodologyPage();

    for (const routeId of ["map", "new", "reports", "methodologie"]) {
      const segment = methodologyDisclosureSegment(markup, routeId);

      expect(segment).not.toMatch(/(?:^|[\s"=])(?:bg-slate-9|bg-black|cmm-text-inverse|cmm-ribbon-surface)/);
    }
  });

  it("publishes the first two KPI results with qualified butt distribution", async () => {
    const { ImpactTerrain2026MethodologySection } = await import(
      "./impact-terrain-2026-methodology-section"
    );
    const markup = renderToStaticMarkup(
      <ImpactTerrain2026MethodologySection
        isFrench
        results={aggregatePublicActionMetrics([
          {
            metadata: {
              organizerType: "spontaneous",
              volunteersCount: 5,
              durationMinutes: 30,
              wasteKg: 4,
              cigaretteButts: 400,
              wasteBreakdown: { megotsCondition: "propre" },
            },
          },
          {
            metadata: {
              organizerType: "spontaneous",
              volunteersCount: 2,
              durationMinutes: 15,
              wasteKg: 4,
              cigaretteButts: 400,
              wasteBreakdown: { megotsCondition: "humide" },
            },
          },
          {
            metadata: {
              organizerType: "spontaneous",
              volunteersCount: 1,
              durationMinutes: 10,
              wasteKg: 2,
              cigaretteButts: 200,
              wasteBreakdown: null,
            },
          },
        ])}
      />,
    );

    expect(markup).toContain("2 sacs de 50 L");
    expect(markup).toContain("0,5");
    expect(markup).toContain("Propre");
    expect(markup).toContain("Humide");
    expect(markup).toContain("Non qualifiés");
    expect(markup).toContain("masse estimée");
    expect(markup).toContain("distance pédagogique");
    expect(markup).toContain("participants déclarés");
    expect(markup).toContain("Quintet");
    expect(markup).toContain("km voiture");
    expect(markup).toContain("piscines olympiques");
    expect(markup).toContain("années de consommation");
    expect(markup).toContain("Deux estimations et fourchette");
    expect(markup).toContain("estimation par la masse");
    expect(markup).toContain("estimation par le temps");
    expect(markup).toContain("fourchette");
    expect(markup).not.toContain("0,2 g");
  });

  it("does not render a false participant total when the terrain snapshot is unavailable", async () => {
    const { ImpactTerrain2026MethodologySection } = await import(
      "./impact-terrain-2026-methodology-section"
    );
    const markup = renderToStaticMarkup(
      <ImpactTerrain2026MethodologySection isFrench results={null} />,
    );

    expect(markup).toContain("Données d’impact indisponibles");
    expect(markup).toContain("—<span");
    expect(markup).not.toContain("0<span");
  });
});
