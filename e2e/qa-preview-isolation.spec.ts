import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Request } from "@playwright/test";

const storageOperations: Array<{ storage: string; operation: string; key: string | null }> = [];
const network = new Map<Request, { url: string; method: string; status?: number; error?: string }>();
const downloads: string[] = [];

test("PAGES-SITE-3C QA preview isolates storage, network, downloads and submission", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  page.on("console", (message) => {
    const text = message.text();
    const prefix = "__QA_STORAGE_OPERATION__";
    if (text.startsWith(prefix)) storageOperations.push(JSON.parse(text.slice(prefix.length)));
  });
  page.on("request", (request) => network.set(request, { url: request.url(), method: request.method() }));
  page.on("response", (response) => { const event = network.get(response.request()); if (event) event.status = response.status(); });
  page.on("requestfailed", (request) => { const event = network.get(request); if (event) event.error = request.failure()?.errorText ?? "unknown"; });
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  await page.addInitScript(() => {
    for (const method of ["getItem", "setItem", "removeItem", "clear"] as const) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (...args: Parameters<typeof original>) {
        const storage = this === window.localStorage ? "localStorage" : this === window.sessionStorage ? "sessionStorage" : "unknownStorage";
        const key = method === "clear" ? null : typeof args[0] === "string" ? args[0] : null;
        console.debug(`__QA_STORAGE_OPERATION__${JSON.stringify({ storage, operation: method, key })}`);
        return Reflect.apply(original, this, args);
      } as typeof original;
    }
  });
  await page.goto("/preview/actions/new", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Prévisualisation QA du formulaire canonique" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Vérifier et envoyer" })).toBeVisible();
  const probe = await page.evaluate(() => {
    localStorage.setItem("__qa_forbidden_probe__", "synthetic-only");
    const value = localStorage.getItem("__qa_forbidden_probe__");
    localStorage.removeItem("__qa_forbidden_probe__");
    let nativeException = false;
    try { Storage.prototype.getItem.call({}, "probe"); } catch (error) { nativeException = error instanceof TypeError; }
    return { roundTrip: value === "synthetic-only", nativeException };
  });
  expect(probe).toEqual({ roundTrip: true, nativeException: true });
  const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="CleanMyMap QA"><trk><name>qa-synthetic</name><trkseg><trkpt lat="48.8566" lon="2.3522"/><trkpt lat="48.8570" lon="2.3530"/><trkpt lat="48.8574" lon="2.3540"/></trkseg></trk></gpx>`;
  await page.getByLabel("Départ → arrivée").check();
  const routeForm = page.getByRole("region", { name: "Saisie du parcours réellement effectué" });
  await routeForm.getByRole("button", { name: "Importer GPX" }).click();
  await page.locator("#gpx-import").setInputFiles({ name: "qa-synthetic.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx) });
  await expect(page.getByText("qa-synthetic.gpx", { exact: true })).toBeVisible();
  await expect(page.getByText("3 points", { exact: true })).toBeVisible();
  const map = page.locator(".leaflet-container").last();
  const renderedRoute = map.locator(".leaflet-overlay-pane path");
  await expect(renderedRoute).not.toHaveCount(0);
  const renderedPath = await renderedRoute.first().getAttribute("d");
  expect(renderedPath).toBeTruthy();
  await page.getByRole("button", { name: "Tout supprimer" }).click();
  await page.getByRole("button", { name: "Dessiner un tracé" }).click();
  await map.click({ position: { x: 220, y: 180 } }); await map.click({ position: { x: 280, y: 220 } }); await map.dblclick({ position: { x: 340, y: 260 } });
  await expect(map.locator(".leaflet-overlay-pane path")).not.toHaveCount(0);
  await page.getByRole("button", { name: "Effacer le tracé dessiné" }).click();
  await expect(map.locator(".leaflet-overlay-pane path")).toHaveCount(0);
  await page.locator("#action-title").fill("QA synthétique");
  await page.getByRole("button", { name: "Exporter le récapitulatif" }).click();
  await expect(page.getByRole("status").filter({ hasText: "désactivés dans l’aperçu QA" })).toBeVisible();
  for (const name of ["Ouvrir le PDF", "Copier la légende", "Copier le lien", "Partager natif"]) await expect(page.getByRole("button", { name })).toBeDisabled();
  await page.getByRole("button", { name: /^PNG Conseillé/ }).click();
  await expect(page.getByRole("button", { name: "Télécharger l'image" })).toBeDisabled();
  await page.getByRole("button", { name: "Fermer", exact: true }).last().click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#action-title")).toHaveValue("");
  await page.locator("#action-title").fill("QA synthétique");
  await page.getByRole("button", { name: "Vérifier et envoyer" }).click();
  await expect(page.getByRole("dialog", { name: "Connexion requise" })).toBeVisible();
  await expect.poll(() => storageOperations.some(({ key, operation }) => key === "__qa_forbidden_probe__" && operation === "setItem")).toBe(true);
  const probeEvents = storageOperations.filter(({ key }) => key === "__qa_forbidden_probe__");
  expect(probeEvents.map(({ operation }) => operation)).toEqual(["setItem", "getItem", "removeItem"]);
  const lswt = new Map<string, string[]>();
  for (const operation of storageOperations.filter(({ key }) => key?.startsWith("lswt-"))) {
    const list = lswt.get(operation.key!) ?? []; list.push(operation.operation); lswt.set(operation.key!, list);
  }
  expect(lswt.size).toBeGreaterThan(0);
  for (const operations of lswt.values()) expect(operations).toEqual(["setItem", "removeItem"]);
  const otherOperations = storageOperations.filter(({ key }) => key !== "__qa_forbidden_probe__" && !key?.startsWith("lswt-"));
  expect(otherOperations.every(({ storage, operation, key }) => (storage === "localStorage" && operation === "getItem" && key === "supabase.gotrue-js.locks.debug") || (storage === "unknownStorage" && operation === "getItem" && key === "probe"))).toBe(true);
  const networkEvidence = [...network.values()];
  const appOrigin = new URL(page.url()).origin;
  expect(networkEvidence.filter(({ method }) => method !== "GET" && method !== "HEAD")).toEqual([]);
  expect(networkEvidence.filter(({ url }) => new URL(url).origin !== appOrigin)).toEqual([]);
  expect(downloads).toEqual([]);
  const proof = {
    runtimeSha: process.env.CMM_DYNAMIC_CANDIDATE_SHA ?? null,
    operations: storageOperations,
    network: networkEvidence.map(({ url, ...entry }) => ({ ...entry, url: `${new URL(url).origin}${new URL(url).pathname}` })),
    downloads,
    syntheticProbe: probe,
    renderedGpxPath: renderedPath,
    submission: "blocked-by-unauthenticated-restriction",
  };
  const proofJson = `${JSON.stringify(proof, null, 2)}\n`;
  await testInfo.attach("qa-isolation-proof.json", { body: proofJson, contentType: "application/json" });
  const canonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
  const runId = process.env.CMM_PAGES_SITE_RUN_ID;
  if (proof.runtimeSha && canonicalRoot && runId && /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/u.test(runId)) {
    const proofDirectory = path.join(canonicalRoot, "artifacts", "validation", "pages-site-captures", runId);
    await mkdir(proofDirectory, { recursive: true });
    await writeFile(path.join(proofDirectory, "qa-interactive-proof.json"), proofJson, { encoding: "utf8", flag: "wx" });
  }
});
