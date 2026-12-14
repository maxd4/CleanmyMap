import { clerk } from "@clerk/testing/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import "./route-additionality.spec";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

const baseUrl = "http://localhost:3000";
const baseOrigin = new URL(baseUrl).origin;
const evidenceDirectory = path.join(process.cwd(), "artifacts", "playwright", "route-campaign-3c");
const evidenceFile = path.join(evidenceDirectory, "evidence.json");
const routeDraftStorageKey = "cleanmymap.route-draft";
const injectedGeolocation = { latitude: 48.8566, longitude: 2.3522 };
const evidence: Array<Record<string, unknown>> = [];

type RecommendationObservation = {
  requests: Array<{ payload: Record<string, unknown> }>;
  responses: Array<{ status: number; body: Record<string, unknown> | null }>;
};

type RouteResponseBody = {
  isLoop?: boolean;
  status?: "ok" | "empty" | "degraded";
  dataStatus?: string;
  origin?: { latitude?: number; longitude?: number; source?: string };
  travelDistanceKm?: number;
  travelMinutes?: number;
  travelBudgetMinutes?: number;
  withinBudget?: boolean;
  stops?: Array<unknown>;
  loop?: {
    isLoop?: boolean;
    origin?: { latitude?: number; longitude?: number; source?: string };
    returnDistanceKm?: number;
    returnMinutes?: number;
    budgetRemainingMinutes?: number;
  };
  diagnostics?: {
    loaded?: number;
    eligible?: number;
    excluded?: number;
    selected?: number;
    sourcePartial?: boolean;
    truncated?: boolean;
  };
  riskHeatmap?: unknown;
  routeGeometry?: {
    isLoop?: boolean;
    origin?: [number, number] | null;
    coordinates?: Array<[number, number]>;
    mode?: "network" | "fallback";
    provider?: string;
    profile?: string | null;
    estimated?: boolean;
  };
};

function installRouteInstrumentation(page: Page): RecommendationObservation {
  const observation: RecommendationObservation = { requests: [], responses: [] };

  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== baseOrigin || url.pathname !== "/api/route/recommend") return;
    if (request.method() !== "POST") return;
    const payload = request.postDataJSON() as Record<string, unknown>;
    observation.requests.push({ payload });
  });

  page.on("response", async (response) => {
    const url = new URL(response.url());
    if (url.origin !== baseOrigin || url.pathname !== "/api/route/recommend") return;
    let body: Record<string, unknown> | null = null;
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      body = null;
    }
    observation.responses.push({ status: response.status(), body });
  });

  return observation;
}

async function preparePage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = { routeGeolocationCalls: 0 };
    Object.defineProperty(window, "__cmmRouteE2e", {
      configurable: false,
      value: state,
    });

    const geolocation = navigator.geolocation;
    if (geolocation) {
      const original = geolocation.getCurrentPosition.bind(geolocation);
      Object.defineProperty(geolocation, "getCurrentPosition", {
        configurable: true,
        value: (...args: Parameters<Geolocation["getCurrentPosition"]>) => {
          const options = args[2];
          if (options?.timeout === 10_000 && options.maximumAge === 0 && options.enableHighAccuracy === false) {
            state.routeGeolocationCalls += 1;
          }
          return original(...args);
        },
      });
    }

    const errors: string[] = [];
    const originalConsoleError = console.error;
    (window as Window & { __cmmRouteConsoleErrors?: string[] }).__cmmRouteConsoleErrors = errors;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
      originalConsoleError(...args);
    };
  });
}

async function getGeolocationCallCount(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as Window & { __cmmRouteE2e?: { routeGeolocationCalls: number } }).__cmmRouteE2e
      ?.routeGeolocationCalls ?? 0,
  );
}

async function assertNoPageErrors(page: Page): Promise<void> {
  const errors = await page.evaluate(
    () => (window as Window & { __cmmRouteConsoleErrors?: string[] }).__cmmRouteConsoleErrors ?? [],
  );
  const unexpectedErrors = errors.filter((error) => !error.startsWith("[Notifications] Fetch failed"));
  expect(unexpectedErrors).toEqual([]);
}

async function dismissCookies(page: Page): Promise<void> {
  await dismissRejectedCookieBanner(page);
}

