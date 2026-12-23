import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildActionDataContract } from "../apps/web/src/lib/actions/contracts/contract-model";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { assertWcag22Aa } from "./accessibility-axe";

function parseCsvRecords(csv: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    const nextCharacter = csv[index + 1];

    if (character === '"') {
      if (inQuotes && nextCharacter === '"') {
        field += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (character === "," && !inQuotes) {
      record.push(field);
      field = "";
      continue;
    }

    if ((character === "\n" || character === "\r") && !inQuotes) {
      if (character === "\r" && nextCharacter === "\n") {
        index += 1;
      }
      record.push(field);
      field = "";
      if (record.some((value) => value.length > 0)) {
        records.push(record);
      }
      record = [];
      continue;
    }

    field += character;
  }

  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  return records;
}

async function dismissCookies(page: Page): Promise<void> {
  await dismissRejectedCookieBanner(page);
}

type PublicMapItem = {
  id: string;
  action_date: string;
  location_label: string;
  latitude: number;
  longitude: number;
  waste_kg: number;
  cigarette_butts: number;
  status: "approved";
  created_by_clerk_id: null;
  record_type: "action";
  source: "actions";
};

type PublicMapPayload = {
  status: "ok";
  count: number;
  daysWindow: number | null;
  items: PublicMapItem[];
  isTruncated: false;
  partialSource: false;
  sourceHealth: {
    partial: false;
    failedSources: [];
    availableSources: ["actions"];
    warnings: [];
  };
};

function buildPublicMapPayload(items: PublicMapItem[]): PublicMapPayload {
  return {
    status: "ok",
    count: items.length,
    daysWindow: null,
    items: items.map((item) => ({
      ...item,
      contract: buildActionDataContract({
        id: item.id,
        type: "action",
        status: item.status,
        source: item.source,
        createdByClerkId: null,
        observedAt: item.action_date,
        locationLabel: item.location_label,
        latitude: item.latitude,
        longitude: item.longitude,
        wasteKg: item.waste_kg,
        cigaretteButts: item.cigarette_butts,
      }),
    })),
    isTruncated: false,
    partialSource: false,
    sourceHealth: {
      partial: false,
      failedSources: [],
      availableSources: ["actions"],
      warnings: [],
    },
  };
}

async function stubPublicMapResponse(
  page: Page,
  payload: PublicMapPayload,
): Promise<() => number> {
  let requestCount = 0;
  await page.route("**/api/actions/map**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/actions/map") {
      await route.continue();
      return;
    }

    requestCount += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });

  return () => requestCount;
}

