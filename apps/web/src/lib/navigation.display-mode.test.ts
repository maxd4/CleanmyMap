import { describe, expect, it } from "vitest";
import {
  getNavigationLabels,
  getActiveSpaceForPath,
  getNavigationCategoriesForProfile,
  getNavigationProfileOverview,
  getNavigationSommaireSpacesForProfile,
  getNavigationSpacesForProfile,
  getProfileNavigationEntries,
} from "./navigation";

const PROFILES = [
  "benevole",
  "coordinateur",
  "scientifique",
  "entreprise",
  "elu",
  "admin",
  "max",
] as const;
const DISPLAY_MODES = ["exhaustif", "sobre", "minimaliste"] as const;
const EXPECTED_ACT_HREFS = [
  "/sections/rejoindre-une-action",
  "/actions/new",
  "/signalement",
] as const;
const FORBIDDEN_ACT_ROUTE_IDS = [
  "route",
  "weather",
  "trash-spotter",
  "history",
] as const;
const EXPECTED_NETWORK_ROUTE_IDS = [
  "messagerie",
  "annuaire",
  "open-data",
  "funding",
] as const;
const EXPECTED_FEDERATION_NETWORK_ROUTE_IDS = [
  ...EXPECTED_NETWORK_ROUTE_IDS,
  "actors",
] as const;

function collectRouteIds(
  profile: "benevole" | "coordinateur" | "scientifique" | "entreprise" | "elu" | "admin" | "max",
  mode: "exhaustif" | "sobre" | "minimaliste",
) {
  return getNavigationSpacesForProfile(profile, mode).flatMap((space) =>
    space.items.map((item) => item.routeId),
  );
}

