import { describe, expect, it } from "vitest";
import {
  resolveBasePageFamilyId,
  resolvePageFamily,
} from "@/lib/ui/page-families";
import {
  ADMIN_ROUTE,
  DASHBOARD_ROUTE,
  EXPLORER_ROUTE,
  PROFIL_ROUTE,
} from "@/lib/accueil-pilotage-routes";

describe("page-families resolver", () => {
  it("maps direct routes to the expected families", () => {
    expect(resolveBasePageFamilyId("/")).toBe("homepage");

    expect(resolveBasePageFamilyId(DASHBOARD_ROUTE)).toBe("accueil-pilotage");
    expect(resolveBasePageFamilyId("/reglages")).toBe("systeme");
    expect(resolveBasePageFamilyId(`${PROFIL_ROUTE}/benevole`)).toBe(
      "accueil-pilotage",
    );

    expect(resolveBasePageFamilyId("/actions/new")).toBe("agir");
    expect(resolveBasePageFamilyId("/spogomi")).toBe("agir");
    expect(resolveBasePageFamilyId("/spogomi/coupe-paris/gestion")).toBe("agir");
    expect(resolveBasePageFamilyId("/signalement")).toBe("agir");
    expect(resolveBasePageFamilyId("/actions/map")).toBe(
      "cartographie-impact",
    );
    expect(resolveBasePageFamilyId("/reports")).toBe("cartographie-impact");
    expect(resolveBasePageFamilyId("/gamification")).toBe(
      "cartographie-impact",
    );

    expect(resolveBasePageFamilyId("/community")).toBe(
      "reseau-discussions",
    );
    expect(resolveBasePageFamilyId("/messagerie")).toBe(
      "reseau-discussions",
    );
    expect(resolveBasePageFamilyId("/open-data")).toBe(
      "reseau-discussions",
    );

    expect(resolveBasePageFamilyId("/learn/comprendre")).toBe("apprendre");
    expect(resolveBasePageFamilyId("/sign-in")).toBe("authentification");
    expect(resolveBasePageFamilyId("/conditions-utilisation")).toBe(
      "juridique",
    );
    expect(resolveBasePageFamilyId(ADMIN_ROUTE)).toBe("administration");
    expect(resolveBasePageFamilyId("/impressions/rapport")).toBe("impression");
    expect(resolveBasePageFamilyId("/impressions/brigade-verte")).toBe("impression");
  });

  it("maps documented section routes to their real families", () => {
    expect(resolveBasePageFamilyId("/sections/elus")).toBe(
      "accueil-pilotage",
    );

    expect(resolveBasePageFamilyId("/sections/route")).toBe("agir");
    expect(resolveBasePageFamilyId("/sections/weather")).toBe("agir");
    expect(
      resolveBasePageFamilyId("/sections/rejoindre-un-formulaire"),
    ).toBe("agir");
    expect(resolveBasePageFamilyId("/sections/rejoindre-une-action")).toBe("agir");

    expect(resolveBasePageFamilyId("/sections/gamification")).toBe(
      "cartographie-impact",
    );
    expect(resolveBasePageFamilyId("/sections/leaderboard")).toBe(
      "cartographie-impact",
    );

    for (const route of [
      "/sections/feedback",
      "/sections/actors",
      "/sections/annuaire",
      "/sections/messagerie",
      "/sections/open-data",
      "/sections/funding",
    ]) {
      expect(resolveBasePageFamilyId(route)).toBe("reseau-discussions");
    }

    expect(resolveBasePageFamilyId("/sections/trash-spotter")).toBe("agir");
  });

  it("maps recycling and compost sections to the documented learning family", () => {
    for (const route of ["/sections/recycling", "/sections/compost"]) {
      expect(resolveBasePageFamilyId(route)).toBe("apprendre");
      expect(resolvePageFamily(route)).toMatchObject({ id: "apprendre" });
      expect(resolvePageFamily(route).exceptionId).toBeUndefined();
    }
  });

  it("maps the climate section to the documented impact family", () => {
    expect(resolveBasePageFamilyId("/sections/climate")).toBe("cartographie-impact");
    expect(resolvePageFamily("/sections/climate")).toMatchObject({ id: "cartographie-impact" });
    expect(resolvePageFamily("/sections/climate").exceptionId).toBeUndefined();
  });

  it("falls back to the secours family for unknown routes", () => {
    expect(resolveBasePageFamilyId("/unknown-route")).toBe("secours");
  });

  it("isolates the white canvas to the annuaire while retaining pink button tokens", () => {
    expect(resolvePageFamily("/sections/annuaire")).toMatchObject({
      id: "reseau-discussions",
      backdropToneKey: "pink",
      canvasMode: "white",
      exceptionId: "annuaire-white-canvas",
      hero: { sectionGradient: "from-transparent via-transparent to-transparent" },
    });
    expect(resolvePageFamily("/sections/messagerie").canvasMode).toBeUndefined();
    expect(resolvePageFamily("/sections/rejoindre-un-formulaire").canvasMode).toBeUndefined();
  });

  it("keeps documented exceptions explicit", () => {
    expect(resolvePageFamily(EXPLORER_ROUTE)).toMatchObject({
      id: "apprendre",
      exceptionId: "explorer-sommaire",
    });

    expect(resolvePageFamily("/methodologie")).toMatchObject({
      id: "cartographie-impact",
      backdropToneKey: "red",
      hero: {
        titleColor: "text-rose-900",
        subtitleColor: "text-rose-900",
      },
      card: {
        rubriqueTheme: "rose",
        surfaceKind: "themed",
      },
      exceptionId: "methodologie-impact",
    });

    expect(resolvePageFamily("/sections/weather")).toMatchObject({
      id: "agir",
      exceptionId: "weather-operations",
    });

    expect(
      resolvePageFamily("/sections/rejoindre-un-formulaire"),
    ).toMatchObject({
      id: "agir",
      exceptionId: "join-action",
    });

    expect(resolvePageFamily("/sections/rejoindre-une-action")).toMatchObject({
      id: "agir",
      exceptionId: "join-action",
    });

    expect(resolvePageFamily("/reports")).toMatchObject({
      id: "cartographie-impact",
      exceptionId: "reports-impact",
    });
    expect(resolvePageFamily("/estimateur-token-ia")).toMatchObject({
      id: "cartographie-impact",
      exceptionId: "reports-impact",
    });

    expect(resolvePageFamily("/gamification")).toMatchObject({
      id: "cartographie-impact",
      exceptionId: "reports-impact",
    });

    expect(resolvePageFamily("/sections/gamification")).toMatchObject({
      id: "cartographie-impact",
      exceptionId: "reports-impact",
    });

    expect(resolvePageFamily("/sections/leaderboard")).toMatchObject({
      id: "cartographie-impact",
      exceptionId: "reports-impact",
    });
  });
});
