import { clerk } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

test.use({ storageState: undefined });

const QUICK_PERIOD = { start: "2001-03-03", end: "2001-03-04" };
const MANUAL_PERIOD = { start: "2001-04-05", end: "2001-04-06" };
const IMPORT_PERIOD = { start: "2001-05-07T00:00:00.000Z", end: "2001-05-08T00:00:00.000Z" };
let createdDeclarationIds: string[] = [];
let createdBudgetMonths: string[] = [];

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
  createdBudgetMonths = [];
  await signInWithIndependentSession(page);
  if (!testInfo.title.includes("sign-out")) await removeOwnedTestRows(page);
});

test.afterEach(async ({ page }, testInfo) => {
  if (!testInfo.title.includes("sign-out")) await removeOwnedTestRows(page);
  for (const monthUtc of new Set(createdBudgetMonths)) {
    const response = await page.request.get("/api/personal-ai/budgets", { headers: { "cache-control": "no-store" } });
    if (!response.ok()) throw new Error("Personal AI E2E cleanup could not read private budget fixtures.");
    const payload = await response.json() as { items: Array<{ month_utc: string; metric: "TOKENS" | "COST"; currency: string | null; target: number | null; revision: number; alert_enabled: boolean; alert_percent: number }> };
    for (const budget of payload.items.filter((item) => item.month_utc.slice(0, 7) === monthUtc && item.target !== null)) {
      const cleanup = await page.request.put("/api/personal-ai/budgets", { data: { monthUtc, metric: budget.metric,
        currency: budget.currency, target: null, alertEnabled: budget.alert_enabled, alertPercent: budget.alert_percent,
        expectedRevision: budget.revision } });
      if (!cleanup.ok()) throw new Error("Personal AI E2E cleanup could not remove a private budget fixture.");
    }
  }
  createdBudgetMonths = [];
});

test("authenticated AI scenario reaches public Actions without persisting or sending its inputs", async ({ page }) => {
  const marker = "8426157093";
  const writes: string[] = [];
  const requestBodies: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/personal-ai\//.test(new URL(request.url()).pathname) && !["GET", "HEAD", "OPTIONS"].includes(request.method())) writes.push(`${request.method()} ${request.url()}`);
    if (request.postData()) requestBodies.push(request.postData()!);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/methodologie");
  await dismissRejectedCookieBanner(page);
  await page.getByRole("tab", { name: /Cartographie & Impact/i }).click();
  await page.getByRole("button", { name: /Tout ouvrir/i }).click();
  await page.getByLabel("Volume total de tokens").fill(marker);
  const mapLink = page.getByRole("link", { name: "Découvrir les actions sur la carte" });
  await expect(mapLink).toBeVisible();
  await mapLink.focus();
  await expect(mapLink).toBeFocused();
  const navigation = page.waitForURL((url) => url.pathname === "/actions/map", { waitUntil: "commit" });
  await page.keyboard.press("Enter");
  await navigation;
  await expect(page).toHaveURL(/\/actions\/map(?:\?.*)?$/);
  await expect(page.locator("h1").first()).toBeVisible();

  const storedValues = await page.evaluate(() => [localStorage, sessionStorage]
    .flatMap((storage) => Array.from({ length: storage.length }, (_, index) => storage.getItem(storage.key(index) ?? "") ?? ""))
    .join("\n"));
  expect(storedValues).not.toContain(marker);
  expect(writes).toEqual([]);
  expect(requestBodies.join("\n")).not.toContain(marker);
});

const openAiUsageFixture = {
  object: "page", data: [{ object: "bucket", start_time: Date.parse(IMPORT_PERIOD.start) / 1000, end_time: Date.parse(IMPORT_PERIOD.end) / 1000, results: [{
    input_tokens: 314159, input_cached_tokens: 0, input_cache_write_tokens: 0, input_uncached_tokens: 314159,
    output_tokens: 271828, num_model_requests: 5, model: null, project_id: "project-fixture", api_key_id: "key-fixture",
  }] }], has_more: false, next_page: null,
};

async function openQuickScenario(page: import("@playwright/test").Page) {
  await page.getByRole("tablist", { name: "Méthode d’estimation IA" }).getByRole("tab", { name: "CleanMyMap", exact: true }).click();
  await page.getByRole("tablist", { name: "Qualité des données de tokens" }).getByRole("tab", { name: /Sans tokens/ }).click();
}

