import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { captureManifest } from "./capture-routes.mjs";
import { buildCaptureKey, parseCaptureKey } from "./capture-key.mjs";
import { CAPTURE_TOOL_NAME, createCaptureRuntimeSidecarEvidence, isRuntimeAttestationSidecarValid } from "./capture-provenance.mjs";
import { expandCaptureTargets } from "./capture-pages.mjs";
import { buildGalleryData, renderGallery } from "./capture-gallery.mjs";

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
  const key = buildCaptureKey({ routePattern: route.routePattern, viewId: view.id, sessionProfile: role, viewport: "desktop" });
  return { route, view, role, key };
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
    createdAt: "2026-12-03T00:00:00.000Z",
    repositorySha: runtimeSha,
    checkoutSha: runtimeSha,
    runtimeSha,
    runtimeAttestation: { checkoutSha: runtimeSha, runtimeSha, runtimeAttested: true, candidateTreeSha: campaignTreeSha,
      candidateAttestationMethod: "materialized-git-tree-v1", buildId: "candidate-build", buildManifestSha256: "e".repeat(64) },
    manifestSha,
    fingerprint: "f".repeat(64),
    options: { locale: "fr-FR", mode: "exhaustif", displayMode: "exhaustif", theme: "mixed" },
    selections: [{ captureKey: key, sessionProfile: role, viewport: "desktop" }],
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
  return { route, view, role, key, runDir, image, provenance };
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
  const canonical = buildCaptureKey({ routePattern: "/profil/[profile]", viewId: "default", sessionProfile: "benevole", viewport: "desktop" });
  const literal = buildCaptureKey({ routePattern: "/profil/_profile_", viewId: "default", sessionProfile: "benevole", viewport: "desktop" });
  assert.notEqual(canonical, literal);
  assert.equal(parseCaptureKey(canonical)?.routePattern, "/profil/[profile]");
  assert.equal(parseCaptureKey(literal)?.routePattern, "/profil/_profile_");
  assert.equal(parseCaptureKey("/profil/[profile]|default|benevole|desktop"), null);
  const [runnerTarget] = expandCaptureTargets([{ routePattern: "/profil/[profile]", viewId: "default", sessionProfile: "benevole" }], ["desktop"]);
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
    const run = JSON.parse(await fs.readFile(path.join(written.runDir, "run-manifest.json"), "utf8"));
    assert.equal(isRuntimeAttestationSidecarValid(run, written.provenance, campaignTreeSha), true);
    assert.match(renderGallery({ items: [item] }), /revue visuelle requise/u);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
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
