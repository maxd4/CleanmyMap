import { renderToStaticMarkup } from "react-dom/server";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPublicImpactMetrics } from "@/lib/impact/public-impact-kpis";

vi.mock("./accueil-map-preview", () => ({
  HomeMapPreview: () => <div data-testid="home-map-preview" />,
}));

const preferences = vi.hoisted(() => ({
  locale: "fr" as "fr" | "en",
  setLocale: vi.fn(),
}));

vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => preferences,
  useOptionalSiteLocale: () => preferences.locale,
}));

import { HomeHero } from "./accueil-hero";

afterEach(() => {
  preferences.locale = "fr";
  preferences.setLocale.mockReset();
});

describe("HomeHero orientation and impact links", () => {
  it("links to the canonical impact-terrain methodology section", () => {
    const html = renderToStaticMarkup(
      <HomeHero
        metrics={
          buildPublicImpactMetrics(
            {
              wasteKg: 0,
              butts: 0,
              volunteers: 0,
              co2: 0,
              water: 0,
              euro: 0,
            },
            false,
          )
        }
        impactSnapshot={null}
      />,
    );

    expect(html).toContain('href="/methodologie#indicateurs-impact-terrain"');
    expect(html).toContain(">CleanMyMap</h1>");
    expect(html).toContain("Agir · Cartographier · Impacter · Sensibiliser");
    expect(html).toContain("Faire grandir l&#x27;engagement citoyen pour des territoires plus propres et un avenir durable.");
    expect(html).not.toContain("une plateforme open source");
    expect(html).not.toContain("ateliers scolaires en conception");
    expect(html).not.toContain("Agir localement. Mesurer collectivement.");
    expect(html).not.toContain("Cultivons l’entraide pour");
    expect(html).not.toContain("Clean My Map");
    expect(html).toContain("text-white");
    expect(html).toContain("grid-cols-2 gap-3 px-1 min-[768px]:grid-cols-3");
    expect(html).toContain("h-9 !border !border-[#047957]");
    expect(html).toContain('class="text-[#7c3aed]">Méthodologie</span>');
    expect(html).toContain('data-cmm-button-size="md"');
    expect(html).toContain("Données d’impact indisponibles");
    expect(html).toContain("Mise à jour mensuelle le 1er du mois");
    expect(html).toContain('data-impact-snapshot-version="unavailable"');
    expect(html).toContain("flex flex-wrap items-center justify-start gap-3");
    expect(html).not.toContain("ⓘ");
    expect(html.indexOf("Impact terrain 2026")).toBeLessThan(
      html.indexOf("Méthodologie"),
    );
    expect(html).toContain('data-navigation-tutorial-entry="homepage"');
    expect(html).toContain("Nouveau sur CleanMyMap ?");
    expect(html).toContain("Découvrez le ruban en 1 minute.");
    expect(html).toContain("Découvrir le ruban");
    expect(html).toContain('data-cmm-button-tone="critical"');
    expect(html).toContain('data-navigation-tutorial-trigger');
    expect(html).toContain('data-homepage-locale-switcher="true"');
    expect(html).toContain('aria-label="Français"');
    expect(html).toContain('aria-label="Anglais"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("bg-[var(--action-primary-bg)]");
    expect(html).toContain("mt-6 flex max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-3");
    expect(html).toContain("mx-auto w-full max-w-[42rem] text-center");
    expect(html).toContain("mx-auto mt-7 max-w-[37rem]");
    expect(html).toContain("text-[clamp(1.05rem,1.4vw,1.24rem)] leading-[1.48]");
    expect(html).toContain("!grid-cols-2 mx-auto mt-8 w-full max-w-[38rem]");
    expect(html).toContain("!text-[clamp(2.35rem,12vw,4.8rem)]");
    expect(html).toContain("flex-col items-center justify-between");
  });

  it("keeps the onboarding entry point separate from the primary impact actions", () => {
    const html = renderToStaticMarkup(
      <HomeHero
        metrics={
          buildPublicImpactMetrics(
            {
              wasteKg: 0,
              butts: 0,
              volunteers: 0,
              co2: 0,
              water: 0,
              euro: 0,
            },
            false,
          )
        }
        impactSnapshot={null}
      />,
    );

    expect(html.indexOf('data-cmm-button-group-layout="two-column"')).toBeLessThan(
      html.indexOf('data-navigation-tutorial-entry="homepage"'),
    );
    expect(html).toContain('data-navigation-tutorial-entry="homepage"');
    expect(html).not.toContain('aria-modal="true"');
  });

  it("renders two equal map and join actions without the removed account/create CTAs", () => {
    const html = renderToStaticMarkup(
      <HomeHero
        metrics={
          buildPublicImpactMetrics(
            {
              wasteKg: 0,
              butts: 0,
              volunteers: 0,
              co2: 0,
              water: 0,
              euro: 0,
            },
            false,
          )
        }
        impactSnapshot={null}
      />,
    );

    expect(html).toContain('data-cmm-button-group-layout="two-column"');
    expect(html).toContain('href="/actions/map"');
    expect(html).toContain('href="/sections/rejoindre-une-action"');
    expect(html).not.toContain('href="/actions/new"');
    expect(html).not.toContain('href="/sign-in"');
    expect(html).toContain("!grid-cols-2 mx-auto mt-8 w-full max-w-[38rem]");
    expect(html.match(/data-cmm-button-tone="secondary"/gu)).toHaveLength(3);
    expect(html).toContain('data-cmm-button-width="auto"');
    expect(html).not.toContain("Se connecter / S&#x27;inscrire");
    expect(html).not.toContain("Créer une action");
  });

  it("uses the shared locale preference for English hero and tutorial content", () => {
    preferences.locale = "en";
    const html = renderToStaticMarkup(
      <HomeHero metrics={[]} impactSnapshot={null} />,
    );

    expect(html).toContain("Cleaner places, together");
    expect(html).toContain("Growing civic engagement for cleaner communities and a more sustainable future.");
    expect(html).not.toContain("open-source platform");
    expect(html).not.toContain("school workshops in development");
    expect(html).toContain("Agir · Cartographier · Impacter · Sensibiliser");
    expect(html).toContain("New to CleanMyMap?");
    expect(html).toContain("Ribbon tutorial");
    expect(html).toContain('aria-label="French"');
    expect(html).toContain('aria-label="English"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('href="/actions/map"');
    expect(html).toContain('href="/sections/rejoindre-une-action"');
    expect(html).toContain("View the map");
    expect(html).toContain("Join an action");
    expect(html).not.toContain('href="/sign-in"');
    expect(html).not.toContain('href="/actions/new"');
  });

  it("switches locale from the accessible controls and formats a published snapshot date", () => {
    const onSetLocale = vi.fn();
    preferences.setLocale = onSetLocale;
    const snapshot = { generatedAt: "2026-11-01T00:00:00.000Z", methodologyVersion: "2026-11" } as never;
    const findElements = (node: ReactNode): ReactElement[] => {
      if (node === null || node === undefined || typeof node !== "object") return [];
      if (!isValidElement(node)) return Children.toArray(node).flatMap(findElements);
      return [node, ...Children.toArray((node.props as { children?: ReactNode }).children).flatMap(findElements)];
    };
    const hero = HomeHero({ metrics: [], impactSnapshot: snapshot });
    const markup = renderToStaticMarkup(hero);
    expect(markup).toContain("1 nov. 2026");

    const switcher = findElements(hero).find((element) =>
      typeof element.type === "function" && element.type.name === "HomeHeroLocaleSwitcher",
    );
    expect(switcher).toBeDefined();
    const switcherMarkup = (switcher!.type as (props: unknown) => ReactNode)(switcher!.props);
    const controls = findElements(switcherMarkup).filter((element) => element.type === "button");
    (controls[1]!.props as { onClick: () => void }).onClick();
    (controls[0]!.props as { onClick: () => void }).onClick();
    expect(onSetLocale.mock.calls).toEqual([["en"], ["fr"]]);
  });
});
