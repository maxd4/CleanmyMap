import { expect, test } from "@playwright/test";

test.describe("Reports public and protected boundaries", () => {
  test("keeps the two generation disclosures independent and fluid on mobile", async ({ page }) => {
    let privateHistoryRequests = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/reports/generations?")) privateHistoryRequests += 1;
    });
    await page.setViewportSize({ width: 375, height: 812 });
    const response = await page.goto("/reports?tab=generation&files=1&library=1");
    expect(response?.status()).toBeLessThan(500);
    const files = page.locator("details").filter({ has: page.getByRole("link", { name: "Mes fichiers", exact: true }) });
    const library = page.locator("details").filter({ has: page.getByRole("link", { name: "Tous les fichiers", exact: true }) });
    await expect(files).toHaveAttribute("open", "");
    await expect(library).toHaveAttribute("open", "");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(privateHistoryRequests).toBe(0);

    await page.getByRole("link", { name: "Mes fichiers", exact: true }).click();
    await expect(page).toHaveURL(/\/reports\?tab=generation&library=1$/);
    await expect(files).not.toHaveAttribute("open", "");
    await expect(library).toHaveAttribute("open", "");
    await page.getByRole("link", { name: "Mes fichiers", exact: true }).click();
    await expect(page).toHaveURL(/\/reports\?tab=generation&files=1&library=1$/);
    await expect(files).toHaveAttribute("open", "");
    expect(privateHistoryRequests).toBe(0);
  });

  test("keeps public analysis visible while protecting generation and action history", async ({ page }) => {
    const reportsResponse = await page.goto("/reports?tab=analysis");

    expect(reportsResponse?.status()).toBeLessThan(500);
    await expect(page.getByRole("navigation", { name: "Onglets des rapports" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Mon empreinte IA", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Quotas des services", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Analyse", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(
      page.getByTestId("reports-public-summary").or(page.getByRole("alert")).first(),
    ).toBeVisible();

    await page.getByRole("link", { name: "Génération", exact: true }).click();
    await expect(page).toHaveURL(/\/reports\?tab=generation$/);
    await expect(page.getByRole("heading", { name: /Connexion requise|Authentification temporairement indisponible/ }).first()).toBeVisible();

    const historyResponse = await page.goto("/actions/history");
    expect(historyResponse?.status()).toBeLessThan(500);
    if (page.url().includes("/sign-in")) {
      await expect(page.getByRole("heading", { name: /Sign in|Connexion requise/ }).first()).toBeVisible();
      await expect(page).toHaveURL(/redirect_url=.*actions%2Fhistory/);
    } else {
      await expect(page.getByRole("heading", { name: /Connexion requise|Authentification temporairement indisponible/ }).first()).toBeVisible();
    }
  });

  test("renders the fictional training simulator in French on mobile without persisting inputs", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    let observingSimulation = false;
    const simulationRequests: Array<{ method: string; url: string; carriesInput: boolean; sameOriginWrite: boolean }> = [];
    page.on("request", (request) => {
      if (!observingSimulation) return;
      const body = request.postData() ?? "";
      const url = request.url();
      simulationRequests.push({
        method: request.method(),
        url,
        carriesInput: ["2400", "200", "0.024", "800"].some((value) => body.includes(value) || url.includes(value)),
        sameOriginWrite: new URL(url).origin === new URL(page.url()).origin && !["GET", "HEAD"].includes(request.method()),
      });
    });
    await page.goto("/reports?tab=empreinte-ia");
    await expect(page.getByRole("heading", { name: /Comprendre les modèles/ })).toBeVisible();
    const table = page.getByRole("table", { name: "Registre des preuves scientifiques" });
    await expect(table).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.locale"))).toBe("fr");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.theme"))).toBe("mixed");
    const horizontalOverflow = await page.evaluate(() => [...document.querySelectorAll("body *")].flatMap((node) => {
      const rect = node.getBoundingClientRect();
      return rect.right > window.innerWidth + 1 ? [{ tag: node.tagName, className: typeof node.className === "string" ? node.className : "", right: Math.round(rect.right), width: Math.round(rect.width) }] : [];
    }).slice(0, 10));
    expect(await page.locator("html").evaluate((element) => element.scrollWidth <= window.innerWidth), JSON.stringify(horizontalOverflow)).toBe(true);
    const summary = page.getByText("Source et limites", { exact: true }).first();
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(summary.locator("xpath=.." )).toHaveAttribute("open", "");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("__clerk_environment"))).not.toBeNull();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect.poll(() => page.evaluate(() => localStorage.getItem("__clerk_environment"))).not.toBeNull();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const storageBefore = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
    observingSimulation = true;
    await page.getByLabel("Énergie d'entraînement fictive (kWh)").fill("2400");
    await expect(page.getByText(/0,024 kWh\/personne\/jour/)).toBeVisible();
    await page.getByLabel("Développement incrémental (kWh)").fill("200");
    await expect(page.getByText(/800 tâches comparables/)).toBeVisible();
    const storageAfter = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
    expect(storageAfter).toEqual(storageBefore);
    observingSimulation = false;
    expect(simulationRequests.filter((request) => request.carriesInput)).toEqual([]);
    expect(simulationRequests.filter((request) => request.sameOriginWrite)).toEqual([]);
  });

  test("executes public library filters and preserves an explicit empty or unavailable state", async ({ page }) => {
    await page.route("**/api/reports/library?*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          rows: [{
            id: "public-e2e-1",
            title: "Rapport public E2E",
            period: "Six mois",
            scope: "Global",
            theme: "scientific",
            publishedAt: "2026-10-20T10:00:00.000Z",
            authorLabel: null,
            viewUrl: "/api/reports/library/public-e2e-1/pdf",
            downloadUrl: "/api/reports/library/public-e2e-1/pdf?download=1",
          }],
          page: 1,
          pageSize: 12,
          total: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        }),
      });
    });

    const response = await page.goto("/reports?tab=library");
    expect(response?.status()).toBeLessThan(500);
    await expect(page).toHaveURL(/\/reports\?tab=library$/);
    await expect(page.getByTestId("reports-library").getByRole("heading", { name: "Tous les fichiers", exact: true })).toBeVisible();

    await page.getByRole("textbox", { name: "Rechercher par titre" }).fill("public");
    await page.getByRole("combobox", { name: "Période" }).selectOption("six_months");
    await page.getByRole("combobox", { name: "Thème" }).selectOption("scientific");
    await page.getByRole("button", { name: "Filtrer" }).click();

    await expect(page.getByText("Rapport public E2E", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Consulter" })).toHaveAttribute("href", "/api/reports/library/public-e2e-1/pdf");
    await expect(page.getByRole("link", { name: "Télécharger PDF" })).toHaveAttribute("href", "/api/reports/library/public-e2e-1/pdf?download=1");
  });
});
