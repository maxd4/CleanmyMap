import { expect, test } from "@playwright/test";
import { dismissRejectedCookieBanner } from "./browser-validation-consent.mjs";

const openAiUsageFixture = {
  object: "page", data: [{ object: "bucket", start_time: 1730419200, end_time: 1730505600, results: [{
    input_tokens: 1000, input_cached_tokens: 400, input_cache_write_tokens: 100, input_uncached_tokens: 500,
    output_tokens: 500, num_model_requests: 5, model: null, project_id: "project-fixture", api_key_id: "key-fixture",
  }] }], has_more: false, next_page: null,
};

function textualInvoicePdf(): Buffer {
  const stream = "BT /F1 12 Tf 72 720 Td (Invoice Total EUR 34.20) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(body)); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xrefOffset = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(body, "ascii");
}

async function openAiMethodologySection(page: import("@playwright/test").Page) {
  await page.goto("/methodologie");
  await dismissRejectedCookieBanner(page);
  await page.getByRole("tab", { name: "Cartographie & Impact", exact: true }).click();
  await page.locator('[data-methodology-route-id="methodologie"] summary').first().click();
  await expect(page.getByRole("link", { name: "Déclarer et estimer mon usage IA" })).toHaveAttribute("href", "/reports?tab=empreinte-ia");
}

async function openCleanMyMapImport(page: import("@playwright/test").Page) {
  await page.getByRole("tablist", { name: /AI estimation method|Méthode d’estimation IA/ }).getByRole("tab", { name: "CleanMyMap", exact: true }).click();
  const quality = page.getByRole("tablist", { name: /Token data quality|Qualité des données de tokens/ });
  await quality.getByRole("tab", { name: /2\. Aggregate reports|2\. Relevés agrégés/ }).click();
  await page.getByRole("tablist", { name: /Report source|Source du relevé/ }).getByRole("tab", { name: /API \/ CSV \/ invoice|API \/ CSV \/ facture/ }).click();
}

