import { clerk } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";
import {
  cleanupRouteReferenceActionFixture,
  createRouteReferenceActionFixture,
  seedRouteReferenceCleanupFixture,
} from "./fixtures/route-reference-fixture";

async function signIn(page: import("@playwright/test").Page) {
  const email = readClerkWorkerIdentity()?.email;
  if (!email) throw new Error("The official Clerk E2E user email was not provisioned.");
  await page.context().addCookies([{ name: "cleanmymap.locale", value: "fr", url: "http://localhost:3000" }]);
  await page.addInitScript(() => localStorage.setItem("cleanmymap.locale", "fr"));
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));
}

test("private route-reference images recover at 390 and 430 pixels", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  page.on("dialog", (dialog) => dialog.accept());

  const actionId = await createRouteReferenceActionFixture();
  try {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto(`/actions/new?section=preparer&actionId=${actionId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("action-creation-shell")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("action-creation-shell")).toHaveAttribute("data-workflow-section", "preparer", { timeout: 15_000 });
      await expect(page.getByText("Reprise de l'action en cours…")).toHaveCount(0, { timeout: 30_000 });
      await expect(page.getByTestId("action-before-persistence-status")).toHaveAttribute("data-persistence-status", "account", { timeout: 30_000 });
      await expect(page.getByTestId("action-creation-shell")).toHaveAttribute("data-workflow-section", "preparer", { timeout: 15_000 });
      const plannedRoutePanel = page.getByRole("region", { name: "Itinéraire facultatif" });
      await expect(plannedRoutePanel).toBeVisible();
      const imageMethod = plannedRoutePanel.getByRole("group", { name: "Méthode de saisie · Parcours prévu", exact: true });
      await imageMethod.getByRole("button", { name: "Ajouter une image", exact: true }).click();
      const imagePanel = plannedRoutePanel.getByRole("region", { name: "Image de référence privée" });
      const openImageButton = imagePanel.getByRole("button", { name: "Ajouter une image", exact: true });
      await expect(openImageButton).toBeVisible({ timeout: 30_000 });
      await openImageButton.click({ timeout: 15_000 });
      await expect(page.getByRole("heading", { name: "Image de référence privée" })).toBeVisible();
      const fileInput = page.getByLabel("Choisir une image de référence du parcours");
      const intentPromise = page.waitForResponse((response) =>
        response.request().method() === "POST"
        && new URL(response.url()).pathname === `/api/actions/${actionId}/media/intents`,
      );
      const finalizePromise = page.waitForResponse((response) =>
        response.request().method() === "POST"
        && new URL(response.url()).pathname.endsWith("/finalize")
        && new URL(response.url()).pathname.includes(`/api/actions/${actionId}/media/`),
      );
      await fileInput.setInputFiles({
        name: "première-image.png",
        mimeType: "image/png",
        buffer: await (await import("node:fs/promises")).readFile("e2e/fixtures/signalement-upload.png"),
      });
      const intentResponse = await intentPromise;
      expect(intentResponse.status()).toBe(201);
      const finalizeResponse = await finalizePromise;
      expect(finalizeResponse.status()).toBe(200);
      await expect(page.getByText("première-image.png")).toBeVisible({ timeout: 15_000 });
      await expect(imagePanel.getByRole("button", { name: "Remplacer l’image", exact: true })).toBeVisible({ timeout: 15_000 });

      let failCleanup = true;
      await page.route(`**/api/actions/${actionId}/media/intents`, async (route) => {
        if (failCleanup && route.request().method() === "POST" && route.request().postDataJSON()?.operation === "remove_route_reference") {
          failCleanup = false;
          await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Échec Storage simulé." }) });
          return;
        }
        await route.continue();
      });
      await fileInput.setInputFiles({
        name: "remplacement.png",
        mimeType: "image/png",
        buffer: await (await import("node:fs/promises")).readFile("e2e/fixtures/signalement-upload.png"),
      });
      await expect(imagePanel.getByRole("alert")).toContainText("Échec Storage simulé.", { timeout: 15_000 });
      await expect(page.getByText("première-image.png")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("remplacement.png")).toBeVisible({ timeout: 15_000 });

      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("action-before-persistence-status")).toHaveAttribute("data-persistence-status", /^(account|unsaved)$/, { timeout: 30_000 });
      const restoredRoutePanel = page.getByRole("region", { name: "Itinéraire facultatif" });
      const restoredImageMethod = restoredRoutePanel.getByRole("group", { name: "Méthode de saisie · Parcours prévu", exact: true });
      await restoredImageMethod.getByRole("button", { name: "Ajouter une image", exact: true }).click();
      const restoredImagePanel = restoredRoutePanel.getByRole("region", { name: "Image de référence privée" });
      await expect(page.getByText("première-image.png")).toBeVisible({ timeout: 15_000 });
      await expect(restoredImagePanel.getByRole("button", { name: "Remplacer l’image", exact: true })).toBeVisible({ timeout: 15_000 });
      const priorCard = page.locator("div.rounded-xl").filter({ hasText: "première-image.png" });
      const deleteResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST"
        && new URL(response.url()).pathname === `/api/actions/${actionId}/media/intents`
        && response.request().postDataJSON()?.operation === "remove_route_reference",
      );
      await priorCard.getByRole("button", { name: "Supprimer" }).click();
      const deleteResponse = await deleteResponsePromise;
      expect(deleteResponse.status()).toBe(200);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("action-before-persistence-status")).toHaveAttribute("data-persistence-status", /^(account|unsaved)$/, { timeout: 30_000 });
      const postDeleteRoutePanel = page.getByRole("region", { name: "Itinéraire facultatif" });
      const postDeleteImageMethod = postDeleteRoutePanel.getByRole("group", { name: "Méthode de saisie · Parcours prévu", exact: true });
      await postDeleteImageMethod.getByRole("button", { name: "Ajouter une image", exact: true }).click();
      const postDeleteImagePanel = postDeleteRoutePanel.getByRole("region", { name: "Image de référence privée" });
      await expect(postDeleteImagePanel.getByText("première-image.png")).toHaveCount(0, { timeout: 15_000 });
      await expect(postDeleteImagePanel.getByText("remplacement.png")).toBeVisible({ timeout: 15_000 });

      const cleanupPath = `${actionId}/${crypto.randomUUID()}.png`;
      await seedRouteReferenceCleanupFixture(actionId, cleanupPath);
      for (const width of [390, 430]) {
        await page.setViewportSize({ width, height: 900 });
        await page.reload({ waitUntil: "domcontentloaded" });
        await expect(page.getByTestId("action-before-persistence-status")).toHaveAttribute("data-persistence-status", /^(account|unsaved)$/, { timeout: 30_000 });
        const responsiveRoutePanel = page.getByRole("region", { name: "Itinéraire facultatif" });
        const responsiveImageMethod = responsiveRoutePanel.getByRole("group", { name: "Méthode de saisie · Parcours prévu", exact: true });
        const mediaListResponsePromise = page.waitForResponse((response) =>
          response.request().method() === "GET"
          && new URL(response.url()).pathname === `/api/actions/${actionId}/media`
          && new URL(response.url()).searchParams.get("purpose") === "route_reference",
        );
        await responsiveImageMethod.getByRole("button", { name: "Ajouter une image", exact: true }).click();
        const mediaListResponse = await mediaListResponsePromise;
        expect(mediaListResponse.status()).toBe(200);
        const mediaList = await mediaListResponse.json() as { items?: Array<{ originalName?: string }> };
        const mediaNames = mediaList.items?.map((item) => item.originalName) ?? [];
        const responsiveImagePanel = responsiveRoutePanel.getByRole("region", { name: "Image de référence privée" });
        await expect(page.getByText("remplacement.png")).toBeVisible({ timeout: 15_000 });
        await expect(responsiveImagePanel.getByRole("button", { name: "Remplacer l’image", exact: true })).toBeVisible({ timeout: 15_000 });
        if (width === 390) {
          expect(mediaNames).toContain("nettoyage-à-reprendre.png");
          await expect(page.getByText("nettoyage-à-reprendre.png")).toBeVisible({ timeout: 15_000 });
          await page.getByRole("button", { name: "Réessayer le nettoyage" }).click();
          await expect(page.getByText("nettoyage-à-reprendre.png")).toHaveCount(0, { timeout: 15_000 });
        } else {
          expect(mediaNames).not.toContain("nettoyage-à-reprendre.png");
          await expect(page.getByText("nettoyage-à-reprendre.png")).toHaveCount(0);
        }
      }
    } finally {
      try {
        if (!page.isClosed()) await page.unrouteAll({ behavior: "ignoreErrors" });
      } finally {
        await cleanupRouteReferenceActionFixture(actionId);
      }
    }
});
