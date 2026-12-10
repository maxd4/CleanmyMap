import { expect, test, type Page } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";

// AUTH_SURFACE: PROTECTED_CLERK_CLIENT
// BROWSER_HARNESS: Clerk Development storageState from global setup
// HOST_URL: local http://localhost:3000 only

test.setTimeout(120_000);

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

  await openReportsGeneration(page);
  let generationId: string | null = null;
  let shareId: string | null = null;

  try {
    const generatePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/reports/generations",
    );
    await page.getByRole("button", { name: "Générer le PDF" }).click();
    const generateResponse = await generatePromise;
    expect(generateResponse.status()).toBe(201);
    const generateBody = (await generateResponse.json()) as { generation?: { id?: string }; id?: string };
    generationId = generateBody.generation?.id ?? generateBody.id ?? null;
    expect(generationId).toBeTruthy();

    const detailResponse = await page.request.get(`/api/reports/generations/${encodeURIComponent(generationId!)}`);
    expect(detailResponse.status()).toBe(200);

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
  }
});
