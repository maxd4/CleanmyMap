import { clerk } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  assertGroupJoinFixtureIsPresent,
  GROUP_JOIN_FIXTURE_ID,
} from "./fixtures/group-join-fixture";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

const FIXTURE_LABEL = "E2E — Place de test locale";
const SHARE_MESSAGE = `E2E_FIXTURE:action-sharing:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function signIn(page: Page): Promise<void> {
  const email = readClerkWorkerIdentity()?.email;
  if (!email) throw new Error("The official Clerk E2E user email was not provisioned.");
  await clerk.signIn({ page, emailAddress: email });
  await page.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));
}

async function dismissCookieConsent(page: Page): Promise<void> {
  await dismissRejectedCookieBanner(page);
}

test.describe("published future action manual sharing", () => {
  test.setTimeout(60000);

  test("shares externally, then opens and joins through canonical action flow", async ({ page }) => {
    await assertGroupJoinFixtureIsPresent();
    await page.goto("/");
    await signIn(page);
    await page.goto("/sections/rejoindre-un-formulaire");
    await dismissCookieConsent(page);

    const publicActionResponse = await page.request.get(`/api/actions/${GROUP_JOIN_FIXTURE_ID}/public`);
    expect(publicActionResponse.status()).toBe(200);
    expect(publicActionResponse.headers()["cache-control"]).toContain("no-store");
    const publicActionPayload = await publicActionResponse.json();
    expect(publicActionPayload.reference).toMatchObject({
      id: GROUP_JOIN_FIXTURE_ID,
      locationLabel: FIXTURE_LABEL,
    });
    expect(publicActionPayload.reference).not.toHaveProperty("createdByClerkId");
    expect(publicActionPayload.reference).not.toHaveProperty("preparationData");
    expect(publicActionPayload.reference).not.toHaveProperty("wasteKg");

    const actionCard = page.getByRole("article").filter({ hasText: FIXTURE_LABEL });
    await expect(actionCard).toBeVisible();
    const shareButton = actionCard.getByRole("button", { name: "Partager dans la messagerie" });
    await expect(shareButton).toBeVisible();
    await shareButton.click();

    const dialog = page.getByRole("dialog", { name: "Partager une invitation" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Communauté globale")).toBeVisible();
    await dialog.getByRole("button", { name: "Prévisualiser" }).click();
    await expect(dialog.getByText("La carte sera résolue depuis l’action courante.")).toBeVisible();

    const messageField = dialog.getByRole("textbox", { name: "Message accompagnant le partage" });
    await messageField.fill(SHARE_MESSAGE);
    const responsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/chat",
    );
    await dialog.getByRole("button", { name: "Confirmer le partage" }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(201);
    const responseBody = await response.json();
    expect(responseBody.message.action_id).toBe(GROUP_JOIN_FIXTURE_ID);
    expect(responseBody.message.content).toBe(SHARE_MESSAGE);
    const sharedMessageId = responseBody.message.id;
    expect(typeof sharedMessageId).toBe("string");

    await dialog.getByRole("button", { name: "Fermer", exact: true }).click();
    await page.goto("/sections/messagerie?tab=discussions&channel=community");
    const sharedMessageContainer = page.locator(`[data-chat-message-id="${sharedMessageId}"]`);
    await expect(sharedMessageContainer).toBeVisible();
    await expect(sharedMessageContainer.getByText(SHARE_MESSAGE, { exact: true })).toBeVisible();
    const sharedCard = sharedMessageContainer
      .getByRole("article")
      .filter({ hasText: "Action partagée" });
    await expect(sharedCard.getByRole("heading", { name: FIXTURE_LABEL })).toBeVisible();
    const openActionLink = sharedCard.getByRole("link", { name: "Ouvrir l’action" });
    await expect(openActionLink).toHaveAttribute(
      "href",
      `/actions/map?actionId=${GROUP_JOIN_FIXTURE_ID}`,
    );
    await openActionLink.click();
    await expect(page).toHaveURL(new RegExp(`/actions/map\\?actionId=${GROUP_JOIN_FIXTURE_ID}$`));

    await page.goto("/sections/messagerie?tab=discussions&channel=community");
    const rereadSharedMessageContainer = page.locator(`[data-chat-message-id="${sharedMessageId}"]`);
    await expect(rereadSharedMessageContainer).toBeVisible({ timeout: 15_000 });
    await expect(rereadSharedMessageContainer.getByText(SHARE_MESSAGE, { exact: true })).toBeVisible();
    const rereadSharedCard = rereadSharedMessageContainer
      .getByRole("article")
      .filter({ hasText: "Action partagée" });
    const joinActionLink = rereadSharedCard.getByRole("link", { name: "Rejoindre l’action" });
    await expect(joinActionLink).toHaveAttribute(
      "href",
      `/sections/rejoindre-une-action?actionId=${GROUP_JOIN_FIXTURE_ID}`,
    );
    await joinActionLink.click();
    await expect(page).toHaveURL(new RegExp(`/sections/rejoindre-une-action\\?actionId=${GROUP_JOIN_FIXTURE_ID}$`));
  });
});
