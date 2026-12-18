import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";
import { captureManifest } from "./capture-routes.mjs";
import { buildCaptureKey, parseCaptureKey } from "./capture-key.mjs";
import { CAPTURE_TOOL_NAME, createCaptureRuntimeSidecarEvidence, isRuntimeAttestationSidecarValid } from "./capture-provenance.mjs";
import { expandCaptureTargets } from "./capture-pages.mjs";
import { applyVisualReview, buildGalleryData, createReviewValidationContext, createVisualReviewRecord, importVisualReviewBatch, recordVisualReview, renderGallery } from "./capture-gallery.mjs";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(screenRoot, "../../..");
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const campaignSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
const campaignTreeSha = execFileSync("git", ["rev-parse", `${campaignSha}^{tree}`], { cwd: repoRoot, encoding: "utf8" }).trim();

function getTarget() {
  const route = captureManifest.routes.find((entry) => entry.classification === "AUTOMATED"
    && entry.fixture?.status === "ready-for-authorized-view" && entry.runtimeSource);
  const view = route.captureViews[0];
  const role = view.sessionProfile ?? route.sessionProfile;
  const key = buildCaptureKey({ routePattern: route.routePattern, viewId: view.id, sessionProfile: role, viewport: "desktop", captureId: view.capture_id });
  return { route, view, role, key, captureId: `${view.capture_id}-desktop`, captureType: view.type, captureTitle: view.title ?? route.pageTitle ?? view.id };
}

async function writeCampaign(root, { runtimeSha = campaignSha, imageBytes = null, provenanceChanges = {}, runChanges = {}, status = "success", runId = "run-a" } = {}) {
  const { route, view, role, key } = getTarget();
  const runDir = path.join(root, runId);
  const capturesDir = path.join(runDir, "captures");
  await fs.mkdir(capturesDir, { recursive: true });
  const image = imageBytes ?? await sharp({ create: { width: 1440, height: 1100, channels: 4, background: "#23804c" } }).webp({ lossless: true }).toBuffer();
  const imagePath = path.join(capturesDir, "image.webp");
  const sidecarPath = path.join(capturesDir, "image.provenance.json");
  await fs.writeFile(imagePath, image);
  const [manifestBytes, runnerBytes, sourceBytes, imageMetadata] = await Promise.all([
    fs.readFile(new URL("./capture-manifest.json", import.meta.url)),
    fs.readFile(new URL("./capture-pages.mjs", import.meta.url)),
    fs.readFile(path.join(repoRoot, route.runtimeSource)),
    sharp(image).metadata().catch(() => ({})),
  ]);
  const manifestSha = sha256(manifestBytes);
  const provenance = {
    captureKey: key,
    capture_id: `${view.capture_id}-desktop`,
    surface_id: route.surface_id,
    captureType: view.type ?? "PAGE",
    captureTitle: view.title ?? route.pageTitle ?? view.id,
    pageTitle: view.pageTitle ?? route.pageTitle ?? null,
    imageSha256: sha256(image),
    routePattern: route.routePattern,
    runtimeSource: route.runtimeSource,
    runtimeSourceSha256: sha256(sourceBytes),
    activeView: view.id,
    role,
    viewport: { name: "desktop", width: 1440, height: 960, zoomPercent: 100, capturedPixelWidth: imageMetadata.width, capturedPixelHeight: imageMetadata.height },
    capturedAt: "2026-12-03T00:00:00.000Z",
    captureTool: CAPTURE_TOOL_NAME,
    captureToolSha256: sha256(runnerBytes),
    ...createCaptureRuntimeSidecarEvidence({ repositorySha: runtimeSha, checkoutSha: runtimeSha, runtimeSha,
      runtimeAttestation: { checkoutSha: runtimeSha, runtimeSha, runtimeAttested: true, candidateTreeSha: campaignTreeSha,
        candidateAttestationMethod: "materialized-git-tree-v1", buildId: "candidate-build", buildManifestSha256: "e".repeat(64) } }),
    manifestSha256: manifestSha,
    locale: "fr-FR",
    language: "fr-FR",
    mode: "exhaustif",
    displayMode: "exhaustif",
    theme: "mixed",
    lossless: true,
    fullPage: true,
    ...provenanceChanges,
  };
  const sidecarBytes = Buffer.from(JSON.stringify(provenance));
  await fs.writeFile(sidecarPath, sidecarBytes);
  const run = {
    schemaVersion: 2,
    runId,
    status: runChanges.status ?? "completed",
    createdAt: "2026-12-03T00:00:00.000Z",
    repositorySha: runtimeSha,
    checkoutSha: runtimeSha,
    runtimeSha,
    runtimeAttestation: { checkoutSha: runtimeSha, runtimeSha, runtimeAttested: true, candidateTreeSha: campaignTreeSha,
      candidateAttestationMethod: "materialized-git-tree-v1", buildId: "candidate-build", buildManifestSha256: "e".repeat(64) },
    manifestSha,
    fingerprint: "f".repeat(64),
    options: { locale: "fr-FR", mode: "exhaustif", displayMode: "exhaustif", theme: "mixed" },
    selections: [{ captureKey: key, capture_id: `${view.capture_id}-desktop`, surface_id: route.surface_id, captureType: view.type ?? "PAGE", captureTitle: view.title ?? route.pageTitle ?? view.id, sessionProfile: role, viewport: "desktop" }],
    visualReviews: [],
    captures: {
      [key]: {
        status,
        artifacts: status === "success" ? [{
          image: "captures/image.webp",
          provenance: "captures/image.provenance.json",
          sha256: sha256(image),
          provenanceSha256: sha256(sidecarBytes),
          width: imageMetadata.width,
          height: imageMetadata.height,
        }] : [],
      },
    },
    ...runChanges,
  };
  await fs.writeFile(path.join(runDir, "run-manifest.json"), JSON.stringify(run));
  return { route, view, role, key, captureId: `${view.capture_id}-desktop`, captureType: view.type ?? "PAGE", captureTitle: view.title ?? route.pageTitle ?? view.id, runDir, image, imageSha256: sha256(image), provenance };
}