test("anonymous methodology page qualifies regional AI scenarios", async ({ page }) => {
  await openAiMethodologySection(page);
  await page.getByLabel("Modèle et version du référentiel canonique").selectOption("openai/gpt-6-luna");
  await page.getByLabel("Volume total de tokens").fill("15000000000");
  await page.getByLabel("Niveau natif de raisonnement").selectOption("high");
  await expect(page.getByLabel("Profil représentatif")).toHaveValue("U2");
  const footprintResults = page.getByRole("region", { name: "Empreinte environnementale de votre utilisation de l’IA" });
  await expect(footprintResults.getByRole("columnheader", { name: "Bas" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Empreinte environnementale de votre utilisation de l’IA" })).toBeVisible();
  await expect(footprintResults.getByRole("cell").filter({ hasText: "EcoLogits sur architecture estimée" }).first()).toBeVisible();
  await expect(footprintResults.getByRole("cell").filter({ hasText: "Repli générique CleanMyMap" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Objectifs illustratifs de collecte de déchets et de mégots" })).toBeVisible();
  const modelSelection = page.getByLabel("Modèle et version du référentiel canonique");
  await modelSelection.selectOption("qwen/qwen3.8-27b");
  await expect(footprintResults.getByRole("cell").filter({ hasText: "EcoLogits sur architecture documentée" }).first()).toBeVisible();
  await modelSelection.selectOption("");
  await expect(footprintResults.getByRole("cell").filter({ hasText: "Repli générique CleanMyMap" }).first()).toBeVisible();
});

test("anonymous collection planning modes expose current controls and assumptions", async ({ page }) => {
  await openAiMethodologySection(page);
  await page.getByLabel("Modèle et version du référentiel canonique").selectOption("openai/gpt-6-luna");
  await page.getByLabel("Volume total de tokens").fill("15000000000");
  await page.getByLabel("Niveau natif de raisonnement").selectOption("high");
  await expect(page.getByLabel("Profil représentatif")).toHaveValue("U2");
  await page.setViewportSize({ width: 375, height: 812 });
  for (const label of ["Plastique (basic_ppe_ok)", "Métal (basic_ppe_with_care)", "Verre (basic_ppe_with_care)", "Confirmer que le flux verre", "Déchet résiduel mélangé (basic_ppe_with_care)"]) {
    const checkbox = page.getByLabel(label, { exact: label !== "Confirmer que le flux verre" });
    await checkbox.evaluate((element) => element.scrollIntoView({ block: "center", inline: "nearest" }));
    await checkbox.check();
    await expect(checkbox).toBeChecked();
  }
  const planningMode = page.locator('select[aria-label="Mode de planification"]');
  await expect(planningMode.locator("option")).toHaveCount(4);
  await planningMode.selectOption("local");
  await expect(page.getByText("Priorité locale déclarée, sans score de toxicité")).toBeVisible();
  await planningMode.selectOption("custom");
  const buttShareInput = page.getByLabel("Part orientée vers la filière spécialisée acceptant les mégots (%)");
  await expect(buttShareInput).toBeVisible();
  await buttShareInput.fill("25");
  await expect(buttShareInput).toHaveValue("25");
  await planningMode.selectOption("effort");
  await planningMode.selectOption("budget");
  await expect(page.getByText("Saisissez un plafond horaire pour calculer ce mode.")).toBeVisible();
  await planningMode.selectOption("effort");
  await expect(page.getByText(/Position choisie/)).toBeVisible();
  await expect(page.locator("p").filter({ hasText: "Les objectifs de collecte reposent sur des hypothèses élaborées par GPT-6.2 Sol" }).first()).toBeVisible();
  const assumptionsDisclosure = page.locator("summary").filter({ hasText: "Hypothèses et méthode de calcul" }).last();
  await assumptionsDisclosure.evaluate((element) => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
  await assumptionsDisclosure.click();
  await expect(page.getByText("Time allocation to butts percent")).toBeVisible();
  await expect(page.getByText("Eau indépendante")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("anonymous user calculates a qualified AI footprint without private writes", async ({ page }) => {
  let privateApiCalls = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/personal-ai/declarations")) privateApiCalls += 1;
  });
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await expect(page.getByRole("heading", { name: "Mon empreinte IA" })).toBeVisible();
  await page.getByLabel("Tokens d’entrée déclarés").fill("30000");
  await page.getByLabel("Tokens de sortie visibles").fill("3000");
  const calculateButton = page.getByRole("button", { name: "Calculer", exact: true });
  await calculateButton.evaluate((element) => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
  await calculateButton.click();
  await expect(page.getByRole("heading", { name: "Résultats qualifiés" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Empreinte environnementale de votre utilisation de l’IA" })).toBeVisible();
  await page.getByText("Données avancées, multimodalité et énergie", { exact: true }).click();
  await expect(page.getByText(/Qualité des données/)).toBeVisible();
  await expect(page.getByText(/aucune compensation carbone ou hydrique/i)).toBeVisible();
  await expect(page.getByRole("link", { name: "Connectez-vous pour enregistrer cette déclaration" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enregistrer dans mon espace privé" })).toHaveCount(0);
  expect(privateApiCalls).toBe(0);
});

test("per-request CleanMyMap import stays local and follows the synchronized FR/EN preference", async ({ page }) => {
  const personalAiRequests: string[] = [];
  page.on("request", request => { if (request.url().includes("/api/personal-ai/")) personalAiRequests.push(request.url()); });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/reports?tab=empreinte-ia", { waitUntil: "domcontentloaded" });
  await dismissRejectedCookieBanner(page);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");

  const openPreferences = async (locale: "fr" | "en") => {
    const accessibleName = locale === "fr" ? "Menu des préférences d'affichage et langue" : "Display and language preferences";
    await page.getByRole("button", { name: accessibleName, exact: true }).click();
    const panel = page.locator("#preferences-menu-panel:visible");
    await expect(panel).toBeVisible();
    return panel;
  };
  let preferences = await openPreferences("fr");
  await preferences.locator("#locale-switch").selectOption("en");
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.locale"))).toBe("en");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const methodTabs = page.getByRole("tablist", { name: "AI estimation method" });
  await methodTabs.getByRole("tab", { name: "CleanMyMap", exact: true }).click();
  const qualityTabs = page.getByRole("tablist", { name: "Token data quality" });
  await qualityTabs.getByRole("tab", { name: "1. Per-request data", exact: true }).click();
  await page.getByRole("region", { name: "Per-request data" }).locator('input[type="file"]').setInputFiles({
    name: "calls.jsonl", mimeType: "application/x-ndjson",
    buffer: Buffer.from(JSON.stringify({ inference_call_id: "public-e2e-call", model: "example-model", usage: { input_tokens: 120, cached_input_tokens: 80, cache_write_input_tokens: 5, output_tokens: 30, reasoning_output_tokens: 8 }, raw_request_payload: "private prompt" }), "utf8"),
  });
  await expect(page.getByText(/This file only · explicitly identified inferences: 1/)).toBeVisible();
  await expect(page.getByText("Calculated individually", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(personalAiRequests).toEqual([]);

  preferences = await openPreferences("en");
  await preferences.locator("#locale-switch").selectOption("fr");
  await page.waitForLoadState("domcontentloaded");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("cleanmymap.locale")).catch(() => null)).toBe("fr");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await page.getByRole("tablist", { name: "Méthode d’estimation IA" }).getByRole("tab", { name: "CleanMyMap", exact: true }).click();
  const frenchQualityTabs = page.getByRole("tablist", { name: "Qualité des données de tokens" });
  await expect(frenchQualityTabs.getByRole("tab", { name: "1. Données par requête", exact: true })).toBeVisible();
  expect(personalAiRequests).toEqual([]);
});

test("resolves an exact EcoLogits model and carries its estimate into the V2 collection goals", async ({ page }) => {
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await page.getByLabel("Modèle canonique").selectOption("mistralai/mixtral-8x22b-instruct");
  await page.getByLabel("Granularité").selectOption("PER_REQUEST");
  await page.getByLabel("Tokens d’entrée déclarés").fill("10000");
  await page.getByLabel("Tokens de sortie visibles").fill("1000");
  await page.getByLabel("Total sortie déclaré").fill("1000");
  await page.getByLabel("Relation du raisonnement").selectOption("INCLUDED");
  await page.getByLabel("Nombre de requêtes déclaré").fill("1");
  await page.getByRole("button", { name: "Calculer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Résultats qualifiés" })).toBeVisible();
  await page.locator("summary").filter({ hasText: "Hypothèses et méthode de calcul" }).first().click();
  await page.getByText("Trace structurée complète", { exact: true }).first().click();
  await expect(page.locator("pre").filter({ hasText: '"method": "ECOLOGITS_DOCUMENTED_ARCHITECTURE"' }).first()).toBeVisible();
  await expect(page.locator("pre").filter({ hasText: '"id": "ecologits-official-dag"' }).first()).toBeVisible();

  await page.locator('select:has(option[value="draft"])').selectOption("draft");
  await expect(page.getByRole("heading", { name: "Objectifs illustratifs de collecte de déchets et de mégots" })).toBeVisible();
  await expect(page.getByLabel("Mode de planification")).toBeVisible();
  await expect(page.getByText(/eau ACV comparable : NA/)).toBeVisible();
  await page.getByLabel("Plastique (basic_ppe_ok)").check();
  await page.getByLabel("Métal (basic_ppe_with_care)").check();
  await page.getByLabel("Verre (basic_ppe_with_care)").check();
  await page.getByLabel(/Confirmer que le flux verre/).check();
  await page.getByLabel("Déchet résiduel mélangé (basic_ppe_with_care)").check();
  await expect(page.getByText(/Position choisie/)).toBeVisible();
  await expect(page.getByText("CO₂e indépendant")).toBeVisible();
  await expect(page.getByText("Eau indépendante")).toBeVisible();
  await expect(page.getByText("Mégots indépendants")).toBeVisible();
});

test("anonymous chatbot user gets a traceable quick scenario without tokens or private writes", async ({ page }) => {
  let privateApiCalls = 0;
  page.on("request", (request) => { if (request.url().includes("/api/personal-ai/declarations")) privateApiCalls += 1; });
  await page.goto("/learn/empreinte-ia");
  await expect(page).toHaveURL(/\/reports\?tab=empreinte-ia$/);
  await page.setViewportSize({ width: 375, height: 812 });
  await dismissRejectedCookieBanner(page);
  await page.getByRole("tablist", { name: "Méthode d’estimation IA" }).getByRole("tab", { name: "CleanMyMap", exact: true }).click();
  await page.getByRole("tablist", { name: "Qualité des données de tokens" }).getByRole("tab", { name: /Sans tokens/ }).click();
  await expect(page.getByRole("heading", { name: "Estimation rapide" })).toBeVisible();
  await page.getByLabel("Chatbot").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Je ne sais pas la période")).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByLabel("Chatbot").selectOption("CHATGPT");
  await page.getByLabel("Je ne sais pas la période").uncheck();
  await page.getByLabel("Période (début inclus, fin exclue)").fill("2026-11-01");
  await page.getByLabel("Fin de période (UTC)").fill("2026-11-08");
  await page.getByLabel("Fréquence approximative").selectOption("SEVERAL_WEEKLY");
  await page.getByLabel("Nombre d’échanges sur cette période (facultatif)").fill("24");
  await page.getByLabel("Longueur habituelle d’une question, en caractères (facultatif)").fill("160");
  await page.getByLabel("Longueur habituelle d’une réponse, en caractères (facultatif)").fill("800");
  await page.getByLabel("Offre utilisée (n’influence pas le calcul énergétique)").selectOption("FREE");
  await page.getByRole("button", { name: "Calculer sans compte" }).click();
  await expect(page.getByRole("heading", { name: "Votre activité déclarée" })).toBeVisible();
  await expect(page.getByText(/Énergie attribuable à cette activité : NA kWh/)).toBeVisible();
  await expect(page.getByText(/les longueurs visibles ne révèlent ni les tokens réellement traités/i)).toBeVisible();

  await page.getByLabel("Simulation régionale séparée (hypothétique)").selectOption("FR");
  await page.getByRole("button", { name: "Calculer sans compte" }).click();
  await expect(page.getByRole("heading", { name: "Simulation indépendante : 1 million de tokens hypothétiques" })).toBeVisible();
  await expect(page.getByText(/scénarios bas, central et haut sont des sensibilités/i)).toBeVisible();
  await expect(page.getByRole("link", { name: "Connectez-vous pour enregistrer ce scénario privé" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enregistrer mon scénario" })).toHaveCount(0);
  expect(privateApiCalls).toBe(0);
});

test("CleanMyMap hybrid scenario keeps agentic assumptions explicit in French and English", async ({ page }) => {
  for (const locale of ["fr", "en"] as const) {
    await page.goto("/");
    await page.evaluate((selectedLocale: string) => localStorage.setItem("cleanmymap.locale", selectedLocale), locale);
    await page.goto("/reports?tab=empreinte-ia");
    await page.setViewportSize({ width: 390, height: 844 });
    await dismissRejectedCookieBanner(page);
    const fr = locale === "fr";
    const methodTabs = page.getByRole("tablist", { name: fr ? "Méthode d’estimation IA" : "AI estimation method" });
    await methodTabs.getByRole("tab", { name: "CleanMyMap", exact: true }).click();
    const qualityTabs = page.getByRole("tablist", { name: fr ? "Qualité des données de tokens" : "Token data quality" });
    await qualityTabs.getByRole("tab", { name: fr ? /Compteurs/ : /Counters/ }).click();
    const getLabel = (french: string, english: string) => page.getByLabel(fr ? french : english);
    await getLabel("Modèle du référentiel architectural", "Model from the architectural registry").selectOption("meta-llama/llama-3.1-70b-instruct");
    await getLabel("Entrée traitée (cache écrit inclus)", "Processed input (incl. cache writes)").fill("100");
    await getLabel("Cache lu", "Cache read").fill("50");
    await getLabel("Sortie (raisonnement inclus)", "Output (incl. reasoning)").fill("20");
    await expect(page.getByText(fr ? /agrégat reste NA/ : /aggregate remains NA/)).toBeVisible();
    const assumption = page.getByLabel(fr
      ? "Activer les hypothèses CleanMyMap (non appliquées automatiquement aux usages conversationnels)"
      : "Use CleanMyMap assumptions (not applied automatically to conversational usage)");
    await assumption.check();
    await expect(page.getByLabel(fr ? "Contexte hypothétique par requête" : "Assumed context per request")).toBeVisible();
    const sensitivity = page.getByRole("button", { name: fr ? "Sensibilités du scénario" : "Scenario sensitivities" });
    await sensitivity.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(fr ? "Sensibilité au contexte" : "Context sensitivity")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("anonymous user previews a local provider export without sending the file", async ({ page }) => {
  const privateRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/personal-ai/")) privateRequests.push(request.url());
  });
  await page.goto("/learn/empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await openCleanMyMapImport(page);
  await page.getByLabel("Sélectionner un relevé IA").setInputFiles({
    name: "organization-usage.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(openAiUsageFixture)),
  });
  await expect(page.getByRole("heading", { name: "Aperçu · 1 ligne(s)" })).toBeVisible();
  await expect(page.getByText(/Entrée 1[\s\u00a0\u202f]?000 · sortie 500/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Connectez-vous pour confirmer l'import" })).toBeVisible();
  expect(privateRequests).toEqual([]);
});

test("import selection revalidates local supplements and keeps aggregates separate when a replacement file changes period", async ({ page }) => {
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await openCleanMyMapImport(page);
  const supplementLabel = page.getByLabel("Fournisseur / produit");
  await supplementLabel.selectOption("openai:api");
  await page.getByLabel("Statut du volume").selectOption("ESTIMATED");
  await page.getByLabel("Tokens", { exact: true }).fill("20");
  await page.getByLabel("Début inclus", { exact: true }).fill("2024-11-01");
  await page.getByLabel("Fin incluse", { exact: true }).fill("2024-11-01");
  await page.getByLabel("Provenance", { exact: true }).fill("Relevé manuel qualifié");
  await page.getByLabel("Incertitude / limites", { exact: true }).fill("Volume partiel");
  await page.getByLabel(/Je confirme que cette ligne décrit/).check();
  await page.getByRole("button", { name: "Ajouter au calcul local" }).click();

  const upload = page.getByLabel("Sélectionner un relevé IA");
  await upload.setInputFiles({ name: "usage.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(openAiUsageFixture)) });
  const supplementRow = page.locator("li").filter({ hasText: "Relevé manuel qualifié" });
  await expect(supplementRow).toContainText("complément exclu des agrégats");
  await page.locator("li").filter({ hasText: "organization-usage-completions" }).getByRole("checkbox").uncheck();
  await expect(supplementRow).not.toContainText("complément exclu des agrégats");
  await expect(page.getByText(/estimé : 20/)).toBeVisible();

  const later = { ...openAiUsageFixture, data: openAiUsageFixture.data.map((bucket) => ({
    ...bucket, start_time: bucket.start_time + 86_400, end_time: bucket.end_time + 86_400,
  })) };
  await upload.setInputFiles({ name: "usage-later.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(later)) });
  await expect(page.getByText(/Aperçu · 1 ligne\(s\)/)).toBeVisible();
  await expect(page.getByText(/Total consolidé connu : 1 520/)).toBeVisible();
  await expect(supplementRow).not.toContainText("complément exclu des agrégats");
});

test("large imported previews stay paged and skip scenario traces above the browser budget", async ({ page }) => {
  await page.goto("/reports?tab=empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await openCleanMyMapImport(page);
  const buckets = Array.from({ length: 101 }, (_, index) => ({
    ...openAiUsageFixture.data[0]!,
    start_time: openAiUsageFixture.data[0]!.start_time + index * 86_400,
    end_time: openAiUsageFixture.data[0]!.end_time + index * 86_400,
  }));
  await page.getByLabel("Sélectionner un relevé IA").setInputFiles({
    name: "usage-many-buckets.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...openAiUsageFixture, data: buckets })),
  });
  await expect(page.getByRole("heading", { name: "Aperçu · 101 ligne(s)" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages de l’aperçu importé" })).toContainText("Page 1 sur 2");
  await expect(page.getByRole("status").filter({ hasText: /les traces et agrégats d'impact sont suspendus/ })).toBeVisible();
  await expect(page.getByText(/Volume documenté dans les relevés sélectionnés : 151 500/)).toBeVisible();
  await page.getByRole("button", { name: "Page suivante" }).click();
  await expect(page.getByRole("navigation", { name: "Pages de l’aperçu importé" })).toContainText("Page 2 sur 2");
  await expect(page.locator("ul").first().locator("li")).toHaveCount(1);
});

test("anonymous user extracts a textual invoice cost locally without inventing tokens", async ({ page }) => {
  let privateRequests = 0;
  page.on("request", (request) => { if (request.url().includes("/api/personal-ai/")) privateRequests += 1; });
  await page.goto("/learn/empreinte-ia");
  await dismissRejectedCookieBanner(page);
  await openCleanMyMapImport(page);
  await page.getByLabel("Sélectionner un relevé IA").setInputFiles({ name: "invoice.pdf", mimeType: "application/pdf", buffer: textualInvoicePdf() });
  await expect(page.getByRole("heading", { name: "Aperçu · 1 ligne(s)" })).toBeVisible();
  await expect(page.getByText(/Entrée NA · sortie NA · coût 34\.2 EUR/)).toBeVisible();
  await expect(page.getByText(/Le coût seul ne permet pas de déduire tokens, énergie ou CO₂e/)).toBeVisible();
  expect(privateRequests).toBe(0);
});

test("unified AI estimator presentation renders all locale, theme and viewport combinations", async ({ page }, testInfo) => {
  for (const locale of ["fr", "en"] as const) for (const theme of ["light", "dark"] as const) for (const viewport of ["desktop", "mobile"] as const) {
    await page.setViewportSize(viewport === "desktop" ? { width: 1440, height: 960 } : { width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/");
    await page.evaluate(({ locale: nextLocale, theme: nextTheme }) => { localStorage.setItem("cleanmymap.locale", nextLocale); localStorage.setItem("cleanmymap.theme", nextTheme); }, { locale, theme });
    await page.goto("/estimateur-token-ia");
    await dismissRejectedCookieBanner(page);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const estimateTab = page.getByRole("tab", { name: locale === "fr" ? "Estimer mon empreinte" : "Estimate my footprint" });
    const understandTab = page.getByRole("tab", { name: locale === "fr" ? "Comprendre la démarche" : "Understand the approach" });
    await expect(estimateTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("radio", { name: new RegExp(locale === "fr" ? "Je connais mon utilisation" : "I know my usage") })).toBeVisible();
    await page.getByRole("button", { name: locale === "fr" ? "Calculer mon empreinte" : "Calculate my footprint" }).click();
    const results = page.getByTestId("personal-ai-result-summary");
    await expect(results).toBeVisible();
    await expect(results.getByText(locale === "fr" ? "Électricité" : "Electricity")).toBeVisible();
    await expect(results.getByText(locale === "fr" ? "Empreinte carbone" : "Carbon footprint")).toBeVisible();
    await expect(results.getByText(locale === "fr" ? "Eau" : "Water")).toBeVisible();
    await understandTab.click();
    await expect(understandTab).toHaveAttribute("aria-selected", "true");
    await expect(estimateTab).toHaveAttribute("aria-selected", "false");
    await estimateTab.click();
    await expect(results).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`after-${locale}-${theme}-${viewport}.png`), fullPage: true });
  }
});

for (const locale of ["fr", "en"] as const) {
test(`AI scenario reaches public Actions by keyboard in ${locale} without persisting or sending its inputs`, async ({ page }) => {
  const marker = "7319042681";
  const personalAiRequests: string[] = [];
  const requestBodies: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/personal-ai/")) personalAiRequests.push(request.url());
    if (request.postData()) requestBodies.push(request.postData()!);
  });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((selectedLocale: string) => localStorage.setItem("cleanmymap.locale", selectedLocale), locale);
    await page.goto("/methodologie", { waitUntil: "domcontentloaded" });
    await dismissRejectedCookieBanner(page);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await page.getByRole("tab", { name: /cartographie|mapping/i }).click();
    await page.getByRole("button", { name: /tout ouvrir|open all/i }).click();

    const activeTab = page.getByRole("tab", { name: /cartographie|mapping/i });
    const activePanelId = await activeTab.getAttribute("aria-controls");
    expect(activePanelId).toBeTruthy();
    const activePanel = page.locator(`#${activePanelId}`).locator('[data-methodology-route-id="methodologie"]:visible').first();
    const estimationTabs = activePanel.getByRole("tablist", { name: locale === "fr" ? "Méthode d’estimation IA" : "AI estimation method" });
    const activeEstimationTab = estimationTabs.getByRole("tab", { selected: true });
    const activeEstimationPanelId = await activeEstimationTab.getAttribute("aria-controls");
    expect(activeEstimationPanelId).toBeTruthy();
    const activeEstimationPanel = activePanel.locator(`#${activeEstimationPanelId}`);
    const tokenLabel = locale === "fr" ? "Volume total de tokens" : "Total tokens";
    await expect(activeEstimationPanel.getByLabel(tokenLabel)).toHaveCount(1);
    await activeEstimationPanel.getByLabel(tokenLabel).fill(marker);
    const mapLink = page.getByRole("link", { name: locale === "fr" ? "Découvrir les actions sur la carte" : "Discover actions on the map" });
    await expect(mapLink).toBeVisible();
    await expect(mapLink).toHaveAttribute("href", "/actions/map");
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
  expect(personalAiRequests).toEqual([]);
  expect(requestBodies.join("\n")).not.toContain(marker);
});
}
