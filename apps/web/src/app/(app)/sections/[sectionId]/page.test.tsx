import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSafeAuthSession: vi.fn(),
  getSectionRubriqueById: vi.fn(),
  getServerLocale: vi.fn(),
}));

vi.mock("@/lib/auth/safe-session", () => ({
  getSafeAuthSession: mocks.getSafeAuthSession,
}));

vi.mock("@/lib/sections-registry", () => ({
  getSectionRubriqueById: mocks.getSectionRubriqueById,
  getSectionRouteParams: () => [],
}));

vi.mock("@/lib/server-preferences", () => ({
  getServerLocale: mocks.getServerLocale,
}));

vi.mock("@/lib/sections/public-section-snapshots", () => ({
  loadPublicSectionInitialData: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/components/sections/rubriques/section-renderer", () => ({
  SectionRenderer: ({
    section,
    initialSearchParams,
  }: {
    section: { id: string };
    initialSearchParams?: Record<string, string | string[] | undefined>;
  }) =>
    React.createElement("div", {
      "data-section-id": section.id,
      "data-initial-tab": initialSearchParams?.tab,
    }),
}));

vi.mock("@/components/ui/clerk-required-gate", () => ({
  ClerkRequiredGate: ({
    children,
    mode,
    signInHref,
  }: {
    children: React.ReactNode;
    mode: string;
    signInHref?: string;
  }) =>
    React.createElement(
      "div",
      { "data-mode": mode, "data-sign-in-href": signInHref },
      children,
    ),
}));

import SectionPage, { generateMetadata } from "./page";
import { SEO_HTTP_REDIRECT_SOURCES } from "@/lib/seo/indexability";

async function expectPublicNoindexMetadata(sectionId: string) {
  mocks.getSectionRubriqueById.mockReturnValue({
    id: sectionId,
    label: { fr: "Page publique", en: "Public page" },
    description: { fr: "Page", en: "Page" },
  });

  const metadata = await generateMetadata({
    params: Promise.resolve({ sectionId }),
    searchParams: Promise.resolve({}),
  });

  expect(metadata.robots).toEqual({ index: false, follow: true, nocache: true });
  expect(metadata).not.toHaveProperty("alternates");
}

describe("section authentication gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSafeAuthSession.mockResolvedValue({ userId: null });
    mocks.getServerLocale.mockResolvedValue("fr");
  });

  it.each(["blur", "disabled"] as const)(
    "returns to the canonical section and preserves useful query parameters in %s mode",
    async (mode) => {
      mocks.getSectionRubriqueById.mockReturnValue({
        id: "messagerie",
        anonymousPresentation: mode,
      });

      const markup = renderToStaticMarkup(
        await SectionPage({
          params: Promise.resolve({ sectionId: "messagerie" }),
          searchParams: Promise.resolve({
            tab: "history",
            filter: ["soil", "water"],
            omitted: undefined,
          }),
        }),
      );

      expect(markup).toContain(`data-mode="${mode}"`);
      expect(markup).toContain(
        'data-sign-in-href="/sign-in?redirect_url=%2Fsections%2Fmessagerie%3Ftab%3Dhistory%26filter%3Dsoil%26filter%3Dwater"',
      );
      expect(mocks.getSafeAuthSession).toHaveBeenCalledTimes(1);
    },
  );

  it("passes Annuaire's initial tab without loading a Clerk session", async () => {
    mocks.getSectionRubriqueById.mockReturnValue({
      id: "annuaire",
      anonymousPresentation: "visible",
    });
    const markup = renderToStaticMarkup(
      await SectionPage({
        params: Promise.resolve({ sectionId: "annuaire" }),
        searchParams: Promise.resolve({ tab: "map" }),
      }),
    );

    expect(markup).toContain('data-section-id="annuaire" data-initial-tab="map"');
    expect(mocks.getSafeAuthSession).not.toHaveBeenCalled();
  });

  it("returns notFound for a legacy alias when the proxy is bypassed", async () => {
    mocks.getSectionRubriqueById.mockReturnValue(undefined);
    await expect(SectionPage({
      params: Promise.resolve({ sectionId: "actors" }),
      searchParams: Promise.resolve({ tab: "directory", source: "legacy" }),
    })).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    expect(mocks.getSafeAuthSession).not.toHaveBeenCalled();
  });

  it("derives noindex metadata for every section alias from the central redirect registry", async () => {
    const sectionAliases = SEO_HTTP_REDIRECT_SOURCES
      .filter((source) => source.startsWith("/sections/"))
      .map((source) => source.slice("/sections/".length));

    for (const sectionId of sectionAliases) {
      const metadata = await generateMetadata({
        params: Promise.resolve({ sectionId }),
        searchParams: Promise.resolve({}),
      });
      expect(metadata.robots, sectionId).toEqual({ index: false, follow: false });
      expect(metadata).not.toHaveProperty("alternates");
    }
  });

  it("renders the public leaderboard without Clerk or the private gamification gate", async () => {
    mocks.getSectionRubriqueById.mockReturnValue({
      id: "leaderboard",
      anonymousPresentation: "visible",
      label: { fr: "Classement public", en: "Public leaderboard" },
      description: { fr: "Classement", en: "Leaderboard" },
    });
    const markup = renderToStaticMarkup(
      await SectionPage({
        params: Promise.resolve({ sectionId: "leaderboard" }),
        searchParams: Promise.resolve({}),
      }),
    );

    expect(markup).toContain('data-section-id="leaderboard"');
    expect(markup).not.toContain("gamification-me");
    expect(mocks.getSafeAuthSession).not.toHaveBeenCalled();
  });

  it("keeps Feedback public and noindex without a canonical URL", async () => {
    await expectPublicNoindexMetadata("feedback");
  });

  it("keeps the public leaderboard noindex without a canonical URL", async () => {
    await expectPublicNoindexMetadata("leaderboard");
  });

  it("keeps private gamification noindex and non-followable", async () => {
    mocks.getSectionRubriqueById.mockReturnValue({
      id: "gamification",
      anonymousPresentation: "disabled",
      label: { fr: "Gamification", en: "Gamification" },
      description: { fr: "Progression", en: "Progression" },
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({ sectionId: "gamification" }),
      searchParams: Promise.resolve({}),
    });

    expect(metadata.robots).toEqual({ index: false, follow: false, nocache: true });
    expect(metadata).not.toHaveProperty("alternates");
  });

  it("keeps public section metadata deterministic and French", async () => {
    mocks.getSectionRubriqueById.mockReturnValue({
      id: "annuaire",
      label: { fr: "Annuaire des acteurs", en: "Directory" },
      description: { fr: "Les acteurs publiés", en: "Published organizations" },
    });

    const metadata = await generateMetadata({
      params: Promise.resolve({ sectionId: "annuaire" }),
      searchParams: Promise.resolve({}),
    });

    expect(metadata.title).toBe("Annuaire des acteurs");
    expect(metadata.description).toBe("Les acteurs publiés");
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.alternates).toEqual({ canonical: "/sections/annuaire" });
    expect(mocks.getServerLocale).not.toHaveBeenCalled();
  });
});
