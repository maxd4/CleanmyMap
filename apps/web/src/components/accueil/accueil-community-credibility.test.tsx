import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HomeCommunityActivitySummary } from "@/lib/accueil/data";

const state = vi.hoisted(() => ({
  isNearViewport: false,
  displayMode: "exhaustif" as "exhaustif" | "minimaliste" | "sobre",
  swrCalls: [] as unknown[][],
}));

vi.mock("@/components/ui/use-in-view-once", () => ({
  useInViewOnce: () => ({
    ref: { current: null },
    isInView: state.isNearViewport,
  }),
}));

vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => ({ displayMode: state.displayMode, locale: "fr" }),
  useOptionalSiteLocale: () => "fr",
}));

vi.mock("swr", () => ({
  default: (...args: unknown[]) => {
    state.swrCalls.push(args);
    return { data: undefined, error: undefined };
  },
}));

import {
  fetchHomepageActivity,
  HomeCommunityCredibility,
  HOMEPAGE_ACTIVITY_UNAVAILABLE_MESSAGE,
} from "./accueil-community-credibility";

const EMPTY_ACTIVITY = {
  visibleActions: 0,
  distinctLocations: 0,
  items: [],
};

const ONE_ITEM_ACTIVITY: HomeCommunityActivitySummary = {
  visibleActions: 1,
  distinctLocations: 1,
  items: [
    {
      id: "action-1",
      actor: "La Brigade Verte",
      initials: "LB",
      action: "Action terrain",
      title: "La Brigade Verte a réuni 10 bénévoles le 14/04/2026",
      summary: "Action vérifiée",
      location: "Canal Saint-Martin, Paris",
      timeLabel: "Il y a 2 j",
      dateLabel: "2026-04-14",
      statusLabel: "Vérifiée",
      volunteersCount: 10,
      cigaretteButts: 320,
      wasteKg: 18,
      image: { source: "none", url: null, alt: "", isFallback: false },
      tone: "emerald" as const,
    },
  ],
};

const ACTIVITY_RESPONSE = {
  activity: ONE_ITEM_ACTIVITY,
  errorMessage: null,
};

afterEach(() => {
  state.isNearViewport = false;
  state.displayMode = "exhaustif";
  state.swrCalls = [];
  vi.unstubAllGlobals();
});

