import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createRejectedCookieConsentStorageState, dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

// AUTH_SURFACE: PROTECTED_CLERK_CLIENT
// BROWSER_HARNESS: Clerk Development storageState from global setup
// HOST_URL: local http://localhost:3000 only
// PERSISTENCE: persistent report generation and PDF artifact are verified for the owner; public share retrieval uses an isolated context without Clerk session cookies and revocation makes the same link unavailable; fixture-owned Storage objects are verified removed before metadata cleanup

test.setTimeout(120_000);

function ephemeralAdmin() {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Ephemeral Supabase credentials are required for reports E2E.");
  const parsed = new URL(url);
  if (!["127.0.0.1", "localhost"].includes(parsed.hostname)) {
    throw new Error("Reports E2E fixture may only mutate the ephemeral local Supabase lane.");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

async function seedEligibleReportAction(): Promise<string> {
  const ownerId = readClerkWorkerIdentity()?.userId;
  if (!ownerId) throw new Error("The Clerk global setup did not publish the E2E user identity.");
  const client = ephemeralAdmin();
  const id = crypto.randomUUID();
  const today = new Date().toISOString().slice(0, 10);
  const result = await client.from("actions").insert({
    id,
    created_by_clerk_id: ownerId,
    actor_name: "Compte E2E",
    action_date: today,
    location_label: "E2E — Parc de test rapport",
    latitude: 48.8566,
    longitude: 2.3522,
    waste_kg: 12.5,
    cigarette_butts: 150,
    duration_minutes: 60,
    volunteers_count: 5,
    status: "approved",
    published_at: new Date().toISOString(),
    notes: `E2E_FIXTURE:reports-authenticated:v1:${id}`,
    type: "action",
    action_phase: "post_action_complete",
    moderation_visibility: "visible",
  });
  if (result.error) throw new Error(`Unable to seed eligible report action fixture: ${result.error.message}`);
  return id;
}

async function cleanupReportFixtures({
  actionId,
  generationId,
  ownerId,
  quotaDay,
  quotaWasPresent,
}: {
  actionId: string | null;
  generationId: string | null;
  ownerId: string;
  quotaDay: string;
  quotaWasPresent: boolean;
}): Promise<void> {
  const client = ephemeralAdmin();
  if (generationId) {
    const sharesResult = await client.from("report_generation_pdf_shares").delete().eq("generation_id", generationId);
    if (sharesResult.error) throw new Error(`Unable to clean up report shares: ${sharesResult.error.message}`);
    const artifactRows = await client
      .from("report_generation_pdf_artifacts")
      .select("storage_path")
      .eq("generation_id", generationId);
    if (artifactRows.error) throw new Error(`Unable to inspect report PDF fixtures: ${artifactRows.error.message}`);
    const storagePaths = [...new Set((artifactRows.data ?? []).map((artifact) => artifact.storage_path).filter(Boolean))];
    for (const storagePath of storagePaths) {
      const storageResult = await client.storage.from("reports").remove([storagePath]);
      if (storageResult.error) throw new Error(`Unable to clean up report PDF objects: ${storageResult.error.message}`);
      const separator = storagePath.lastIndexOf("/");
      const folder = separator >= 0 ? storagePath.slice(0, separator) : "";
      const fileName = separator >= 0 ? storagePath.slice(separator + 1) : storagePath;
      const remainingObjects = await client.storage.from("reports").list(folder, { search: fileName, limit: 100 });
      if (remainingObjects.error) throw new Error(`Unable to verify report PDF cleanup: ${remainingObjects.error.message}`);
      if ((remainingObjects.data ?? []).some((object) => object.name === fileName)) {
        throw new Error(`Report PDF object remains after cleanup: ${storagePath}`);
      }
    }
    await runLocalPsqlQuery(`begin; set local role postgres; delete from public.report_generation_pdf_artifacts where generation_id = '${generationId.replaceAll("'", "''")}'::uuid; delete from public.report_generations where id = '${generationId.replaceAll("'", "''")}'::uuid; commit;`, { errorLabel: "Unable to clean up report metadata after PDF storage objects" });
  }
  if (!quotaWasPresent) {
    const quotaResult = await client.from("report_generation_daily_quota").delete().eq("user_id", ownerId).eq("quota_day", quotaDay);
    if (quotaResult.error) throw new Error(`Unable to clean up fixture-owned daily report quota: ${quotaResult.error.message}`);
  }
  if (actionId) {
    const actionResult = await client.from("actions").delete().eq("id", actionId);
    if (actionResult.error) throw new Error(`Unable to clean up eligible report action: ${actionResult.error.message}`);
  }
}

async function openReportsGeneration(page: Page): Promise<void> {
  const response = await page.goto("/reports?tab=generation", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await dismissRejectedCookieBanner(page);
  await expect(page.getByTestId("reports-generation")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Générer un rapport d'impact" })).toBeVisible();
}

test("authenticated user reaches reports generation surface", async ({ page }) => {
  await openReportsGeneration(page);
  await expect(page.getByRole("button", { name: "Générer le PDF" })).toBeVisible();
});

test("authenticated user sees the English training simulator without persisting values", async ({ page }) => {
  await page.context().addCookies([{ name: "cleanmymap.locale", value: "en", url: "http://localhost:3000" }]);
  await page.addInitScript(() => {
    localStorage.setItem("cleanmymap.locale", "en");
    localStorage.setItem("cleanmymap.theme", "mixed");
  });
  await page.setViewportSize({ width: 390, height: 844 });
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
  await expect(page.getByRole("heading", { name: /Understanding models/ })).toBeVisible();
  await expect(page.getByText("Gesture capture and robotization", { exact: true })).toBeVisible();
  expect(await page.locator("html").evaluate((element) => element.scrollWidth <= window.innerWidth)).toBe(true);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.locale"))).toBe("en");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.theme"))).toBe("mixed");
  const sourceSummary = page.getByText("Source and limits", { exact: true }).first();
  await sourceSummary.focus();
  await page.keyboard.press("Enter");
  await expect(sourceSummary.locator("xpath=..")).toHaveAttribute("open", "");
  const snapshotApplicationStorage = () => page.evaluate(() => {
    const applicationEntries = (storage: Storage) => Object.fromEntries(
      Object.entries(storage).filter(([key]) => key !== "__clerk_environment"),
    );
    return { local: applicationEntries(localStorage), session: applicationEntries(sessionStorage) };
  });
  const storageBefore = await snapshotApplicationStorage();
  observingSimulation = true;
  await page.getByLabel("Fictional training energy (kWh)").fill("2400");
  await expect(page.getByText(/0.024 kWh\/person\/day/)).toBeVisible();
  const storageAfter = await snapshotApplicationStorage();
  const applicationStorageUnchanged = JSON.stringify(storageAfter) === JSON.stringify(storageBefore);
  expect(applicationStorageUnchanged).toBe(true);
  observingSimulation = false;
  expect(simulationRequests.filter((request) => request.carriesInput)).toEqual([]);
  expect(simulationRequests.filter((request) => request.sameOriginWrite)).toEqual([]);
});

test("generates, consults, shares and revokes a report in ephemeral Supabase", async ({ page, browser }) => {
  test.skip(
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral",
    "Persistent report generation and revocable sharing run only in the authorized ephemeral Supabase lane.",
  );

  const ownerId = readClerkWorkerIdentity()?.userId;
  if (!ownerId) throw new Error("The Clerk global setup did not publish the E2E user identity.");
  const quotaDay = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
  const client = ephemeralAdmin();
  const preexistingQuota = await client.from("report_generation_daily_quota").select("user_id").eq("user_id", ownerId).eq("quota_day", quotaDay).maybeSingle();
  if (preexistingQuota.error) throw new Error(`Unable to inspect report quota fixture scope: ${preexistingQuota.error.message}`);
  const quotaWasPresent = Boolean(preexistingQuota.data);
  let actionId: string | null = null;
  let generationId: string | null = null;
  let shareId: string | null = null;
  let anonymousContext: BrowserContext | null = null;
  let primaryError: unknown;

  try {
    actionId = await seedEligibleReportAction();
    await openReportsGeneration(page);
    const generatePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/reports/generations",
    );
    await page.getByRole("button", { name: "Générer le PDF" }).click();
    const generateResponse = await generatePromise;
    expect(generateResponse.status()).toBe(200);
    const generateBody = (await generateResponse.json()) as {
      item?: { id?: string };
      payload?: unknown;
      filename?: string;
    };
    expect(generateBody.item?.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(generateBody.payload).toBeTruthy();
    expect(generateBody.filename).toBeTruthy();
    generationId = generateBody.item!.id!;

    const detailResponse = await page.request.get(`/api/reports/generations/${encodeURIComponent(generationId)}`);
    expect(detailResponse.status()).toBe(200);

    const pdfResponse = await page.request.get(`/api/reports/generations/${encodeURIComponent(generationId)}/pdf?theme=impact`);
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()["content-type"]).toContain("application/pdf");
    const deliveredPdfBytes = await pdfResponse.body();
    expect(deliveredPdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const shareResponse = await page.request.post(`/api/reports/generations/${encodeURIComponent(generationId)}/share`, {
      data: { theme: "impact", expiresInSeconds: 3600 },
    });
    expect(shareResponse.status()).toBe(201);
    const shareBody = (await shareResponse.json()) as { share?: { id?: string }; shareUrl?: string };
    shareId = shareBody.share?.id ?? null;
    expect(shareId).toBeTruthy();
    expect(shareBody.shareUrl).toBeTruthy();

    const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
    anonymousContext = await browser.newContext({
      storageState: createRejectedCookieConsentStorageState(baseURL),
    });
    const anonymousCookieNames = (await anonymousContext.cookies(baseURL)).map(({ name }) => name);
    expect(anonymousCookieNames.some((name) => /^(__session|__client_uat|clerk_)/i.test(name))).toBe(false);
    const sharedBeforeRevoke = await anonymousContext.request.get(shareBody.shareUrl!);
    expect(sharedBeforeRevoke.status()).toBe(200);
    expect(sharedBeforeRevoke.headers()["content-type"]).toContain("application/pdf");
    const sharedPdfBytes = await sharedBeforeRevoke.body();
    expect(sharedPdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const revokeResponse = await page.request.delete(
      `/api/reports/generations/${encodeURIComponent(generationId)}/share/${encodeURIComponent(shareId!)}`,
    );
    expect(revokeResponse.status()).toBe(200);
    shareId = null;

    const sharedAfterRevoke = await anonymousContext.request.get(shareBody.shareUrl!);
    expect(sharedAfterRevoke.status()).toBe(404);
  } catch (error) {
    primaryError = error;
  } finally {
    const cleanupErrors: unknown[] = [];
    if (anonymousContext) {
      try {
        await anonymousContext.close();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (generationId && shareId) {
      try {
        const revokeCleanup = await page.request.delete(
          `/api/reports/generations/${encodeURIComponent(generationId)}/share/${encodeURIComponent(shareId)}`,
        );
        if (!revokeCleanup.ok()) {
          cleanupErrors.push(new Error(`Report share revocation cleanup returned HTTP ${revokeCleanup.status()}.`));
        }
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    try {
      await cleanupReportFixtures({ actionId, generationId, ownerId, quotaDay, quotaWasPresent });
    } catch (error) {
      cleanupErrors.push(error);
    }
    if (primaryError && cleanupErrors.length > 0) {
      throw new AggregateError([primaryError, ...cleanupErrors], "Reports E2E scenario and cleanup failed.");
    }
    if (primaryError) throw primaryError;
    if (cleanupErrors.length > 0) {
      throw cleanupErrors.length === 1
        ? cleanupErrors[0]
        : new AggregateError(cleanupErrors, "Reports E2E cleanup failed.");
    }
  }
});
