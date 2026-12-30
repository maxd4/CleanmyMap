import { describe, expect, it } from "vitest";
import {
  PRIVATE_APP_ROUTE_PREFIXES,
  PUBLIC_APP_SITEMAP_PATHS,
  getPublicSectionSitemapPaths,
  getPrivateSectionRoutes,
  getPublicNoindexSectionRoutes,
  buildSeoRedirectTarget,
  isPrivateAppPath,
  isPublicNoindexPath,
  SEO_REDIRECT_TARGETS,
  SEO_HTTP_REDIRECT_SOURCES,
} from "./indexability";
import {
  DASHBOARD_ROUTE,
  PROFIL_ROUTE,
} from "@/lib/accueil-pilotage-routes";
import { RUBRIQUE_REGISTRY } from "@/lib/sections-registry";

type SectionDefinition = Extract<
  (typeof RUBRIQUE_REGISTRY)[number],
  { kind: "section" }
>;

describe("indexability helpers", () => {
  it("keeps private and unfinished routes out of the public sitemap list", () => {
    const publicSitemapPaths = [...PUBLIC_APP_SITEMAP_PATHS] as readonly string[];
    const privatePrefixes = [...PRIVATE_APP_ROUTE_PREFIXES] as readonly string[];

    expect(publicSitemapPaths).not.toContain(DASHBOARD_ROUTE);
    expect(publicSitemapPaths).not.toContain(PROFIL_ROUTE);
    expect(publicSitemapPaths).not.toContain("/sign-in");
    expect(publicSitemapPaths).not.toContain("/sign-up");

    expect(publicSitemapPaths).toContain("/actions/map");
    expect(publicSitemapPaths).toContain("/estimateur-token-ia");
    expect(publicSitemapPaths).toContain("/spogomi");
    expect(publicSitemapPaths).toContain("/spogomi/reglements-documents");
    expect(publicSitemapPaths).toContain("/actions/new");
    expect(publicSitemapPaths).toContain("/signalement");
    expect(publicSitemapPaths).toContain("/contact");
    expect(publicSitemapPaths).toContain("/learn/ecole");
    expect(publicSitemapPaths).toContain("/learn/ateliers");
    expect(publicSitemapPaths).toContain("/learn/s-entrainer");
    expect(publicSitemapPaths).not.toContain("/learn/sentrainer");
    expect(publicSitemapPaths).not.toContain("/learn/empreinte-ia");
    expect(publicSitemapPaths).not.toContain("/explorer");
    expect(publicSitemapPaths).not.toContain("/en");
    expect(publicSitemapPaths).not.toContain("/conditions-utilisation");

    // Aucun page.tsx canonique /learn n'existe dans l'état audité.
    expect(publicSitemapPaths).not.toContain("/learn");

    for (const prefix of privatePrefixes) {
      expect(
        publicSitemapPaths.some(
          (pathname) =>
            pathname === prefix || pathname.startsWith(`${prefix}/`),
        ),
      ).toBe(false);
    }
  });

  it("marks internal and unfinished routes as private", () => {
    expect(isPrivateAppPath("/onboarding")).toBe(true);
    expect(isPrivateAppPath("/reglages")).toBe(true);
    expect(isPrivateAppPath("/actions/new")).toBe(false);
    expect(isPrivateAppPath("/partners/dashboard")).toBe(true);
    expect(isPrivateAppPath("/impressions/brigade-verte")).toBe(true);
    expect(isPrivateAppPath("/impressions/brigade-verte/preview")).toBe(true);
    expect(isPrivateAppPath("/impressions/rapport")).toBe(true);
    expect(isPrivateAppPath(DASHBOARD_ROUTE)).toBe(true);

    expect(isPrivateAppPath("/actions/map")).toBe(false);
    expect(isPrivateAppPath("/spogomi")).toBe(false);
    expect(isPrivateAppPath("/spogomi/coupe-paris/gestion")).toBe(true);
    expect(isPrivateAppPath("/spogomi/coupe-paris/espace")).toBe(true);
    expect(isPrivateAppPath("/spogomi/coupe-paris/equipe")).toBe(true);
    expect(isPrivateAppPath("/spogomi/mes-evenements")).toBe(true);
    expect(isPrivateAppPath("/spogomi/nouveau")).toBe(true);
    expect(isPrivateAppPath("/spogomi/assistance")).toBe(true);
    expect(isPrivateAppPath("/spogomi/demonstration/cachan")).toBe(false);
    expect(isPrivateAppPath("/partners/network")).toBe(false);
    expect(isPrivateAppPath("/learn/ecole")).toBe(false);
    expect(isPublicNoindexPath("/sign-in")).toBe(true);
    expect(isPublicNoindexPath("/docs/seo/README.md")).toBe(true);
    expect(isPublicNoindexPath("/explorer")).toBe(true);
    expect(isPrivateAppPath("/explorer")).toBe(false);
  });

  it("keeps legacy aliases explicit and out of the page sitemap contract", () => {
    expect(SEO_REDIRECT_TARGETS["/en"]).toBe("/");
    expect(SEO_REDIRECT_TARGETS["/admin/godmode"]).toBe("/admin/console");
    expect(SEO_REDIRECT_TARGETS["/learn/sentrainer"]).toBe("/learn/s-entrainer");
    expect(SEO_REDIRECT_TARGETS["/prints/report"]).toBe("/impressions/rapport");
    expect(SEO_REDIRECT_TARGETS["/prints/brigade-verte"]).toBe("/impressions/brigade-verte");
    expect(buildSeoRedirectTarget("/learn/sentrainer", { mode: "ecole", level: "6e" }))
      .toBe("/learn/s-entrainer?mode=ecole&level=6e");
    expect(buildSeoRedirectTarget("/sections/actors", { tab: "directory", source: "legacy" })).toBe("/sections/annuaire?tab=map&source=legacy");
    expect(SEO_REDIRECT_TARGETS["/sections/route"]).toContain("/actions/new");
    expect(SEO_REDIRECT_TARGETS["/sections/weather"]).toContain("/actions/new");
    expect(buildSeoRedirectTarget("/partners/network", { tab: "dm", source: "legacy" }))
      .toBe("/sections/annuaire?source=legacy");
    expect(buildSeoRedirectTarget("/community", { tab: "partners" }))
      .toBe("/sections/annuaire");
    expect(buildSeoRedirectTarget("/sections/community", { eventId: "event-1" }))
      .toBe("/sections/rejoindre-une-action?communityEventId=event-1&tab=future");
    expect(buildSeoRedirectTarget("/sections/community", { actionId: "action-1" }))
      .toBe("/sections/rejoindre-une-action?actionId=action-1");
    expect(buildSeoRedirectTarget("/partners/network", { eventId: "event-2" }))
      .toBe("/sections/rejoindre-une-action?communityEventId=event-2&tab=future");
    expect(
      buildSeoRedirectTarget(
        "/sections/route",
        new URLSearchParams("panel=legacy&source=legacy"),
      ),
    ).toBe("/actions/new?panel=itineraire&source=legacy");
    expect(
      buildSeoRedirectTarget(
        "/sections/weather",
        new URLSearchParams("panel=legacy&source=legacy"),
      ),
    ).toBe("/actions/new?panel=meteo&source=legacy");
    expect(
      buildSeoRedirectTarget("/sections/dm", {
        tab: "legacy",
        source: "legacy",
      }),
    ).toBe("/sections/messagerie?tab=dm&source=legacy");
    expect(SEO_HTTP_REDIRECT_SOURCES).not.toContain("/onboarding/localisation");
    for (const alias of Object.keys(SEO_REDIRECT_TARGETS)) {
      expect(PUBLIC_APP_SITEMAP_PATHS).not.toContain(alias);
    }
  });

  it("only emits public visible section routes for the sitemap", () => {
    const publicSectionRoutes = getPublicSectionSitemapPaths();
    const privateSectionRoutes = getPrivateSectionRoutes();
    const publicVisibleRoutes = [...publicSectionRoutes] as readonly string[];
    const privateRoutes = [...privateSectionRoutes] as readonly string[];

    expect(publicVisibleRoutes.length).toBeGreaterThan(0);

    for (const route of publicVisibleRoutes) {
      expect(route.startsWith("/sections/")).toBe(true);
      expect(isPrivateAppPath(route)).toBe(false);
      expect(privateRoutes).not.toContain(route);
    }

    for (const route of privateRoutes) {
      expect(publicVisibleRoutes).not.toContain(route);
    }

    const finalizedSections = RUBRIQUE_REGISTRY.filter(
      (item): item is SectionDefinition =>
        item.kind === "section" &&
        item.availability === "available" &&
        item.implementation === "finalized",
    );
    const expectedPublicSectionIds = [
        "annuaire",
        "climate",
        "compost",
        "funding",
        "open-data",
        "recycling",
        "rejoindre-une-action",
      ];
    const expectedPublicRoutes = finalizedSections
      .filter((item) => expectedPublicSectionIds.includes(item.id))
      .map((item) => item.route)
      .sort((a, b) => a.localeCompare(b, "fr"));
    const expectedPrivateRoutes = RUBRIQUE_REGISTRY.filter(
      (item): item is SectionDefinition =>
        item.kind === "section" &&
        ["elus", "gamification", "messagerie"].includes(item.id),
    )
      .map((item) => item.route)
      .sort((a, b) => a.localeCompare(b, "fr"));

    expect(publicVisibleRoutes).toEqual(expectedPublicRoutes);
    expect(privateRoutes).toEqual(expectedPrivateRoutes);
    expect(publicVisibleRoutes).not.toContain("/sections/community");
    expect(publicVisibleRoutes).toContain("/sections/annuaire");
    expect(privateRoutes).toContain("/sections/gamification");
    expect(privateRoutes).toContain("/sections/messagerie");
    expect(privateRoutes).not.toContain("/sections/feedback");
    expect(privateRoutes).not.toContain("/sections/trash-spotter");
    expect(getPublicNoindexSectionRoutes()).toEqual([
      "/sections/feedback",
      "/sections/leaderboard",
      "/sections/trash-spotter",
    ]);
  });

  it("keeps the public leaderboard noindex and out of the sitemap", () => {
    expect(isPublicNoindexPath("/sections/leaderboard")).toBe(true);
    expect(isPrivateAppPath("/sections/leaderboard")).toBe(false);
    expect(getPublicSectionSitemapPaths()).not.toContain("/sections/leaderboard");
    expect(getPrivateSectionRoutes()).not.toContain("/sections/leaderboard");
    expect(getPrivateSectionRoutes()).toContain("/sections/gamification");
  });
});
