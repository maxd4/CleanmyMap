import { expect, test } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";

const openAiUsageFixture = {
  object: "page", data: [{ object: "bucket", start_time: 1730419200, end_time: 1730505600, results: [{
    input_tokens: 1000, input_cached_tokens: 400, input_cache_write_tokens: 100, input_uncached_tokens: 500,
    output_tokens: 500, num_model_requests: 5, model: null, project_id: "project-fixture", api_key_id: "key-fixture",
  }] }], has_more: false, next_page: null,
};

test("authenticated user saves and manages a private chatbot scenario without token values", async ({ page }) => {
  let quickSaveStatus: number | null = null;
  page.on("response", (response) => {
    const request = response.request();
    if (new URL(response.url()).pathname === "/api/personal-ai/declarations" && request.method() === "POST") quickSaveStatus = response.status();
  });
  await page.goto("/learn/empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await page.getByLabel("Chatbot").selectOption("CHATGPT");
  await page.getByLabel("Je ne sais pas la période").uncheck();
  await page.getByLabel("Période (début inclus, fin exclue)").fill("2026-11-01");
  await page.getByLabel("Fin de période (UTC)").fill("2026-11-02");
  await page.getByLabel("Fréquence approximative").selectOption("DAILY");
  await page.getByLabel("Nombre d’échanges sur cette période (facultatif)").fill("3");
  await page.getByLabel("Offre utilisée (n’influence pas le calcul énergétique)").selectOption("SUBSCRIPTION");
  await page.getByRole("button", { name: "Calculer sans compte" }).click();
  await expect(page.getByRole("button", { name: "Enregistrer mon scénario" })).toBeVisible();
  await page.getByRole("button", { name: "Enregistrer mon scénario" }).click();
  await expect(page.getByText("Scénario enregistré dans votre espace privé comme activité déclarée.", { exact: true })).toBeVisible();
  expect(quickSaveStatus, "The quick scenario must be accepted by the authenticated declarations API.").toBe(201);
  const declarationsResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/declarations" && response.request().method() === "GET");
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  const declarationsPayload = await (await declarationsResponse).json() as { items: Array<{ declaration?: { quickScenario?: { chatbot?: string } | null } }> };
  const chatScenario = declarationsPayload.items.find((row) => row.declaration?.quickScenario?.chatbot === "CHATGPT");
  expect(chatScenario, `The saved ChatGPT scenario must be returned by the declarations API (rows=${declarationsPayload.items.length}, saveStatus=${quickSaveStatus}).`).toBeDefined();
  let item = page.getByTestId("personal-ai-declaration-row").filter({ hasText: "Estimation rapide · CHATGPT" }).first();
  await expect(item).toContainText("Active");

  await item.getByRole("button", { name: "Modifier" }).click();
  await page.getByLabel("Nombre d’échanges sur cette période (facultatif)").fill("5");
  await page.getByRole("button", { name: "Calculer sans compte" }).click();
  await page.getByRole("button", { name: "Enregistrer la modification" }).click();
  await expect(page.getByRole("status")).toContainText("Scénario enregistré");

  item = page.getByTestId("personal-ai-declaration-row").filter({ hasText: "Estimation rapide · CHATGPT" }).first();
  await item.getByRole("button", { name: "Exclure" }).click();
  await expect(item).toContainText("Exclue");
  await item.getByRole("button", { name: "Réactiver" }).click();
  await expect(item).toContainText("Active");
  page.once("dialog", (dialog) => dialog.accept());
  await item.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.getByTestId("personal-ai-declaration-row").filter({ hasText: "Estimation rapide · CHATGPT" })).toHaveCount(0);
});