async function gallery(root, expectedRuntimeSha = campaignSha) {
  return buildGalleryData(captureManifest, root, { expectedRuntimeSha });
}

function getItem(data, target) {
  const routePattern = target.routePattern ?? target.route?.routePattern;
  const viewId = target.viewId ?? target.view?.id;
  const role = target.role;
  const viewport = target.viewport ?? "desktop";
  return data.items.find((item) => item.routePattern === routePattern && item.view === viewId && item.role === role && item.viewport === viewport);
}

test("capture keys preserve canonical dynamic patterns and cannot collide", () => {
  const canonical = buildCaptureKey({ routePattern: "/profil/[profile]", viewId: "default", sessionProfile: "benevole", viewport: "desktop", captureId: "capture-profile-default" });
  const literal = buildCaptureKey({ routePattern: "/profil/_profile_", viewId: "default", sessionProfile: "benevole", viewport: "desktop", captureId: "capture-literal-default" });
  assert.notEqual(canonical, literal);
  assert.notEqual(canonical, buildCaptureKey({ routePattern: "/profil/[profile]", viewId: "default", sessionProfile: "benevole", viewport: "desktop", captureId: "capture-profile-compatibility" }));
  assert.equal(parseCaptureKey(canonical)?.routePattern, "/profil/[profile]");
  assert.equal(parseCaptureKey(canonical)?.captureId, "capture-profile-default");
  assert.equal(parseCaptureKey(literal)?.routePattern, "/profil/_profile_");
  assert.equal(parseCaptureKey("/profil/[profile]|default|benevole|desktop"), null);
  const [runnerTarget] = expandCaptureTargets([{ routePattern: "/profil/[profile]", viewId: "default", sessionProfile: "benevole", captureId: "capture-profile-default" }], ["desktop"]);
  assert.equal(runnerTarget.captureKey, canonical);
});

