import { expect, test, type Locator, type Page } from "@playwright/test";
import assert from "node:assert/strict";

const modes = ["exhaustif", "minimaliste", "sobre"] as const;

async function prepare(page: Page, mode: (typeof modes)[number]) {
  await page.addInitScript((selectedMode) => {
    localStorage.setItem("cleanmymap.locale", "fr");
    localStorage.setItem("cleanmymap.theme", "mixed");
    localStorage.setItem("cleanmymap.display_mode", selectedMode);
  }, mode);
}

async function settle(page: Page, mode: (typeof modes)[number]) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(page.locator("html")).toHaveAttribute("data-display-mode", mode);
  await expect(page.locator("body")).toBeVisible();
}

async function dismissConsent(page: Page) {
  const rejectOptional = page.getByRole("button", { name: "Tout refuser" });
  if (await rejectOptional.isVisible().catch(() => false)) {
    await rejectOptional.click();
    await expect(rejectOptional).toHaveCount(0);
  }
}

async function assertNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
}

async function assertTextContrast(locator: Locator) {
  const ratio = await locator.evaluate((node) => {
    const style = getComputedStyle(node);
    const channels = style.color.match(/[\d.]+/g)?.map(Number);
    if (!channels || channels.length < 3) throw new Error(`Unsupported computed color: ${style.color}`);
    const convert = (channel: number) => {
      const c = channel / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const foreground = 0.2126 * convert(channels[0]!) + 0.7152 * convert(channels[1]!) + 0.0722 * convert(channels[2]!);
    // Approximate the translucent white field surface with a slightly darker
    // neutral to avoid overstating contrast on the page's pale background.
    const surface = 0.2126 * convert(248) + 0.7152 * convert(248) + 0.0722 * convert(248);
    const lighter = Math.max(foreground, surface);
    const darker = Math.min(foreground, surface);
    return (lighter + 0.05) / (darker + 0.05);
  });
  expect(ratio, "text contrast ratio").toBeGreaterThanOrEqual(4.5);
}

for (const mode of modes) {
  test(`visual pilot contact form · ${mode}`, async ({ page }) => {
    await prepare(page, mode);
    await page.goto("/contact", { waitUntil: "networkidle" });
    await dismissConsent(page);
    await settle(page, mode);

    const heading = page.getByRole("heading", { name: "Formulaire de contact" });
    const form = page.locator("form").first();
    await expect(heading).toBeVisible();
    await expect(form).toBeVisible();
    await expect(form.getByLabel(/votre email de contact/i)).toBeVisible();
    await assertNoHorizontalOverflow(page);

    const deliveryLabel = form.getByText("Mode d'envoi *");
    await expect(deliveryLabel).toBeVisible();
    await assertTextContrast(deliveryLabel);
    const deliveryOption = form.getByRole("button", { name: /envoi automatique/i });
    await deliveryOption.focus();
    await expect(deliveryOption).toBeFocused();
    await expect(page.locator(".cmm-page-header")).toHaveScreenshot(`page-header-${mode}.png`, { animations: "disabled" });
    const primaryAction = page.getByRole("link", { name: /écrire un mail/i });
    await expect(primaryAction).toHaveAttribute("href", /^mailto:/);
    await expect(primaryAction).toHaveAttribute("data-cmm-button-tone", "primary");
    await expect(primaryAction).toHaveScreenshot(`primary-button-${mode}.png`, { animations: "disabled" });
    const emailField = form.locator(".cmm-field").filter({ hasText: /votre email de contact/i });
    await expect(emailField).toBeVisible();
    await expect(emailField).toHaveScreenshot(`contact-form-field-${mode}.png`, { animations: "disabled" });
  });

  test(`visual pilot learning primitives · ${mode}`, async ({ page }) => {
    await prepare(page, mode);
    await page.goto("/learn/comprendre", { waitUntil: "networkidle" });
    await dismissConsent(page);
    await settle(page, mode);

    const tablist = page.getByRole("tablist", { name: "Thèmes de vulgarisation" });
    const tabs = tablist.getByRole("tab");
    await expect(tabs).toHaveCount(6);
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await tabs.nth(0).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel")).toBeVisible();
    await page.keyboard.press("Home");
    await expect(tabs.nth(0)).toBeFocused();

    await expect(tablist).toHaveScreenshot(`learning-tabs-${mode}.png`, { animations: "disabled" });
    const scaleTab = page.getByRole("tab", { name: /ordres de grandeur/i });
    await scaleTab.click();
    const cardTitle = page.getByRole("heading", { name: /pollution de l'eau ≠ consommation d'eau/i });
    await expect(cardTitle).toBeVisible();
    const card = page.locator(".cmm-card").filter({ has: cardTitle });
    await expect(card).toBeVisible();
    await expect(card.getByRole("link", { name: /facteurs et limites/i })).toHaveAttribute("data-cmm-button-tone", "secondary");
    await expect(card).toHaveScreenshot(`learning-card-${mode}.png`, { animations: "disabled" });
  });
}

test("visual pilot detects an intentional isolated difference", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "The isolated mismatch probe runs once on the pinned browser.");
  await prepare(page, "exhaustif");
  await page.goto("/contact", { waitUntil: "networkidle" });
  await dismissConsent(page);
  await settle(page, "exhaustif");
  const formField = page.locator("form .cmm-field").filter({ hasText: /votre email de contact/i });
  await expect(formField).toBeVisible();
  await page.addStyleTag({ content: ".cmm-field { outline: 12px solid rgb(255, 0, 255) !important; }" });

  const result = await expect(formField).toHaveScreenshot("contact-form-field-exhaustif.png", { animations: "disabled" })
    .then(() => null)
    .catch((error: unknown) => error);
  assert.ok(result instanceof Error, "intentional visual change must fail the screenshot matcher");
  assert.match(result.message, /screenshot|snapshot|visual|comparison/i);
  console.log("Visual probe confirmed: the deliberate magenta border was rejected against the unchanged baseline.");
});
