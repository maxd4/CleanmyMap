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

  const ageGroup = page.getByRole("radiogroup", { name: "Tranche d’âge pour les traitements facultatifs" });
  const over15Radio = ageGroup.getByRole("radio", { name: "15 ans ou plus" });
  const unknownRadio = ageGroup.getByRole("radio", { name: "Je ne souhaite pas préciser" });
  await expect(over15Radio).toBeVisible();
  await expect(unknownRadio).toBeVisible();

  const initiallyOver15 = await over15Radio.isChecked();
  const targetRadio = initiallyOver15 ? unknownRadio : over15Radio;
  const restoreRadio = initiallyOver15 ? over15Radio : unknownRadio;

  try {
    const savePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH"
      && new URL(response.url()).pathname === "/api/account/age-band",
    );
    await targetRadio.click();
    const saveResponse = await savePromise;
    expect(saveResponse.status()).toBe(200);
    await expect(targetRadio).toBeChecked();

    await page.reload({ waitUntil: "domcontentloaded" });
    await dismissRejectedCookieBanner(page);
    await expect(page.getByRole("heading", { name: "Réglages", exact: true })).toBeVisible({ timeout: 30_000 });
    const reloadedGroup = page.getByRole("radiogroup", { name: "Tranche d’âge pour les traitements facultatifs" });
    const reloadedTarget = reloadedGroup.getByRole("radio", {
      name: initiallyOver15 ? "Je ne souhaite pas préciser" : "15 ans ou plus",
    });
    await expect(reloadedTarget).toBeChecked();
  } finally {
    const stillChecked = await restoreRadio.isChecked().catch(() => true);
    if (!stillChecked) {
      const restorePromise = page.waitForResponse((response) =>
        response.request().method() === "PATCH"
        && new URL(response.url()).pathname === "/api/account/age-band",
      ).catch(() => null);
      await restoreRadio.click().catch(() => undefined);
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
