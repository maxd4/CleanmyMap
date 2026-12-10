import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

// AUTH_SURFACE: PROTECTED_CLERK_CLIENT
// BROWSER_HARNESS: Clerk Development storageState from global setup
// HOST_URL: local http://localhost:3000 only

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

async function cleanupEligibleReportAction(actionId: string): Promise<void> {
  const client = ephemeralAdmin();
  await client.from("actions").delete().eq("id", actionId);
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

test("generates, consults, shares and revokes a report in ephemeral Supabase", async ({ page }) => {
  test.skip(
    process.env.CMM_SUPABASE_TEST_ENVIRONMENT !== "ephemeral",
    "Persistent report generation and revocable sharing run only in the authorized ephemeral Supabase lane.",
  );

  const actionId = await seedEligibleReportAction();
  await openReportsGeneration(page);
  let generationId: string | null = null;
  let shareId: string | null = null;

  try {
    const generatePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/reports/generations",
    );
    await page.getByRole("button", { name: "Générer le PDF" }).click();
    const generateResponse = await generatePromise;
    expect(generateResponse.status()).toBe(200);
    const generateBody = (await generateResponse.json()) as { item?: { id?: string }; generationId?: string; generation?: { id?: string }; id?: string };
    generationId = generateBody.item?.id ?? generateBody.generationId ?? generateBody.generation?.id ?? generateBody.id ?? null;
    expect(generationId).toBeTruthy();

    const detailResponse = await page.request.get(`/api/reports/generations/${encodeURIComponent(generationId!)}`);
    expect(detailResponse.status()).toBe(200);

    const pdfResponse = await page.request.get(`/api/reports/generations/${encodeURIComponent(generationId!)}/pdf?theme=impact`);
    expect(pdfResponse.status()).toBe(200);

    const shareResponse = await page.request.post(`/api/reports/generations/${encodeURIComponent(generationId!)}/share`, {
      data: { theme: "impact", expiresInSeconds: 3600 },
    });
    expect(shareResponse.status()).toBe(201);
    const shareBody = (await shareResponse.json()) as { share?: { id?: string }; shareUrl?: string };
    shareId = shareBody.share?.id ?? null;
    expect(shareId).toBeTruthy();
    expect(shareBody.shareUrl).toBeTruthy();

    const token = new URL(shareBody.shareUrl!).pathname.split("/").pop();
    expect(token).toBeTruthy();
    const sharedBeforeRevoke = await page.request.get(`/api/reports/shared/${encodeURIComponent(token!)}`);
    expect(sharedBeforeRevoke.status()).toBe(200);

    const revokeResponse = await page.request.delete(
      `/api/reports/generations/${encodeURIComponent(generationId!)}/share/${encodeURIComponent(shareId!)}`,
    );
    expect(revokeResponse.status()).toBe(200);
    shareId = null;

    const sharedAfterRevoke = await page.request.get(`/api/reports/shared/${encodeURIComponent(token!)}`);
    expect([404, 410]).toContain(sharedAfterRevoke.status());
  } finally {
    if (generationId && shareId) {
      await page.request.delete(
        `/api/reports/generations/${encodeURIComponent(generationId)}/share/${encodeURIComponent(shareId)}`,
      ).catch(() => undefined);
    }
    if (generationId) {
      await page.request.delete(`/api/reports/generations/${encodeURIComponent(generationId)}`).catch(() => undefined);
    }
    await cleanupEligibleReportAction(actionId).catch(() => undefined);
  }
});