async function openRoute(page: Page): Promise<void> {
  const response = await page.goto("/sections/route", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await dismissCookies(page);
  await expect(page).toHaveURL(/\/actions\/new\?panel=itineraire$/);
  await expect(page.getByRole("heading", { name: "Organiser une action", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Calculer la recommandation" }).or(
      page.getByRole("link", { name: "Se connecter pour calculer" }),
    ),
  ).toBeVisible({ timeout: 30_000 });
}

async function assertNoRecommendationBeforeAction(
  page: Page,
  observation: RecommendationObservation,
): Promise<void> {
  await page.waitForTimeout(500);
  expect(observation.requests).toHaveLength(0);
  expect(await getGeolocationCallCount(page)).toBe(0);
  const clientState = await page.evaluate(() => ({
    href: window.location.href,
    hash: window.location.hash,
    sessionStorage: Object.fromEntries(Object.entries(window.sessionStorage)),
    localStorage: Object.fromEntries(Object.entries(window.localStorage)),
    cookie: document.cookie,
  }));
  const serialized = JSON.stringify(clientState);
  expect(serialized).not.toContain(String(injectedGeolocation.latitude));
  expect(serialized).not.toContain(String(injectedGeolocation.longitude));
}

async function getAuthenticationMode(page: Page): Promise<"anonymous" | "authenticated"> {
  const action = page.getByRole("button", { name: /Calculer la recommandation|Recalculer la recommandation/ });
  if (await action.isVisible().catch(() => false)) return "authenticated";
  await expect(page.getByRole("link", { name: "Se connecter pour calculer" })).toBeVisible();
  return "anonymous";
}

async function ensureAuthenticated(page: Page): Promise<"dev-bypass" | "clerk"> {
  const action = page.getByRole("button", { name: /Calculer la recommandation|Recalculer la recommandation/ });
  if (await action.isVisible().catch(() => false)) return "dev-bypass";

  const email = readClerkWorkerIdentity()?.email;
  if (!email) {
    throw new Error("No authenticated route surface and Clerk worker identity is unavailable.");
  }

  const signInLink = page.getByRole("link", { name: "Se connecter pour calculer" });
  const signInHref = await signInLink.getAttribute("href");
  await signInLink.click();
  await expect(page, `anonymous route sign-in link href=${signInHref ?? "missing"}`).toHaveURL(/\/sign-in\?redirect_url=%2Factions%2Fnew%3Fpanel%3Ditineraire$/);
  await clerk.signIn({ page, emailAddress: email });
  await page.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));
  await page.goto("/sections/route", { waitUntil: "domcontentloaded" });
  const itineraryMode = page.getByRole("radio", { name: "Cleanwalk itinérante" });
  await expect(itineraryMode).toBeVisible({ timeout: 30_000 });
  await page.locator("label").filter({ hasText: "Cleanwalk itinérante" }).click();
  await expect(itineraryMode).toBeChecked();
  await expect(action).toBeVisible({ timeout: 30_000 });
  return "clerk";
}

async function assertPrivacy(page: Page, { attachedRouteMayContainOrigin = false } = {}): Promise<void> {
  const state = await page.evaluate((draftKey) => ({
    href: window.location.href,
    hash: window.location.hash,
    search: window.location.search,
    draft: window.sessionStorage.getItem(draftKey),
    sessionStorage: Object.fromEntries(Object.entries(window.sessionStorage)),
    localStorage: Object.fromEntries(Object.entries(window.localStorage)),
    cookie: document.cookie,
  }), routeDraftStorageKey);
  const localStorage = { ...state.localStorage };
  let attachedRoute: unknown = null;
  if (attachedRouteMayContainOrigin) {
    const rawDraft = localStorage["cmm_action_draft"];
    if (typeof rawDraft === "string") {
      const draft = JSON.parse(rawDraft) as Record<string, unknown>;
      attachedRoute = {
        latitude: draft.latitude,
        longitude: draft.longitude,
        arrivalCoordinates: draft.arrivalCoordinates,
        midRouteCoordinates: draft.midRouteCoordinates,
        operationalRoute: draft.operationalRoute,
        plannerProof: draft.plannerProof,
        routeCalibrationContext: draft.routeCalibrationContext,
      };
      delete draft.latitude;
      delete draft.longitude;
      delete draft.arrivalCoordinates;
      delete draft.midRouteCoordinates;
      delete draft.operationalRoute;
      delete draft.plannerProof;
      delete draft.routeCalibrationContext;
      localStorage["cmm_action_draft"] = JSON.stringify(draft);
    }
  }
  const serialized = JSON.stringify({ ...state, localStorage });
  expect(`${state.href}${state.hash}${state.search}${state.draft ?? ""}`).not.toMatch(/latitude|longitude|origin/i);
  expect(serialized).not.toContain(String(injectedGeolocation.latitude));
  expect(serialized).not.toContain(String(injectedGeolocation.longitude));
  if (attachedRouteMayContainOrigin) {
    expect(JSON.stringify(attachedRoute)).toContain(String(injectedGeolocation.latitude));
    expect(JSON.stringify(attachedRoute)).toContain(String(injectedGeolocation.longitude));
    expect(attachedRoute).toMatchObject({
      latitude: String(injectedGeolocation.latitude),
      longitude: String(injectedGeolocation.longitude),
    });
  }
}

