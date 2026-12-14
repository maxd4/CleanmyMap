import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";

const evidenceDirectory = path.join(process.cwd(), "artifacts", "playwright", "public-campaign-3b");
const evidenceFile = path.join(evidenceDirectory, "evidence.json");
const evidence: Array<Record<string, unknown>> = [];

type MutationGuard = {
  observed: string[];
  unexpected: string[];
};

function installMutationGuard(page: Page): MutationGuard {
  const guard: MutationGuard = { observed: [], unexpected: [] };
  const origin = new URL("http://localhost:3000").origin;

  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin || !url.pathname.startsWith("/api/")) {
      return;
    }

    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      const item = `${request.method()} ${url.pathname}`;
      guard.observed.push(item);
      guard.unexpected.push(item);
    }
  });

  return guard;
}

async function assertNoPageErrors(page: Page, surface: string): Promise<void> {
  const errors = await page.evaluate(() => {
    const value = (window as Window & { __cmmConsoleErrors?: string[] }).__cmmConsoleErrors;
    return value ?? [];
  });
  expect(errors, `${surface} console errors`).toEqual([]);
}

async function preparePage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const errors: string[] = [];
    const original = console.error;
    (window as Window & { __cmmConsoleErrors?: string[] }).__cmmConsoleErrors = errors;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
      original(...args);
    };
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (_success: PositionCallback, error?: PositionErrorCallback) =>
          error?.({ code: 1, message: "E2E geolocation denied" } as PositionError),
        watchPosition: () => 0,
        clearWatch: () => undefined,
      },
    });
  });
}

async function dismissCookies(page: Page): Promise<void> {
  await dismissRejectedCookieBanner(page);
}

test.beforeEach(async ({ page }) => {
  await preparePage(page);
});

test.afterAll(async () => {
  await mkdir(evidenceDirectory, { recursive: true });
  await writeFile(evidenceFile, `${JSON.stringify({ campaign: "3B", evidence }, null, 2)}\n`, "utf8");
});

