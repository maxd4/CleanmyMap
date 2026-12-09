import { expect, test } from "@playwright/test";
import { startWithoutCookieConsent } from "./browser-validation-consent.mjs";

test.describe("public smoke", () => {
  test("serves public discovery documents without authentication or HTML fallback", async ({ request }) => {
    for (const [path, type, marker] of [
      ["/llms.txt", /^text\/plain\b/i, /^# CleanMyMap\b/],
      ["/robots.txt", /^text\/plain\b/i, /^User-agent:/im],
      ["/sitemap.xml", /^(application|text)\/xml\b/i, /<urlset\b/],
      ["/.well-known/security.txt", /^text\/plain\b/i, /^Contact:/m],
    ] as const) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"], path).toMatch(type);
      const body = await response.text();
      expect(body, path).toMatch(marker);
      expect(body, path).not.toMatch(/<!doctype html|<html\b/i);
      if (path === "/robots.txt") {
        expect(body).toContain("OAI-SearchBot");
        expect(body).toContain("Sitemap:");
      }
    }
  });

  test("local browser starts with rejected consent and analytics disabled", async ({ page }) => {
    await page.goto("/");
    const consent = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem("cleanmymap_cookie_consent") ?? "null"),
    );
    expect(consent).toMatchObject({
      choice: "rejected",
      analytics: false,
      ageBand: "unknown",
    });
    expect(consent.timestamp).toEqual(expect.any(Number));
    await expect(page.getByText("Paramètres de confidentialité", { exact: true })).toHaveCount(0);
    const cookies = await page.context().cookies(page.url());
    expect(cookies).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "cleanmymap_analytics_consent", value: "0" }),
      expect.objectContaining({ name: "cleanmymap_age_band", value: "unknown" }),
    ]));
  });

  test("homepage renders without a server error", async ({ page }) => {
    const response = await page.goto("/");

    expect(response).not.toBeNull();
    expect(response?.status()).toBeLessThan(500);
    await expect(page.locator("body")).toBeVisible();
  });

  test("sign-in renders without a server error", async ({ page }) => {
    const response = await page.goto("/sign-in");

    expect(response).not.toBeNull();
    expect(response?.status()).toBeLessThan(500);
    await expect(page.locator("body")).toBeVisible();
  });

  test("Clerk sign-in stays usable on desktop and mobile", async ({ page }) => {
    for (const width of [1365, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/sign-in");

      await expect(page.getByRole("heading", { name: "Se connecter" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Adresse e-mail" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Continuer" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Google" })).toBeVisible();
      await expect(page.getByRole("button", { name: "LinkedIn" })).toBeVisible();

      const layout = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);

      const editorialDisplay = await page
        .locator('main[data-auth-page="sign-in"] aside')
        .evaluate((element) => getComputedStyle(element).display);
      expect(editorialDisplay).toBe(width >= 1024 ? "flex" : "none");
    }
  });

  test("restores global chrome when leaving sign-in before idle", async ({ page }) => {
    const hydrationErrors: string[] = [];
    page.on("pageerror", (error) => {
      if (/hydration|hydration failed|mismatch/i.test(String(error))) {
        hydrationErrors.push(String(error));
      }
    });
    page.on("console", (message) => {
      if (message.type() === "error" && /hydration|mismatch/i.test(message.text())) {
        hydrationErrors.push(message.text());
      }
    });

    await startWithoutCookieConsent(page);
    await page.addInitScript(() => {
      let nextIdleId = 0;
      const originalRequestIdleCallback = window.requestIdleCallback?.bind(window);
      const originalCancelIdleCallback = window.cancelIdleCallback?.bind(window);
      window.requestIdleCallback = ((callback, options) => {
        if (window.location.pathname.startsWith("/sign-in")) {
          return ++nextIdleId;
        }
        return originalRequestIdleCallback ? originalRequestIdleCallback(callback, options) : window.setTimeout(callback, 0);
      }) as typeof window.requestIdleCallback;
      window.cancelIdleCallback = ((handle) => {
        if (originalCancelIdleCallback) originalCancelIdleCallback(handle);
      }) as typeof window.cancelIdleCallback;
    });

    await page.goto("/sign-in");
    await expect(page.locator("body")).toBeVisible();
    await expect(page.getByRole("button", { name: "Tout refuser" })).toBeVisible();

    await page.goto("/");
    await expect(
      page.locator('div[aria-hidden="true"].pointer-events-none').first(),
    ).toBeVisible();
    expect(hydrationErrors).toEqual([]);
  });

  test("health endpoint returns a non-server-error response", async ({
    request,
  }) => {
    const response = await request.get("/api/health");

    expect(response.status()).toBeLessThan(500);
  });

  test("uptime endpoint returns a non-server-error response", async ({
    request,
  }) => {
    const response = await request.get("/api/uptime");

    expect(response.status()).toBeLessThan(500);
  });

  for (const scenario of [
    { name: "normal", reducedMotion: "no-preference" as const, displayMode: "exhaustif" },
    { name: "reduced motion", reducedMotion: "reduce" as const, displayMode: "exhaustif" },
    { name: "sobre", reducedMotion: "no-preference" as const, displayMode: "sobre" },
  ]) {
    test(`messagerie hydrate sans divergence en mode ${scenario.name}`, async ({ page }) => {
      const hydrationErrors: string[] = [];
      page.on("pageerror", (error) => {
        if (/hydration|hydration failed|mismatch/i.test(String(error))) {
          hydrationErrors.push(String(error));
        }
      });
      page.on("console", (message) => {
        if (message.type() === "error" && /hydration|mismatch/i.test(message.text())) {
          hydrationErrors.push(message.text());
        }
      });
      await page.emulateMedia({ reducedMotion: scenario.reducedMotion });
      await page.addInitScript((displayMode) => {
        window.localStorage.setItem("cleanmymap.display_mode", displayMode);
      }, scenario.displayMode);

      const response = await page.goto("/sections/messagerie?tab=discussions");

      expect(response?.status()).toBe(200);
      await expect(page.locator('[role="tablist"][aria-label="Sections de la messagerie"]')).toBeVisible();
      await expect(page.locator('#connect-tab-discussions[role="tab"]')).toHaveAttribute(
        "aria-selected",
        "true",
      );
      expect(hydrationErrors).toEqual([]);
    });
  }
});
