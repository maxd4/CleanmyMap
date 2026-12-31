import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ locale: "fr" as "fr" | "en" }));
vi.mock("@/lib/server-preferences", () => ({
  getServerLocale: async () => mocks.locale,
}));

import AboutPage, { generateMetadata } from "./page";

async function renderAbout(locale: "fr" | "en") {
  mocks.locale = locale;
  return renderToStaticMarkup(await AboutPage());
}

describe("public About page", () => {
  it("renders the French mission, founder signature, future team section, and internal links", async () => {
    const markup = await renderAbout("fr");

    expect(markup).toContain("Mission et origine");
    expect(markup).toContain("Le fondateur");
    expect(markup).toContain("Maxence Deroome, alias IMU");
    expect(markup).toContain("L’équipe et l’association");
    expect(markup).toContain('href="/methodologie"');
    expect(markup).toContain('href="/contact"');
    expect(markup).toContain('href="/mentions-legales"');
    expect(markup).not.toContain('aria-label="Repère IMU"');
    expect(markup).not.toContain("CLERK_IMU_OWNER_USER_ID");
    expect(markup).not.toContain("owner");
  });

  it("renders the English content through the existing locale preference", async () => {
    const markup = await renderAbout("en");

    expect(markup).toContain("Mission and origins");
    expect(markup).toContain("The founder");
    expect(markup).toContain("The team and the association");
    expect(markup).toContain("Maxence Deroome, alias IMU");
  });

  it("keeps one clean canonical path and localizes the page metadata", async () => {
    mocks.locale = "en";
    const english = await generateMetadata();
    mocks.locale = "fr";
    const french = await generateMetadata();

    expect(english.title).toBe("About CleanMyMap");
    expect(english.alternates?.canonical).toBe("/a-propos");
    expect(french.title).toBe("À propos de CleanMyMap");
  });
});
