import { clerk } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

test.use({ storageState: undefined });

const QUICK_PERIOD = { start: "2001-03-03", end: "2001-03-04" };
const MANUAL_PERIOD = { start: "2001-04-05", end: "2001-04-06" };
const IMPORT_PERIOD = { start: "2001-05-07T00:00:00.000Z", end: "2001-05-08T00:00:00.000Z" };
let createdDeclarationIds: string[] = [];

type StoredTestRow = {
  id: string;
  source_identity_hash?: string | null;
  declaration?: {
    provider?: string;
    source?: string;
    periodStartUtc?: string | null;
    periodEndUtc?: string | null;
    tokens?: { inputTotal?: number | null; outputTotal?: number | null };
    quickScenario?: { chatbot?: string | null } | null;
  };
};

async function signInWithIndependentSession(page: import("@playwright/test").Page) {
  const identity = readClerkWorkerIdentity();
  if (!identity?.email) throw new Error("The official Clerk E2E user email was not provisioned.");
  await page.goto("/");
  // The project starts from the globally provisioned session. Revoke that
  // session before minting a new one so a later sign-out cannot invalidate
  // another test's authenticated browser state.
  await clerk.signOut({ page });
  await page.waitForFunction(() => Boolean(window.Clerk?.loaded && !window.Clerk.user));
  await clerk.signIn({ page, emailAddress: identity.email });
  await page.waitForFunction(() => Boolean(window.Clerk?.loaded && window.Clerk.user && window.Clerk.session?.status === "active"));
}

function isOwnedTestRow(row: StoredTestRow): boolean {
  const declaration = row.declaration;
  if (!declaration) return false;
  const periodStart = declaration.periodStartUtc ?? "";
  const periodEnd = declaration.periodEndUtc ?? "";
  const quick = declaration.quickScenario;
  return (
    quick?.chatbot === "CHATGPT" && periodStart.startsWith(QUICK_PERIOD.start) && periodEnd.startsWith(QUICK_PERIOD.end)
  ) || (
    declaration.provider === "MANUAL" && periodStart.startsWith(MANUAL_PERIOD.start) && periodEnd.startsWith(MANUAL_PERIOD.end)
  ) || (
    declaration.provider === "OPENAI" && periodStart === IMPORT_PERIOD.start && periodEnd === IMPORT_PERIOD.end
      && declaration.tokens?.inputTotal === 314159 && declaration.tokens?.outputTotal === 271828
  ) || (
    // Clean exact fixtures left by the earlier CI campaign before switching to isolated keys.
    quick?.chatbot === "CHATGPT" && periodStart.startsWith("2026-11-01") && periodEnd.startsWith("2026-11-02")
  ) || (
    declaration.provider === "MANUAL" && declaration.tokens?.inputTotal === 42000 && declaration.tokens?.outputTotal === 5000
  ) || (
    declaration.provider === "OPENAI" && periodStart.startsWith("2024-11-01")
      && declaration.tokens?.inputTotal === 1000 && declaration.tokens?.outputTotal === 500
  );
}

async function removeOwnedTestRows(page: import("@playwright/test").Page) {
  const ids = new Set(createdDeclarationIds);
  for (const id of ids) {
    const response = await page.request.delete(`/api/personal-ai/declarations/${encodeURIComponent(id)}`);
    if (!response.ok() && response.status() !== 404) throw new Error(`Personal AI E2E cleanup could not remove an owner-scoped fixture (HTTP ${response.status()}).`);
  }
  createdDeclarationIds = [];
  let offset = 0;
  while (offset <= 5000) {
    const response = await page.request.get(`/api/personal-ai/declarations?limit=50&offset=${offset}`, { headers: { "cache-control": "no-store" } });
    if (!response.ok()) throw new Error(`Personal AI E2E cleanup could not read owner-scoped declarations (HTTP ${response.status()}).`);
    const payload = await response.json() as { items?: StoredTestRow[]; hasMore?: boolean };
    if (!Array.isArray(payload.items) || typeof payload.hasMore !== "boolean") throw new Error("Personal AI E2E cleanup received an invalid declarations response.");
    for (const row of payload.items) if (isOwnedTestRow(row)) ids.add(row.id);
    if (!payload.hasMore || offset === 5000) break;
    offset += 50;
  }
  for (const id of ids) {
    const response = await page.request.delete(`/api/personal-ai/declarations/${encodeURIComponent(id)}`);
    if (!response.ok() && response.status() !== 404) throw new Error(`Personal AI E2E cleanup could not remove an owner-scoped fixture (HTTP ${response.status()}).`);
  }
  createdDeclarationIds = [];
}

test.beforeEach(async ({ page }, testInfo) => {
  createdDeclarationIds = [];
  await signInWithIndependentSession(page);
  if (!testInfo.title.includes("sign-out")) await removeOwnedTestRows(page);
});

test.afterEach(async ({ page }, testInfo) => {
  if (!testInfo.title.includes("sign-out")) await removeOwnedTestRows(page);
});

