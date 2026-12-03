import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { captureManifest } from "./capture-routes.mjs";
import { buildGalleryData, renderGallery } from "./capture-gallery.mjs";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

test("gallery maps verified artifacts by manifest view and exposes missing/manual/blocked states", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-"));
  try {
    const route = captureManifest.routes.find((entry) => entry.classification === "AUTOMATED" && entry.fixture?.status === "ready-for-authorized-view");
    const view = route.captureViews[0];
    const role = view.sessionProfile ?? route.sessionProfile;
    const bytes = Buffer.from("synthetic-webp-evidence");
    const digest = sha256(bytes);
    await fs.mkdir(path.join(root, "run", "captures"), { recursive: true });
    await fs.writeFile(path.join(root, "run", "captures", "image.webp"), bytes);
    const provenance = {
      imageSha256: digest,
      routePattern: route.routePattern,
      activeView: view.id,
      role,
      viewport: { name: "desktop", width: 1440, height: 960, zoomPercent: 100, capturedPixelWidth: 1440, capturedPixelHeight: 1200 },
      capturedAt: "2026-12-03T00:00:00.000Z",
      captureTool: "capture-pages.mjs",
      captureToolSha256: "a".repeat(64),
      runtimeSourceSha256: "b".repeat(64),
      repositoryCommit: "c".repeat(40),
      locale: "fr-FR",
      language: "fr-FR",
      mode: "exhaustif",
      theme: "mixed",
      lossless: true,
      fullPage: true,
    };
    await fs.writeFile(path.join(root, "run", "captures", "image.provenance.json"), JSON.stringify(provenance));
    const key = [route.routePattern, view.id, role, "desktop"].join("|");
    await fs.writeFile(path.join(root, "run", "run-manifest.json"), JSON.stringify({
      runId: "test-run",
      manifestSha: sha256(await fs.readFile(new URL("./capture-manifest.json", import.meta.url))),
      captures: { [key]: { status: "success", artifacts: [{ image: "captures/image.webp", provenance: "captures/image.provenance.json", sha256: digest }] } },
    }));
    const data = await buildGalleryData(captureManifest, root);
    const verified = data.items.find((item) => item.routePattern === route.routePattern && item.view === view.id && item.role === role && item.viewport === "desktop");
    assert.equal(verified.status, "verified");
    assert.equal(verified.sha256, digest);
    const mobile = data.items.find((item) => item.routePattern === route.routePattern && item.view === view.id && item.role === role && item.viewport === "mobile");
    assert.equal(mobile.status, "missing");
    assert.ok(data.items.some((item) => item.status === "manual"));
    assert.ok(data.items.some((item) => item.status === "blocked"));
    const html = renderGallery(data);
    assert.match(html, /Toutes les familles/u);
    assert.match(html, /Ouvrir en pleine résolution/u);
    assert.match(html, /Comparaison/u);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("gallery rejects corrupted image and mismatched provenance", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "pages-gallery-invalid-"));
  try {
    const route = captureManifest.routes.find((entry) => entry.classification === "AUTOMATED" && entry.fixture?.status === "ready-for-authorized-view");
    const view = route.captureViews[0];
    const role = view.sessionProfile ?? route.sessionProfile;
    const bytes = Buffer.from("image");
    await fs.mkdir(path.join(root, "run", "captures"), { recursive: true });
    await fs.writeFile(path.join(root, "run", "captures", "image.webp"), bytes);
    await fs.writeFile(path.join(root, "run", "captures", "image.provenance.json"), JSON.stringify({
      imageSha256: "wrong", routePattern: route.routePattern, activeView: view.id, role,
      viewport: { name: "desktop", width: 1440, height: 960, zoomPercent: 100, capturedPixelWidth: 1440, capturedPixelHeight: 1200 },
      capturedAt: "2026-12-03T00:00:00.000Z", captureTool: "capture-pages.mjs", captureToolSha256: "a".repeat(64),
      runtimeSourceSha256: "b".repeat(64), repositoryCommit: "c".repeat(40), locale: "fr-FR", language: "fr-FR",
      mode: "exhaustif", theme: "mixed", lossless: true, fullPage: true,
    }));
    const key = [route.routePattern, view.id, role, "desktop"].join("|");
    await fs.writeFile(path.join(root, "run", "run-manifest.json"), JSON.stringify({
      runId: "test-invalid",
      manifestSha: sha256(await fs.readFile(new URL("./capture-manifest.json", import.meta.url))),
      captures: { [key]: { status: "success", artifacts: [{ image: "captures/image.webp", provenance: "captures/image.provenance.json", sha256: sha256(bytes) }] } },
    }));
    const data = await buildGalleryData(captureManifest, root);
    assert.equal(data.items.find((item) => item.routePattern === route.routePattern && item.view === view.id && item.role === role && item.viewport === "desktop").status, "invalid");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
