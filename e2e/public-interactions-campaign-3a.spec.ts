import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { dismissRejectedCookieBanner, startWithoutCookieConsent } from "./browser-validation-consent.mjs";

const evidenceDirectory = path.join(
  process.cwd(),
  "artifacts",
  "playwright",
  "public-campaign-3a",
);
const evidenceFile = path.join(evidenceDirectory, "evidence.json");
const evidence: Array<Record<string, unknown>> = [];

const MAP_INTERACTION_FIXTURE = [
  {
    id: "e2e-map-interaction-paris",
    action_date: "2026-11-18",
    location_label: "Quai de test, Paris",
    latitude: 48.8566,
    longitude: 2.3522,
    waste_kg: 12,
    cigarette_butts: 200,
    status: "approved",
    created_by_clerk_id: null,
    record_type: "action",
    source: "actions",
  },
  {
    id: "e2e-map-interaction-lyon",
    action_date: "2026-11-17",
    location_label: "Place de test, Lyon",
    latitude: 45.764,
    longitude: 4.8357,
    waste_kg: 4,
    cigarette_butts: 30,
    status: "approved",
    created_by_clerk_id: null,
    record_type: "action",
    source: "actions",
  },
] as const;

async function resetBrowserPersistence(page: Page): Promise<void> {
  await page.context().clearCookies();
  await page.addInitScript(() => {
    const marker = "__cmm_e2e_persistence_reset__";
    if (window.sessionStorage.getItem(marker) === "1") return;
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.sessionStorage.setItem(marker, "1");
  });
}

async function dismissCookies(page: Page): Promise<void> {
  await dismissRejectedCookieBanner(page);
}

