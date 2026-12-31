import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import MentionsLegalesPage from "./page";

const publicPage = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const legalDocumentation = readFileSync(
  new URL("../../../../../documentation/legal/README.md", import.meta.url),
  "utf8",
);
const pageSheet = readFileSync(
  new URL(
    "../../../../../documentation/pages_site/routes/07-legal/mentions-legales/mentions-legales-README.md",
    import.meta.url,
  ),
  "utf8",
);
const privacyPage = readFileSync(
  new URL("../politique-confidentialite/page.tsx", import.meta.url),
  "utf8",
);
const contactPage = readFileSync(new URL("../contact/page.tsx", import.meta.url), "utf8");
const privacyDocumentation = readFileSync(
  new URL("../../../../../documentation/legal/politique-confidentialite.md", import.meta.url),
  "utf8",
);
const institutionalIndex = readFileSync(
  new URL(
    "../../../../../documentation/pages_site/routes/07-legal/institutionnel-legal-README.md",
    import.meta.url,
  ),
  "utf8",
);
const privacySheet = readFileSync(
  new URL(
    "../../../../../documentation/pages_site/routes/07-legal/politique-confidentialite/politique-confidentialite-README.md",
    import.meta.url,
  ),
  "utf8",
);
const cookieSheet = readFileSync(
  new URL(
    "../../../../../documentation/pages_site/routes/07-legal/politique-cookies/politique-cookies-README.md",
    import.meta.url,
  ),
  "utf8",
);

const legalSurfaces = [publicPage, legalDocumentation, pageSheet];

describe("mentions légales contract", () => {
  it("keeps the confirmed non-professional publisher status aligned", () => {
    for (const source of legalSurfaces) {
      expect(source).toContain("Maxence Deroome");
      expect(source).toMatch(/personne physique éditant à titre\s+non professionnel/iu);
      expect(source).toContain("projet étudiant");
      if (/association loi 1901/iu.test(source)) {
        expect(source).toMatch(
          /Plan de transition vers une association loi 1901 relevant de l'ESS[\s\S]*?\*\*PLAN\*\*[\s\S]*?Aucune création ou migration n'est réputée effectuée/iu,
        );
      }
      expect(source).not.toMatch(/association en cours de constitution/iu);
      expect(source).not.toMatch(/CleanMyMap\s+est\s+(?:une\s+)?(?:société|entreprise|association)/iu);
    }
  });

  it("separates publication, hosting and technical services without inventing a phone", () => {
    const markup = renderToStaticMarkup(createElement(MentionsLegalesPage));

    expect(publicPage).toContain("Édition et publication");
    expect(publicPage).toContain("Hébergement");
    expect(publicPage).toContain("Services techniques");
    expect(publicPage).toContain("Directeur de la publication");
    expect(publicPage).toContain("article 93-2");
    expect(publicPage).toContain("régime d&apos;anonymat");
    expect(publicPage).toContain("communiqués à Vercel");
    expect(publicPage).toContain("Vercel Inc.");
    expect(publicPage).toContain("440 N Barranca Avenue #4133");
    expect(publicPage).toContain("Covina, CA 91723");
    expect(publicPage).toContain("United States");
    expect(publicPage).toContain("https://vercel.com/contact");
    expect(publicPage).toMatch(/Aucun numéro de téléphone général de Vercel n&apos;est publié/iu);
    expect(publicPage).not.toContain("Hébergement et services techniques");
    expect(publicPage).not.toMatch(/\b\d{10}\b/u);
    expect(markup).toContain('href="mailto:contact@cleanmymap.fr"');
    expect(markup).not.toMatch(/(?:téléphone|phone)[^<]{0,80}\+?\d[\d ()-]{7,}/iu);

    for (const service of [
      "Supabase", "Clerk", "Resend", "Stripe", "PostHog", "Sentry", "Upstash",
      "OnParticipe", "OpenStreetMap", "tile.openstreetmap.fr", "CARTO", "Nominatim",
      "Photon", "routing.openstreetmap.de", "geo.api.gouv.fr", "Open-Meteo", "Cloudflare",
    ]) {
      expect(publicPage).toContain(service);
    }
  });

  it("routes legal contact requests through the canonical contact surface", () => {
    const canonicalContact = legalDocumentation.match(
      /Le point de contact juridique et RGPD actuellement configuré est\s+<([^>\s]+)>/iu,
    )?.[1];

    expect(canonicalContact).toBe("contact@cleanmymap.fr");
    expect(publicPage).toMatch(
      /href="\/contact"[\s\S]*?hover:border-emerald-300 hover:bg-emerald-50\/70[\s\S]*?Demandes juridiques[\s\S]*?Accéder à la page de contact pour une demande RGPD, une question juridique ou un besoin de support\./u,
    );
    expect(publicPage).toContain("resolvePublicContactEmail");
    expect(publicPage).toContain("mailto:");
    expect(publicPage).toContain('href="/signaler-contenu-illicite"');
    expect(publicPage).toContain("border-amber-200 bg-amber-50");
    expect(contactPage).toContain(
      `resolvePublicContactEmail() ?? "${canonicalContact}"`,
    );
  });

  it("keeps page documentation completeness statuses aligned", () => {
    expect(institutionalIndex).toContain("LEGAL-01 clos");
    expect(institutionalIndex).toContain("LEGAL-02 clos");
    expect(institutionalIndex).toContain("LEGAL-03 clos");
    expect(cookieSheet).toContain("**Terminée** : oui");
    expect(privacySheet).toContain("**Terminée** : oui");
    expect(pageSheet).toContain("**Terminée** : oui");

    for (const source of [publicPage, legalDocumentation, pageSheet, privacyDocumentation]) {
      expect(source).not.toContain("données de compte accessibles depuis ce checkout");
    }
  });

  it("keeps the legal README as a canonical document index without lot markers", () => {
    expect(legalDocumentation).toMatch(/source documentaire juridique canonique/iu);

    for (const document of [
      "conditions-generales-utilisation.md",
      "politique-confidentialite.md",
      "politique-cookies.md",
      "charte-benevole.md",
      "dsa-signalement-moderation.md",
    ]) {
      expect(legalDocumentation).toContain(document);
    }

    expect(legalDocumentation).not.toMatch(/\bLEGAL-0[123]\b/iu);
  });

  it("propagates the confirmed publisher status to the privacy surfaces", () => {
    for (const source of [privacyPage, privacyDocumentation]) {
      expect(source).toContain("Maxence Deroome");
      expect(source).toMatch(/personne physique éditant[\s\S]{0,120}non professionnel/iu);
      expect(source).toMatch(/Aucune\s+société,\s*entreprise,\s*association ou autre personne morale/iu);
      expect(source).not.toContain("identité juridique dépendante de LEGAL-02");
      expect(source).not.toContain("identité juridique non résolue factuellement");
    }
  });
});