test("authenticated user saves, edits, excludes, reactivates and deletes only personal declarations", async ({ page }) => {
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await expect(page.getByRole("heading", { name: "Mes déclarations privées" })).toBeVisible();
  await page.getByLabel("Tokens d’entrée déclarés").fill("42000");
  await page.getByLabel("Tokens de sortie visibles").fill("5000");
  await page.getByRole("button", { name: "Calculer", exact: true }).click();
  let declarationSaveStatus: number | null = null;
  page.on("response", (response) => {
    const request = response.request();
    if (new URL(response.url()).pathname === "/api/personal-ai/declarations" && request.method() === "POST") declarationSaveStatus = response.status();
  });
  await page.getByRole("button", { name: "Enregistrer dans mon espace privé" }).click();
  const saveSuccess = page.getByText("Déclaration enregistrée dans votre espace privé.", { exact: true });
  const saveFailure = page.getByRole("alert");
  await expect.poll(async () => await saveSuccess.isVisible().catch(() => false) || await saveFailure.isVisible().catch(() => false)).toBe(true);
  if (!await saveSuccess.isVisible()) {
    const safeAlert = (await saveFailure.allTextContents()).join(" ").replace(/\s+/g, " ").trim().slice(0, 180);
    throw new Error(`Personal AI declaration save failed (HTTP ${declarationSaveStatus ?? "no response"}; alert=${safeAlert || "none"}).`);
  }
  expect(declarationSaveStatus, "The manual declaration must be accepted by the authenticated declarations API.").toBe(201);
  const item = page.getByTestId("personal-ai-declaration-row").first();
  await expect(item).toBeVisible();

  await item.getByRole("button", { name: "Modifier" }).click();
  await page.getByLabel("Tokens d’entrée déclarés").fill("43000");
  await page.getByRole("button", { name: "Calculer", exact: true }).click();
  await page.getByRole("button", { name: "Enregistrer la modification" }).click();
  await expect(page.getByText("Déclaration enregistrée dans votre espace privé.", { exact: true })).toBeVisible();

  const updatedItem = page.getByTestId("personal-ai-declaration-row").first();
  await updatedItem.getByRole("button", { name: "Exclure" }).click();
  await expect(updatedItem).toContainText("Exclue");
  await updatedItem.getByRole("button", { name: "Réactiver" }).click();
  await expect(updatedItem).toContainText("Active");

  page.once("dialog", (dialog) => dialog.accept());
  await updatedItem.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.getByTestId("personal-ai-declaration-row")).toHaveCount(0);
});

test("authenticated user explicitly confirms a normalized import batch", async ({ page }) => {
  let postedBody = "";
  page.on("request", (request) => {
    if (request.url().endsWith("/api/personal-ai/imports") && request.method() === "POST") postedBody = request.postData() ?? "";
  });
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await page.getByLabel("Sélectionner un relevé IA").setInputFiles({
    name: "organization-usage.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(openAiUsageFixture)),
  });
  await expect(page.getByRole("heading", { name: "Aperçu · 1 ligne(s)" })).toBeVisible();
  await page.getByRole("button", { name: "Confirmer 1 ligne(s)" }).click();
  await expect(page.getByRole("status")).toContainText("1 ligne(s) relue(s)");
  await expect(page.getByRole("status")).toContainText("entrée 1 000 · sortie 500");
  expect(postedBody).not.toContain("organization-usage.json");
  expect(postedBody).not.toContain("prompt");
  expect(JSON.parse(postedBody).rows[0]).toHaveProperty("sourceIdentityHash");
  expect(JSON.parse(postedBody).rows[0]).toHaveProperty("sourceScope");
  expect(postedBody).not.toContain("project-fixture");
  expect(postedBody).not.toContain("key-fixture");
});

// This test revokes the Clerk session stored in the shared Playwright state,
// so it must run after every other authenticated scenario in this project.
test("authenticated snapshot history disappears on sign-out without private writes", async ({ page }) => {
  await page.route("**/api/personal-ai/declarations?limit=50", async (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      hasMore: false,
      items: [{
        id: "browser-private-snapshot", status: "ACTIVE", source_identity_hash: "a".repeat(64),
        declaration: { provider: "OPENAI", source: "MANUAL", periodStartUtc: null, periodEndUtc: null },
        snapshot: { physicalTotals: { operationalKgCo2e: 0.42, totalWaterLiters: null }, methodologyTrace: { version: "fixture-v1" } },
        created_at: "2026-11-22T00:00:00.000Z",
      }],
    }),
  }));
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await expect(page.getByTestId("personal-ai-declaration-row")).toHaveCount(1);
  await expect(page.getByTestId("personal-ai-declaration-row").first()).toContainText("CO₂e : 0,42 kg");

  await page.evaluate(async () => {
    const clerk = (window as Window & { Clerk?: { signOut: () => Promise<void> } }).Clerk;
    if (!clerk) throw new Error("Clerk client is unavailable in the authenticated browser context.");
    await clerk.signOut();
  });
  await expect(page.getByTestId("personal-ai-declaration-row")).toHaveCount(0);
  await expect(page.locator('option[value="browser-private-snapshot"]')).toHaveCount(0);
});