test("gallery recognizes real WebP provenance but leaves visual acceptance pending", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-valid-"));
  try {
    const written = await writeCampaign(root);
    assert.equal(written.provenance.captureTool, CAPTURE_TOOL_NAME);
    const item = getItem(await gallery(root), written);
    assert.equal(item.status, "awaiting-visual-review", JSON.stringify(item));
    assert.equal(item.technicalStatus, "valid");
    assert.equal(item.visualStatus, "pending");
    assert.equal(item.title, written.captureTitle);
    assert.equal(item.capture_id, written.captureId);
    assert.equal(item.type, written.captureType);
    const run = JSON.parse(await fs.readFile(path.join(written.runDir, "run-manifest.json"), "utf8"));
    assert.equal(isRuntimeAttestationSidecarValid(run, written.provenance, campaignTreeSha), true);
    const html = renderGallery({ items: [item], expectedRuntimeSha: campaignSha });
    assert.match(html, /Précédent/u);
    assert.match(html, /Suivant/u);
    assert.match(html, /Détails techniques/u);
    assert.doesNotMatch(html, /id="search"|id="family"|id="route"|id="subview"|id="role"|id="type"|id="status"/u);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("gallery recognizes an explicit visual review bound to the exact image and runtime", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-reviewed-"));
  try {
    const written = await writeCampaign(root);
    const runPath = path.join(written.runDir, "run-manifest.json");
    await recordVisualReview({ runId: "run-a", captureId: written.captureId, reviewer: "reviewer local", decision: "accepted", examinedImageSha256: written.imageSha256, expectedRuntimeSha: campaignSha, artifactRoot: root });
    const run = JSON.parse(await fs.readFile(runPath, "utf8"));
    assert.equal(run.visualReviews[0].decision, "accepted");
    assert.equal(run.visualReviews[0].imageSha256, written.imageSha256);
    const item = getItem(await gallery(root), written);
    assert.equal(item.status, "visually-validated");
    assert.equal(item.visualStatus, "validated");
    assert.equal(item.visualReview.reviewer, "reviewer local");
    const tampered = JSON.parse(await fs.readFile(runPath, "utf8"));
    tampered.visualReviews[0].imageSha256 = "a".repeat(64);
    await fs.writeFile(runPath, JSON.stringify(tampered));
    const pending = getItem(await gallery(root), written);
    assert.equal(pending.status, "awaiting-visual-review");
    assert.equal(pending.visualStatus, "pending");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("visual review requires the examined image digest and rejects active runs", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-review-guard-"));
  try {
    const written = await writeCampaign(root);
    await assert.rejects(recordVisualReview({ runId: "run-a", captureId: written.captureId, reviewer: "reviewer local", decision: "accepted", examinedImageSha256: "0".repeat(64), expectedRuntimeSha: campaignSha, artifactRoot: root }), /does not match/u);
    await assert.rejects(recordVisualReview({ runId: "run-a", captureId: written.captureId, reviewer: "reviewer local", examinedImageSha256: written.imageSha256, expectedRuntimeSha: campaignSha, artifactRoot: root }), /explicit decision/u);
    const activeRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-active-run-"));
    try {
      const active = await writeCampaign(activeRoot, { runChanges: { status: "running" } });
      await assert.rejects(recordVisualReview({ runId: "run-a", captureId: active.captureId, reviewer: "reviewer local", decision: "accepted", examinedImageSha256: active.imageSha256, expectedRuntimeSha: campaignSha, artifactRoot: activeRoot }), /still being written/u);
    } finally { await fs.rm(activeRoot, { recursive: true, force: true }); }
    const runPath = path.join(written.runDir, "run-manifest.json");
    const [first, second] = await Promise.allSettled([
      recordVisualReview({ runId: "run-a", captureId: written.captureId, reviewer: "first reviewer", decision: "accepted", examinedImageSha256: written.imageSha256, expectedRuntimeSha: campaignSha, artifactRoot: root }),
      recordVisualReview({ runId: "run-a", captureId: written.captureId, reviewer: "second reviewer", decision: "rejected", examinedImageSha256: written.imageSha256, expectedRuntimeSha: campaignSha, artifactRoot: root }),
    ]);
    assert.equal([first, second].filter(({ status }) => status === "fulfilled").length, 1);
    const run = JSON.parse(await fs.readFile(runPath, "utf8"));
    assert.equal(run.visualReviews.length, 1);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("gallery keeps missing QA surfaces in the compact secondary inventory", async () => {
  const preview = captureManifest.routes.find((route) => route.route === "/preview/actions/new");
  const view = preview.captureViews[0];
  const records = ["desktop", "mobile"].map((viewport) => ({
    surface_id: preview.surface_id,
    capture_id: `${view.capture_id}-${viewport}`,
    title: view.title,
    pageTitle: preview.pageTitle,
    type: view.type,
    surfaceKind: "QA",
    route: preview.route,
    routePattern: preview.routePattern,
    url: view.route,
    family: "08-systeme-utilitaires",
    role: "anonymous",
    view: view.id,
    viewport,
    status: "missing",
    reviewCategory: "fixture",
    expectedCapture: true,
    ownerFiche: preview.ownerFiche,
    classification: preview.classification,
  }));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(renderGallery({ items: records, expectedRuntimeSha: campaignSha }));
    assert.equal(await page.locator("#pair .shot").count(), 0);
    await page.getByRole("button", { name: "Inventaire et blocages" }).click();
    assert.match(await page.locator("#inventory").innerText(), /Fixture requise/u);
    assert.equal(await page.locator("#inventory details").count(), 1);
  } finally { await browser.close(); }
});

test("human gallery saves per-image decisions, pair acceptance, observations and single-file export across reloads", async () => {
  const items = [];
  for (const [capture, title, family, order] of [["capture-a", "Accueil", "00-homepage", 0], ["capture-b", "Apprendre", "05-apprendre", 1]]) {
    for (const viewport of ["desktop", "mobile"]) items.push({
      family, navigationOrder: order, surface_id: capture, capture_id: `${capture}-${viewport}`, title,
      pageTitle: title, type: "PAGE", route: `/${title.toLowerCase()}`, routePattern: `/${title.toLowerCase()}`,
      url: `/${title.toLowerCase()}`, role: "anonymous", view: "default", viewport, expectedCapture: true,
      status: "awaiting-visual-review", reviewCategory: "review", technicalStatus: "valid", visualStatus: "pending",
      runId: "human-run", runtimeSha: campaignSha, sha256: "a".repeat(64), image: "human-run/captures/image.webp",
      provenance: "human-run/captures/image.provenance.json", runtimeSourceSha256: "b".repeat(64), capturedAt: "2026-12-14T00:00:00Z",
    });
  }
  items.push({ capture_id: "private-desktop", expectedCapture: true, viewport: "desktop", role: "benevole", status: "confidential", reviewCategory: "confidential", technicalStatus: "confidential", image: null, provenance: null, privateSourcePath: "private-secret/captures/hidden.webp", title: "Privé" });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.route("https://gallery.test/**", async (route) => {
      if (route.request().resourceType() === "image") await route.fulfill({ status: 200, contentType: "image/webp", body: await sharp({ create: { width: 1440, height: 900, channels: 3, background: "#23804c" } }).webp().toBuffer() });
      else await route.fulfill({ status: 200, contentType: "text/html", body: renderGallery({ items, expectedRuntimeSha: campaignSha }) });
    });
    await page.goto("https://gallery.test/review");
    await page.waitForSelector("#pair img");
    assert.equal(await page.locator("#pair .shot").count(), 2);
    assert.equal(await page.locator("#heading h2").innerText(), "Accueil");
    assert.equal(await page.locator("#pair img").count(), 2);
    const exportedData = await page.locator("#data").textContent();
    assert.equal(exportedData.includes("private-secret/captures/hidden.webp"), false);
    assert.equal(exportedData.includes("human-run/captures/image.webp"), true);
    assert.equal(await page.locator("#pair .details").first().evaluate((el) => el.open), false);
    assert.equal(await page.locator("#pair .shot a").first().getAttribute("href"), "human-run/captures/image.webp");
    assert.equal(await page.locator("#pair .shot a").first().getAttribute("target"), "_blank");
    await page.getByRole("button", { name: "Accepter les deux images de cette paire" }).click();
    await page.getByRole("textbox", { name: "Observation facultative pour Accueil · Desktop" }).fill("Contraste à vérifier");
    assert.match(await page.locator("#progressText").innerText(), /2 \/ 4 images décidées/u);
    await page.reload();
    await page.waitForSelector("#pair img");
    assert.match(await page.locator("#progressText").innerText(), /2 \/ 4 images décidées/u);
    assert.equal(await page.getByRole("textbox", { name: "Observation facultative pour Accueil · Desktop" }).inputValue(), "Contraste à vérifier");
    const exportWait = page.waitForEvent("download");
    await page.getByRole("button", { name: "Exporter mes décisions" }).click();
    const download = await exportWait;
    const exportPath = await download.path();
    const exported = JSON.parse(await fs.readFile(exportPath, "utf8"));
    assert.equal(exported.canonicalReview, false);
    assert.equal(exported.decisions.length, 2);
    assert.deepEqual(exported.decisions.map((entry) => [entry.runId, entry.runtimeSha, entry.imageSha256]), [
      ["human-run", campaignSha, "a".repeat(64)], ["human-run", campaignSha, "a".repeat(64)],
    ]);
    assert.equal(exported.decisions.find((entry) => entry.capture_id === "capture-a-desktop").note, "Contraste à vérifier");
    await page.getByRole("button", { name: "Suivant" }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("#pair img")].every((img) => img.complete && img.naturalWidth > 0));
    await page.locator("#pair .mobile").getByRole("button", { name: "À reprendre" }).click();
    assert.equal(await page.locator("#pair .mobile button[data-decision=rejected]").getAttribute("aria-pressed"), "true");
    await page.locator("#jump").selectOption("0");
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.locator("#heading h2").innerText(), "Apprendre");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.locator("#heading h2").innerText(), "Accueil");
    await page.locator("#jump").selectOption("1");
    assert.equal(await page.locator("#heading h2").innerText(), "Apprendre");
    await page.getByRole("button", { name: "Inventaire et blocages" }).click();
    assert.match(await page.locator("#inventory").innerText(), /Exclue pour confidentialité/u);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole("button", { name: "À examiner" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator("#pair").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  } finally { await browser.close(); }
});

test("batch review import preflights exact image identity, records once, and is idempotent", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-review-import-"));
  const exportFile = path.join(root, "human-reviews.json");
  try {
    const written = await writeCampaign(root);
    const privateCapture = await writeCampaign(root, { runId: "private-run", provenanceChanges: { confidentialityFlag: true } });
    const decision = { capture_id: written.captureId, runId: "run-a", runtimeSha: campaignSha,
      imageSha256: written.imageSha256, decision: "accepted", note: "Visuellement conforme", reviewedAt: "2026-12-14T00:00:00.000Z" };
    const bundle = { schemaVersion: 1, kind: "human-review-draft", runtimeSha: campaignSha, canonicalReview: false, decisions: [decision] };
    await fs.writeFile(exportFile, JSON.stringify({ ...bundle, decisions: [{ ...decision, imageSha256: "0".repeat(64) }] }));
    await assert.rejects(importVisualReviewBatch({ inputFile: exportFile, reviewer: "reviewer local", artifactRoot: root }), /does not match the captured image/u);
    assert.equal(JSON.parse(await fs.readFile(path.join(written.runDir, "run-manifest.json"), "utf8")).visualReviews.length, 0);
    await fs.writeFile(exportFile, JSON.stringify({ ...bundle, decisions: [decision, {
      capture_id: privateCapture.captureId, runId: "private-run", runtimeSha: campaignSha,
      imageSha256: privateCapture.imageSha256, decision: "accepted", reviewedAt: decision.reviewedAt,
    }] }));
    await assert.rejects(importVisualReviewBatch({ inputFile: exportFile, reviewer: "reviewer local", artifactRoot: root }), /technically valid capture/u);
    assert.equal(JSON.parse(await fs.readFile(path.join(written.runDir, "run-manifest.json"), "utf8")).visualReviews.length, 0);
    await fs.writeFile(exportFile, JSON.stringify(bundle));
    assert.deepEqual(await importVisualReviewBatch({ inputFile: exportFile, reviewer: "reviewer local", artifactRoot: root }), { runtimeSha: campaignSha, imported: 1, recorded: 1, unchanged: 0 });
    assert.deepEqual(await importVisualReviewBatch({ inputFile: exportFile, reviewer: "reviewer local", artifactRoot: root }), { runtimeSha: campaignSha, imported: 1, recorded: 0, unchanged: 1 });
    const item = getItem(await gallery(root), written);
    assert.equal(item.status, "visually-validated");
    assert.equal(item.visualReview.note, "Visuellement conforme");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("canonical review rechecks changed image bytes after batch prevalidation", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-review-stale-image-"));
  let context;
  try {
    const written = await writeCampaign(root);
    context = await createReviewValidationContext(campaignSha, root);
    const imagePath = path.join(written.runDir, "captures/image.webp");
    const sidecarPath = path.join(written.runDir, "captures/image.provenance.json");
    const runPath = path.join(written.runDir, "run-manifest.json");
    const updatedImage = await sharp({ create: { width: 1440, height: 1100, channels: 4, background: "#a52845" } }).webp({ lossless: true }).toBuffer();
    await fs.writeFile(imagePath, updatedImage);
    const provenance = JSON.parse(await fs.readFile(sidecarPath, "utf8"));
    provenance.imageSha256 = sha256(updatedImage);
    const sidecarBytes = Buffer.from(JSON.stringify(provenance));
    await fs.writeFile(sidecarPath, sidecarBytes);
    const run = JSON.parse(await fs.readFile(runPath, "utf8"));
    run.captures[written.key].artifacts[0].sha256 = sha256(updatedImage);
    run.captures[written.key].artifacts[0].provenanceSha256 = sha256(sidecarBytes);
    await fs.writeFile(runPath, JSON.stringify(run));
    await assert.rejects(applyVisualReview({ runId: "run-a", captureId: written.captureId, reviewer: "reviewer local", decision: "accepted", examinedImageSha256: written.imageSha256, expectedRuntimeSha: campaignSha, artifactRoot: root }, { validationContext: context }), /image or runtime digest changed after prevalidation/u);
    assert.equal(JSON.parse(await fs.readFile(runPath, "utf8")).visualReviews.length, 0);
  } finally {
    context?.materialization.cleanup();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("canonical review rechecks confidentiality after batch prevalidation", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-review-private-race-"));
  let context;
  try {
    const written = await writeCampaign(root);
    context = await createReviewValidationContext(campaignSha, root);
    const sidecarPath = path.join(written.runDir, "captures/image.provenance.json");
    const runPath = path.join(written.runDir, "run-manifest.json");
    const provenance = JSON.parse(await fs.readFile(sidecarPath, "utf8"));
    provenance.confidentialityFlag = true;
    const sidecarBytes = Buffer.from(JSON.stringify(provenance));
    await fs.writeFile(sidecarPath, sidecarBytes);
    const run = JSON.parse(await fs.readFile(runPath, "utf8"));
    run.captures[written.key].artifacts[0].provenanceSha256 = sha256(sidecarBytes);
    await fs.writeFile(runPath, JSON.stringify(run));
    await assert.rejects(applyVisualReview({ runId: "run-a", captureId: written.captureId, reviewer: "reviewer local", decision: "accepted", examinedImageSha256: written.imageSha256, expectedRuntimeSha: campaignSha, artifactRoot: root }, { validationContext: context }), /confidential/u);
    assert.equal(JSON.parse(await fs.readFile(runPath, "utf8")).visualReviews.length, 0);
  } finally {
    context?.materialization.cleanup();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("visual review records require bounded and exact provenance metadata", () => {
  const valid = createVisualReviewRecord({ captureId: "capture-x-desktop", imageSha256: "a".repeat(64), runtimeSha: campaignSha, reviewer: "reviewer", decision: "accepted", note: "  Vérifiée  ", reviewedAt: "2026-12-04T12:00:00.000Z" });
  assert.equal(valid.decision, "accepted");
  assert.equal(valid.note, "Vérifiée");
  assert.throws(() => createVisualReviewRecord({ captureId: "capture-x", imageSha256: "wrong", runtimeSha: campaignSha, reviewer: "reviewer" }), /exact image\/runtime hashes/u);
  assert.throws(() => createVisualReviewRecord({ captureId: "capture-x", imageSha256: "a".repeat(64), runtimeSha: campaignSha, reviewer: "" }), /reviewer/u);
  assert.throws(() => createVisualReviewRecord({ captureId: "capture-x", imageSha256: "a".repeat(64), runtimeSha: campaignSha, reviewer: "reviewer", decision: "accepted", note: "x".repeat(2001) }), /exact image\/runtime hashes/u);
});

test("gallery accepts valid expected-campaign evidence even when its fixture is not retained", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-fixture-received-"));
  try {
    const written = await writeCampaign(root);
    const manifest = {
      ...captureManifest,
      routes: captureManifest.routes.map((route) => route.routePattern === written.route.routePattern
        ? { ...route, fixture: { ...route.fixture, status: "required-before-capture", businessRequirements: ["sensitiveLocalFixture"] } }
        : route),
    };
    const item = getItem(await buildGalleryData(manifest, root, { expectedRuntimeSha: campaignSha }), written);
    assert.equal(item.status, "awaiting-visual-review");
    assert.equal(item.technicalStatus, "valid");
    assert.equal(item.visualStatus, "pending");
    assert.equal(item.image !== null, true);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("gallery strips image and provenance paths for a capture flagged as confidential", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-confidential-"));
  try {
    const written = await writeCampaign(root);
    const manifest = {
      ...captureManifest,
      routes: captureManifest.routes.map((route) => route.routePattern !== written.route.routePattern ? route : {
        ...route,
        captureViews: route.captureViews.map((view) => view.id === written.view.id
          ? { ...view, privacyClassification: "confidential" }
          : view),
      }),
    };
    const data = await buildGalleryData(manifest, root, { expectedRuntimeSha: campaignSha });
    const item = getItem(data, written);
    assert.equal(item.reviewCategory, "confidential");
    assert.equal(item.image, null);
    assert.equal(item.provenance, null);
    const html = renderGallery(data);
    assert.equal(html.includes("captures/image.webp"), false);
    assert.equal(html.includes("captures/image.provenance.json"), false);
    assert.equal(html.includes(written.imageSha256), true);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("gallery rejects text named WebP, forged fingerprints, and mismatched runtime SHA", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-invalid-"));
  try {
    const target = await writeCampaign(root, { imageBytes: Buffer.from("synthetic-webp-evidence") });
    const item = getItem(await gallery(root), target);
    assert.equal(item.status, "invalid-provenance");
    await fs.rm(root, { recursive: true, force: true });
    await fs.mkdir(root, { recursive: true });
    const forged = await writeCampaign(root, { provenanceChanges: { captureToolSha256: "a".repeat(64), runtimeSourceSha256: "b".repeat(64) } });
    assert.equal(getItem(await gallery(root), forged).status, "invalid-provenance");
    assert.equal(getItem(await gallery(root, "c".repeat(40)), forged).status, "runtime-mismatch");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("gallery rejects altered provenance even when the sidecar checksum is recomputed", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-tampered-provenance-"));
  try {
    const written = await writeCampaign(root);
    const sidecarPath = path.join(written.runDir, "captures/image.provenance.json");
    const sidecar = JSON.parse(await fs.readFile(sidecarPath, "utf8"));
    sidecar.runtimeSourceSha256 = "d".repeat(64);
    const sidecarBytes = Buffer.from(JSON.stringify(sidecar));
    await fs.writeFile(sidecarPath, sidecarBytes);
    const runPath = path.join(written.runDir, "run-manifest.json");
    const run = JSON.parse(await fs.readFile(runPath, "utf8"));
    run.captures[written.key].artifacts[0].provenanceSha256 = sha256(sidecarBytes);
    await fs.writeFile(runPath, JSON.stringify(run));
    const item = getItem(await gallery(root), written);
    assert.equal(item.status, "invalid-provenance");
    assert.deepEqual(item.validationFailures.includes("runtimeSourceSha"), true);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("gallery rejects stale or inconsistent preferences, dimensions, role, and sidecar hashes", async (t) => {
  const cases = [
    ["manifest", { manifestSha256: "a".repeat(64) }],
    ["language", { language: "en-US" }],
    ["mode", { mode: "compact" }],
    ["display mode", { displayMode: "compact" }],
    ["theme", { theme: "dark" }],
    ["role", { role: "admin" }],
    ["viewport dimensions", { viewport: { name: "desktop", width: 1280, height: 720, zoomPercent: 100, capturedPixelWidth: 1440, capturedPixelHeight: 1100 } }],
  ];
  for (const [label, provenanceChanges] of cases) await t.test(label, async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-stale-"));
    try {
      const written = await writeCampaign(root, { provenanceChanges });
      assert.equal(getItem(await gallery(root), written).status, "invalid-provenance");
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-sidecar-"));
  try {
    const written = await writeCampaign(root);
    const runPath = path.join(written.runDir, "run-manifest.json");
    const run = JSON.parse(await fs.readFile(runPath, "utf8"));
    run.captures[written.key].artifacts[0].provenanceSha256 = "a".repeat(64);
    await fs.writeFile(runPath, JSON.stringify(run));
    assert.equal(getItem(await gallery(root), written).status, "invalid-provenance");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("gallery rejects incomplete runtime attestations and sidecar build identity mismatches", async (t) => {
  const attestation = { checkoutSha: campaignSha, runtimeSha: campaignSha, runtimeAttested: true,
    candidateTreeSha: campaignTreeSha, candidateAttestationMethod: "materialized-git-tree-v1", buildId: "candidate-build", buildManifestSha256: "e".repeat(64) };
  const cases = [
    ["missing runtimeAttested", { runtimeAttestation: { ...attestation, runtimeAttested: undefined } }, {}],
    ["missing candidate tree", { runtimeAttestation: { ...attestation, candidateTreeSha: undefined } }, {}],
    ["different candidate tree", { runtimeAttestation: { ...attestation, candidateTreeSha: "a".repeat(40) } }, {}],
    ["different BUILD_ID", { runtimeAttestation: { ...attestation, buildId: "other-build" } }, {}],
    ["different build manifest hash", { runtimeAttestation: { ...attestation, buildManifestSha256: "a".repeat(64) } }, {}],
    ["repository commit", {}, { repositoryCommit: "a".repeat(40) }],
    ["checkout SHA", {}, { checkoutSha: "a".repeat(40) }],
    ["sidecar candidate tree", {}, { runtimeCandidateTreeSha: "a".repeat(40) }],
  ];
  for (const [label, runChanges, provenanceChanges] of cases) await t.test(label, async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-attestation-"));
    try {
      const written = await writeCampaign(root, { runChanges, provenanceChanges });
      assert.equal(getItem(await gallery(root), written).status, "invalid-provenance");
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});

test("gallery refuses artifacts reached through a symlinked parent directory", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-parent-link-"));
  try {
    const written = await writeCampaign(root);
    const captures = path.join(written.runDir, "captures");
    const outside = path.join(written.runDir, "outside-captures");
    await fs.rename(captures, outside);
    try { await fs.symlink(outside, captures, process.platform === "win32" ? "junction" : "dir"); }
    catch (error) {
      if (["EPERM", "EACCES", "ENOSYS"].includes(error.code)) { t.skip(`directory symlink unavailable: ${error.message}`); return; }
      throw error;
    }
    assert.equal(getItem(await gallery(root), written).status, "invalid-provenance");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("gallery refuses linked image and provenance files even when their bytes match", async (t) => {
  for (const name of ["image.webp", "image.provenance.json"]) await t.test(name, async (subtest) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-linked-"));
    try {
      const written = await writeCampaign(root);
      const artifact = path.join(written.runDir, "captures", name);
      const outside = path.join(root, name);
      await fs.rename(artifact, outside);
      try { await fs.symlink(outside, artifact, "file"); }
      catch (error) {
        if (error.code !== "EPERM" && error.code !== "EACCES" && error.code !== "ENOSYS") throw error;
        subtest.skip(`symlink fixtures unavailable: ${error.message}`);
        return;
      }
      assert.equal(getItem(await gallery(root), written).status, "invalid-provenance");
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});

test("multi-run reception selects only the expected runtime and reports failures and blockers separately", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-runs-"));
  try {
    const old = await writeCampaign(root, { runtimeSha: "a".repeat(40), runId: "old-runtime" });
    const current = await writeCampaign(root, { runtimeSha: campaignSha, runId: "current-runtime" });
    const item = getItem(await gallery(root), current);
    assert.equal(item.status, "awaiting-visual-review");
    assert.equal(item.runtimeSha, campaignSha);
    assert.notEqual(item.runId, old.runId);
    const noExpected = getItem(await gallery(root, null), current);
    assert.equal(noExpected.status, "runtime-expectation-required");
    const failedRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-failure-"));
    try {
      const failed = await writeCampaign(failedRoot, { status: "failed" });
      assert.equal(getItem(await gallery(failedRoot), failed).status, "capture-failed");
    } finally { await fs.rm(failedRoot, { recursive: true, force: true }); }
    const formerManualOwner = (await gallery(root)).items.find((entry) => entry.route === "/pilotage");
    const pattern = (await gallery(root)).items.find((entry) => entry.status === "pattern-no-render");
    const fixture = (await gallery(root)).items.find((entry) => entry.status === "fixture-missing");
    assert.equal(formerManualOwner.classification, "AUTOMATED");
    assert.equal(formerManualOwner.status, "missing");
    assert.ok(pattern);
    assert.ok(fixture);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("redirect and pattern inventory rows stay out of the human review queue", async () => {
  const items = [
    { surface_id: "public", capture_id: "capture-public-desktop", view: "default", role: "anonymous", viewport: "desktop", expectedCapture: true, visualStatus: "validated", status: "visually-validated" },
    { surface_id: "redirect", capture_id: "capture-redirect-desktop", view: "default", role: "anonymous", viewport: "desktop", expectedCapture: false, reviewCategory: "outside", visualStatus: "not-reviewed", status: "redirect" },
    { surface_id: "pattern", capture_id: "capture-pattern-mobile", view: "default", role: "anonymous", viewport: "mobile", expectedCapture: false, reviewCategory: "outside", visualStatus: "not-reviewed", status: "pattern-no-render" },
  ];
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(renderGallery({ items, expectedRuntimeSha: campaignSha }));
    assert.equal(await page.locator("#pair .shot").count(), 0);
    assert.match(await page.locator("#campaign").innerText(), /0 captures recevables/u);
    await page.getByRole("button", { name: "Inventaire et blocages" }).click();
    assert.match(await page.locator("#inventory").innerText(), /Hors capture/u);
  } finally { await browser.close(); }
});