test.describe("campaign 3B — public surfaces and late authentication", () => {
  test("WEATHER: public location, forecast day selection and denied geolocation", async ({ page }) => {
    const guard = installMutationGuard(page);
    const response = await page.goto("/sections/weather", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await dismissCookies(page);
    await expect(page).toHaveURL(/\/actions\/new\?panel=meteo(?:&|$)/);
    await expect(page).not.toHaveURL(/\/sign-(?:in|up)(?:[/?#]|$)/i);
    await expect(page.getByRole("heading", { name: "Préparer l’action" })).toBeVisible();

    const editPlaceButton = page.getByRole("button", { name: "Modifier", exact: true });
    const location = page.getByPlaceholder("Adresse, lieu ou entrée principale");
    await expect(async () => {
      if (await editPlaceButton.isVisible().catch(() => false)) {
        await editPlaceButton.click();
      }
      await expect(location).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 15_000 });

    await location.fill("");
    await location.fill("Lyon");
    const option = page.getByRole("option").filter({ hasText: /Lyon/i }).first();
    let hasSuggestion = true;
    try {
      await expect(option).toBeVisible({ timeout: 10_000 });
    } catch {
      hasSuggestion = false;
    }
    if (hasSuggestion) {
      await option.click();
    }

    await page.getByRole("button", { name: /Préparer et publier/i }).click();
    const weatherSectionDisclosure = page.locator("summary", { hasText: "Prévisions météo" }).first().locator("..");
    if ((await weatherSectionDisclosure.getAttribute("open")) === null) {
      await weatherSectionDisclosure.locator("> summary").click();
    }

    const slotDetails = page.locator("summary", { hasText: "Détails et créneau conseillé" }).first().locator("..");
    if ((await slotDetails.getAttribute("open")) === null) {
      await slotDetails.locator("> summary").click();
    }
    const weatherDetails = page.locator("#preparation-weather-details");
    if ((await weatherDetails.getAttribute("open")) === null) {
      await weatherDetails.locator("> summary").click();
    }

    const forecast = page.getByText("Prévisions horaires", { exact: true });
    const hasForecast = await forecast.isVisible({ timeout: 20_000 }).catch(() => false);
    if (hasForecast) {
      const dayButtons = page.locator("button").filter({ hasText: /° \/ / });
      const dayCount = await dayButtons.count();
      expect(dayCount).toBeGreaterThanOrEqual(2);
      const firstDay = (await dayButtons.nth(0).innerText()).trim();
      await dayButtons.nth(1).click();
      await expect(dayButtons.nth(1)).toHaveClass(/bg-emerald-50/);
      const secondDay = (await dayButtons.nth(1).innerText()).trim();
      expect(secondDay).not.toBe(firstDay);
    }

    await expect(page.getByText("Prévisions et créneau conseillé", { exact: true })).toBeVisible();
    const noForecastContext = page.getByText("Aucune date de prévision sélectionnée.", { exact: true });
    const hasNoForecastContext = await noForecastContext.isVisible().catch(() => false);
    expect(hasForecast || hasNoForecastContext).toBe(true);
    expect(guard.unexpected).toEqual([]);
    await assertNoPageErrors(page, "weather");
    evidence.push({
      id: "E2E-3B-WEATHER",
      PAGE: "PAGE_OK",
      INTERACTION: hasSuggestion && (hasForecast || hasNoForecastContext) ? "INTERACTION_OK" : "BLOCKED_DATA",
      END_TO_END: hasForecast ? "END_TO_END_OK" : "BLOCKED_DATA",
      provider: hasForecast ? "live Open-Meteo" : "unavailable",
      geolocation: "controlled-denial-fallback-observed",
      suggestionSelected: hasSuggestion,
      forecastDayChanged: hasForecast,
      reset: "NOT_EXPOSED_BY_UI",
      proof: hasForecast ? "forecast heading and second day active after Lyon selection" : "provider-unavailable state rendered",
    });
  });

  test("ROUTE: constraints remain public and identity is requested at the recommendation boundary", async ({ page }) => {
    const guard = installMutationGuard(page);
    const responses: Array<{ status: number; url: string }> = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/route/recommend")) {
        responses.push({ status: response.status(), url: new URL(response.url()).pathname });
      }
    });
    const response = await page.goto("/sections/route", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await dismissCookies(page);
    const minutes = page.getByLabel("Créneau total de l’événement (minutes)");
    await expect(minutes).toBeVisible();
    await minutes.fill("240");
    await expect(minutes).toHaveValue("240");
    await expect(page).not.toHaveURL(/\/sign-(?:in|up)(?:[/?#]|$)/i);
    await page.waitForTimeout(1_500);
    expect(guard.observed).toEqual([]);
    const signIn = page.getByRole("link", { name: /Se connecter pour calculer/i });
    await expect(signIn).toBeVisible();
    await expect(signIn).toHaveAttribute("href", "/sign-in?redirect_url=%2Factions%2Fnew%3Fpanel%3Ditineraire");
    const signInHref = await signIn.getAttribute("href");
    expect(signInHref).toBe("/sign-in?redirect_url=%2Factions%2Fnew%3Fpanel%3Ditineraire");
    await page.goto(signInHref!, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/sign-in(?:\?.*)?$/);
    expect(guard.unexpected).toEqual([]);
    evidence.push({
      id: "E2E-3B-ROUTE",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "BLOCKED_AUTH",
      observed: guard.observed,
      responses,
      authBoundary: "/sign-in?redirect_url=%2Fsections%2Froute",
      anomaly: "FIXED: protected recommendation is no longer auto-triggered; identity is requested only at the recommendation action boundary",
      proof: "public controls retained values, no business POST occurred, and the explicit sign-in boundary was reached",
    });
    await assertNoPageErrors(page, "route");
  });

  test("RECYCLING: public question assistant remains usable when private breakdown is unavailable", async ({ page }) => {
    const guard = installMutationGuard(page);
    const response = await page.goto("/sections/recycling", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    const assistant = page.locator("#sorting-question");
    await expect(assistant).toBeVisible({ timeout: 15_000 });
    await assistant.fill("Que faire d'une bouteille en plastique ?");
    await expect(page.getByText(/bouteille|plastique/i).first()).toBeVisible();
    expect(guard.unexpected).toEqual([]);
    await assertNoPageErrors(page, "recycling");
    evidence.push({
      id: "E2E-3B-RECYCLING",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      proof: "public textarea produced the local answer without a business mutation",
    });
  });

  test("GUIDE: guide alias and public practice tabs reach stable URL targets", async ({ page }) => {
    const guard = installMutationGuard(page);
    await page.goto("/sections/guide", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/actions\/new\?panel=meteo$/);
    await page.goto("/learn/bonnes-pratiques", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab", { name: /Composter/i }).first()).toBeVisible();
    await page.getByRole("tab", { name: /Composter/i }).first().click();
    await expect(page).toHaveURL(/\/learn\/bonnes-pratiques\?theme=compost$/);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/learn\/bonnes-pratiques\?theme=compost$/);
    expect(guard.unexpected).toEqual([]);
    await assertNoPageErrors(page, "guide");
    evidence.push({
      id: "E2E-3B-GUIDE-CHECKLIST",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      alias: "/sections/guide → /actions/new?panel=meteo",
      proof: "practice theme compost URL survived reload; no server save was attempted",
      checklist: "NOT_EXPOSED_ON_CANONICAL_PUBLIC_PAGE",
    });
  });

  test("QUIZ: public demo session reaches its summary and can restart without remote progression", async ({ page }) => {
    const guard = installMutationGuard(page);
    await page.goto("/learn/ecole", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect(page.getByRole("link", { name: "Lancer la démo" }).first()).toBeVisible();
    await page.goto("/learn/sentrainer?mode=demo", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await page.locator("#quiz-architecture").scrollIntoViewIfNeeded();
    await expect(page.getByRole("progressbar")).toBeVisible({ timeout: 20_000 });

    for (let step = 0; step < 20; step += 1) {
      const progress = page.getByRole("progressbar");
      if (!(await progress.isVisible().catch(() => false))) break;
      const option = page.locator('button[aria-pressed="false"]').first();
      const reveal = page.getByRole("button", { name: /Révéler la bonne réponse/i });
      if (await reveal.isVisible().catch(() => false)) await reveal.click();
      else if (await option.isVisible().catch(() => false)) {
        await option.click();
        const verify = page.getByRole("button", { name: "Vérifier la réponse" });
        if (await verify.isVisible().catch(() => false)) await verify.click();
      }
      const next = page.getByRole("button", { name: "Question suivante" });
      if (await next.isVisible().catch(() => false)) {
        await next.click();
      } else {
        const finish = page.getByRole("button", { name: "Voir le bilan" });
        if (await finish.isVisible().catch(() => false)) {
          await finish.click();
        }
        break;
      }
    }

    await expect(page.getByText("Bilan de session", { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Score/i).first()).toBeVisible();
    const localProgress = await page.evaluate(() => localStorage.getItem("cleanmymap.quiz.personal-progress"));
    expect(localProgress).toBeNull();
    await page.getByRole("button", { name: "Recommencer" }).first().click();
    await page.goto("/learn/sentrainer?mode=demo", { waitUntil: "domcontentloaded" });
    await page.locator("#quiz-architecture").scrollIntoViewIfNeeded();
    await expect(page.getByRole("progressbar")).toBeVisible();
    expect(guard.unexpected).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem("cleanmymap.quiz.personal-progress"))).toBe(localProgress);
    await assertNoPageErrors(page, "quiz");
    evidence.push({
      id: "E2E-3B-QUIZ",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      proof: "demo progress reached session summary with score, then replayed",
      localProgress,
      remoteProgression: "no non-safe API request observed",
    });
  });

  test("QUIZ PICKER: four keyboard-accessible views remain usable in each display mode and language", async ({ page }) => {
    const response = await page.goto("/learn/sentrainer", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await dismissCookies(page);
    await page.locator("#quiz-architecture").scrollIntoViewIfNeeded();
    await expect(page.getByRole("tab")).toHaveCount(4);

    const firstTab = page.getByRole("tab", { name: "Quiz individuel" });
    await firstTab.focus();
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "Démo rapide" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Mode École" }).click();
    await page.getByRole("button", { name: "Lancer le mode École" }).click();
    await expect(page.getByText("Mode collectif activé")).toBeVisible();
    await page.getByRole("button", { name: /3e/ }).click();
    await expect(page.getByText("Quiz 30 min")).toBeVisible();
    await expect(page.getByText("Atelier 60 min")).toBeVisible();
    await page.getByRole("button", { name: "Revenir aux autres modes" }).click();

    for (const mode of ["minimaliste", "sobre", "exhaustif"] as const) {
      const trigger = page.getByRole("button", { name: /Menu des préférences d['’]affichage et langue|Display and language preferences/i });
      if (!(await page.locator("#preferences-menu-panel:visible").count())) await trigger.click();
      const panel = page.locator("#preferences-menu-panel:visible");
      await panel.getByRole("radio", { name: new RegExp(mode === "exhaustif" ? "exhaustif|complete" : mode === "minimaliste" ? "minimaliste|minimal" : "sobre|balanced", "i") }).check();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.displayMode)).toBe(mode);
      await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.display_mode"))).toBe(mode);
      await expect.poll(() => page.evaluate((expected) => document.cookie.split("; ").some((cookie) => cookie === `cleanmymap.display_mode=${expected}`), mode)).toBe(true);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.displayMode)).toBe(mode);
      await page.locator("#quiz-architecture").scrollIntoViewIfNeeded();
      await expect(page.getByRole("tab")).toHaveCount(4);
      await expect(page.getByRole("tab", { name: "Quiz individuel" })).toBeVisible();
    }

    const preferencesTrigger = page.getByRole("button", { name: /Menu des préférences d['’]affichage et langue|Display and language preferences/i });
    await preferencesTrigger.click();
    const preferencesPanel = page.locator("#preferences-menu-panel:visible");
    await expect(preferencesPanel).toBeVisible();
    const navigationStarted = page.waitForEvent("request", {
      predicate: (request) => request.isNavigationRequest() && request.frame() === page.mainFrame(),
      timeout: 1_500,
    }).then(() => true).catch(() => false);
    const navigationCommitted = page.waitForEvent("framenavigated", {
      predicate: (frame) => frame === page.mainFrame(),
      timeout: 15_000,
    }).then(() => true).catch(() => false);
    await preferencesPanel.getByRole("combobox", { name: "Choisir la langue" }).selectOption("en");
    if (await navigationStarted) await navigationCommitted;
    await page.waitForLoadState("domcontentloaded", { timeout: 15_000 }).catch(() => undefined);
    await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.locale"))).toBe("en");
    await expect.poll(() => page.evaluate(() => document.cookie.split("; ").some((cookie) => cookie === "cleanmymap.locale=en"))).toBe(true);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("tab", { name: "Individual quiz" })).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.locator("#quiz-architecture").scrollIntoViewIfNeeded();
    await expect(page.getByRole("tab", { name: "Individual quiz" })).toBeVisible();
    const englishProgressTab = page.getByRole("tab", { name: "My progress" });
    await expect(englishProgressTab).toBeVisible();
    await page.getByRole("tab", { name: "Individual quiz" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(englishProgressTab).toHaveAttribute("aria-selected", "true");
    await expect(englishProgressTab).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "Individual quiz" })).toHaveAttribute("aria-selected", "true");

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileLayout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      quizWidth: document.getElementById("quiz-architecture")?.getBoundingClientRect().width ?? 0,
    }));
    expect(mobileLayout.documentWidth).toBeLessThanOrEqual(mobileLayout.viewportWidth);
    expect(mobileLayout.quizWidth).toBeGreaterThan(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    const desktopQuizWidth = await page.locator("#quiz-architecture").evaluate((node) => node.getBoundingClientRect().width);
    expect(desktopQuizWidth).toBeGreaterThan(900);
    await assertNoPageErrors(page, "quiz-picker");
  });

  test("R4: English source, keyboard correction and review path remain usable on mobile", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("cleanmymap.locale", "en");
      document.cookie = "cleanmymap.locale=en; path=/; max-age=31536000; samesite=lax";
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/learn/comprendre", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.getByRole("tab", { name: "Essentials" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Orders of magnitude" })).toHaveAttribute("aria-selected", "true");
    const recyclingEntry = page.getByRole("link", { name: "Review sorting and water" });
    await expect(recyclingEntry).toHaveAttribute("href", "/learn/sentrainer?mode=tri-securite");
    const scienceEntry = page.getByRole("link", { name: "Review scientific concepts" });
    await expect(scienceEntry).toHaveAttribute("href", "/learn/sentrainer?mode=donnees-scientifiques");
    await scienceEntry.click();
    await expect(page).toHaveURL(/\/learn\/sentrainer\?mode=donnees-scientifiques/);
    await expect(page.getByRole("progressbar")).toBeVisible({ timeout: 20_000 });

    const r4Prompt = /^(?:An API endpoint identifies|A scenario includes net water|A model card reports|In a teaching scenario|A quantised|A provider reports|A study of platform workers)/;
    let incorrectR4FeedbackFound = false;
    for (let questionIndex = 0; questionIndex < 8; questionIndex += 1) {
      const prompts = await page.locator("#quiz-architecture p").allTextContents();
      if (prompts.some((text) => r4Prompt.test(text.trim()))) {
        const sourceBlock = page.getByText("Source", { exact: true }).locator("..");
        await expect(sourceBlock).toBeVisible();
        const sourceText = await sourceBlock.innerText();
        expect(sourceText).toMatch(/ADEME|CleanMyMap/);
        const firstOption = page.locator('#quiz-architecture button[aria-pressed="false"]').first();
        const selectedAnswer = await firstOption.innerText();
        await firstOption.focus();
        await page.keyboard.press("Enter");
        await page.getByRole("button", { name: "Check answer" }).focus();
        await page.keyboard.press("Enter");
        const incorrectTitle = page.getByText("Incorrect answer", { exact: true });
        if (await incorrectTitle.isVisible().catch(() => false)) {
          await expect(page.getByText(`Your answer: ${selectedAnswer}`, { exact: true })).toBeVisible();
          await expect(sourceBlock).toContainText(/ADEME|CleanMyMap/);
          await expect(page.getByText("Pedagogical explanation", { exact: true })).toBeVisible();
          await expect(page.getByRole("link", { name: /Understand/ }).first()).toBeVisible();
          await expect(page.locator('a[href="/learn/comprendre"]').first()).toBeVisible();
          incorrectR4FeedbackFound = true;
          break;
        }
      }
      const nextQuestion = page.getByRole("button", { name: "Question suivante", exact: true });
      if (questionIndex < 7 && await nextQuestion.isVisible().catch(() => false)) await nextQuestion.click();
    }
    expect(incorrectR4FeedbackFound).toBe(true);
    const mobileWidth = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
    expect(mobileWidth.document).toBeLessThanOrEqual(mobileWidth.viewport);
    await assertNoPageErrors(page, "R4 English feedback");
    evidence.push({
      id: "E2E-3B-R4-EN",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      proof: "Apprendre exposed both existing quiz links; keyboard-selected incorrect answer showed localized correction, source and review path at 390px",
    });
  });
});