function assertRecommendationContract(
  body: RouteResponseBody,
  expectedBudget: number,
  expectedMaxStops: number,
  expectedOrigin: "browser" | "map" | "approximate_saved_area",
): void {
  expect(body.isLoop).toBe(true);
  expect(["ok", "empty", "degraded"]).toContain(body.status);
  expect(body.origin?.source).toBe(expectedOrigin);
  expect(typeof body.travelDistanceKm).toBe("number");
  expect(typeof body.travelMinutes).toBe("number");
  expect(body.travelMinutes).toBeLessThanOrEqual(expectedBudget);
  expect(body.travelBudgetMinutes).toBe(expectedBudget);
  expect(body.withinBudget).toBe(true);
  expect(body.loop?.isLoop).toBe(true);
  expect(body.loop?.origin?.source).toBe(expectedOrigin);
  expect(typeof body.loop?.returnDistanceKm).toBe("number");
  expect(typeof body.loop?.returnMinutes).toBe("number");
  expect(body.loop?.budgetRemainingMinutes).toBe(
    expectedBudget - (body.travelMinutes ?? 0),
  );
  expect(body.stops?.length ?? 0).toBeLessThanOrEqual(expectedMaxStops);

  const diagnostics = body.diagnostics;
  expect(typeof diagnostics?.loaded).toBe("number");
  expect(typeof diagnostics?.eligible).toBe("number");
  expect(typeof diagnostics?.excluded).toBe("number");
  expect(typeof diagnostics?.selected).toBe("number");
  expect(typeof diagnostics?.sourcePartial).toBe("boolean");
  expect(typeof diagnostics?.truncated).toBe("boolean");
  expect(diagnostics?.selected).toBe(body.stops?.length ?? 0);
  expect(diagnostics?.loaded).toBeGreaterThanOrEqual(0);
  expect(diagnostics?.eligible).toBeGreaterThanOrEqual(0);
  expect(diagnostics?.excluded).toBeGreaterThanOrEqual(0);

  if (body.routeGeometry?.mode === "network") {
    expect(body.routeGeometry.provider).toBe("fossgis-osrm");
    expect(body.routeGeometry.profile).toBeTruthy();
  }
  if (body.routeGeometry?.mode === "fallback") {
    expect(body.routeGeometry.estimated).toBe(true);
  }
  expect(body.routeGeometry?.isLoop).toBe(true);
  const coordinates = body.routeGeometry?.coordinates ?? [];
  expect(coordinates.length).toBeGreaterThanOrEqual(2);
  expect(coordinates[0]).toEqual(coordinates.at(-1));
}

async function clickAndReadRecommendation(
  page: Page,
  observation: RecommendationObservation,
  options: { expectedBudget: number; expectedMaxStops: number; expectedOrigin: "browser" | "map" },
): Promise<RouteResponseBody> {
  const action = page.getByRole("button", { name: /Calculer la recommandation|Recalculer la recommandation/ });
  const responsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).origin === baseOrigin &&
      new URL(response.url()).pathname === "/api/route/recommend" &&
      response.request().method() === "POST",
  );
  await action.click();
  const response = await responsePromise;
  expect(observation.requests).toHaveLength(1);
  expect(response.status()).not.toBe(401);
  expect(response.status()).not.toBe(422);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as RouteResponseBody;
  assertRecommendationContract(body, options.expectedBudget, options.expectedMaxStops, options.expectedOrigin);
  return body;
}