async function openAggregateProviderImport(page: import("@playwright/test").Page) {
  await page.getByRole("tablist", { name: "Méthode d’estimation IA" }).getByRole("tab", { name: "CleanMyMap", exact: true }).click();
  await page.getByRole("tablist", { name: "Qualité des données de tokens" }).getByRole("tab", { name: "2. Relevés agrégés", exact: true }).click();
  const sourceTabs = page.getByRole("tablist", { name: "Source du relevé" });
  await sourceTabs.getByRole("tab", { name: "API / CSV / facture", exact: true }).click();
  const sourceTab = sourceTabs.getByRole("tab", { name: "API / CSV / facture", exact: true });
  const panelId = await sourceTab.getAttribute("aria-controls");
  if (!panelId) throw new Error("Aggregate provider import tab has no panel.");
  return page.locator(`#${panelId}`);
}

test("authenticated user saves and manages a private chatbot scenario without token values", async ({ page }) => {
  await page.goto("/learn/empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await expect(page.getByRole("heading", { name: "Mes déclarations privées" })).toBeVisible();
  await openQuickScenario(page);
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
  const savedPayload = await savedResponse.json() as { item?: { id?: string; status?: string; declaration?: { quickScenario?: { chatbot?: string; exchanges?: number | null } | null } } };
  if (savedPayload.item?.id) createdDeclarationIds.push(savedPayload.item.id);
  expect(savedPayload.item?.id, "The creation response must identify the declaration edited below.").toBeTruthy();
  const quickScenarioId = savedPayload.item!.id!;
  expect(savedPayload.item).toMatchObject({ id: quickScenarioId, status: "ACTIVE", declaration: { quickScenario: { chatbot: "CHATGPT", exchanges: 3 } } });
  const declarationsResponse = await page.request.get("/api/personal-ai/declarations?limit=50&offset=0", { headers: { "cache-control": "no-store" } });
  expect(declarationsResponse.status(), "The authenticated RLS read must return persisted declarations.").toBe(200);
  const declarationsPayload = await declarationsResponse.json() as { items: Array<{ id: string; status: string; declaration?: { quickScenario?: { chatbot?: string; exchanges?: number | null } | null } }> };
  const chatScenario = declarationsPayload.items.find((row) => row.id === quickScenarioId);
  expect(chatScenario, `The POST identity must be present in the owner-scoped declarations API (rows=${declarationsPayload.items.length}).`).toMatchObject({ id: quickScenarioId, status: "ACTIVE", declaration: { quickScenario: { chatbot: "CHATGPT", exchanges: 3 } } });
  await signInWithIndependentSession(page);
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  let item = page.locator(`[data-testid="personal-ai-declaration-row"][data-declaration-id="${quickScenarioId}"]`);
  await expect(item).toContainText("Active");

  await item.getByRole("button", { name: "Modifier" }).click();
  await page.getByLabel("Nombre d’échanges sur cette période (facultatif)").fill("5");
  await page.getByRole("button", { name: "Calculer sans compte" }).click();
  let quickUpdateResponseSeen = false;
  const historyRefreshResponse = page.waitForResponse((response) => {
    const pathname = new URL(response.url()).pathname;
    if (pathname === `/api/personal-ai/declarations/${quickScenarioId}` && response.request().method() === "PATCH") quickUpdateResponseSeen = true;
    return quickUpdateResponseSeen && pathname === "/api/personal-ai/declarations" && response.request().method() === "GET";
  });
  const quickUpdateResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/personal-ai/declarations/${quickScenarioId}` && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "Enregistrer la modification" }).click();
  const updateResponse = await quickUpdateResponse;
  expect(updateResponse.status(), "The selected quick scenario must be updated by its own ID.").toBe(200);
  const updatePayload = await updateResponse.json() as { item?: { id?: string; status?: string; declaration?: { quickScenario?: { chatbot?: string; exchanges?: number | null } | null } } };
  expect(updatePayload.item).toMatchObject({ id: quickScenarioId, status: "ACTIVE", declaration: { quickScenario: { chatbot: "CHATGPT", exchanges: 5 } } });
  await expect(page.getByText("Scénario enregistré dans votre espace privé comme activité déclarée.", { exact: true })).toBeVisible();
  const refreshedHistory = await historyRefreshResponse;
  expect(refreshedHistory.status(), "Saving the quick scenario must refresh owner-scoped history.").toBe(200);
  const refreshedPayload = await refreshedHistory.json() as { items: Array<{ id: string; status: string; declaration?: { quickScenario?: { chatbot?: string; exchanges?: number | null } | null } }> };
  expect(refreshedPayload.items.find((row) => row.id === quickScenarioId)).toMatchObject({ id: quickScenarioId, status: "ACTIVE", declaration: { quickScenario: { chatbot: "CHATGPT", exchanges: 5 } } });
  await page.getByRole("tablist", { name: "Méthode d’estimation IA" }).getByRole("tab", { name: "EcoLogits", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Mes déclarations privées" })).toBeVisible();
  item = page.locator(`[data-testid="personal-ai-declaration-row"][data-declaration-id="${quickScenarioId}"]`);
  await expect(item).toBeVisible();
  await expect(item.getByRole("button", { name: "Exclure" })).toBeVisible();
  const exclusionResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/personal-ai/declarations/${quickScenarioId}` && response.request().method() === "PATCH");
  await item.getByRole("button", { name: "Exclure" }).click();
  const excludedResponse = await exclusionResponse;
  expect(excludedResponse.status(), "Excluding the same owner-scoped declaration must succeed.").toBe(200);
  const excludedPayload = await excludedResponse.json() as { item?: { id?: string; status?: string } };
  expect(excludedPayload.item).toMatchObject({ id: quickScenarioId, status: "EXCLUDED" });
  await expect(item).toContainText("Exclue");
  const reactivationResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/personal-ai/declarations/${quickScenarioId}` && response.request().method() === "PATCH");
  await item.getByRole("button", { name: "Réactiver" }).click();
  const reactivated = await reactivationResponse;
  expect(reactivated.status(), "Reactivating the same owner-scoped declaration must succeed.").toBe(200);
  expect(await reactivated.json()).toMatchObject({ item: { id: quickScenarioId, status: "ACTIVE" } });
  await expect(item).toContainText("Active");
  page.once("dialog", (dialog) => dialog.accept());
  const deletionResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/personal-ai/declarations/${quickScenarioId}` && response.request().method() === "DELETE");
  await item.getByRole("button", { name: "Supprimer" }).click();
  expect((await deletionResponse).status(), "Deleting the same owner-scoped declaration must succeed.").toBe(200);
  await expect(page.locator(`[data-testid="personal-ai-declaration-row"][data-declaration-id="${quickScenarioId}"]`)).toHaveCount(0);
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
  const importPanel = await openAggregateProviderImport(page);
  await importPanel.getByLabel("Sélectionner un relevé IA").setInputFiles({
    name: "organization-usage.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(openAiUsageFixture)),
  });
  await expect(page.getByRole("heading", { name: "Aperçu · 1 ligne(s)" })).toBeVisible();
  const importResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/imports" && response.request().method() === "POST");
  await page.getByRole("button", { name: "Confirmer 1 ligne(s)" }).click();
  const importResponse = await importResponsePromise;
  expect(importResponse.status()).toBe(200);
  const savedImports = await importResponse.json() as { items?: Array<{ id?: string }> };
  createdDeclarationIds.push(...(savedImports.items ?? []).flatMap((item) => item.id ? [item.id] : []));
  const importedResult = page.locator('[role="status"]').filter({ hasText: /ligne\(s\) relue\(s\)/ });
  await expect(importedResult).toContainText("1 ligne(s) relue(s)");
  await expect(importedResult).toContainText("entrée 314 159 · sortie 271 828");
  expect(postedBody).not.toContain("organization-usage.json");
  expect(postedBody).not.toContain("prompt");
  expect(JSON.parse(postedBody).rows[0]).toHaveProperty("sourceIdentityHash");
  expect(JSON.parse(postedBody).rows[0]).toHaveProperty("sourceScope");
  expect(postedBody).not.toContain("project-fixture");
  expect(postedBody).not.toContain("key-fixture");
});

