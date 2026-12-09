import { expect, test, type Page } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";

async function dismissCookies(page: Page): Promise<void> {
  await dismissRejectedCookieBanner(page);
}

test.describe("SPOGOMI public navigation", () => {
  test("orients public visitors without changing permissions", async ({ page }) => {
    const response = await page.goto("/spogomi");
    expect(response?.status()).toBe(200);
    await dismissCookies(page);

    await expect(page.locator("#spogomi-how-it-works")).toBeVisible();
    await expect(page.locator("#spogomi-formats-rules")).toBeVisible();
    await expect(page.locator("#spogomi-events")).toBeVisible();
    await expect(page.locator("#spogomi-world")).toBeVisible();
    await expect(page.locator('[data-testid^="spogomi-process-step-"]')).toHaveCount(5);
    await expect(page.locator('a[href^="/spogomi/reglements-documents"]').first()).toHaveAttribute(
      "href",
      /^\/spogomi\/reglements-documents/,
    );
    await expect(page.getByRole("link", { name: "Voir la démonstration Cachan" })).toHaveAttribute(
      "href",
      "/spogomi/demonstration/cachan",
    );
    await expect(page.getByRole("link", { name: "Créer un événement" })).toHaveCount(0);
  });

  test("reaches the public index from future actions", async ({ page }) => {
    const indexResponse = await page.goto("/spogomi");
    expect(indexResponse?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "SPOGOMI", exact: true })).toBeVisible();

    const joinResponse = await page.goto("/sections/rejoindre-une-action");
    expect(joinResponse?.status()).toBe(200);
    await dismissCookies(page);
    await expect(page.getByText("Compétitions SPOGOMI", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Découvrir SPOGOMI" }).click();
    await expect(page).toHaveURL(/\/spogomi$/);
  });

  test("does not expose private identity fields on the public consultation surface", async ({ page }) => {
    const response = await page.goto("/spogomi");
    expect(response?.status()).toBe(200);
    const publicText = (await page.locator("body").innerText()).toLowerCase();
    expect(publicText).not.toContain("matchedparticipantid");
    expect(publicText).not.toContain("verificationnote");
    expect(publicText).not.toContain("resolutionnote");
  });

  test("keeps private creation and personal-event entry points behind authentication while exposing their intent", async ({ page }) => {
    const creationResponse = await page.goto("/spogomi/nouveau");
    expect(creationResponse?.status()).toBe(200);
    await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fspogomi%2Fnouveau/);

    const eventsResponse = await page.goto("/spogomi/mes-evenements");
    expect(eventsResponse?.status()).toBe(200);
    await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fspogomi%2Fmes-evenements/);

    const organizerIntent = await page.goto("/spogomi/mes-evenements?parcours=organizers&section=teams");
    expect(organizerIntent?.status()).toBe(200);
    await expect(page).toHaveURL(/\/sign-in\?redirect_url=%2Fspogomi%2Fmes-evenements%3Fparcours%3Dorganizers%26section%3Dteams/);
  });

  test("keeps the private division regulation mutation behind authentication", async ({ page }) => {
    const response = await page.request.patch("/api/spogomi/events/event-that-does-not-exist/divisions/division-1/regulation", {
      data: {
        expectedRevision: 0,
        regulationVersion: "synthetic-v1",
        regulationStatus: "incomplete",
        regulationSourceReference: null,
        teamSize: { casual: { minMembers: null, maxMembers: null } },
        rounding: null,
        penalties: [],
        eligibility: null,
        tiebreakers: [],
        categories: [],
        environmentMappings: [],
      },
    });
    expect(response.status()).toBe(401);
  });

  test("keeps secondary content accessible and compact", async ({ page }) => {
    const indexResponse = await page.goto("/spogomi");
    expect(indexResponse?.status()).toBe(200);
    await dismissCookies(page);

    await expect(page.getByRole("heading", { name: "Qu’est-ce qu’une compétition SPOGOMI ?", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "SPOGOMI dans le monde", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Actualités officielles", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Événements internationaux", exact: true })).toBeVisible();

    await expect(page.getByLabel("Année")).toBeVisible();
    await page.getByLabel("Année").selectOption("2027");
    await expect(page.getByTestId("spogomi-international-events")).toContainText("SPOGOMI World Cup 2027");

    const libraryResponse = await page.goto("/spogomi/reglements-documents");
    expect(libraryResponse?.status()).toBe(200);
    await dismissCookies(page);
    await expect(page.getByRole("heading", { name: "Formats et règlements", exact: true })).toBeVisible();
    const commonRules = page.locator("details").filter({ hasText: "Règles communes et détails sourcés" }).first();
    await expect(commonRules).not.toHaveAttribute("open", "");
    await commonRules.locator("summary").first().press("Enter");
    await expect(commonRules).toHaveAttribute("open", "");
    await expect(commonRules).toContainText("équipes de 2 à 5, 40 min de collecte");
  });

  test("keeps the page header visible above the first section at reference widths", async ({ page }) => {
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto("/spogomi");
      expect(response?.status()).toBe(200);
      await dismissCookies(page);

      const pageHeading = page.getByRole("heading", { name: "SPOGOMI", exact: true });
      const howItWorks = page.locator('section[aria-labelledby="spogomi-how-it-works-title"]');
      await expect(pageHeading).toBeVisible();
      await expect(howItWorks).toBeVisible();
      const [headingBox, sectionBox] = await Promise.all([pageHeading.boundingBox(), howItWorks.boundingBox()]);
      expect(headingBox).not.toBeNull();
      expect(sectionBox).not.toBeNull();
      expect(headingBox!.y).toBeGreaterThanOrEqual(0);
      expect(headingBox!.y + headingBox!.height).toBeLessThanOrEqual(sectionBox!.y + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    }
  });

  test("presents the public catalogue before its read-only Cachan demonstration", async ({ page }) => {
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto("/spogomi");
      expect(response?.status()).toBe(200);
      await dismissCookies(page);

      const understanding = page.getByRole("heading", { name: "Qu’est-ce qu’une compétition SPOGOMI ?", exact: true });
      const catalogue = page.getByRole("heading", { name: "Compétitions disponibles", exact: true });
      await expect(understanding).toBeVisible();
      await expect(catalogue).toBeVisible();
      const [understandingBox, catalogueBox] = await Promise.all([understanding.boundingBox(), catalogue.boundingBox()]);
      expect(understandingBox).not.toBeNull();
      expect(catalogueBox).not.toBeNull();
      expect(understandingBox!.y).toBeLessThan(catalogueBox!.y);
      await expect(page.getByTestId("spogomi-cachan-demo-card")).toContainText("DEMONSTRATION / NON OFFICIEL");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    }

    await page.setViewportSize({ width: 390, height: 900 });
    const demoResponse = await page.goto("/spogomi/demonstration/cachan");
    expect(demoResponse?.status()).toBe(200);
    await expect(page.getByText("Démonstration fictive, données synthétiques, règlement non officiel", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "DIV-CASUAL", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "WC-01", exact: true })).toHaveCount(0);
    for (const teamRef of ["CAS-01", "CAS-02", "CAS-03", "CAS-04", "CAS-05"]) {
      await expect(page.getByRole("heading", { name: teamRef, exact: true })).toBeVisible();
    }
    await expect(page.getByText("Les valeurs nulles restent distinctes des zéros explicites", { exact: false }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390 + 1);

    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/spogomi/demonstration/cachan?division=world_cup&tab=rankings");
      const eventNavigation = page.getByRole("navigation", { name: "Navigation de l’édition" });
      await expect(eventNavigation.getByRole("link")).toHaveCount(5);
      await expect(eventNavigation.getByRole("link", { name: "Classements" })).toHaveAttribute("aria-current", "location");
      await expect(page.locator('[role="tablist"]')).toHaveCount(0);
      await expect(page.locator('[role="tab"]')).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "DIV-WORLD-CUP", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "WC-01", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "CAS-01", exact: true })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Sportif", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Mégots / participant", exact: true })).toBeVisible();
      const divisionNavigation = page.getByRole("navigation", { name: "Sélection du format" });
      await divisionNavigation.getByRole("link", { name: "Casual", exact: true }).click();
      await expect(page).toHaveURL(/division=casual/);
      await expect(page.getByRole("heading", { name: "CAS-01", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "WC-01", exact: true })).toHaveCount(0);
      await divisionNavigation.getByRole("link", { name: "World Cup", exact: true }).click();
      await expect(page).toHaveURL(/division=world_cup/);
      await expect(page.getByRole("heading", { name: "WC-01", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    }
  });
});
