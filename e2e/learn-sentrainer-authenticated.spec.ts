import { clerk } from "@clerk/testing/playwright";
import { expect, test } from "@playwright/test";
import { readClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

test("individual authenticated quiz records and reloads real personal progress", async ({ page }) => {
  test.setTimeout(120_000);
  const email = readClerkWorkerIdentity()?.email;
  if (!email) throw new Error("The official Clerk Development E2E user was not provisioned.");

  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.waitForFunction(() => Boolean(window.Clerk?.user && window.Clerk?.session));
  await page.goto("/learn/sentrainer", { waitUntil: "domcontentloaded" });
  const refuseCookies = page.getByRole("button", { name: "Tout refuser" });
  await refuseCookies.waitFor({ state: "visible", timeout: 5_000 }).catch(() => undefined);
  if (await refuseCookies.isVisible().catch(() => false)) await refuseCookies.click();

  await expect(page.getByRole("tab", { name: "Ma progression" })).toBeVisible();
  await page.getByRole("tab", { name: "Ma progression" }).click();
  await expect(page.getByText("Aucune session individuelle terminée")).toBeVisible();
  await page.getByRole("tab", { name: "Quiz individuel" }).click();
  await page.getByRole("button", { name: "Choisir Mixte" }).click();

  await expect(page.getByRole("progressbar")).toBeVisible({ timeout: 30_000 });
  for (let step = 0; step < 30; step += 1) {
    const summary = page.getByText("Bilan de session", { exact: true });
    if (await summary.isVisible().catch(() => false)) break;

    const choices = page.locator('button[aria-pressed="false"]');
    if (await choices.count()) {
      await choices.first().click();
    } else {
      await page.getByRole("button", { name: "Révéler la bonne réponse" }).click();
    }
    await page.getByRole("button", { name: "Vérifier la réponse" }).click();
    await expect(page.getByText("Feedback immédiat", { exact: true })).toBeVisible();

    const next = page.getByRole("button", { name: "Question suivante" });
    if (await next.isVisible().catch(() => false)) {
      await next.click();
    } else {
      await page.getByRole("button", { name: "Voir le bilan" }).click();
    }
  }

  await expect(page.getByText("Bilan de session", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => {
    const raw = localStorage.getItem("cleanmymap.quiz.personal-progress");
    if (!raw) return 0;
    const state = JSON.parse(raw) as { modes?: { mixte?: { sessions?: number } } };
    return state.modes?.mixte?.sessions ?? 0;
  })).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Recommencer" }).first().click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Ma progression" }).click();
  await expect(page.getByText("Progression récente", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Niveau par mode", { exact: true })).toBeVisible();
});
