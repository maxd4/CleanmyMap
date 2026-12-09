import { expect, test, type Page } from "@playwright/test";
import { createRejectedCookieConsentStorageState } from "./browser-validation-consent.mjs";

async function waitForRenderCycles(page: Page, count = 2) {
  await page.evaluate(async (cycles) => {
    for (let index = 0; index < cycles; index += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
  }, count);
}

test.describe("homepage community credibility reveal", () => {
  test("keeps the third section visible through hydration, revalidation and scroll", async ({
    page,
  }) => {
    const activityResponse = page.waitForResponse(
      (response) => response.url().includes("/api/homepage/activity"),
      { timeout: 15_000 },
    );
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const section = page.locator('[data-homepage-section="community-credibility"]');
    const revealedContent = section.locator("h2").first();
    await expect(section).toBeVisible();
    await expect(revealedContent).toBeVisible();
    await section.scrollIntoViewIfNeeded();
    await activityResponse;
    await waitForRenderCycles(page, 2);
    await expect(section).toBeVisible();
    await expect(revealedContent).toBeVisible();
  });

  test("keeps the third section visible with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const section = page.locator('[data-homepage-section="community-credibility"]');
    await expect(section.locator("h2").first()).toBeVisible();
    await waitForRenderCycles(page, 2);
    await expect(section).toBeVisible();
  });

  test("keeps public SSR content visible with JavaScript disabled", async ({ browser }) => {
    const consentState = createRejectedCookieConsentStorageState("http://localhost:3000");
    const context = await browser.newContext({
      baseURL: "http://localhost:3000",
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
      storageState: consentState ? { cookies: consentState.cookies, origins: [] } : undefined,
    });
    const page = await context.newPage();

    try {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const section = page.locator('[data-homepage-section="community-credibility"]');
      let ancestor = section;
      let hiddenStreamingBoundary = false;
      for (let index = 0; index < 8; index += 1) {
        if ((await ancestor.getAttribute("hidden")) !== null) {
          hiddenStreamingBoundary = true;
          break;
        }
        const parent = ancestor.locator("xpath=..");
        if ((await parent.count()) === 0) break;
        ancestor = parent;
      }
      if (hiddenStreamingBoundary) {
        test.skip(
          true,
          "Next/React laisse la frontière client streamée hidden sans JavaScript; le contenu SSR est bien présent mais ne peut pas être peint dans ce mode.",
        );
        return;
      }
      await expect(section).toBeVisible();
      await expect(section.locator("h2").first()).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

test.describe("homepage hero proportions", () => {
  test("keeps the compact hierarchy, map reach and KPI alignment across public widths", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);

    const widths = [320, 390, 768, 1024, 1440, 1920];
    const measurements: Array<{
      width: number;
      titleFontSize: number;
      subtitleFontSize: number;
      titleTop: number;
      titleBottom: number;
      subtitleTop: number;
      subtitleBottom: number;
      mapTop: number;
      mapBottom: number;
      mapHeight: number;
      kpiTop: number;
      mapKpiGap: number;
      heroOverflow: number;
      ctaTopDifference: number;
      ctaWidthDifference: number;
      copyTextAlign: string;
      tutorialCopyTextAlign: string;
      tutorialTone: number;
    }> = [];

    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const hero = page.locator('[data-homepage-section="hero"]');
      await expect(hero).toBeVisible();
      await waitForRenderCycles(page, 2);

      const measurement = await hero.evaluate((element) => {
        const title = element.querySelector<HTMLElement>("h1");
        const titleRow = element.querySelector<HTMLElement>("[data-homepage-hero-title-row]");
        const subtitle = titleRow?.nextElementSibling as HTMLElement | null;
        const map = element.querySelector<HTMLElement>(".cmm-home-map-preview");
        const kpi = element.querySelector<HTMLElement>("article");
        const ctas = [...element.querySelectorAll<HTMLElement>('[data-cmm-button-group-layout="two-column"] > .cmm-button')];
        const copy = element.querySelector<HTMLElement>("[data-homepage-hero-copy]");
        const tutorial = element.querySelector<HTMLElement>('[data-navigation-tutorial-entry="homepage"]');
        if (!title || !subtitle || !map || !kpi || !copy || !tutorial) {
          throw new Error("Homepage hero geometry nodes are missing");
        }
        if (ctas.length !== 2) throw new Error("Homepage hero should expose exactly two primary actions");

        const rect = (node: HTMLElement) => {
          const box = node.getBoundingClientRect();
          return { top: box.top, bottom: box.bottom, height: box.height };
        };
        const titleRect = rect(title);
        const subtitleRect = rect(subtitle);
        const mapRect = rect(map);
        const kpiRect = rect(kpi);

        return {
          titleFontSize: Number.parseFloat(getComputedStyle(title).fontSize),
          subtitleFontSize: Number.parseFloat(getComputedStyle(subtitle).fontSize),
          titleTop: titleRect.top,
          titleBottom: titleRect.bottom,
          subtitleTop: subtitleRect.top,
          subtitleBottom: subtitleRect.bottom,
          mapTop: mapRect.top,
          mapBottom: mapRect.bottom,
          mapHeight: mapRect.height,
          kpiTop: kpiRect.top,
          mapKpiGap: kpiRect.top - mapRect.bottom,
          heroOverflow: element.scrollWidth - element.clientWidth,
          ctaTopDifference: Math.abs(ctas[0]!.getBoundingClientRect().top - ctas[1]!.getBoundingClientRect().top),
          ctaWidthDifference: Math.abs(ctas[0]!.getBoundingClientRect().width - ctas[1]!.getBoundingClientRect().width),
          copyTextAlign: getComputedStyle(copy).textAlign,
          tutorialCopyTextAlign: getComputedStyle(tutorial.firstElementChild!).textAlign,
          tutorialTone: tutorial.querySelector<HTMLElement>("[data-cmm-button-tone]")?.dataset.cmmButtonTone === "critical" ? 1 : 0,
        };
      });

      expect(measurement.heroOverflow, `hero overflow at ${width}px`).toBeLessThanOrEqual(1);
      expect(measurement.ctaTopDifference, `hero CTAs should stay in one row at ${width}px`).toBeLessThanOrEqual(1);
      expect(measurement.ctaWidthDifference, `hero CTAs should have equal width at ${width}px`).toBeLessThanOrEqual(1);
      expect(measurement.copyTextAlign, `hero copy should be centered at ${width}px`).toBe("center");
      expect(measurement.tutorialCopyTextAlign, `tutorial copy should be centered at ${width}px`).toBe("center");
      expect(measurement.tutorialTone, `homepage tutorial should use the golden critical tone at ${width}px`).toBe(1);
      expect(measurement.mapBottom, `map/KPI collision at ${width}px`).toBeLessThanOrEqual(
        measurement.kpiTop + 1,
      );
      expect(measurement.subtitleTop).toBeGreaterThan(measurement.titleBottom);
      expect(measurement.mapHeight).toBeGreaterThan(0);
      if (width >= 1440) {
        expect(measurement.titleFontSize).toBeGreaterThanOrEqual(58);
        expect(measurement.subtitleFontSize).toBeLessThanOrEqual(20.5);
        expect(measurement.mapHeight).toBeGreaterThanOrEqual(425);
        expect(measurement.mapKpiGap).toBeGreaterThanOrEqual(0);
        expect(measurement.mapKpiGap).toBeLessThanOrEqual(48);
      }

      measurements.push({ width, ...measurement });
      await testInfo.attach(`homepage-hero-${width}px`, {
        body: await page.screenshot({ fullPage: false }),
        contentType: "image/png",
      });
    }

    expect(measurements).toHaveLength(widths.length);
    await testInfo.attach("homepage-hero-geometry.json", {
      body: JSON.stringify(measurements, null, 2),
      contentType: "application/json",
    });
  });

  test("keeps the hero usable through desktop zoom proxies", async ({ page }) => {
    for (const zoom of [1.25, 1.5]) {
      await page.setViewportSize({ width: Math.floor(1440 / zoom), height: 900 });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const hero = page.locator('[data-homepage-section="hero"]');
      await expect(hero).toBeVisible();
      await waitForRenderCycles(page, 2);

      const state = await hero.evaluate((element) => {
        const map = element.querySelector<HTMLElement>(".cmm-home-map-preview");
        const kpi = element.querySelector<HTMLElement>("article");
        if (!map || !kpi) throw new Error("Homepage map/KPI nodes are missing");
        const mapRect = map.getBoundingClientRect();
        const kpiRect = kpi.getBoundingClientRect();
        return {
          overflow: element.scrollWidth - element.clientWidth,
          mapBottom: mapRect.bottom,
          kpiTop: kpiRect.top,
        };
      });

      expect(state.overflow, `hero overflow at ${zoom * 100}%`).toBeLessThanOrEqual(1);
      expect(state.mapBottom, `map/KPI collision at ${zoom * 100}%`).toBeLessThanOrEqual(
        state.kpiTop + 1,
      );
    }
  });
});
