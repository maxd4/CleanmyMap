import { expect, test, type Page } from "@playwright/test";

const PATH = "/learn/comprendre";

async function open(page: Page) {
  const response = await page.goto(PATH, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("tablist", { name: "Thèmes de vulgarisation" })).toBeVisible();
}

test.describe("LEARN-1 — réception navigateur Vulgarisation", () => {
  test("six onglets, clavier, liens profonds, panneaux différés et états conservés", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(6);
    await expect(page.getByRole("tab", { name: "Repères" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Rapports du GIEC" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Collectif" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Occupation des sols/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Éliminer la pauvreté/ })).toHaveCount(0);
    await expect(page.locator('input[type="number"]')).toHaveCount(0);

    const first = page.getByRole("tab", { name: "Repères" });
    await first.focus();
    await page.keyboard.press("End");
    const artTab = page.getByRole("tab", { name: "Art et environnement" });
    await expect(artTab).toBeFocused();
    await expect(artTab).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Home");
    await expect(first).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Ordres de grandeur" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(first).toHaveAttribute("aria-selected", "true");

    const methodology = page.getByRole("link", { name: "Voir la méthodologie" });
    await expect(methodology).toHaveAttribute("href", "/methodologie");
    await methodology.click();
    await expect(page).toHaveURL(/\/methodologie(?:[?#]|$)/);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${PATH.replaceAll("/", "\\/")}(?:[?#].*)?$`));
    await expect(first).toHaveAttribute("aria-selected", "true");

    const scale = page.getByRole("tab", { name: "Ordres de grandeur" });
    await scale.click();
    const scalePanel = page.locator('[role="tabpanel"]:visible');
    const comparator = scalePanel.getByRole("button", { name: "Collectif" });
    await comparator.scrollIntoViewIfNeeded();
    await expect(comparator).toBeVisible();
    await expect(scalePanel.locator('input[type="number"]')).toHaveCount(3);
    await comparator.click();
    await expect(scalePanel.getByText("25", { exact: true }).first()).toBeVisible();
    await expect(scalePanel.getByText("100 kg", { exact: true }).first()).toBeVisible();
    await expect(scalePanel.getByText("60 min", { exact: true }).first()).toBeVisible();
    await page.getByRole("tab", { name: "Repères" }).click();
    await scale.click();
    await expect(scalePanel.getByRole("button", { name: "Collectif" })).toHaveClass(/border-amber-300/);

    const climate = page.getByRole("tab", { name: "Climat et planète" });
    await climate.click();
    const climatePanel = page.locator('[role="tabpanel"]:visible');
    const giec = climatePanel.getByRole("heading", { name: "Rapports du GIEC" });
    await giec.scrollIntoViewIfNeeded();
    await expect(giec).toBeVisible();
    await expect(climatePanel.locator("article").filter({ hasText: /AR6 ·/ })).toHaveCount(4);
    const giecDetails = climatePanel.getByText("Résultats, limites et leviers", { exact: true }).first();
    await giecDetails.click();
    await expect(climatePanel.getByText("Interprétation", { exact: true }).first()).toBeVisible();

    const boundary = climatePanel.locator('button[aria-pressed]').filter({ hasText: "Occupation des sols" });
    await expect(climatePanel.getByRole("group", { name: "Sélectionner une limite" }).getByRole("button")).toHaveCount(9);
    await boundary.scrollIntoViewIfNeeded();
    await boundary.click();
    await expect(boundary).toHaveAttribute("aria-pressed", "true");
    await expect(climatePanel.getByRole("heading", { name: /Occupation des sols/ })).toBeVisible();
    await page.getByRole("tab", { name: "Objectifs mondiaux" }).click();
    await climate.click();
    await expect(climatePanel.getByRole("heading", { name: /Occupation des sols/ })).toBeVisible();

    const goals = page.getByRole("tab", { name: "Objectifs mondiaux" });
    await goals.click();
    const goalsPanel = page.locator('[role="tabpanel"]:visible');
    const goalButtons = goalsPanel.getByRole("button", { name: /Éliminer la pauvreté/ });
    await expect(goalsPanel.getByRole("group", { name: "Objectifs" }).getByRole("button")).toHaveCount(17);
    await goalButtons.first().scrollIntoViewIfNeeded();
    await goalButtons.first().click();
    await expect(goalButtons.first()).toHaveAttribute("aria-pressed", "true");
    await expect(goalsPanel.getByRole("heading", { name: /Éliminer la pauvreté/ })).toBeVisible();
    await page.getByRole("tab", { name: "Repères" }).click();
    await goals.click();
    await expect(goalButtons.first()).toHaveAttribute("aria-pressed", "true");

    await artTab.click();
    const artPanel = page.locator('[role="tabpanel"]:visible');
    const artSummary = artPanel.getByText("Références artistiques", { exact: true });
    await artSummary.scrollIntoViewIfNeeded();
    await expect(artPanel.locator("figure img").first()).toBeVisible();
    await expect(artPanel.getByText(/fiches à découvrir/)).toBeVisible();
    await expect(artPanel.getByRole("link", { name: /source/i }).first()).toHaveAttribute("href", /^https?:/);

    const policies = page.getByRole("tab", { name: "Politiques publiques" });
    await policies.click();
    const policyPanel = page.locator('[role="tabpanel"]:visible');
    await expect(policyPanel.getByText("Les fiches non approuvées restent masquées.", { exact: false })).toBeVisible();
    await expect(policyPanel.getByText("Aucune fiche publiée pour le moment.", { exact: true })).toBeVisible();
    await expect(policyPanel.getByText("Engagements en brouillon", { exact: true })).toHaveCount(0);
    const francePolicyTab = policyPanel.getByRole("tab", { name: "France" });
    await francePolicyTab.click();
    await expect(francePolicyTab).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Repères" }).click();
    await policies.click();
    await expect(francePolicyTab).toHaveAttribute("aria-selected", "true");
    const search = policyPanel.getByRole("textbox", { name: "Rechercher dans les fiches" });
    if (await search.isVisible().catch(() => false)) {
      await search.fill("climat");
      await expect(search).toHaveValue("climat");
      await page.getByRole("tab", { name: "Repères" }).click();
      await policies.click();
      await expect(search).toHaveValue("climat");
    }

    await scale.click();
    await expect(scalePanel.locator('a[href^="/learn/empreinte-ia"]')).toHaveCount(0);
  });

  test("langues, thèmes, modes d'affichage, contrastes réellement rendus et largeurs", async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      localStorage.setItem("cleanmymap.locale", "fr");
      localStorage.setItem("cleanmymap.theme", "mixed");
      localStorage.setItem("cleanmymap.display_mode", "exhaustif");
    });
    await open(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    const ratios: number[] = [];
    const preferenceMenu = page.getByRole("button", { name: "Menu des préférences d'affichage et langue" });
    const setMode = async (mode: string, label: string) => {
      const radio = page.getByRole("radio", { name: label });
      if (!await radio.isVisible().catch(() => false)) await preferenceMenu.click();
      await radio.check();
      await expect(page.locator("html")).toHaveAttribute("data-display-mode", mode);
    };
    const measureContrast = async (theme: string, mode: string) => {
      const readingCard = page.locator(".cmm-card[data-cmm-card-tone='family']").filter({ has: page.getByRole("heading", { name: "Comment lire un chiffre environnemental ?" }) }).first();
      await expect(readingCard).toBeVisible();
      const measurement = await readingCard.evaluate((card) => {
          const text = card.querySelector("h2");
          if (!text) return { ratio: 0 };
          const canvas = document.createElement("canvas");
          const context = canvas.getContext("2d");
          if (!context) return { ratio: 0, invalidColorRetainedSentinel: false };
          context.fillStyle = "#000";
          const sentinel = context.fillStyle;
          context.fillStyle = "not-a-valid-css-color";
          const invalidColorRetainedSentinel = context.fillStyle === sentinel;
          const rgb = (value: string) => {
            context.fillStyle = CSS.supports("color", value) ? value : "#000";
            const normalized = context.fillStyle;
            if (normalized.startsWith("#")) {
              const hex = normalized.slice(1);
              const expanded = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
              return [0, 2, 4].map((offset) => Number.parseInt(expanded.slice(offset, offset + 2), 16));
            }
            const channels = normalized.match(/[\d.]+/gu)?.map(Number) ?? [];
            const components = channels.slice(0, 3);
            return normalized.startsWith("color(srgb")
              ? components.map((component) => component * 255)
              : components;
          };
          const invalidColorUsesBlackFallback = rgb("not-a-valid-css-color").every((channel) => channel === 0);
          const luminance = ([r = 0, g = 0, b = 0]: number[]) => {
            const channel = (component: number) => {
              const normalized = component / 255;
              return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
          };
          const textColor = rgb(getComputedStyle(text).color);
          const style = getComputedStyle(card);
          const backgrounds = style.backgroundImage.match(/(?:rgba?|hsla?|oklch|oklab|color)\([^)]*\)|#[0-9a-f]{3,8}/giu) ?? [style.backgroundColor];
          const ratio = Math.min(...backgrounds.map((color) => {
            const bgLum = luminance(rgb(color));
            const textLum = luminance(textColor);
            return (Math.max(bgLum, textLum) + 0.05) / (Math.min(bgLum, textLum) + 0.05);
          }));
          return { ratio, invalidColorRetainedSentinel, invalidColorUsesBlackFallback };
      });
      const ratio = measurement.ratio;
      ratios.push(ratio);
      expect(ratio, `rendered heading contrast ${theme}/${mode}`).toBeGreaterThanOrEqual(4.5);
      expect(measurement.invalidColorRetainedSentinel, "invalid canvas colors must not reuse an uninitialized fillStyle").toBe(true);
      expect(measurement.invalidColorUsesBlackFallback, "invalid computed colors must use the black fallback").toBe(true);
    };

    for (const [mode, label] of [["exhaustif", "Exhaustif"], ["minimaliste", "Minimaliste"], ["sobre", "Sobre"]]) {
      await setMode(mode, label);
      await measureContrast("mixed", mode);
    }

    await page.addInitScript(() => localStorage.setItem("cleanmymap.theme", "dark"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    for (const [mode, label] of [["exhaustif", "Exhaustif"], ["minimaliste", "Minimaliste"], ["sobre", "Sobre"]]) {
      await setMode(mode, label);
      await measureContrast("dark", mode);
    }

    await page.addInitScript(() => localStorage.setItem("cleanmymap.locale", "en"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("tab", { name: "Essentials" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "How should we read an environmental figure?" })).toBeVisible();

    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole("tablist", { name: "Environmental science themes" })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
    }
    expect(ratios).toHaveLength(6);
  });
});