async function allowGeolocation(context: BrowserContext): Promise<void> {
  await context.grantPermissions(["geolocation"], { origin: baseOrigin });
  await context.setGeolocation(injectedGeolocation);
}

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test.afterAll(async () => {
  await mkdir(evidenceDirectory, { recursive: true });
  await writeFile(evidenceFile, `${JSON.stringify({ campaign: "3C-V1", evidence }, null, 2)}\n`, "utf8");
});

test("route V1 is inert on load and anonymous access stays fail closed", async ({ page }) => {
  await preparePage(page);
  const observation = installRouteInstrumentation(page);
  await openRoute(page);
  await assertNoRecommendationBeforeAction(page, observation);

  const mode = await getAuthenticationMode(page);
  if (mode === "authenticated") {
    test.skip(true, "Anonymous branch requires a server run with the local bypass disabled.");
    return;
  }

  await expect(page.getByRole("button", { name: /Calculer la recommandation/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Se connecter pour calculer" })).toBeVisible();
  await assertNoPageErrors(page);
  evidence.push({
    id: "E2E-3C-V1-LOAD-ANONYMOUS",
    page: "200",
    autoGeolocationCalls: await getGeolocationCallCount(page),
    recommendationRequestsBeforeAction: observation.requests.length,
    auth: "anonymous fail-closed CTA",
  });
});

test("open and loop itinerary modes remain selectable in desktop and mobile layouts", async ({ page }) => {
  await openRoute(page);
  const loop = page.getByRole("radio", { name: "Boucle Départ et arrivée identiques.", exact: true });
  const open = page.getByRole("radio", { name: /^Départ \/ arrivée/ });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(loop).toBeVisible();
    await expect(open).toBeVisible();
    await expect(loop).toBeChecked();
    await open.check();
    await expect(open).toBeChecked();
    await loop.check();
    await expect(loop).toBeChecked();
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
  }
});

test("GPS browser origin produces one bounded V1 recommendation", async ({ page }) => {
  await preparePage(page);
  const observation = installRouteInstrumentation(page);
  await allowGeolocation(page.context());
  await openRoute(page);
  const authMode = await ensureAuthenticated(page);
  await assertNoRecommendationBeforeAction(page, observation);
  await page.getByLabel("Créneau total de l’événement (minutes)").fill("45");
  await page.getByLabel("Arrêts maximum").fill("1");

  const body = await clickAndReadRecommendation(page, observation, {
    expectedBudget: 45,
    expectedMaxStops: 1,
    expectedOrigin: "browser",
  });
  const payloadOrigin = observation.requests[0].payload.origin as Record<string, unknown>;
  expect(payloadOrigin).toEqual({ ...injectedGeolocation, source: "browser" });
  expect(body.origin?.source).toBe("browser");
  await expect(page.getByText("Point de départ utilisé : Position actuelle")).toBeVisible();
  await expect(page.getByText("Parcours rattaché au formulaire.", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const raw = localStorage.getItem("cmm_action_draft");
    if (!raw) return false;
    const draft = JSON.parse(raw) as Record<string, unknown>;
    return Boolean(
      draft.operationalRoute &&
      (draft.operationalRoute as { routes?: unknown[] }).routes?.length &&
      (draft.plannerProof as { token?: string } | null)?.token &&
      (draft.routeCalibrationContext as { plannerSnapshotIntegrity?: { proof?: { token?: string } } } | null)
        ?.plannerSnapshotIntegrity?.proof?.token,
    );
  })).toBe(true);
  const persistedPlanner = await page.evaluate(() => JSON.parse(localStorage.getItem("cmm_action_draft") ?? "null") as {
    operationalRoute?: { routes?: unknown[] };
    plannerProof?: { token?: string };
    routeCalibrationContext?: { plannerSnapshotIntegrity?: { proof?: { token?: string } } };
  });
  expect(persistedPlanner.operationalRoute?.routes?.length).toBeGreaterThan(0);
  const persistedRouteCount = persistedPlanner.operationalRoute?.routes?.length ?? 0;
  expect(persistedPlanner.plannerProof?.token).toBeTruthy();
  expect(persistedPlanner.routeCalibrationContext?.plannerSnapshotIntegrity?.proof?.token).toBeTruthy();
  await page.reload({ waitUntil: "domcontentloaded" });
  await dismissCookies(page);
  await expect(page.getByText("Parcours prévu rattaché au formulaire.", { exact: true })).toBeVisible();
  await expect(page.getByText("Parcours rattaché au formulaire.", { exact: true })).toHaveCount(0);
  const resumedPlanner = await page.evaluate(() => JSON.parse(localStorage.getItem("cmm_action_draft") ?? "null") as {
    operationalRoute?: { routes?: unknown[] };
    plannerProof?: { token?: string };
    routeCalibrationContext?: { plannerSnapshotIntegrity?: { proof?: { token?: string } } };
  });
  expect(resumedPlanner.operationalRoute?.routes?.length).toBeGreaterThan(0);
  expect(resumedPlanner.operationalRoute?.routes).toHaveLength(persistedRouteCount);
  expect(resumedPlanner.plannerProof?.token).toBe(persistedPlanner.plannerProof?.token);
  expect(resumedPlanner.routeCalibrationContext?.plannerSnapshotIntegrity?.proof?.token)
    .toBe(persistedPlanner.routeCalibrationContext?.plannerSnapshotIntegrity?.proof?.token);
  expect(await page.locator("body").innerText()).not.toContain(String(injectedGeolocation.latitude));
  expect(await page.locator("body").innerText()).not.toContain(String(injectedGeolocation.longitude));
  await assertPrivacy(page, { attachedRouteMayContainOrigin: true });
  await assertNoPageErrors(page);
  evidence.push({
    id: "E2E-3C-V1-GPS-BROWSER",
    authMode,
    requestCount: observation.requests.length,
    payloadOriginSource: payloadOrigin.source,
    coordinatesMatchInjectedPosition: payloadOrigin.latitude === injectedGeolocation.latitude &&
      payloadOrigin.longitude === injectedGeolocation.longitude,
    responseStatus: observation.responses.at(-1)?.status,
    returnedOrigin: body.origin?.source,
    clientDisplayedCoordinates: false,
  });
});

test("repeated rapid clicks do not duplicate a GPS recommendation", async ({ page }) => {
  await preparePage(page);
  const observation = installRouteInstrumentation(page);
  await allowGeolocation(page.context());
  await openRoute(page);
  await ensureAuthenticated(page);

  await page.route("**/api/route/recommend", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 750));
    await route.continue();
  });
  const action = page.getByRole("button", { name: /Calculer la recommandation/ });
  const actionHandle = await action.elementHandle();
  expect(actionHandle).not.toBeNull();
  const responsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/route/recommend" && response.request().method() === "POST",
  );
  await action.click();
  await actionHandle!.evaluate((element) => {
    for (let index = 0; index < 3; index += 1) {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    }
  });
  await responsePromise;
  await expect.poll(() => observation.requests.length, { timeout: 30_000 }).toBe(1);
  expect(observation.requests).toHaveLength(1);
  await assertNoPageErrors(page);
  evidence.push({
    id: "E2E-3C-V1-ANTI-DOUBLE",
    requestCount: observation.requests.length,
  });
});