test.describe("campaign 1 - public reading and late authentication", () => {
  test("public map renders anonymously", async ({ page }, testInfo) => {
    await page.goto("/actions/map", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Cartographie des actions", { exact: true })).toBeVisible();
    await dismissCookies(page);
    if (testInfo.project.name === "local public") {
      await assertWcag22Aa(page, testInfo, "public map after initial render");
    }
  });

  test("public map contextual action link opens the canonical itinerary form", async ({ page }, testInfo) => {
    await stubPublicMapResponse(page, buildPublicMapPayload([{
      id: "e2e-context-map-action",
      action_date: "2026-10-01",
      location_label: "Quai de contexte, 75020 Paris",
      latitude: 48.8566,
      longitude: 2.3522,
      waste_kg: 12,
      cigarette_butts: 200,
      status: "approved",
      created_by_clerk_id: null,
      record_type: "action",
      source: "actions",
    }]));
    await page.goto("/actions/map", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    const marker = page.locator(".leaflet-overlay-pane path.leaflet-interactive").last();
    await expect(marker).toBeVisible({ timeout: 30_000 });
    await marker.click({ force: true });
    await expect(page.getByRole("complementary", { name: "Détail de Quai de contexte, 75020 Paris" })).toBeVisible();
    if (testInfo.project.name === "local public") {
      await assertWcag22Aa(page, testInfo, "public map with selected-action detail panel open");
    }
    const contextualLink = page.getByRole("link", { name: "Nouvelle action ici" });
    await expect(contextualLink).toHaveAttribute("href", "/actions/new?panel=itineraire&lat=48.8566&lng=2.3522");
    await contextualLink.click();
    await expect(page).toHaveURL(/\/actions\/new\?panel=itineraire&lat=48\.8566&lng=2\.3522/);
    await expect(page.getByRole("heading", { name: "Organiser une action" })).toBeVisible();
  });

  test("public directory renders anonymously", async ({ page }) => {
    await page.goto("/sections/annuaire");
    const annuaireTab = page.getByRole("tab", { name: "Annuaire", exact: true });
    await expect(async () => {
      await annuaireTab.click();
      await expect(annuaireTab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByRole("searchbox", { name: "Rechercher une structure" })).toBeVisible();
    await expect(page.getByText("Connexion requise", { exact: true })).toHaveCount(0);
  });

  test("public partner network renders anonymously", async ({ page }) => {
    await page.goto("/partners/network");
    await expect(page).toHaveURL(/\/sections\/annuaire$/);
    const annuaireTab = page.getByRole("tab", { name: "Annuaire", exact: true });
    await expect(async () => {
      await annuaireTab.click();
      await expect(annuaireTab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByRole("searchbox", { name: "Rechercher une structure" })).toBeVisible();
    const mapTab = page.getByRole("tab", { name: /Carte & réseau/i });
    await expect(async () => {
      await mapTab.click();
      await expect(mapTab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByPlaceholder("Rechercher une structure, un domaine...", { exact: true })).toBeVisible();
  });

  test("public group join form renders anonymously", async ({ page }) => {
    await page.goto("/sections/rejoindre-un-formulaire");
    await expect(page.getByRole("heading", { name: "Rejoindre une action" })).toBeVisible();
    const explorerSearch = page.getByPlaceholder("Action ou lieu...");
    const emptyState = page.getByText("Aucune action future rejoignable n'est disponible pour le moment.", { exact: true });
    await expect(explorerSearch.or(emptyState)).toBeVisible({ timeout: 15_000 });
    await expect(async () => {
      if (await explorerSearch.isVisible()) {
        await expect(explorerSearch).toBeVisible();
      } else {
        await expect(emptyState).toBeVisible();
        await expect(page.getByText("0 actions", { exact: true })).toBeVisible();
      }
    }).toPass({ timeout: 15_000 });
  });

  test("action declaration exposes the unified form before authentication", async ({ page }) => {
    await page.goto("/actions/new");
    await dismissCookies(page);
    await expect(page.getByRole("heading", { name: "Organiser une action" })).toBeVisible();

    await expect(page.getByRole("region", { name: "Organiser l’action" })).toBeVisible();
    await expect(page.getByLabel("Titre de l’action")).toBeVisible();
  });

  test("unified pre-action form stays usable on desktop and mobile", async ({ page }) => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/actions/new");
      await dismissCookies(page);
      await expect(page.getByRole("region", { name: "Organiser l’action" })).toBeVisible();
      await expect(page.locator('[data-testid="action-creation-shell"][data-workflow-section="unified"]')).toHaveCount(1);
      await expect(page.getByRole("heading", { name: "Vérifier et transmettre" })).toHaveCount(0);
      await expect(page.getByLabel(/Titre de l’action/)).toBeVisible();
      await expect(page.getByLabel(/Date prévue/)).toBeVisible();
      await expect(page.getByLabel("Heure de rendez-vous")).toBeVisible();
      await expect(page.getByLabel("Heure de départ")).toBeVisible();
      const durationGroup = page.getByRole("group", { name: "Durée estimée" });
      await expect(durationGroup).toBeVisible();
      await expect(durationGroup.getByLabel("Heures")).toHaveAttribute("max", "24");
      await expect(durationGroup.getByLabel("Minutes")).toHaveAttribute("max", "59");
      await expect(page.getByRole("combobox", { name: /Lieu d’action et point de rendez-vous/ })).toBeVisible();
      await expect(page.getByLabel("Pays")).toBeVisible();
      await expect(page.getByRole("radio", { name: "Cleanwalk" })).toBeVisible();
      await expect(page.getByRole("radio", { name: "Plogging" })).toBeVisible();

      const itineraryModeRadio = page.getByRole("radio", { name: "Itinéraire Boucle ou parcours." });
      await page.locator("label").filter({ has: itineraryModeRadio }).click();
      await expect(itineraryModeRadio).toBeChecked();
      if (viewport.width < 1024) {
        await page.getByRole("tab", { name: "Paramètres", exact: true }).click();
      }
      const pointToPointRadio = page.getByRole("radio", { name: "Départ → arrivée", exact: true });
      await page.evaluate(() => {
        const browserWindow = window as Window & {
          __routeTopologyChanges?: Array<{ checked: boolean; value: string }>;
          __routeTopologyClicks?: Array<{ target: string; labelFor: string | null }>;
        };
        browserWindow.__routeTopologyChanges = [];
        browserWindow.__routeTopologyClicks = [];
        document.addEventListener("click", (event) => {
          const target = event.target;
          if (target instanceof Element && target.closest('label[for="route-topology-point_to_point"]')) {
            browserWindow.__routeTopologyClicks?.push({
              target: target.tagName,
              labelFor: target.closest("label")?.getAttribute("for") ?? null,
            });
          }
        }, true);
        document.addEventListener("change", (event) => {
          const target = event.target;
          if (target instanceof HTMLInputElement && target.name === "route-topology") {
            browserWindow.__routeTopologyChanges?.push({ checked: target.checked, value: target.value });
          }
        }, true);
      });
      await page.locator('label[for="route-topology-point_to_point"]').click();
      const topologyEvidence = await page.evaluate(() => ({
        changes: (window as Window & { __routeTopologyChanges?: Array<{ checked: boolean; value: string }> }).__routeTopologyChanges ?? [],
        clicks: (window as Window & { __routeTopologyClicks?: Array<{ target: string; labelFor: string | null }> }).__routeTopologyClicks ?? [],
        radios: Array.from(document.querySelectorAll<HTMLInputElement>('input[name="route-topology"]')).map((radio) => {
          const rect = radio.getBoundingClientRect();
          return {
            id: radio.id,
            value: radio.value,
            checked: radio.checked,
            visible: rect.width > 0 && rect.height > 0 && getComputedStyle(radio).visibility !== "hidden",
            labelCount: document.querySelectorAll(`label[for="${radio.id}"]`).length,
          };
        }),
        savedTopology: JSON.parse(window.localStorage.getItem("cmm_action_draft") ?? "null")?.routeTopology ?? null,
      }));
      console.info("route topology browser evidence", JSON.stringify(topologyEvidence));
      expect(topologyEvidence, `route topology DOM/state evidence at ${viewport.width}px`).toMatchObject({
        changes: [{ checked: true, value: "point_to_point" }],
        savedTopology: "point_to_point",
      });
      await expect(pointToPointRadio).toBeChecked();
      await page.getByRole("combobox", { name: /Arrivée/ }).fill("Place de la République");
      await expect(page.getByRole("combobox", { name: /Arrivée/ })).toHaveValue("Place de la République");

      const fixedAreaRadio = page.getByRole("radio", { name: /Zone fixe/ });
      await page.locator("label").filter({ has: fixedAreaRadio }).click();
      await expect(fixedAreaRadio).toBeChecked();
      await page.locator("label").filter({ has: itineraryModeRadio }).click();
      await expect(itineraryModeRadio).toBeChecked();
      if (viewport.width < 1024) {
        await page.getByRole("tab", { name: "Paramètres", exact: true }).click();
      }
      await expect(page.getByRole("radio", { name: "Départ → arrivée", exact: true })).toBeChecked();
      await expect(page.getByRole("combobox", { name: /Arrivée/ })).toHaveValue("Place de la République");

      await expect(page.getByRole("region", { name: "Terrain et parcours" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Terrain", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Matériel et préparation" })).toBeVisible();
      await expect(page.getByLabel("Message aux participants")).toBeVisible();
      await page.getByLabel("Message aux participants").fill("Merci d’arriver dix minutes avant.");
      await expect(page.getByLabel("Équipement personnalisé")).toBeVisible();
      await expect(page.getByText("Sécurité", { exact: true })).toBeVisible();
      await expect(page.getByText("Logistique et checklist", { exact: true })).toBeVisible();

      await expect(page.getByRole("combobox", { name: /Arrivée/ })).toHaveValue("Place de la République");
      await expect(page.getByLabel("Message aux participants")).toHaveValue("Merci d’arriver dix minutes avant.");

      await page.reload();
      await expect(page.getByRole("region", { name: "Organiser l’action" })).toBeVisible();
      if (viewport.width < 1024) {
        await page.getByRole("tab", { name: "Paramètres", exact: true }).click();
      }
      await expect(page.getByRole("radio", { name: "Départ → arrivée", exact: true })).toBeChecked();
      await expect(page.getByRole("combobox", { name: /Arrivée/ })).toHaveValue("Place de la République");
      await expect(page.getByLabel("Message aux participants")).toHaveValue("Merci d’arriver dix minutes avant.");

      const width = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      expect(width.scrollWidth).toBeLessThanOrEqual(width.clientWidth + 1);
      await page.getByRole("button", { name: "Supprimer le brouillon" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Supprimer le brouillon" }).click();
      await expect(page.getByRole("region", { name: "Organiser l’action" })).toBeVisible();
    }
  });

  test("signalement exposes location and entry controls before authentication", async ({ page }) => {
    const waitForAnonymousObservations = () => page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === "/api/signalements/me" && response.request().method() === "GET";
    });
    const initialObservationsResponse = waitForAnonymousObservations();
    await page.goto("/signalement?lat=48.8566&lng=2.3522");
    await dismissCookies(page);
    await page.waitForLoadState("load");
    expect((await initialObservationsResponse).status()).toBe(401);
    await expect(page.getByRole("heading", { name: "01 • État observé du lieu", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "État observé du lieu" })).toBeVisible();
    await expect(page.getByText("Localisé", { exact: true })).toBeVisible();

    const category = page.locator('button[id^="quick-signalement-waste-"]').first();
    await category.click();
    await expect(category).toHaveAttribute("aria-pressed", "true");

    const submit = page.getByRole("button", { name: "Signaler la pollution" });
    await expect(submit).toBeEnabled();
    await submit.click();
    const resumeLink = page.getByRole("link", { name: /Se connecter et reprendre/i });
    await expect(resumeLink).toBeVisible();
    const resumeUrl = new URL((await resumeLink.getAttribute("href"))!, "http://localhost:3000");
    expect(resumeUrl.pathname).toBe("/sign-in");
    expect(resumeUrl.searchParams.get("redirect_url")).toBe("/signalement");
    const draft = await page.evaluate(() =>
      JSON.parse(window.sessionStorage.getItem("cmm:signalement:pending-draft:v1") ?? "null"),
    );
    expect(draft).toMatchObject({
      recordType: "spot",
      selectedCategories: [expect.any(String)],
    });
    expect(draft).not.toHaveProperty("location");

    const reloadedObservationsResponse = waitForAnonymousObservations();
    await page.reload();
    expect((await reloadedObservationsResponse).status()).toBe(401);
    await expect(page.locator('button[id^="quick-signalement-waste-"]').first()).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Signaler la pollution" }).click();
    await expect(resumeLink).toBeVisible();
    expect(new URL((await resumeLink.getAttribute("href"))!, "http://localhost:3000").searchParams.get("redirect_url")).toBe("/signalement");
    const restoredDraft = await page.evaluate(() =>
      JSON.parse(window.sessionStorage.getItem("cmm:signalement:pending-draft:v1") ?? "null"),
    );
    expect(restoredDraft).toMatchObject(draft);
  });

  test("empty public map keeps the export unavailable", async ({ page }) => {
    const emptyMapPayload = buildPublicMapPayload([]);
    const getMapRequestCount = await stubPublicMapResponse(page, emptyMapPayload);

    await page.goto("/actions/map", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect.poll(() => getMapRequestCount(), { timeout: 30_000 }).toBeGreaterThan(0);
    expect(emptyMapPayload.count).toBe(0);
    const emptyState = page.getByRole("status").filter({ hasText: "Carte vide" });
    await expect(emptyState).toBeVisible();
    await expect(emptyState).toContainText("Carte vide");
    await expect(
      page.getByRole("heading", { name: "Aucune action remontée sur ce périmètre" }),
    ).toBeVisible();

    const exportButton = page.getByRole("button", { name: "Exporter la vue" });
    await expect(exportButton).toBeVisible();
    await expect(exportButton).toBeDisabled();
  });

  test("map exports produce inspectable files matching the public map response", async ({ page }) => {
    const mapPayload = buildPublicMapPayload([
      {
        id: "e2e-public-map-1",
        action_date: "2026-10-01",
        location_label: "Quai de test, 75020 Paris",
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
        id: "e2e-public-map-2",
        action_date: "2026-09-30",
        location_label: "Place de test, 75010 Paris",
        latitude: 48.86,
        longitude: 2.36,
        waste_kg: 4,
        cigarette_butts: 30,
        status: "approved",
        created_by_clerk_id: null,
        record_type: "action",
        source: "actions",
      },
    ]);
    const getMapRequestCount = await stubPublicMapResponse(page, mapPayload);

    await page.goto("/actions/map", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect.poll(() => getMapRequestCount(), { timeout: 30_000 }).toBeGreaterThan(0);

    const expectedIds = mapPayload.items.map((item) => item.id);
    expect(mapPayload.count).toBe(expectedIds.length);
    const exportButton = page.getByRole("button", { name: "Exporter la vue" });
    await expect(exportButton).toBeVisible();
    await expect(exportButton).toBeEnabled();

    const downloadDirectory = path.join(
      process.cwd(),
      "artifacts",
      "playwright",
      "downloads",
      "campaign-1b",
    );
    await mkdir(downloadDirectory, { recursive: true });

    async function downloadFormat(format: "CSV" | "GeoJSON" | "PNG") {
      // Desktop Safari opens hover menus as the pointer crosses the trigger;
      // a click on an already hover-open menu then closes it. Keyboard opening
      // exercises the same accessible export path consistently per engine.
      await exportButton.focus();
      await exportButton.press("Enter");
      const menuItem = page.getByRole("menuitem", { name: new RegExp(`^${format}`) });
      await expect(menuItem).toBeVisible();
      const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
      await menuItem.focus();
      await menuItem.press("Enter");
      const download = await downloadPromise;
      const filename = download.suggestedFilename();
      const filePath = path.join(downloadDirectory, filename);
      await download.saveAs(filePath);
      const fileStats = await stat(filePath);
      return {
        filename,
        filePath,
        size: fileStats.size,
      };
    }

    const csvFile = await downloadFormat("CSV");
    const geoJsonFile = await downloadFormat("GeoJSON");
    const pngFile = await downloadFormat("PNG");

    const csv = (await readFile(csvFile.filePath, "utf8")).replace(/^\uFEFF/, "");
    const csvRecords = parseCsvRecords(csv);
    const csvHeader = csvRecords[0] ?? [];
    const csvIds = csvRecords.slice(1).map((record) => record[0] ?? "");
    expect(csvHeader[0]).toBe("id");
    expect(csvFile.filename).toMatch(/\.csv$/i);
    expect(csvFile.size).toBeGreaterThan(0);
    expect(csvIds).toEqual(expectedIds);

    const geoJson = JSON.parse(await readFile(geoJsonFile.filePath, "utf8")) as {
      type?: string;
      metadata?: { itemsCount?: number };
      features?: Array<{ id?: string; geometry?: unknown }>;
    };
    expect(geoJsonFile.filename).toMatch(/\.geojson$/i);
    expect(geoJsonFile.size).toBeGreaterThan(0);
    expect(geoJson.type).toBe("FeatureCollection");
    expect(geoJson.metadata?.itemsCount).toBe(expectedIds.length);
    expect(geoJson.features?.map((feature) => feature.id)).toEqual(expectedIds);
    expect(geoJson.features?.every((feature) => feature.geometry !== undefined)).toBe(true);

    const png = await readFile(pngFile.filePath);
    expect(pngFile.filename).toMatch(/\.png$/i);
    expect(pngFile.size).toBeGreaterThan(100);
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBeGreaterThan(0);
    expect(png.readUInt32BE(20)).toBeGreaterThan(0);

    await writeFile(
      path.join(downloadDirectory, "evidence.json"),
      JSON.stringify(
        {
          campaign: "1B",
          surface: "/actions/map",
          source: {
            endpoint: "/api/actions/map",
            count: mapPayload.count,
            itemIds: expectedIds,
          },
          files: [
            { ...csvFile, mime: "text/csv", content: "header id + exact item id sequence" },
            {
              ...geoJsonFile,
              mime: "application/geo+json",
              content: "FeatureCollection with matching feature ids",
            },
            {
              ...pngFile,
              mime: "image/png",
              content: "PNG signature and positive IHDR dimensions",
            },
          ],
          checks: {
            csv: {
              header: csvHeader[0],
              rowCount: csvIds.length,
              ids: csvIds,
              idsMatch: true,
            },
            geojson: {
              type: geoJson.type,
              itemsCount: geoJson.metadata?.itemsCount,
              featureCount: geoJson.features?.length,
              ids: geoJson.features?.map((feature) => feature.id),
              idsMatch: true,
              geometriesPresent: true,
            },
            png: {
              signature: [...png.subarray(0, 8)],
              width: png.readUInt32BE(16),
              height: png.readUInt32BE(20),
              validSignature: true,
            },
          },
        },
        null,
        2,
      ),
      "utf8",
    );
  });

  test("map zone filtering updates the visible dataset and its CSV without changing global KPIs", async ({ page }) => {
    const mapPayload = buildPublicMapPayload([
      {
        id: "e2e-filtered-map-1",
        action_date: "2026-10-01",
        location_label: "Quai test, 75020 Paris",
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
        id: "e2e-filtered-map-2",
        action_date: "2026-10-02",
        location_label: "Place test, 75010 Paris",
        latitude: 48.86,
        longitude: 2.36,
        waste_kg: 4,
        cigarette_butts: 30,
        status: "approved",
        created_by_clerk_id: null,
        record_type: "action",
        source: "actions",
      },
    ]);
    const getMapRequestCount = await stubPublicMapResponse(page, mapPayload);

    await page.goto("/actions/map", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect.poll(() => getMapRequestCount(), { timeout: 30_000 }).toBeGreaterThan(0);

    const viewData = page.getByRole("region", { name: "Données de la vue" });
    const visibleCount = viewData.locator("p").filter({ hasText: /élément.*visible.*sur.*chargé/ });
    await expect(visibleCount).toHaveText(/2 éléments visibles sur 2 chargés/);
    const globalKpis = page.locator("section[aria-labelledby='actions-map-global-kpis-title']");
    const kpisBeforeFiltering = await globalKpis.locator(".grid > div").allTextContents();
    expect(kpisBeforeFiltering).toHaveLength(6);

    await page.getByRole("button", { name: "Filtrer", exact: true }).click();
    await page.getByRole("searchbox", { name: "Filtrer les éléments de cette vue" }).fill("75020");
    await expect(visibleCount).toHaveText(/1 élément visible sur 2 chargés/);
    await expect(globalKpis.locator(".grid > div").allTextContents()).resolves.toEqual(kpisBeforeFiltering);

    const exportButton = viewData.getByRole("button", { name: "Exporter la vue" });
    await exportButton.focus();
    await exportButton.press("Enter");
    const csvOption = page.getByRole("menuitem", { name: /^CSV/ });
    await expect(csvOption).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await csvOption.focus();
    await csvOption.press("Enter");
    const download = await downloadPromise;
    const downloadPath = path.join(process.cwd(), "artifacts", "playwright", "downloads", "campaign-1b", download.suggestedFilename());
    await mkdir(path.dirname(downloadPath), { recursive: true });
    await download.saveAs(downloadPath);
    const csvIds = parseCsvRecords((await readFile(downloadPath, "utf8")).replace(/^\uFEFF/, ""))
      .slice(1)
      .map((record) => record[0] ?? "");
    expect(csvIds).toEqual(["e2e-filtered-map-1"]);
  });

  test("map controls, layers, attribution and scrollable panels fit representative widths", async ({ page }) => {
    await page.goto("/actions/map", { waitUntil: "domcontentloaded" });
    await dismissCookies(page);
    await expect(page.getByRole("heading", { name: "Cartographie des actions", exact: true })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: "Contrôles de la carte" })).toBeVisible({ timeout: 15_000 });

    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 480 });
      const toolbar = page.getByRole("toolbar", { name: "Contrôles de la carte" });
      const recenter = page.getByRole("button", { name: "Recentrer la carte" });
      await expect(toolbar).toBeVisible();
      await expect(recenter).toBeVisible();
      const geometry = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        map: document.querySelector(".leaflet-container")?.getBoundingClientRect().toJSON() ?? null,
        mapAttribution: document.querySelector(".leaflet-control-attribution")?.getBoundingClientRect().toJSON() ?? null,
        recenter: document.querySelector('button[aria-label="Recentrer la carte"]')?.getBoundingClientRect().toJSON() ?? null,
      }));
      expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth);
      expect(geometry.map).not.toBeNull();
      expect(geometry.mapAttribution).not.toBeNull();
      expect(geometry.recenter).not.toBeNull();
      expect(geometry.recenter!.right).toBeLessThanOrEqual(width);
      expect(geometry.recenter!.left).toBeGreaterThanOrEqual(0);
      expect(geometry.mapAttribution!.left).toBeGreaterThanOrEqual(0);
      expect(geometry.mapAttribution!.right).toBeLessThanOrEqual(width);
      expect(geometry.mapAttribution!.top).toBeGreaterThanOrEqual(geometry.map!.top);
      expect(geometry.mapAttribution!.bottom).toBeLessThanOrEqual(geometry.map!.bottom + 1);
      expect(geometry.recenter!.top).toBeGreaterThanOrEqual(geometry.map!.top);
      expect(geometry.recenter!.bottom).toBeLessThanOrEqual(geometry.mapAttribution!.top);

      if (width !== 320 && width !== 768 && width !== 1440) {
        continue;
      }

      await page.getByRole("button", { name: "Affichage", exact: true }).click();
      const displayPanel = page.getByRole("region", { name: "Options d’affichage" });
      await expect(displayPanel).toBeVisible();
      const displayBounds = await displayPanel.boundingBox();
      expect(displayBounds).not.toBeNull();
      expect(displayBounds!.x).toBeGreaterThanOrEqual(0);
      expect(displayBounds!.x + displayBounds!.width).toBeLessThanOrEqual(width);
      const layerGroup = displayPanel.getByRole("group", { name: "Calques visibles" });
      await expect(layerGroup).toBeVisible();
      if (width === 320 || width === 1440) {
        for (const layerName of [
          "Points",
          "Parcours & zones",
          "Infras",
          "Trash Spotter",
          "Plastic Origins | Observations historiques",
          "Heatmap prédictive Paris 5e/6e",
        ]) {
          const layer = layerGroup.getByRole("button", { name: layerName, exact: true });
          await expect(layer).toBeVisible();
          const before = await layer.getAttribute("aria-pressed");
          await layer.click();
          await expect(layer).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
        }
      }
      const darkBasemap = displayPanel.getByRole("button", { name: "Fond contrasté", exact: true });
      await darkBasemap.scrollIntoViewIfNeeded();
      await expect(darkBasemap).toBeVisible();
      await expect(displayPanel).toHaveCSS("overflow-y", "auto");
      const panelScroll = await displayPanel.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
      expect(panelScroll.scrollHeight).toBeGreaterThan(panelScroll.clientHeight, `display panel should scroll at ${width}px`);
      await page.getByRole("button", { name: "Affichage", exact: true }).click();

      await page.getByRole("button", { name: "Légende", exact: true }).click();
      const legend = page.getByRole("region", { name: "Légende de la carte" });
      await expect(legend).toBeVisible();
      await expect(legend).toHaveCSS("overflow-y", "auto");
      const legendBounds = await legend.boundingBox();
      expect(legendBounds).not.toBeNull();
      expect(legendBounds!.x).toBeGreaterThanOrEqual(0);
      expect(legendBounds!.x + legendBounds!.width).toBeLessThanOrEqual(width);
      await page.getByRole("button", { name: "Légende", exact: true }).click();
      await recenter.click();
    }
  });
});