describe("navigation display modes", () => {
  it("renders category destinations in the Sommaire while keeping them out of the primary ribbon", () => {
    const sommaireOnlyRoutes = ["/sections/leaderboard", "/learn/ecole", "/sections/trash-spotter"];
    for (const profile of PROFILES) {
      for (const mode of DISPLAY_MODES) {
        const sommaire = getNavigationSommaireSpacesForProfile(profile, mode);
        const ribbon = getNavigationSpacesForProfile(profile, mode);
        const linksIn = (spaces: typeof sommaire) => spaces.flatMap((space) => space.items.map((item) => item.href));
        const displayed = linksIn(sommaire);
        const primary = linksIn(ribbon);

        expect(sommaire.find((space) => space.id === "visualize")?.items.map((item) => item.href)).toContain("/sections/leaderboard");
        expect(sommaire.find((space) => space.id === "learn")?.items.map((item) => item.href)).toContain("/learn/ecole");
        expect(sommaire.find((space) => space.id === "act")?.items.map((item) => item.href)).toContain("/sections/trash-spotter");
        expect(displayed.filter((href) => sommaireOnlyRoutes.includes(href))).toHaveLength(sommaireOnlyRoutes.length);
        expect(primary).not.toEqual(expect.arrayContaining(sommaireOnlyRoutes));
      }
    }
  });

  it("exposes exactly the canonical three Agir entries in every profile and mode", () => {
    for (const profile of PROFILES) {
      for (const displayMode of DISPLAY_MODES) {
        const actSpace = getNavigationSpacesForProfile(profile, displayMode).find(
          (space) => space.id === "act",
        );

        expect(actSpace?.items.map((item) => item.href)).toEqual(EXPECTED_ACT_HREFS);
        expect(actSpace?.items.map((item) => item.routeId)).not.toEqual(
          expect.arrayContaining([...FORBIDDEN_ACT_ROUTE_IDS]),
        );
      }
    }
  });

  it("keeps the non-Agir navigation blocks unchanged", () => {
    const spaces = getNavigationSpacesForProfile("benevole", "exhaustif");

    expect(spaces.find((space) => space.id === "home")?.items.map((item) => item.routeId)).toEqual([
      "dashboard",
      "explorer",
    ]);
    expect(spaces.find((space) => space.id === "visualize")?.items.map((item) => item.routeId)).toEqual([
      "map",
      "methodologie",
      "reports",
      "gamification",
    ]);
    expect(spaces.flatMap((space) => space.items.map((item) => item.routeId))).not.toContain("leaderboard");
    expect(spaces.find((space) => space.id === "network")?.items.map((item) => item.routeId)).toEqual(EXPECTED_NETWORK_ROUTE_IDS);
    expect(spaces.find((space) => space.id === "learn")?.items.map((item) => item.routeId)).toEqual([
      "learn-comprendre",
      "learn-bonnes-pratiques",
      "learn-sentrainer",
      "learn-ecole",
    ]);
    const categories = getNavigationCategoriesForProfile("benevole", "exhaustif");
    expect(categories.flatMap((category) => category.items.map((item) => item.href))).toEqual(expect.arrayContaining([
      "/sections/leaderboard",
      "/learn/ecole",
      "/sections/trash-spotter",
    ]));
    expect(categories.find((category) => category.id === "analysis")?.items.map((item) => item.href)).toContain("/sections/leaderboard");
    expect(categories.find((category) => category.id === "resources")?.items.map((item) => item.href)).toContain("/learn/ecole");
  });

  it("preserves navigation and active space for every profile, locale and mode", () => {
    for (const profile of PROFILES) {
      for (const locale of ["fr", "en"] as const) {
        const spaces = getNavigationSpacesForProfile(profile, "exhaustif", locale);
        const categories = getNavigationCategoriesForProfile(profile, "exhaustif", locale);
        for (const mode of DISPLAY_MODES) {
          expect(getNavigationSpacesForProfile(profile, mode, locale)).toEqual(spaces);
          expect(getNavigationCategoriesForProfile(profile, mode, locale)).toEqual(categories);
          for (const space of spaces) {
            for (const item of space.items) {
              expect(getActiveSpaceForPath(profile, item.href, mode)).toBe(
                getActiveSpaceForPath(profile, item.href, "exhaustif"),
              );
            }
          }
        }
      }
    }
  });

  it("preserves profile-based exclusions in minimaliste mode", () => {
    const minimaliste = collectRouteIds("coordinateur", "minimaliste");

    expect(minimaliste).toContain("dashboard");
    expect(minimaliste).toContain("map");
    expect(minimaliste).toContain("rejoindre-une-action");
    expect(minimaliste).not.toContain("profile");
    expect(minimaliste).not.toContain("climate");
    expect(minimaliste).not.toContain("recycling");
  });

  it("preserves primary and secondary actions for every profile and mode", () => {
    for (const profile of PROFILES) {
      const expected = getNavigationProfileOverview(profile, "exhaustif");
      for (const mode of DISPLAY_MODES) {
        expect(getNavigationProfileOverview(profile, mode)).toEqual(expected);
      }
    }
    expect(getNavigationProfileOverview("coordinateur", "sobre").secondaryCTA).not.toBeNull();
  });

  it("mentions the active display mode in navigation labels", () => {
    const labels = getNavigationLabels("fr", "scientifique", {
      isAdmin: false,
      displayMode: "minimaliste",
    });
    expect(labels.summary).toContain("mode essentiel");
  });

  it("uses the visible section count in the navigation title", () => {
    const labels = getNavigationLabels("fr", "benevole", {
      isAdmin: false,
      displayMode: "exhaustif",
    });

    expect(labels.navTitle).toBe("Navigation en 5 sections");
  });

  it("keeps the product order", () => {
    const scientifiqueSpaceIds = getNavigationSpacesForProfile(
      "scientifique",
      "exhaustif",
    ).map((space) => space.id);
    const adminSpaceIds = getNavigationSpacesForProfile(
      "admin",
      "exhaustif",
    ).map((space) => space.id);

    expect(scientifiqueSpaceIds).toEqual([
      "home",
      "act",
      "visualize",
      "network",
      "learn",
    ]);
    expect(adminSpaceIds).toEqual([
      "home",
      "act",
      "visualize",
      "network",
      "learn",
    ]);
  });

  it("exposes the dedicated learn pages in the learn space", () => {
    const learnSpace = getNavigationSpacesForProfile("benevole", "exhaustif").find(
      (space) => space.id === "learn",
    );

    expect(learnSpace?.items.map((item) => item.routeId)).toEqual([
      "learn-comprendre",
      "learn-bonnes-pratiques",
      "learn-sentrainer",
      "learn-ecole",
    ]);
  });

  it("moves discussion channels into the network space", () => {
    const networkSpace = getNavigationSpacesForProfile(
      "coordinateur",
      "exhaustif",
    ).find((space) => space.id === "network");

    expect(networkSpace?.items.map((item) => item.routeId)).toEqual(EXPECTED_FEDERATION_NETWORK_ROUTE_IDS);
  });

  it("moves impact pages into the visualize space", () => {
    const visualizeSpace = getNavigationSpacesForProfile(
      "coordinateur",
      "exhaustif",
    ).find((space) => space.id === "visualize");

    expect(visualizeSpace?.items.map((item) => item.routeId)).toEqual([
      "map",
      "methodologie",
      "reports",
      "gamification",
    ]);
  });

  it("keeps the home block focused on entry and decision pages", () => {
    const benevoleHomeSpace = getNavigationSpacesForProfile(
      "benevole",
      "exhaustif",
    ).find((space) => space.id === "home");
    const adminHomeSpace = getNavigationSpacesForProfile(
      "admin",
      "exhaustif",
    ).find((space) => space.id === "home");
    const eluHomeSpace = getNavigationSpacesForProfile(
      "elu",
      "exhaustif",
    ).find((space) => space.id === "home");
    const coordinateurHomeSpace = getNavigationSpacesForProfile("coordinateur", "exhaustif").find((space) => space.id === "home");
    const scientifiqueHomeSpace = getNavigationSpacesForProfile("scientifique", "exhaustif").find((space) => space.id === "home");
    const maxHomeSpace = getNavigationSpacesForProfile("max", "exhaustif").find((space) => space.id === "home");

    expect(benevoleHomeSpace?.items.map((item) => item.routeId)).toEqual([
      "dashboard",
      "explorer",
    ]);
    expect(adminHomeSpace?.items.map((item) => item.routeId)).toEqual([
      "dashboard",
      "explorer",
      "admin",
    ]);
    expect(eluHomeSpace?.items.map((item) => item.routeId)).toEqual([
      "dashboard",
      "explorer",
      "sponsor",
      "elus",
    ]);
    expect(coordinateurHomeSpace?.items.map((item) => item.routeId)).toEqual(["dashboard", "explorer", "pilotage"]);
    expect(scientifiqueHomeSpace?.items.map((item) => item.routeId)).toEqual(["dashboard", "explorer"]);
    expect(collectRouteIds("scientifique", "exhaustif")).toContain("reports");
    expect(maxHomeSpace?.items.map((item) => item.routeId)).toEqual(["dashboard", "explorer", "sponsor", "elus", "admin"]);
    for (const profile of ["scientifique", "elu", "admin", "max"] as const) {
      expect(collectRouteIds(profile, "exhaustif")).not.toContain("pilotage");
    }
  });

  it("keeps the network block limited to its four canonical destinations", () => {
    const networkSpace = getNavigationSpacesForProfile(
      "max",
      "exhaustif",
    ).find((space) => space.id === "network");

    expect(networkSpace?.items.map((item) => item.routeId)).toEqual(EXPECTED_NETWORK_ROUTE_IDS);
  });

  it("keeps network destinations deterministic and exposes federation to coordinators and enterprises", () => {
    for (const profile of PROFILES) {
      for (const displayMode of DISPLAY_MODES) {
        const networkSpace = getNavigationSpacesForProfile(profile, displayMode).find(
          (space) => space.id === "network",
        );
        const includesFederation = profile === "coordinateur" || profile === "entreprise";
        const expectedRouteIds = includesFederation
          ? EXPECTED_FEDERATION_NETWORK_ROUTE_IDS
          : EXPECTED_NETWORK_ROUTE_IDS;

        expect(networkSpace?.items.map((item) => item.routeId)).toEqual(expectedRouteIds);
        const expectedHrefs = [
          "/sections/messagerie",
          "/sections/annuaire",
          "/sections/open-data",
          "/sections/funding",
          ...(includesFederation ? ["/sections/actors"] : []),
        ];
        expect(networkSpace?.items.map((item) => item.href)).toEqual(expectedHrefs);
        expect(networkSpace?.items.map((item) => item.routeId)).not.toEqual(
          expect.arrayContaining(["community", "feedback"]),
        );
      }
    }
  });

  it("uses sentence case labels in visible navigation items", () => {
    const homeSpace = getNavigationSpacesForProfile(
      "max",
      "exhaustif",
    ).find((space) => space.id === "home");
    const learnSpace = getNavigationSpacesForProfile(
      "benevole",
      "exhaustif",
    ).find((space) => space.id === "learn");
    const visualizeSpace = getNavigationSpacesForProfile(
      "coordinateur",
      "exhaustif",
    ).find((space) => space.id === "visualize");

    expect(homeSpace?.items.map((item) => item.label.fr)).toEqual([
      "Mon espace",
      "Sommaire",
      "Portail décideurs",
      "Gouvernance",
      "Administration",
    ]);
    expect(learnSpace?.items.map((item) => item.label.fr)).toContain("S'entraîner");
    expect(visualizeSpace?.items.map((item) => item.label.fr)).toContain("Rapports d'impact");
    expect(visualizeSpace?.items.map((item) => item.label.fr)).toContain("Méthodologie");
  });

  it("keeps decision pages out of separate visible spaces", () => {
    const benevoleSpaceIds = getNavigationSpacesForProfile(
      "benevole",
      "exhaustif",
    ).map((space) => space.id);

    expect(benevoleSpaceIds).toEqual([
      "home",
      "act",
      "visualize",
      "network",
      "learn",
    ]);
    expect(benevoleSpaceIds).not.toContain("connect");
    expect(benevoleSpaceIds).not.toContain("impact");
  });

  it("places feedback in the community category", () => {
    const categories = getNavigationCategoriesForProfile("max", "exhaustif");
    const pilotageCategory = categories.find((category) => category.id === "pilotage");
    const communityCategory = categories.find((category) => category.id === "community");

    expect(pilotageCategory?.items.map((item) => item.routeId)).not.toContain("feedback");
    expect(communityCategory?.items.map((item) => item.routeId)).toContain("feedback");
  });

  it("limits profile switch entries to active profile for non-admin users", () => {
    const nonAdminEntries = getProfileNavigationEntries({
      currentProfile: "coordinateur",
      isAdmin: false,
    });
    const adminEntries = getProfileNavigationEntries({
      currentProfile: "coordinateur",
      isAdmin: true,
    });
    const maxEntries = getProfileNavigationEntries({
      currentProfile: "max",
      isAdmin: true,
    });

    expect(nonAdminEntries).toHaveLength(1);
    expect(nonAdminEntries[0]?.id).toBe("coordinateur");
    expect(adminEntries.length).toBeGreaterThan(nonAdminEntries.length);
    expect(adminEntries.some((entry) => entry.id === "admin")).toBe(true);
    expect(maxEntries.some((entry) => entry.id === "max")).toBe(true);
  });
});
