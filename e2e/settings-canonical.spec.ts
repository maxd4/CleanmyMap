import { expect, test, type Page } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";

// AUTH_SURFACE: PROTECTED_CLERK_CLIENT
// BROWSER_HARNESS: Clerk Development storageState from global setup
// AUTH_MODE: authenticated synthetic Clerk Development user
// HOST_URL: local http://localhost:3000 only
// PERSISTENCE: read-only surface assertions; no settings mutation is submitted

test.setTimeout(120_000);

async function openSettings(page: Page): Promise<void> {
  const response = await page.goto("/reglages", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await dismissRejectedCookieBanner(page);
  await expect(page.getByRole("heading", { name: "Réglages", exact: true })).toBeVisible({ timeout: 30_000 });
}

test("la surface reglages expose cinq rubriques et des contrôles ciblés", async ({ page }) => {
  await openSettings(page);
  for (const heading of [
    "Informations personnelles",
    "Identité publique",
    "Localisation",
    "Préférences",
    "Sécurité et données",
  ]) {
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("textbox", { name: "Handle public" })).toBeVisible();
  await expect(page.getByText("Un pseudonyme masque le nom affiché", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Consulter mon profil", exact: true })).toHaveAttribute("href", "/profil");
  await expect(page.locator('a[href="/onboarding/localisation"]')).toHaveCount(0);
});

test("la modification du mode d'identité publique persiste après rechargement", async ({ page }) => {
  test.skip(
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral",
    "Persistent settings writes run only in the authorized ephemeral Supabase lane.",
  );
  await openSettings(page);

  const fullNameButton = page.getByRole("button", { name: /Nom complet/ });
  const pseudoButton = page.getByRole("button", { name: /Pseudonyme/ });
  await expect(fullNameButton).toBeVisible();
  await expect(pseudoButton).toBeVisible();

  const initialFullNamePressed = await fullNameButton.getAttribute("aria-pressed");
  const initialMode = initialFullNamePressed === "true" ? "full_name" : "pseudo";
  const nextMode = initialMode === "full_name" ? "pseudo" : "full_name";
  const targetButton = nextMode === "full_name" ? fullNameButton : pseudoButton;
  const restoreButton = initialMode === "full_name" ? fullNameButton : pseudoButton;

  try {
    const savePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH"
      && new URL(response.url()).pathname === "/api/users/profile/display-name-mode",
    );
    await targetButton.click();
    const saveResponse = await savePromise;
    expect(saveResponse.status()).toBe(200);
    await expect(targetButton).toHaveAttribute("aria-pressed", "true");

    await page.reload({ waitUntil: "domcontentloaded" });
    await dismissRejectedCookieBanner(page);
    await expect(page.getByRole("heading", { name: "Réglages", exact: true })).toBeVisible({ timeout: 30_000 });
    const reloadedTarget = page.getByRole("button", { name: nextMode === "full_name" ? /Nom complet/ : /Pseudonyme/ });
    await expect(reloadedTarget).toHaveAttribute("aria-pressed", "true");
  } finally {
    const currentPressed = await restoreButton.getAttribute("aria-pressed").catch(() => null);
    if (currentPressed !== "true") {
      const restorePromise = page.waitForResponse((response) =>
        response.request().method() === "PATCH"
        && new URL(response.url()).pathname === "/api/users/profile/display-name-mode",
      ).catch(() => null);
      await restoreButton.click().catch(() => undefined);
      await restorePromise;
    }
  }
});

test("la surface reglages reste lisible sur mobile sans mutation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page);
  await expect(page.getByRole("heading", { name: "Informations personnelles", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sécurité et données", exact: true })).toBeVisible();
});