const openAiUsageFixture = {
  object: "page", data: [{ object: "bucket", start_time: Date.parse(IMPORT_PERIOD.start) / 1000, end_time: Date.parse(IMPORT_PERIOD.end) / 1000, results: [{
    input_tokens: 314159, input_cached_tokens: 0, input_cache_write_tokens: 0, input_uncached_tokens: 314159,
    output_tokens: 271828, num_model_requests: 5, model: null, project_id: "project-fixture", api_key_id: "key-fixture",
  }] }], has_more: false, next_page: null,
};

test("authenticated user saves and manages a private chatbot scenario without token values", async ({ page }) => {
  await page.goto("/learn/empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await expect(page.getByRole("heading", { name: "Mes déclarations privées" })).toBeVisible();
  await page.getByLabel("Chatbot").selectOption("CHATGPT");
  await page.getByLabel("Je ne sais pas la période").uncheck();
  await page.getByLabel("Période (début inclus, fin exclue)").fill(QUICK_PERIOD.start);
  await page.getByLabel("Fin de période (UTC)").fill(QUICK_PERIOD.end);
  await page.getByLabel("Fréquence approximative").selectOption("DAILY");
  await page.getByLabel("Nombre d’échanges sur cette période (facultatif)").fill("3");
  await page.getByLabel("Offre utilisée (n’influence pas le calcul énergétique)").selectOption("SUBSCRIPTION");
  await page.getByRole("button", { name: "Calculer sans compte" }).click();
  await expect(page.getByRole("button", { name: "Enregistrer mon scénario" })).toBeVisible();
  const quickSaveResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/declarations" && response.request().method() === "POST");
  await page.getByRole("button", { name: "Enregistrer mon scénario" }).click();
  await expect(page.getByText("Scénario enregistré dans votre espace privé comme activité déclarée.", { exact: true })).toBeVisible();
  const savedResponse = await quickSaveResponse;
  expect(savedResponse.status(), "The quick scenario must be accepted by the authenticated declarations API.").toBe(201);
  const savedPayload = await savedResponse.json() as { item?: { id?: string } };
  if (savedPayload.item?.id) createdDeclarationIds.push(savedPayload.item.id);
  const declarationsResponse = await page.request.get("/api/personal-ai/declarations?limit=50&offset=0", { headers: { "cache-control": "no-store" } });
  expect(declarationsResponse.status(), "The authenticated RLS read must return persisted declarations.").toBe(200);
  const declarationsPayload = await declarationsResponse.json() as { items: Array<{ id: string; declaration?: { quickScenario?: { chatbot?: string } | null } }> };
  const chatScenario = declarationsPayload.items.find((row) => row.declaration?.quickScenario?.chatbot === "CHATGPT");
  expect(chatScenario, `The saved ChatGPT scenario must be returned by the declarations API (rows=${declarationsPayload.items.length}).`).toBeDefined();
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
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
  await page.getByLabel("Début de période (UTC)").fill(MANUAL_PERIOD.start);
  await page.getByLabel("Fin exclusive (UTC)").fill(MANUAL_PERIOD.end);
  await page.getByLabel("Tokens d’entrée déclarés").fill("42000");
  await page.getByLabel("Tokens de sortie visibles").fill("5000");
  await page.getByRole("button", { name: "Calculer", exact: true }).click();
  const declarationSaveResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/declarations" && response.request().method() === "POST");
  await page.getByRole("button", { name: "Enregistrer dans mon espace privé" }).click();
  const declarationResponse = await declarationSaveResponse;
  const responseBody = await declarationResponse.json().catch(() => null) as { error?: unknown; item?: { id?: string } } | null;
  const safeError = typeof responseBody?.error === "string" ? responseBody.error.replace(/\s+/g, " ").slice(0, 140) : "no API error detail";
  expect(declarationResponse.status(), `The authenticated declarations API rejected the manual save: ${safeError}.`).toBe(201);
  if (responseBody?.item?.id) createdDeclarationIds.push(responseBody.item.id);
  await expect(page.getByText("Déclaration enregistrée dans votre espace privé.", { exact: true })).toBeVisible();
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
  await expect(page.getByTestId("personal-ai-declaration-row").filter({ hasText: MANUAL_PERIOD.start })).toHaveCount(0);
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
  const importResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/imports" && response.request().method() === "POST");
  await page.getByRole("button", { name: "Confirmer 1 ligne(s)" }).click();
  const importResponse = await importResponsePromise;
  expect(importResponse.status()).toBe(200);
  const savedImports = await importResponse.json() as { items?: Array<{ id?: string }> };
  createdDeclarationIds.push(...(savedImports.items ?? []).flatMap((item) => item.id ? [item.id] : []));
  await expect(page.getByRole("status")).toContainText("1 ligne(s) relue(s)");
  await expect(page.getByRole("status")).toContainText("entrée 314 159 · sortie 271 828");
  expect(postedBody).not.toContain("organization-usage.json");
  expect(postedBody).not.toContain("prompt");
  expect(JSON.parse(postedBody).rows[0]).toHaveProperty("sourceIdentityHash");
  expect(JSON.parse(postedBody).rows[0]).toHaveProperty("sourceScope");
  expect(postedBody).not.toContain("project-fixture");
  expect(postedBody).not.toContain("key-fixture");
});

// Every test signs into a separate Clerk session; signing out here cannot
// invalidate another scenario's browser state.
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