test("authenticated personal AI history keeps scientific revisions and independent monthly budgets", async ({ page }) => {
  const draft = {
    provider: "MANUAL", source: "MANUAL", sourceVersion: null,
    provenance: "USER_DECLARED", granularity: "UNKNOWN", periodStartUtc: "2098-01-01T00:00:00.000Z",
    periodEndUtc: "2098-02-01T00:00:00.000Z", modelRaw: null, modelCanonical: null, operator: null,
    execution: "CLOUD", inferenceRegion: null, access: "API", requestCount: 2,
    tokens: { inputTotal: 10000, inputUncached: null, cacheRead: null, cacheWrite: null,
      outputVisible: 100, outputReasoning: null, outputTotal: 100, reasoningRelation: "UNKNOWN" },
    modality: { images: null, audioMinutes: null, videoSeconds: null },
    energy: { kwh: null, boundary: null, evidence: null, averageWatts: null, durationSeconds: null, idleWatts: null },
  };
  const create = await page.request.post("/api/personal-ai/declarations", { data: draft });
  expect(create.status()).toBe(201);
  const saved = await create.json() as { item: { id: string; snapshot: unknown } };
  createdDeclarationIds.push(saved.item.id);

  const revisionKey = "30000000-0000-4000-8000-000000000001";
  const revision = await page.request.post(`/api/personal-ai/declarations/${saved.item.id}/revisions`, { data: { idempotencyKey: revisionKey } });
  expect(revision.status()).toBe(201);
  const retry = await page.request.post(`/api/personal-ai/declarations/${saved.item.id}/revisions`, { data: { idempotencyKey: revisionKey } });
  expect(retry.status()).toBe(201);
  expect((await revision.json()).item.id).toBe((await retry.json()).item.id);
  const revisionsResponse = await page.request.get(`/api/personal-ai/declarations/${saved.item.id}/revisions`, { headers: { "cache-control": "no-store" } });
  expect(revisionsResponse.status()).toBe(200);
  expect((await revisionsResponse.json()).items).toHaveLength(1);
  const stored = await page.request.get("/api/personal-ai/declarations?limit=50&offset=0", { headers: { "cache-control": "no-store" } });
  const storedRow = (await stored.json()).items.find((item: { id: string }) => item.id === saved.item.id);
  expect(storedRow.snapshot).toEqual(saved.item.snapshot);

  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  const historyRow = page.getByTestId("personal-ai-declaration-row").filter({ hasText: "2098-01-01" });
  await expect(historyRow).toBeVisible();
  await historyRow.getByText("Révisions scientifiques append-only").click();
  const revisionAction = historyRow.getByRole("button", { name: "Recalculer selon la méthode actuelle" });
  await expect(revisionAction).toBeEnabled();
  await revisionAction.click();
  await expect(historyRow.getByText("Nouvelle révision scientifique ajoutée. Le snapshot d’origine est conservé.", { exact: true })).toBeVisible();
  const afterUiRevision = await page.request.get(`/api/personal-ai/declarations/${saved.item.id}/revisions`, { headers: { "cache-control": "no-store" } });
  expect((await afterUiRevision.json()).items).toHaveLength(1);

  const initialBudgets = await page.request.get("/api/personal-ai/budgets", { headers: { "cache-control": "no-store" } });
  const existingBudgetMonths = new Set(((await initialBudgets.json()).items as Array<{ month_utc: string }>).map((item) => item.month_utc.slice(0, 4)));
  let year = 2098;
  while (existingBudgetMonths.has(String(year)) && year < 9998) year += 1;
  const testMonth = `${year}-01`;
  createdBudgetMonths.push(testMonth);

  await page.getByLabel("Mois UTC").fill(testMonth);
  const tokenBudget = page.getByRole("group", { name: "Budget de tokens" });
  await tokenBudget.getByLabel("Plafond mensuel").fill("20000");
  await tokenBudget.getByLabel("Activer l’alerte").check();
  await tokenBudget.getByLabel("Seuil (%)").fill("72");
  await expect(tokenBudget.getByLabel("Plafond mensuel")).toHaveValue("20000");
  await expect(tokenBudget.getByLabel("Seuil (%)")).toHaveValue("72");
  const tokenSave = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/budgets" && response.request().method() === "PUT");
  await tokenBudget.getByRole("button", { name: "Enregistrer" }).click();
  expect((await tokenSave).status()).toBe(200);
  const moneyBudget = page.getByRole("group", { name: "Budget monétaire indépendant" });
  await moneyBudget.getByLabel("Plafond").fill("12.50");
  const moneySave = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/budgets" && response.request().method() === "PUT");
  await moneyBudget.getByRole("button", { name: "Enregistrer" }).click();
  expect((await moneySave).status()).toBe(200);
  const budgetsResponse = await page.request.get("/api/personal-ai/budgets", { headers: { "cache-control": "no-store" } });
  const budgetRows = (await budgetsResponse.json()).items;
  expect(Number(budgetRows.find((item: { month_utc: string; metric: string }) => item.month_utc === `${testMonth}-01` && item.metric === "TOKENS")?.target)).toBe(20000);
  expect(Number(budgetRows.find((item: { month_utc: string; metric: string }) => item.month_utc === `${testMonth}-01` && item.metric === "TOKENS")?.alert_percent)).toBe(72);
  expect(budgetRows.find((item: { month_utc: string; metric: string; currency: string | null }) => item.month_utc === `${testMonth}-01` && item.metric === "COST" && item.currency === "EUR")).toBeTruthy();
  expect(Number(budgetRows.find((item: { month_utc: string; metric: string; currency: string | null }) => item.month_utc === `${testMonth}-01` && item.metric === "COST" && item.currency === "EUR")?.target)).toBe(12.5);
  const savedToken = budgetRows.find((item: { month_utc: string; metric: string }) => item.month_utc === `${testMonth}-01` && item.metric === "TOKENS");
  const concurrentUpdate = await page.request.put("/api/personal-ai/budgets", { data: { monthUtc: testMonth, metric: "TOKENS",
    currency: null, target: 21000, alertEnabled: true, alertPercent: 81, expectedRevision: savedToken.revision } });
  expect(concurrentUpdate.status()).toBe(200);
  await tokenBudget.getByLabel("Plafond mensuel").fill("22000");
  await tokenBudget.getByLabel("Seuil (%)").fill("65");
  const staleSave = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/budgets" && response.request().method() === "PUT");
  await tokenBudget.getByRole("button", { name: "Enregistrer" }).click();
  expect((await staleSave).status()).toBe(409);
  await expect(tokenBudget.getByLabel("Plafond mensuel")).toHaveValue("21000");
  await expect(tokenBudget.getByLabel("Seuil (%)")).toHaveValue("81");
  await expect(page.getByText(/Ce budget a changé dans un autre onglet/)).toBeVisible();

  await tokenBudget.getByLabel("Plafond mensuel").fill("23000");
  await tokenBudget.getByLabel("Seuil (%)").fill("66");
  await page.getByLabel("Mois UTC").fill(`${year}-02`);
  await expect(tokenBudget.getByLabel("Plafond mensuel")).toHaveValue("");
  await expect(tokenBudget.getByLabel("Seuil (%)")).toHaveValue("80");
  await page.getByLabel("Mois UTC").fill(testMonth);
  await expect(tokenBudget.getByLabel("Plafond mensuel")).toHaveValue("21000");
  await expect(tokenBudget.getByLabel("Seuil (%)")).toHaveValue("81");
  await moneyBudget.getByLabel("Plafond").fill("17.50");
  await moneyBudget.getByLabel("Devise").fill("USD");
  await expect(moneyBudget.getByLabel("Plafond")).toHaveValue("");
  await moneyBudget.getByLabel("Devise").fill("EUR");
  await expect(moneyBudget.getByLabel("Plafond")).toHaveValue("12.5");

  const deleteResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/budgets" && response.request().method() === "PUT");
  await tokenBudget.getByRole("button", { name: "Retirer" }).click();
  const deletion = await deleteResponse;
  expect(deletion.status()).toBe(200);
  expect(await deletion.json()).toMatchObject({ removed: true, item: { target: null, revision: savedToken.revision + 2 } });
  await expect(tokenBudget.getByText("Aucun budget défini")).toBeVisible();
  await expect(tokenBudget.getByRole("button", { name: "Retirer" })).toHaveCount(0);
  await tokenBudget.getByLabel("Plafond mensuel").fill("23000");
  const recreate = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/personal-ai/budgets" && response.request().method() === "PUT");
  await tokenBudget.getByRole("button", { name: "Enregistrer" }).click();
  expect((await recreate).status()).toBe(200);
  await expect(tokenBudget.getByLabel("Plafond mensuel")).toHaveValue("23000");

  const finalBudgets = await page.request.get("/api/personal-ai/budgets", { headers: { "cache-control": "no-store" } });
  const activeBudgets = ((await finalBudgets.json()).items as Array<{ month_utc: string; metric: "TOKENS" | "COST"; currency: string | null; target: number | null; alert_enabled: boolean; alert_percent: number; revision: number }>).filter((item) => item.month_utc === `${testMonth}-01` && item.target !== null);
  for (const budget of activeBudgets) {
    const cleanup = await page.request.put("/api/personal-ai/budgets", { data: { monthUtc: testMonth, metric: budget.metric,
      currency: budget.currency, target: null, alertEnabled: budget.alert_enabled, alertPercent: budget.alert_percent,
      expectedRevision: budget.revision } });
    expect(cleanup.status()).toBe(200);
  }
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
