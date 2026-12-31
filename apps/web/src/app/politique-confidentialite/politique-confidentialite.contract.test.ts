import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import PolitiqueConfidentialitePage from "./page";

vi.mock("@/components/sections/rubriques/rgpd-request-form", () => ({
  RgpdRequestForm: () => null,
}));

const publicPolicy = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const publicSections = readFileSync(new URL("./page.sections.tsx", import.meta.url), "utf8");
const documentedPolicy = readFileSync(
  new URL("../../../../../documentation/legal/politique-confidentialite.md", import.meta.url),
  "utf8",
);
const cookiePolicy = readFileSync(
  new URL("../../../../../documentation/legal/politique-cookies.md", import.meta.url),
  "utf8",
);
const accountSettings = readFileSync(
  new URL("../../components/account/account-settings-section.tsx", import.meta.url),
  "utf8",
);
const retentionCleanup = readFileSync(
  new URL("../../../../../apps/web/scripts/cleanup-supabase-retention.mjs", import.meta.url),
  "utf8",
);

describe("privacy policy contract", () => {
  it("gives the legal-bases table an accessible name without changing its columns or data", () => {
    const markup = renderToStaticMarkup(createElement(PolitiqueConfidentialitePage));

    expect(markup).toContain(
      '<caption class="sr-only">Traitements de données personnelles, finalités et bases légales</caption>',
    );
    expect(markup.match(/<th scope="col"/g)).toHaveLength(3);
    expect(markup).toContain("Compte et profil");
    expect(markup).toContain("Analytics et mesure d&#x27;audience");
    expect(markup).toContain("Opérations financières Stripe historiques");
  });

  it("keeps the public page and legal doctrine free of obsolete factual claims", () => {
    const obsoleteClaims = [
      /association loi 1901/iu,
      /association en cours de constitution/iu,
      /privacy shield/iu,
      /bcrypt/iu,
      /position floue/iu,
      /mode anonyme/iu,
      /\b5 ans\b/iu,
      /\b10 ans\b/iu,
      /\b2 ans\b/iu,
      /serveurs?[^.\n]*\bue\b/iu,
      /sauvegardes?[^.\n]*(chiffr|crypt)/iu,
    ];

    for (const source of [publicPolicy, documentedPolicy, cookiePolicy]) {
      for (const claim of obsoleteClaims) {
        expect(source).not.toMatch(claim);
      }
    }
  });

  it("keeps both policy surfaces aligned with implemented treatments", () => {
    for (const source of [publicPolicy, documentedPolicy]) {
      expect(source).toContain("contact_requests");
      expect(source).toContain("Sentry");
      expect(source).toContain("PostHog");
      expect(source).toContain("six mois");
      expect(source).toContain("consentement");
      expect(source).toContain("autocapture");
      expect(source).toMatch(/session\s+replay/iu);
      expect(source).toContain("frappes clavier");
      expect(source).toContain("intérêt légitime");
      expect(source).toContain("CNIL");
      expect(source).toContain("un mois");
      expect(source).toContain("deux mois");
      expect(source).toContain("opt-in");
      expect(source).toContain("XP validée");
      expect(source).toContain("identifiants Clerk");
      expect(source).toContain("données de modération");
      expect(source).toContain("automatisée");
      expect(source).toContain("Stripe");
      expect(source).toContain("session Checkout");
      expect(source).toMatch(/ne stocke pas (?:le\s+numéro de carte|de données de carte)/iu);
      expect(source).toMatch(/aucune nouvelle session Checkout n'est créée/iu);
    }
  });

  it("discloses the current DPO status and the real funding and external service flows", () => {
    const markup = renderToStaticMarkup(createElement(PolitiqueConfidentialitePage));

    expect(markup).toMatch(/Aucun délégué à la protection des données \(DPO\) n&#x27;est désigné/iu);
    expect(markup).toContain("référent RGPD");
    for (const service of [
      "Upstash", "Redis", "OnParticipe", "OpenStreetMap", "tile.openstreetmap.fr",
      "CARTO", "Nominatim", "Photon", "routing.openstreetmap.de", "geo.api.gouv.fr",
      "Open-Meteo", "Cloudflare", "adresse IP", "coordonnées", "zone affichée",
    ]) {
      expect(markup).toContain(service);
    }
    expect(markup).toContain("cagnotte est désactivée");
    expect(markup).toContain("Opérations financières Stripe historiques");
    expect(publicSections).toContain("la cagnotte OnParticipe est externe mais actuellement désactivée");
  });

  it("states the francophone scope without claiming completed Quebec or Swiss compliance", () => {
    const normalize = (value: string) => value.replaceAll("&#x27;", "'").replace(/\s+/gu, " ");
    const markup = normalize(renderToStaticMarkup(createElement(PolitiqueConfidentialitePage)));
    const documented = normalize(documentedPolicy);

    for (const phrase of [
      "responsable de la protection des renseignements personnels",
      "RPRP",
      "Loi 25",
      "ciblé en France",
      "sans ciblage commercial actif",
      "15 ans",
      "16 ans au Luxembourg",
      "version française de cette politique fait foi",
      "hors de l'EEE, du Québec ou de la Suisse",
      "avant tout ciblage actif du Québec",
      "aucun représentant en Suisse n'est requis à ce jour",
    ]) {
      expect(markup).toContain(phrase);
      expect(documented).toContain(phrase);
    }

    expect(markup).not.toMatch(/EFVP[^.\n]{0,80}(?:réalisée|terminée|complétée)/iu);
    expect(markup).not.toMatch(/représentant suisse\s*[:—-]/iu);
    expect(markup).not.toMatch(/conforme à la CNDP marocaine|conformité CNDP acquise/iu);
  });

  it("states which retention targets are not yet automated", () => {
    for (const source of [publicPolicy, documentedPolicy]) {
      expect(source).toMatch(/aucune purge automatique[^.\n]*trois ans|aucune purge automatique[^.\n]*3 ans/iu);
      expect(source).toMatch(/journaux techniques/iu);
      expect(source).toMatch(/purge à un an|purge à un an des journaux/iu);
      expect(source).toContain("deferred");
      expect(source).toContain("suivi manuel");
      expect(source).toContain("unsubscribed");
    }
  });

  it("routes account deletion to the canonical reviewed RGPD request", () => {
    expect(accountSettings).toContain("Demander la suppression de mon compte");
    expect(accountSettings).toContain('href="/contact"');
    expect(accountSettings).toContain("demande, et non d'une suppression immédiate");
    expect(accountSettings).not.toContain("Supprimer mon compte");
    expect(accountSettings).not.toContain("définitivement toutes vos données");
    expect(accountSettings).not.toContain("irréversible");
  });

  it("covers contact requests and keeps purge archives free of payloads", () => {
    expect(retentionCleanup).toContain('{ table: "contact_requests", createdColumn: "created_at" }');
    expect(retentionCleanup).toContain('value: "gamification_reconciliation"');
    expect(retentionCleanup).toContain("retentionDays: 120");
    expect(retentionCleanup).toContain('"contact_requests.json"');
    expect(retentionCleanup).not.toContain("items: rows");
    expect(retentionCleanup).not.toContain("items: paths");
    expect(retentionCleanup).not.toContain("items: expired");
  });
});