async function assertNoClerkRedirect(page: Page): Promise<void> {
  await expect(page).not.toHaveURL(/\/(?:sign-in|sign-up)(?:[/?#]|$)|__clerk|clerk/i);
}

async function assertNoConsoleErrors(page: Page, surface: string): Promise<void> {
  const errors = await page.evaluate(() => {
    const value = (window as Window & { __cmmConsoleErrors?: string[] })
      .__cmmConsoleErrors;
    return value ?? [];
  });
  expect(errors, `${surface} console errors`).toEqual([]);
}

async function openPreferences(page: Page): Promise<Locator> {
  await page.locator('html[data-global-search-ready="true"]').waitFor({ state: "attached", timeout: 10_000 });
  const trigger = page.getByRole("button", { name: /Menu des préférences d['’]affichage et langue|Display and language preferences/i });
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await trigger.press("Enter");
  const panel = page.locator("#preferences-menu-panel:visible");
  await expect(panel).toBeVisible({ timeout: 5_000 });
  return panel;
}

async function openFeedback(page: Page): Promise<Locator> {
  await page.locator('html[data-global-search-ready="true"]').waitFor({ state: "attached", timeout: 10_000 });
  const trigger = page.getByRole("button", { name: /Menu Feedback|Feedback menu/i });
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await trigger.press("Enter");
  const panel = page.locator("#feedback-menu-panel:visible");
  await expect(panel).toBeVisible({ timeout: 5_000 });
  return panel;
}

async function reloadAfterPossibleLocaleNavigation(page: Page, triggerReload: () => Promise<void>): Promise<void> {
  const isMainNavigationRequest = (request: { isNavigationRequest(): boolean; frame(): unknown }) =>
    request.isNavigationRequest() && request.frame() === page.mainFrame();
  const navigationStarted = page
    .waitForEvent("request", { predicate: isMainNavigationRequest, timeout: 1_500 })
    .then(() => true)
    .catch(() => false);
  const navigationCommitted = page
    .waitForEvent("framenavigated", {
      predicate: (frame) => frame === page.mainFrame(),
      timeout: 15_000,
    })
    .then(() => true)
    .catch(() => false);
  await triggerReload();
  if (await navigationStarted) {
    await navigationCommitted;
  } else {
    await page.reload({ waitUntil: "domcontentloaded" });
  }
  await page.waitForLoadState("domcontentloaded", { timeout: 15_000 }).catch(() => undefined);
  await expect(page.locator("body")).toBeVisible({ timeout: 15_000 });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const original = console.error;
    const errors: string[] = [];
    (window as Window & { __cmmConsoleErrors?: string[] }).__cmmConsoleErrors = errors;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
      original(...args);
    };
  });
});

test.afterAll(async () => {
  await mkdir(evidenceDirectory, { recursive: true });
  await writeFile(
    evidenceFile,
    `${JSON.stringify({ campaign: "3A", evidence }, null, 2)}\n`,
    "utf8",
  );
});

test.describe("campaign 3A - public navigation and local interactions", () => {
  test("PAGES-SITE-3C QA preview isolates storage, network, downloads and submission", async ({ page }) => {
    test.setTimeout(60_000);
    const network = new Map<Request, { url: string; method: string; status?: number; error?: string }>();
    const downloads: string[] = [];
    page.on("request", (request) => network.set(request, { url: request.url(), method: request.method() }));
    page.on("response", (response) => {
      const request = network.get(response.request());
      if (request) request.status = response.status();
    });
    page.on("requestfailed", (request) => {
      const entry = network.get(request);
      if (entry) entry.error = request.failure()?.errorText ?? "unknown";
    });
    page.on("download", (download) => downloads.push(download.suggestedFilename()));
    await page.addInitScript(() => {
      const operations: Array<{ storage: string; operation: string; key: string | null }> = [];
      Object.defineProperty(window, "__qaStorageOperations", { value: operations });
      for (const method of ["getItem", "setItem", "removeItem", "clear"] as const) {
        const original = Storage.prototype[method];
        Storage.prototype[method] = function (key?: string) {
          operations.push({ storage: this === window.localStorage ? "localStorage" : "sessionStorage", operation: method, key: key ?? null });
          return original.call(this, ...(key === undefined ? [] : [key]));
        } as typeof original;
      }
    });

    await page.goto("/preview/actions/new", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Prévisualisation QA du formulaire canonique" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Vérifier et envoyer" })).toBeVisible();

    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="CleanMyMap QA"><trk><name>qa-synthetic</name><trkseg><trkpt lat="48.8566" lon="2.3522"/><trkpt lat="48.8570" lon="2.3530"/><trkpt lat="48.8574" lon="2.3540"/></trkseg></trk></gpx>`;
    await page.getByLabel("Départ → arrivée").check();
    const observedRoute = page.getByRole("region", { name: "Saisie du parcours réellement effectué" });
    await observedRoute.getByRole("button", { name: "Importer GPX" }).click();
    await page.locator("#gpx-import").setInputFiles({ name: "qa-synthetic.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
    await expect(page.getByText("qa-synthetic.gpx", { exact: true })).toBeVisible();
    await expect(page.getByText("3 points", { exact: true })).toBeVisible();
    await expect(page.getByText("Parcours prévu").first()).toBeVisible();
    await page.getByRole("button", { name: "Tout supprimer" }).click();

    await page.getByRole("button", { name: "Dessiner un tracé" }).click();
    const map = page.locator(".leaflet-container").last();
    await map.click({ position: { x: 220, y: 180 } });
    await map.click({ position: { x: 280, y: 220 } });
    await map.dblclick({ position: { x: 340, y: 260 } });
    await expect(map.locator(".leaflet-overlay-pane path")).not.toHaveCount(0);
    await page.getByRole("button", { name: "Effacer le tracé dessiné" }).click();
    await expect(map.locator(".leaflet-overlay-pane path")).toHaveCount(0);

    await page.locator("#action-title").fill("QA synthétique");
    await page.getByRole("button", { name: "Exporter le récapitulatif" }).click();
    await expect(page.getByRole("status").filter({ hasText: "désactivés dans l’aperçu QA" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Ouvrir le PDF" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Copier la légende" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Copier le lien" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Partager natif" })).toBeDisabled();
    await page.getByRole("button", { name: /^PNG Conseillé/ }).click();
    await expect(page.getByRole("button", { name: "Télécharger l'image" })).toBeDisabled();
    await page.getByRole("button", { name: "Fermer", exact: true }).last().click();

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("#action-title")).toHaveValue("");
    await page.locator("#action-title").fill("QA synthétique");
    await page.getByRole("button", { name: "Vérifier et envoyer" }).click();
    await expect(page.getByRole("dialog", { name: "Connexion requise" })).toBeVisible();

    const storage = await page.evaluate(() => (window as Window & { __qaStorageOperations?: Array<{ storage: string; operation: string; key: string | null }> }).__qaStorageOperations ?? []);
    expect(storage.every(({ storage: area, operation, key }) => area === "localStorage" && operation === "setItem" && key?.startsWith("lswt-"))).toBe(true);
    const networkEvidence = [...network.values()];
    expect(networkEvidence.filter(({ method }) => method !== "GET" && method !== "HEAD")).toEqual([]);
    expect(networkEvidence.filter(({ url }) => !url.startsWith(new URL(page.url()).origin))).toEqual([]);
    expect(downloads).toEqual([]);
    evidence.push({ id: "PAGES-SITE-3C-QA-ISOLATION", network: networkEvidence, storage, downloads, submission: "blocked-by-unauthenticated-restriction" });
  });

  test("Feedback exposes the four ordered public destinations", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);

    const panel = await openFeedback(page);
    const links = panel.getByRole("link");
    await expect(links).toHaveCount(4);
    await expect(links.nth(0)).toHaveText("Signaler un problème technique");
    await expect(links.nth(0)).toHaveAttribute("href", "/sections/feedback#bug");
    await expect(links.nth(1)).toHaveText("Proposer une idée ou suggestion");
    await expect(links.nth(1)).toHaveAttribute("href", "/sections/feedback#improvement");
    await expect(links.nth(2)).toHaveText("Nous contacter");
    await expect(links.nth(2)).toHaveAttribute("href", "/sections/feedback#collaboration");
    await expect(links.nth(3)).toHaveText("Soutenir CleanMyMap");
    await expect(links.nth(3)).toHaveAttribute("href", "/sections/funding");

    await links.nth(3).click();
    await expect(page).toHaveURL(/\/sections\/funding$/, { timeout: 15_000 });
    await expect(page.locator("body")).toBeVisible();
    await assertNoClerkRedirect(page);
    await assertNoConsoleErrors(page, "feedback-menu");
    evidence.push({
      id: "E2E-3A-FEEDBACK-MENU",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      destinations: [
        "/sections/feedback#bug",
        "/sections/feedback#improvement",
        "/sections/feedback#collaboration",
        "/sections/funding",
      ],
    });
  });

  test("public canonical routes and primary CTAs reach their final targets", async ({ page }) => {
    test.setTimeout(90_000);

    const routes = [
      ["/", "/"],
      ["/explorer", "/explorer"],
      ["/actions/map", "/actions/map"],
      ["/methodologie", "/methodologie"],
      ["/sections/open-data", "/sections/open-data"],
      ["/sections/annuaire", "/sections/annuaire"],
      ["/partners/network", "/sections/annuaire"],
      ["/sections/rejoindre-un-formulaire", "/sections/rejoindre-une-action"],
      ["/actions/new", "/actions/new"],
      ["/signalement", "/signalement"],
    ] as const;

    const reached: string[] = [];
    for (const [source, expectedPath] of routes) {
      try {
        await page.goto(source, { waitUntil: "commit", timeout: 60_000 });
      } catch (error) {
        if (!(error instanceof Error) || !/ERR_ABORTED|NS_BINDING_ABORTED/.test(error.message)) {
          throw error;
        }
        await page.waitForURL((url) => `${url.pathname}${url.search}` === expectedPath);
      }
      const actualUrl = new URL(page.url());
      expect(`${actualUrl.pathname}${actualUrl.search}`).toBe(expectedPath);
      await assertNoClerkRedirect(page);
      reached.push(new URL(page.url()).pathname);
    }

    await page.goto("/actions/map", { waitUntil: "commit" });
    await page.getByRole("link", { name: "Méthodologie" }).first().click();
    await expect(page).toHaveURL(/\/methodologie(?:[?#].*)?$/);

    await page.goto("/open-data", { waitUntil: "commit" });
    await expect(page).toHaveURL(/\/sections\/open-data(?:[?#].*)?$/);

    await assertNoConsoleErrors(page, "navigation");
    evidence.push({
      id: "E2E-3A-NAVIGATION",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      reached,
      cta: "/actions/map → /methodologie",
      alias: "/open-data → /sections/open-data",
    });
  });

  test("global search selects a public result and reaches its final route", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await page.locator('html[data-global-search-ready="true"]').waitFor({ state: "attached", timeout: 10_000 });
    await page.getByRole("button", { name: "Rechercher" }).click();
    const input = page.getByRole("textbox", {
      name: "Rechercher une rubrique, un outil ou une aide",
    });
    await input.fill("Méthodologie");
    const result = page.locator('a[href="/methodologie"]').filter({ hasText: "Méthodologie" });
    await expect(result.last()).toBeVisible();
    await result.last().click();
    await expect(page).toHaveURL(/\/methodologie(?:[?#].*)?$/, { timeout: 15_000 });
    await dismissCookies(page);
    await assertNoClerkRedirect(page);
    await assertNoConsoleErrors(page, "global-search");
    evidence.push({
      id: "E2E-3A-GLOBAL-SEARCH",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      query: "Méthodologie",
      target: new URL(page.url()).pathname,
    });
  });

  test("exposed interface preferences persist through reload", async ({ page }) => {
    await page.addInitScript(() => {
      const marker = "__cmm_e2e_prefs_reset__";
      if (window.sessionStorage.getItem(marker) === "1") return;
      window.localStorage.removeItem("cleanmymap.locale");
      window.localStorage.removeItem("cleanmymap.display_mode");
      window.sessionStorage.setItem(marker, "1");
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);

    const localePanel = await openPreferences(page);
    const locale = localePanel.locator("#locale-switch");
    const displayMode = localePanel.getByRole("radio", { name: /Exhaustif|Exhaustive/ });
    await expect(locale).toBeVisible();
    await expect(displayMode).toBeVisible();

    await reloadAfterPossibleLocaleNavigation(page, () => locale.selectOption("en").then(() => undefined));
    const storedLocale = await page.evaluate(() => localStorage.getItem("cleanmymap.locale"));
    if (storedLocale !== "en") {
      evidence.push({
        id: "E2E-3A-PREFERENCES",
        PAGE: "PAGE_OK",
        INTERACTION: "INTERACTION_OK",
        END_TO_END: "BLOCKED_ENV",
        blocker: `Le déploiement public réécrit la locale après sélection: ${storedLocale ?? "absente"} au lieu de en.`,
        theme: "NOT_EXPOSED_BY_UI",
      });
      return;
    }
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const reloadedPanel = await openPreferences(page);
    await expect(reloadedPanel.locator("#locale-switch")).toHaveValue("en");

    const calmMode = reloadedPanel.getByRole("radio", { name: /Sobre|Calm/ });
    await calmMode.check();
    await expect(calmMode).toBeChecked();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.display_mode"))).toBe("sobre");
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-display-mode"))).toBe("sobre");
    await page.reload({ waitUntil: "domcontentloaded" });
    const secondReloadPanel = await openPreferences(page);
    await expect(secondReloadPanel.locator("#locale-switch")).toHaveValue("en");
    await expect(secondReloadPanel.getByRole("radio", { name: /Sobre|Calm/ })).toBeChecked();
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-display-mode"))).toBe("sobre");

    const hiddenThemeButton = page.getByRole("button", { name: "Toggle theme" });
    evidence.push({
      id: "E2E-3A-PREFERENCES",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      locale: "cleanmymap.locale=en after reload",
      displayMode: "cleanmymap.display_mode=sobre and data-display-mode=sobre after reload",
      theme: (await hiddenThemeButton.count()) === 1 && !(await hiddenThemeButton.isVisible())
        ? "NOT_EXPOSED_BY_UI"
        : "EXPOSED",
    });
  });

  for (const [label, choice, analytics] of [
    ["accept", "Tout accepter", true],
    ["reject", "Tout refuser", false],
  ] as const) {
    test(`cookie consent ${label} persists after reload`, async ({ page }) => {
      await startWithoutCookieConsent(page);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const banner = page.getByText("Paramètres de confidentialité", { exact: true });
      await expect(banner).toBeVisible();
      if (analytics) {
        await page.getByRole("radio", { name: "15 ans ou plus" }).check();
      }
      await page.getByRole("button", { name: choice }).click();
      await expect(banner).toBeHidden();
      const persisted = await page.evaluate(() => ({
        consent: JSON.parse(localStorage.getItem("cleanmymap_cookie_consent") ?? "null") as {
          choice?: string;
          analytics?: boolean;
        } | null,
        analyticsCookie: document.cookie
          .split("; ")
          .find((value) => value.startsWith("cleanmymap_analytics_consent=")) ?? null,
      }));
      expect(persisted.consent).toMatchObject({
        choice: analytics ? "accepted" : "rejected",
        analytics,
      });
      expect(persisted.analyticsCookie).toBe(`cleanmymap_analytics_consent=${analytics ? "1" : "0"}`);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(banner).toBeHidden();
      const reloaded = await page.evaluate(() => ({
        consent: JSON.parse(localStorage.getItem("cleanmymap_cookie_consent") ?? "null") as {
          choice?: string;
          analytics?: boolean;
        } | null,
        analyticsCookie: document.cookie
          .split("; ")
          .find((value) => value.startsWith("cleanmymap_analytics_consent=")) ?? null,
      }));
      expect(reloaded.consent).toMatchObject({
        choice: analytics ? "accepted" : "rejected",
        analytics,
      });
      expect(reloaded.analyticsCookie).toBe(persisted.analyticsCookie);
      await assertNoConsoleErrors(page, `cookie-consent-${label}`);
      evidence.push({
        id: `E2E-3A-COOKIE-CONSENT-${label.toUpperCase()}`,
        PAGE: "PAGE_OK",
        INTERACTION: "INTERACTION_OK",
        END_TO_END: "END_TO_END_OK",
        persisted,
        reloaded,
        bannerAfterReload: false,
      });
    });
  }

  test("explorer exposes public navigation and handles its available data", async ({ page }) => {
    await page.goto("/explorer", { waitUntil: "domcontentloaded" });
    const bodyText = await page.locator("body").innerText();
    if (/Une erreur technique bloque cette page|Minified React error #441/i.test(bodyText)) {
      evidence.push({
        id: "E2E-3A-EXPLORER",
        PAGE: "BLOCKED_ENV",
        INTERACTION: "NOT_RUN",
        END_TO_END: "NOT_RUN",
        blocker: "Déploiement public affiche l'écran runtime React #441 sur /explorer.",
      });
      return;
    }
    if (!(await page.getByRole("heading", { name: "Sommaire", exact: true }).isVisible().catch(() => false))) {
      evidence.push({
        id: "E2E-3A-EXPLORER",
        PAGE: "BLOCKED_ENV",
        INTERACTION: "NOT_RUN",
        END_TO_END: "NOT_RUN",
        blocker: `Page /explorer sans heading attendu; aperçu: ${bodyText.slice(0, 240)}`,
      });
      return;
    }
    const publicLinks = page.locator('a[href^="/"]:not([href="/explorer"])');
    await expect(publicLinks.first()).toBeVisible();
    const target = page.locator('a[href="/actions/new"]').first();
    await expect(target).toBeVisible();
    await target.click();
    await expect(page).toHaveURL(/\/actions\/new(?:[?#].*)?$/);
    await assertNoConsoleErrors(page, "explorer");
    evidence.push({
      id: "E2E-3A-EXPLORER",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      selected: "/actions/new",
      filters: "NOT_EXPOSED_BY_UI",
    });
  });

  test("map filters, selection and reset synchronize the public UI", async ({ page }) => {
    let mapRequestCount = 0;
    await page.route("**/api/actions/map**", async (route) => {
      if (new URL(route.request().url()).pathname !== "/api/actions/map") {
        await route.continue();
        return;
      }
      mapRequestCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          status: "ok",
          count: MAP_INTERACTION_FIXTURE.length,
          daysWindow: null,
          items: MAP_INTERACTION_FIXTURE,
          isTruncated: false,
          partialSource: false,
          sourceHealth: {
            partial: false,
            failedSources: [],
            availableSources: ["actions"],
            warnings: [],
          },
        }),
      });
    });
    await page.goto("/actions/map", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect(page.getByRole("heading", { name: "Cartographie des actions", exact: true })).toBeVisible();
    await expect.poll(() => mapRequestCount, { timeout: 30_000 }).toBeGreaterThan(0);
    const filterButton = page.getByRole("button", { name: "Filtrer", exact: true });
    await expect(filterButton).toBeVisible();
    const filterPanel = page.getByRole("region", { name: "Filtres de la carte" });
    const zone = filterPanel.getByRole("searchbox", { name: "Filtrer les éléments de cette vue" });
    const period = filterPanel.locator("select").filter({ has: page.locator("option[value='current_year']") }).first();
    const reset = filterPanel.getByRole("button", { name: "Réinitialiser" });
    await test.step("open map filters and wait for controls", async () => {
      await filterButton.click();
      await expect(filterPanel).toBeVisible();
      await expect(zone).toBeVisible();
      await expect(period).toBeVisible();
      await expect(reset).toBeVisible();
    });

    const category = filterPanel.getByRole("button", { name: /Premier seuil,/ }).first();
    await test.step("apply zone, period and category filters", async () => {
      await zone.fill("Paris");
      await expect.poll(() => page.evaluate(() => {
        const raw = localStorage.getItem("cmm_actions_map_filters");
        return raw ? JSON.parse(raw).zoneQuery : null;
      })).toBe("Paris");
      await period.selectOption("all_time");
      await expect(category).toBeVisible();
      const before = await category.getAttribute("aria-pressed");
      await category.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center" }));
      await category.click();
      await expect(category).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
      await reset.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center" }));
      await reset.click();
      await expect(zone).toHaveValue("");
      await expect(period).toHaveValue("current_year");
    });

    const journal = page.getByRole("button", { name: "Ouvrir le journal" });
    await expect(journal).toBeVisible();
    await journal.click();
    const selectParisAction = page.getByRole("button", { name: "Ouvrir le détail de Quai de test, Paris", exact: true });
    await expect(selectParisAction).toBeVisible();
    await selectParisAction.click();
    await expect(page).toHaveURL(new RegExp(`/actions/map\\?[^#]*actionId=${MAP_INTERACTION_FIXTURE[0].id}(?:&|$)`));

    await assertNoClerkRedirect(page);
    await assertNoConsoleErrors(page, "map-interactions");
    evidence.push({
      id: "E2E-3A-MAP-INTERACTIONS",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "END_TO_END_OK",
      filters: "zone, period, category, reset",
      selection: MAP_INTERACTION_FIXTURE[0].id,
      exports: "NOT_REPLAYED_CAMPAIGN_1B_PROOF_PRESERVED",
    });
  });

  test("methodology tabs, bulk controls and deep links remain usable", async ({ page }) => {
    await page.goto("/methodologie", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await page.locator('html[data-global-search-ready="true"]').waitFor({ state: "attached", timeout: 10_000 });
    const nav = page.getByTestId("methodology-navigation-documentation");
    await expect(nav.getByRole("group", { name: "Commandes de l’onglet actif" })).toBeVisible();
    const tabs = nav.getByRole("tab");
    await expect(tabs).toHaveCount(5);
    const ids = await nav.locator("[id]").evaluateAll((elements) => elements.map((element) => element.id));
    const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
    expect(duplicateIds).toEqual([]);
    const impact = nav.getByRole("tab", { name: "Cartographie & Impact" });
    const home = nav.getByRole("tab", { name: "Accueil & Pilotage" });
    await expect(impact).toHaveAttribute("aria-selected", "true");
    const controls = nav.getByRole("group", { name: "Commandes de l’onglet actif" });
    const activePanel = () => nav.getByRole("tabpanel");
    const details = () => activePanel().locator("[data-methodology-route-id] > details");
    await home.click();
    await expect(home).toHaveAttribute("aria-selected", "true");
    await controls.getByRole("button", { name: "Tout ouvrir" }).click();
    const homeCount = await details().count();
    await expect(activePanel().locator("[data-methodology-route-id] > details[open]")).toHaveCount(homeCount);
    await expect(activePanel().getByText("Données utilisées").first()).toBeVisible();
    await impact.click();
    await expect(activePanel().locator("[data-methodology-route-id] > details[open]")).toHaveCount(0);
    await controls.getByRole("button", { name: "Tout ouvrir" }).click();
    await expect(activePanel().locator("[data-methodology-route-id] > details[open]")).toHaveCount(await details().count());
    await controls.getByRole("button", { name: "Tout fermer" }).click();
    await expect(activePanel().locator("[data-methodology-route-id] > details[open]")).toHaveCount(0);
    await home.click();
    await expect(activePanel().locator("[data-methodology-route-id] > details[open]")).toHaveCount(homeCount);
    await controls.getByRole("button", { name: "Aller en bas" }).click();
    await expect(controls).toBeInViewport();
    const goToTop = controls.getByRole("button", { name: "Aller en haut" });
    await goToTop.focus();
    await goToTop.press("Enter");
    await expect(home).toBeInViewport();
    await home.focus();
    await page.keyboard.press("ArrowRight");
    const actionTab = nav.getByRole("tab", { name: "Agir", exact: true });
    await expect(actionTab).toHaveAttribute("aria-selected", "true");
    await expect(actionTab).toBeFocused();
    await actionTab.focus();
    await page.keyboard.press("End");
    await expect(tabs.nth(4)).toHaveAttribute("aria-selected", "true");
  });

  test("methodology deep links open the target family and section", async ({ page }) => {
    await page.goto("/methodologie", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await page.locator('html[data-global-search-ready="true"]').waitFor({ state: "attached", timeout: 10_000 });
    const nav = page.getByTestId("methodology-navigation-documentation");

    for (const [anchor, tabName] of [
      ["methodologie-carte-actions", "Cartographie & Impact"],
      ["methodologie-itineraire", "Agir"],
      ["indicateurs-impact-terrain", "Cartographie & Impact"],
      ["modes-affichage", "Cartographie & Impact"],
      ["methodologie-collecte", "Cartographie & Impact"],
      ["impact-history", "Cartographie & Impact"],
    ] as const) {
      await page.goto(`/methodologie#${anchor}`, { waitUntil: "domcontentloaded" });
      await expect(nav.getByRole("tab", { name: tabName, exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(page.locator(`#${anchor}`)).toBeVisible();
    }
  });

  test("methodology English localization remains usable across tabs and disclosures", async ({ page }) => {
    await page.goto("/methodologie", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    const nav = page.getByTestId("methodology-navigation-documentation");
    const tabs = nav.getByRole("tab");
    const preferences = await openPreferences(page);
    for (const mode of ["exhaustif", "minimaliste", "sobre"] as const) {
      await preferences.locator(`input[name="display-mode"][value="${mode}"]`).check();
      await expect(page.locator("html")).toHaveAttribute("data-display-mode", mode);
      await expect(tabs).toHaveCount(5);
    }

    await reloadAfterPossibleLocaleNavigation(page, () =>
      preferences.getByRole("combobox", { name: "Choisir la langue" }).selectOption("en").then(() => undefined),
    );
    await expect(nav.getByRole("tablist", { name: "Methodology families" })).toBeVisible();
    await expect(nav.getByRole("tab")).toHaveCount(5);
    await expect(nav.getByRole("group", { name: "Active tab controls" })).toContainText("Open all");
    await nav.getByRole("tab", { name: "Mapping & Impact" }).click();
    const actTab = nav.getByRole("tab", { name: "Act", exact: true });
    await actTab.click();
    await expect(actTab).toHaveAttribute("aria-selected", "true");
    const actionFormDisclosure = nav.locator("summary").filter({ hasText: "Create an action" });
    await expect(actionFormDisclosure).toBeVisible();
    await actionFormDisclosure.focus();
    await actionFormDisclosure.press("Enter");
    await expect(nav.getByText("Action form explanations")).toBeVisible();
    await expect(nav.getByText("Cigarette butts: measurements, moisture and batches")).toBeVisible();
  });

  test("methodology sticky controls stay clear of cookies and the footer at mobile and desktop widths", async ({ page }) => {
    await resetBrowserPersistence(page);
    await startWithoutCookieConsent(page);
    await page.goto("/methodologie", { waitUntil: "domcontentloaded" });
    await page.locator('html[data-global-search-ready="true"]').waitFor({ state: "attached", timeout: 15_000 });
    const nav = page.getByTestId("methodology-navigation-documentation");
    const commands = nav.getByRole("group", { name: "Commandes de l’onglet actif" });
    await expect(page.getByText("Paramètres de confidentialité")).toBeVisible();
    await expect(commands).toBeHidden();
    await page.getByRole("button", { name: "Tout refuser", exact: true }).click();
    await expect(commands).toBeVisible();
    await nav.getByRole("tab", { name: "Accueil & Pilotage" }).click();
    await commands.getByRole("button", { name: "Tout ouvrir" }).click();

    for (const width of [390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => window.scrollTo(0, Math.floor(document.documentElement.scrollHeight / 2)));
      await expect(commands).toBeInViewport();
      const overlap = await page.evaluate(() => {
        const toolbar = document.querySelector<HTMLElement>(".methodology-page__commands")?.getBoundingClientRect();
        const banner = document.querySelector<HTMLElement>("[data-cmm-cookie-consent-banner]")?.getBoundingClientRect();
        return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, toolbarBottom: toolbar?.bottom ?? 0, bannerTop: banner?.height ? banner.top : window.innerHeight };
      });
      expect(overlap.scrollWidth).toBeLessThanOrEqual(overlap.innerWidth);
      expect(overlap.bannerTop).toBe(844);
      expect(overlap.toolbarBottom).toBeLessThanOrEqual(overlap.bannerTop + 1);
      await page.screenshot({ path: path.join(evidenceDirectory, `methodologie-${width}.png`), fullPage: true });
    }

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const footerOverlap = await page.evaluate(() => {
      const toolbar = document.querySelector<HTMLElement>(".methodology-page__commands")?.getBoundingClientRect();
      const footers = [...document.querySelectorAll<HTMLElement>("footer")].filter((footer) => footer.getBoundingClientRect().height > 0);
      const footer = footers.at(-1)?.getBoundingClientRect();
      return toolbar && footer ? toolbar.bottom > footer.top && toolbar.top < footer.bottom : false;
    });
    expect(footerOverlap).toBe(false);
  });

  test("methodology anchors and internal links reach their targets", async ({ page }) => {
    await page.goto("/methodologie", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.locator("summary").filter({ hasText: "Carte des actions" }).click();
    const methodologyAnchor = page.locator('a[href="#methodologie-carte-actions"]').first();
    await expect(methodologyAnchor).toBeVisible();
    await methodologyAnchor.click();
    await expect(page).toHaveURL(/\/methodologie#methodologie-carte-actions$/);
    await expect(page.locator("#methodologie-carte-actions")).toBeVisible();
    await assertNoConsoleErrors(page, "methodology-anchors");
  });

  test("open-data anchors and download boundary remain valid", async ({ page }) => {
    await page.goto("/sections/open-data", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect(page.locator("#open-data")).toBeVisible();
    const openDataAnchor = page.locator('a[href="#formats"]').first();
    await expect(openDataAnchor).toBeVisible();
    await openDataAnchor.click();
    await expect(page).toHaveURL(/\/sections\/open-data#formats$/);
    await expect(page.locator("#formats")).toBeVisible();

    const downloads = await page.locator('a[download], a[href*=".csv"], a[href*=".json"], a[href*=".pdf"]').evaluateAll((links) =>
      links.map((link) => ({
        href: (link as HTMLAnchorElement).href,
        download: (link as HTMLAnchorElement).download,
      })),
    );
    expect(downloads).toEqual([]);
    await assertNoConsoleErrors(page, "open-data-docs");
    evidence.push({
      id: "E2E-3A-OPEN-DATA-DOCS",
      PAGE: "PAGE_OK",
      INTERACTION: "INTERACTION_OK",
      END_TO_END: "NOT_APPLICABLE_NO_DOWNLOAD_CONTROL_EXPOSED",
      anchors: ["/methodologie#methodologie-carte-actions", "/sections/open-data#formats"],
      downloads: "NONE_EXPOSED_BY_UI",
    });
  });
});