test("map origin is selectable, movable, resettable, and never calls GPS", async ({ page }) => {
  await preparePage(page);
  const observation = installRouteInstrumentation(page);
  await openRoute(page);
  await ensureAuthenticated(page);
  await page.getByLabel("Choisir sur la carte").check();
  await expect(page.locator(".leaflet-container")).toBeVisible();
  await expect(page.getByRole("button", { name: "Choisir un point sur la carte" })).toBeDisabled();
  await assertNoRecommendationBeforeAction(page, observation);

  const map = page.locator(".leaflet-container");
  const box = await map.boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error("The route map did not expose a bounding box.");

  await map.click({ position: { x: box.width * 0.42, y: box.height * 0.48 } });
  await expect(page.getByText("Point choisi sur la carte.", { exact: false })).toBeVisible();
  await expect(page.locator(".cmm-route-origin-icon")).toHaveCount(1);
  const firstMarker = await page.locator(".cmm-route-origin-icon").boundingBox();
  expect(firstMarker).not.toBeNull();

  await map.click({ position: { x: box.width * 0.62, y: box.height * 0.55 } });
  await expect(page.locator(".cmm-route-origin-icon")).toHaveCount(1);
  const movedMarker = await page.locator(".cmm-route-origin-icon").boundingBox();
  expect(movedMarker).not.toBeNull();
  expect(movedMarker?.x).not.toBe(firstMarker?.x);

  await page.getByRole("button", { name: "Réinitialiser" }).first().click();
  await expect(page.locator(".cmm-route-origin-icon")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Choisir un point sur la carte" })).toBeDisabled();

  await map.click({ position: { x: box.width * 0.52, y: box.height * 0.44 } });
  await expect(page.getByRole("button", { name: "Choisir un point sur la carte" })).toHaveCount(0);
  const body = await clickAndReadRecommendation(page, observation, {
    expectedBudget: 60,
    expectedMaxStops: 6,
    expectedOrigin: "map",
  });
  const payloadOrigin = observation.requests[0].payload.origin as Record<string, unknown>;
  expect(payloadOrigin.source).toBe("map");
  expect(typeof payloadOrigin.latitude).toBe("number");
  expect(typeof payloadOrigin.longitude).toBe("number");
  expect(body.origin?.source).toBe("map");
  expect(body.riskHeatmap).toBeTruthy();
  await expect(page.locator("[data-route-risk-heatmap]")).toBeVisible();
  const recommendationCountBeforeLayerToggle = observation.requests.length;
  await page.getByRole("button", { name: "Masquer la projection" }).click();
  await expect(page.getByRole("button", { name: "Afficher la projection" })).toBeVisible();
  expect(observation.requests).toHaveLength(recommendationCountBeforeLayerToggle);
  await page.setViewportSize({ width: 390, height: 844 });
  const responsiveDimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
    map: document.querySelector(".leaflet-container")?.getBoundingClientRect().width ?? 0,
  }));
  expect(responsiveDimensions.content).toBeLessThanOrEqual(responsiveDimensions.viewport + 1);
  expect(responsiveDimensions.map).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(observation.requests).toHaveLength(recommendationCountBeforeLayerToggle);
  await expect(page.getByText("Point de départ utilisé : Origine sélectionnée sur la carte")).toBeVisible();
  expect(await getGeolocationCallCount(page)).toBe(0);
  await assertPrivacy(page);
  await assertNoPageErrors(page);
  evidence.push({
    id: "E2E-3C-V1-MAP-ORIGIN",
    requestCount: observation.requests.length,
    payloadOriginSource: payloadOrigin.source,
    payloadCoordinatesValid: Number.isFinite(payloadOrigin.latitude) && Number.isFinite(payloadOrigin.longitude),
    returnedOrigin: body.origin?.source,
    geolocationCalls: await getGeolocationCallCount(page),
  });
});

test("GPS denial still sends one request without a browser origin", async ({ page }) => {
  await preparePage(page);
  const observation = installRouteInstrumentation(page);
  await page.context().clearPermissions();
  await openRoute(page);
  const authMode = await ensureAuthenticated(page);
  await assertNoRecommendationBeforeAction(page, observation);

  const action = page.getByRole("button", { name: /Calculer la recommandation/ });
  const responsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/route/recommend" && response.request().method() === "POST",
  );
  await action.click();
  const response = await responsePromise;
  expect(observation.requests).toHaveLength(1);
  expect(observation.requests[0].payload).not.toHaveProperty("origin");
  expect(response.status()).not.toBe(401);
  expect([200, 422]).toContain(response.status());
  if (response.status() === 200) {
    const body = (await response.json()) as RouteResponseBody;
    expect(body.origin?.source).toBe("approximate_saved_area");
  }
  await assertPrivacy(page);
  await assertNoPageErrors(page);
  evidence.push({
    id: "E2E-3C-V1-GPS-DENIED",
    authMode,
    requestCount: observation.requests.length,
    payloadHasOrigin: Object.prototype.hasOwnProperty.call(observation.requests[0].payload, "origin"),
    responseStatus: response.status(),
  });
});
