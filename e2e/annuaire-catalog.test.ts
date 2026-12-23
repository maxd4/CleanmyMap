import { expect, test } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";
import { assertWcag22Aa } from "./accessibility-axe";
async function openCatalogue(page:import("@playwright/test").Page,width:number,height:number){
  await page.setViewportSize({width,height});
  await page.goto("/sections/annuaire");
  await dismissRejectedCookieBanner(page);
  const annuaireTab = page.getByRole("tab", { name: "Annuaire", exact: true });
  await expect(async () => {
    await annuaireTab.click();
    await expect(annuaireTab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  return page.getByTestId("annuaire-catalog");
}
test("desktop: one searchable catalogue, featured filter and canonical public profile",async({page}, testInfo)=>{
  const catalog=await openCatalogue(page,1440,900);
  await expect(catalog.getByRole("searchbox")).toBeVisible();
  await expect(catalog.locator("[data-catalog-key]").first()).toBeVisible();
  await expect(page.locator("#annuaire-panel-network canvas")).toHaveCount(0);
  await catalog.getByRole("button",{name:"À la une",exact:true}).click();
  await expect(catalog.locator("[data-catalog-key]").first()).toContainText("À la une");
  await catalog.getByRole("button",{name:"Toutes",exact:true}).click();
  await catalog.getByRole("searchbox").fill("Syctom");
  const row=catalog.locator('[data-catalog-key="network:collectivite-syctom"]');
  await expect(row).toHaveCount(1);
  await row.getByRole("button",{name:"Consulter la fiche"}).click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("Syctom");
  await assertWcag22Aa(page, testInfo, "public directory profile dialog open");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await row.getByRole("button",{name:/Voir dans les services publics/}).click();
  await expect(page.getByRole("tab",{name:"Services publics"})).toHaveAttribute("aria-selected","true");
  await expect(page.getByTestId("public-cleanliness-organization").locator("aside h3")).toContainText("Syctom");
});
test("keeps the filtered actor selected while switching Annuaire tabs", async ({ page }) => {
  const catalog = await openCatalogue(page, 1440, 900);
  const search = catalog.getByRole("searchbox");
  await search.fill("CKFD");
  const row = catalog.locator('[data-catalog-key="directory:operator-ckfd"]');
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /Explorer le réseau de/ }).click();

  const mapTab = page.getByRole("tab", { name: "Carte & réseau", exact: true });
  await expect(mapTab).toHaveAttribute("aria-selected", "true");
  const mapPanel = page.locator("#annuaire-panel-map");
  await expect(mapPanel.getByRole("searchbox")).toHaveValue("CKFD");
  await expect(mapPanel.locator('ul[aria-label="Résultats de l\'annuaire"] button[aria-pressed="true"]')).toContainText("CKFD");
  await expect(mapPanel.getByRole("complementary", { name: "Fiche détaillée de la structure" })).toContainText("CKFD");

  await page.getByRole("tab", { name: "Services publics", exact: true }).click();
  await mapTab.click();
  await expect(mapPanel.getByRole("searchbox")).toHaveValue("CKFD");
  await expect(mapPanel.locator('ul[aria-label="Résultats de l\'annuaire"] button[aria-pressed="true"]')).toContainText("CKFD");
  await expect(mapPanel.getByRole("complementary", { name: "Fiche détaillée de la structure" })).toContainText("CKFD");
});
test("mobile: compact list and empty-state reset",async({page})=>{
  const catalog=await openCatalogue(page,390,844);
  await catalog.getByRole("button",{name:"Liste",exact:true}).click();
  await expect(catalog.getByRole("button",{name:"Liste",exact:true})).toHaveAttribute("aria-pressed","true");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  await catalog.getByRole("searchbox").fill("zzzz-introuvable-123456");
  await expect(catalog.locator("[data-catalog-key]")).toHaveCount(0);
  await catalog.getByRole("button",{name:"Réinitialiser",exact:true}).click();
  await expect(catalog.locator("[data-catalog-key]").first()).toBeVisible();
});