describe("HomeCommunityCredibility action hierarchy", () => {
  it("does not load the decorative reveal while preserving near-viewport data refresh", () => {
    const source = readFileSync(
      new URL("./accueil-community-credibility.tsx", import.meta.url),
      "utf8",
    );

    expect(source).not.toContain('import("./accueil-community-credibility-reveal")');
    expect(source).not.toContain("HomeCommunityCredibilityReveal");
    expect(source).not.toContain('from "@/lib/animations/use-gsap-reveal"');
  });

  it("keeps credibility concise and focused on documented origins and proof", () => {
    const markup = renderToStaticMarkup(
      <HomeCommunityCredibility activity={EMPTY_ACTIVITY} />,
    );

    expect(markup.match(/data-credibility-combined-card/g)).toHaveLength(1);
    expect(markup).not.toContain("data-credibility-ecosystem-step");
    expect(markup).toContain("Né au sein du DU Engagement de Sorbonne Université");
    expect(markup).toContain("méthodologie publiée et d’un code open source");
    expect(markup).not.toContain("Les ressources numériques et les ateliers se complètent");
    expect(markup).not.toContain("Sensibiliser");
    expect(markup).not.toContain('href="/learn/ecole"');
    expect(markup).not.toContain("Découvrir les ateliers scolaires");
    expect(markup).toContain('href="/methodologie#indicateurs-impact-terrain"');
    expect(markup).toContain('href="https://github.com/maxd4/CleanMyMap"');
    expect(markup).toContain("Origine, méthode et transparence");
  });

  it.each(["minimaliste", "sobre"] as const)("keeps project context available on demand in %s", (displayMode) => {
    state.displayMode = displayMode;
    const markup = renderToStaticMarkup(<HomeCommunityCredibility activity={EMPTY_ACTIVITY} />);

    expect(markup).toContain('data-disclosure-tone="emerald"');
    expect(markup).toContain("Origine, méthode et transparence");
    expect(markup).not.toMatch(/<details open[^>]*data-disclosure-tone="emerald"/);
    expect(markup).toContain("Né au sein du DU Engagement de Sorbonne Université");
    expect(markup).toContain('href="/reports"');
  });

  it("puts the gold impact report first in the community actions", () => {
    const markup = renderToStaticMarkup(
      <HomeCommunityCredibility activity={EMPTY_ACTIVITY} />,
    );

    const reportIndex = markup.indexOf('href="/reports"');
    const declarationIndex = markup.indexOf('href="/actions/new"');
    const joinIndex = markup.indexOf(
      'href="/sections/rejoindre-une-action"',
    );

    expect(reportIndex).toBeGreaterThan(-1);
    expect(reportIndex).toBeLessThan(declarationIndex);
    expect(declarationIndex).toBeLessThan(joinIndex);
    expect(markup).toContain('data-cmm-button-tone="critical"');
  });

  it("puts the violet discussion link first in the partner actions", () => {
    const markup = renderToStaticMarkup(
      <HomeCommunityCredibility activity={EMPTY_ACTIVITY} />,
    );

    const discussionIndex = markup.indexOf('href="/sections/messagerie"');
    const mapIndex = markup.indexOf('href="/actions/map"');
    const partnersIndex = markup.indexOf(
      'href="/sections/annuaire"',
    );

    expect(discussionIndex).toBeGreaterThan(-1);
    expect(discussionIndex).toBeLessThan(mapIndex);
    expect(mapIndex).toBeLessThan(partnersIndex);
    expect(markup).toContain(">Discuter<");
    expect(markup).toContain('data-cmm-button-tone="important"');
  });

  it("renders only the real action instead of reserving empty cards", () => {
    const markup = renderToStaticMarkup(
      <HomeCommunityCredibility activity={ONE_ITEM_ACTIVITY} />,
    );

    expect(markup.match(/data-home-community-action-card/g)).toHaveLength(1);
    expect(markup).not.toContain("data-home-community-action-placeholder");
    expect(markup).toContain(
      'href="/actions/map?actionId=action-1"',
    );
    expect(markup).toContain(
      'aria-label="Voir l&#x27;action La Brigade Verte a réuni 10 bénévoles le 14/04/2026"',
    );
  });

  it("shows one compact state when no verified actions are available", () => {
    const markup = renderToStaticMarkup(
      <HomeCommunityCredibility activity={EMPTY_ACTIVITY} />,
    );

    expect(markup.match(/data-home-community-action-empty-state/g)).toHaveLength(1);
    expect(markup).toContain("Aucune action vérifiée disponible pour le moment.");
    expect(markup).not.toContain("data-home-community-action-placeholder");
  });

  it("parses a valid JSON activity response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(ACTIVITY_RESPONSE), { status: 200 }),
      ),
    );

    await expect(fetchHomepageActivity("/api/homepage/activity")).resolves.toEqual(
      ACTIVITY_RESPONSE,
    );
  });

  it("normalizes a JSON 503 response to the stable public error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            activity: { visibleActions: 0, distinctLocations: 0, items: [] },
            errorMessage: "Database timeout",
          }),
          { status: 503 },
        ),
      ),
    );

    await expect(fetchHomepageActivity("/api/homepage/activity")).rejects.toMatchObject({
      message: HOMEPAGE_ACTIVITY_UNAVAILABLE_MESSAGE,
    });
  });

  it.each([
    ["an empty body", ""],
    ["a non-JSON body", "Service unavailable"],
    ["invalid JSON", "{"],
  ])("normalizes %s to the stable public error", async (_description, body) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(body, { status: 200 })),
    );

    await expect(fetchHomepageActivity("/api/homepage/activity")).rejects.toMatchObject({
      message: HOMEPAGE_ACTIVITY_UNAVAILABLE_MESSAGE,
    });
  });

  it("never renders technical activity errors in the public HTML", () => {
    const markup = renderToStaticMarkup(
      <HomeCommunityCredibility
        activity={ONE_ITEM_ACTIVITY}
        errorMessage="Unexpected end of JSON input"
      />,
    );

    expect(markup).toContain(HOMEPAGE_ACTIVITY_UNAVAILABLE_MESSAGE);
    expect(markup).toContain("La Brigade Verte a réuni 10 bénévoles le 14/04/2026");
    expect(markup).not.toContain("Unexpected end of JSON input");
    expect(markup).not.toContain("Supabase");
  });

  it("defers the activity revalidation until the section approaches the viewport", () => {
    renderToStaticMarkup(<HomeCommunityCredibility activity={EMPTY_ACTIVITY} />);

    expect(state.swrCalls[0]?.[0]).toBeNull();

    state.isNearViewport = true;
    renderToStaticMarkup(<HomeCommunityCredibility activity={EMPTY_ACTIVITY} />);

    expect(state.swrCalls[1]?.[0]).toBe("/api/homepage/activity");
  });
});
