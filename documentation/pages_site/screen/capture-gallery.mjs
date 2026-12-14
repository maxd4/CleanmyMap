import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getCandidateTreeSha } from "../../../scripts/ci/validation-evidence.mjs";
import { readFileNoFollow, resolvePathWithinRoot } from "../../../scripts/ci/safe-paths.mjs";
import { buildCaptureKey, createDerivedCaptureId, parseCaptureKey } from "./capture-key.mjs";
import { hashCaptureRuntimeSource, hashCaptureSource, inspectCaptureImageTechnicalEvidence, isCaptureToolEvidenceValid, isRuntimeAttestationSidecarValid, isRuntimeAttestationValid, isRuntimeSourceEvidenceValid } from "./capture-provenance.mjs";
import { resolveCaptureViewAvailability } from "./capture-availability.mjs";
import { acquireCaptureRunWriteLock } from "./capture-run-lock.mjs";
import { fingerprintCandidateTree, materializeCandidate } from "../../../scripts/ci/run-static-candidate-check.mjs";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(screenRoot, "../../..");
const manifestPath = path.join(screenRoot, "capture-manifest.json");
const runRoot = path.join(repoRoot, "artifacts/validation/pages-site-captures");

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const safeJson = (value) => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");
const safeRunId = (value) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/u.test(value);

function hasConfidentialityFlag(...records) {
  return records.some((record) => record && typeof record === "object" && (
    record.confidential === true
    || record.confidentialityFlag === true
    || record.privacyClassification === "confidential"
    || record.confidentiality === "confidential"
    || record.privacy === "confidential"
    || record.reviewCategory === "confidential"
    || record.privacy?.excludeFromHumanReview === true
    || record.privacy?.humanReviewEligible === false
  ));
}

async function readJson(filePath) {
  const { bytes } = await readFileNoFollow(filePath, { maxBytes: Number.MAX_SAFE_INTEGER });
  return JSON.parse(bytes.toString("utf8"));
}

async function hashFile(filePath) {
  const { bytes } = await readFileNoFollow(filePath, { maxBytes: Number.MAX_SAFE_INTEGER });
  return sha256(bytes);
}

const isSha = (value, length = 40) => typeof value === "string" && new RegExp(`^[a-f0-9]{${length}}$`, "u").test(value);

export function createVisualReviewRecord({ captureId, imageSha256, runtimeSha, reviewer, decision, note, reviewedAt = new Date().toISOString() }) {
  if (typeof captureId !== "string" || !captureId
    || !/^[a-f0-9]{64}$/u.test(imageSha256 ?? "")
    || !/^[a-f0-9]{40}$/u.test(runtimeSha ?? "")
    || typeof reviewer !== "string" || !reviewer.trim() || reviewer.trim().length > 120
    || !["accepted", "rejected"].includes(decision)
    || (note !== undefined && (typeof note !== "string" || note.length > 2000))
    || !Number.isFinite(Date.parse(reviewedAt)) || Date.parse(reviewedAt) > Date.now() + 60_000) {
    throw new TypeError("Visual review requires a capture id, exact image/runtime hashes, reviewer, decision, and valid timestamp.");
  }
  return { schemaVersion: 1, capture_id: captureId, imageSha256, runtimeSha, reviewer: reviewer.trim(), decision,
    ...(note?.trim() ? { note: note.trim() } : {}), reviewedAt };
}

function getVisualReview(run, target, artifactSha256) {
  const reviews = (run.visualReviews ?? []).filter((review) => review?.capture_id === target.captureId
    && review.imageSha256 === artifactSha256 && review.runtimeSha === run.runtimeSha);
  if (reviews.length !== 1) return null;
  const review = reviews[0];
  try {
    const normalized = createVisualReviewRecord({
      captureId: review.capture_id, imageSha256: review.imageSha256, runtimeSha: review.runtimeSha,
      reviewer: review.reviewer, decision: review.decision, note: review.note, reviewedAt: review.reviewedAt,
    });
    if (review.schemaVersion !== normalized.schemaVersion || review.reviewer !== normalized.reviewer) return null;
    return review;
  } catch { return null; }
}

function safePathWithin(root, relativePath) {
  if (typeof relativePath !== "string" || !relativePath || path.isAbsolute(relativePath)) return null;
  try {
    const resolved = resolvePathWithinRoot(root, relativePath);
    return path.relative(root, resolved) ? resolved : null;
  } catch { return null; }
}

async function expectedCaptureInputs(manifest, sourceManifestFile = manifestPath, { sourceRoot = repoRoot, expectedRuntimeSha = null } = {}) {
  const manifestSha = expectedRuntimeSha === null ? await hashFile(sourceManifestFile) : null;
  const runnerSha = await hashCaptureSource(repoRoot, "documentation/pages_site/screen/capture-pages.mjs", { sourceRoot, expectedRuntimeSha });
  const attestedManifestSha = await hashCaptureSource(repoRoot, "documentation/pages_site/screen/capture-manifest.json", { sourceRoot, expectedRuntimeSha });
  const targets = new Map();
  for (const [routeIndex, route] of (manifest.routes ?? []).entries()) {
    if (route.classification !== "AUTOMATED") continue;
    const views = route.captureViews?.length ? route.captureViews : [{ id: "default", route: route.captureUrl ?? route.route, sessionProfile: route.sessionProfile }];
    const runtimeSourceSha = await hashCaptureRuntimeSource(repoRoot, route.runtimeSource, { sourceRoot, expectedRuntimeSha });
    for (const [viewIndex, view] of views.entries()) {
      const captureId = view.capture_id ?? createDerivedCaptureId(route.routePattern, view.id);
      const role = view.sessionProfile ?? route.sessionProfile ?? route.accessScenarios?.[0]?.sessionProfile ?? "unknown";
      for (const viewport of ["desktop", "mobile"]) {
        const key = buildCaptureKey({ routePattern: route.routePattern, viewId: view.id, sessionProfile: role, viewport, captureId });
        targets.set(key, {
          route, view, role, viewport, runtimeSourceSha, runtimeSource: route.runtimeSource ?? null,
          surfaceId: route.surface_id ?? null,
          captureId: `${captureId}-${viewport}`, captureType: view.type ?? "PAGE",
          captureTitle: view.title ?? route.pageTitle ?? view.id, pageTitle: view.pageTitle ?? route.pageTitle ?? null,
        });
      }
    }
  }
  return { manifestSha: expectedRuntimeSha === null ? manifestSha : attestedManifestSha, runnerSha, targets };
}

async function listRunManifests(root) {
  let names;
  try { names = await fs.readdir(root, { withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
  return names.filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, entry.name, "run-manifest.json"));
}

async function verifyArtifact(root, runDir, run, key, target, artifact, expected) {
  if (!target || !artifact || !target.runtimeSourceSha || !expected.runnerSha) return { valid: false };
  const imagePath = safePathWithin(runDir, artifact.image);
  const provenancePath = safePathWithin(runDir, artifact.provenance);
  if (!imagePath || !provenancePath) return { valid: false };
  try {
    const [{ bytes: imageBytes }, { bytes: provenanceBytes }] = await Promise.all([
      readFileNoFollow(imagePath, { maxBytes: Number.MAX_SAFE_INTEGER, label: "capture image" }),
      readFileNoFollow(provenancePath, { maxBytes: Number.MAX_SAFE_INTEGER, label: "capture provenance" }),
    ]);
    const provenance = JSON.parse(provenanceBytes.toString("utf8"));
    const imageSha = sha256(imageBytes);
    const provenanceSha = sha256(provenanceBytes);
    const technicalEvidence = await inspectCaptureImageTechnicalEvidence(imageBytes, provenance, target.viewport);
    const capturedAt = Date.parse(provenance.capturedAt);
    const expectedLocale = "fr-FR";
    const checks = {
      ...technicalEvidence.checks,
      imageSha: imageSha === artifact.sha256 && provenance.imageSha256 === imageSha,
      sidecarSha: provenanceSha === artifact.provenanceSha256,
      captureKey: provenance.captureKey === key && parseCaptureKey(key)?.routePattern === target.route.routePattern,
      captureId: provenance.capture_id === target.captureId,
      surfaceId: provenance.surface_id === target.surfaceId,
      captureType: provenance.captureType === target.captureType,
      captureTitle: provenance.captureTitle === target.captureTitle,
      routePattern: provenance.routePattern === target.route.routePattern,
      runtimeSha: provenance.runtimeSha === run.runtimeSha && run.runtimeSha === expected.expectedRuntimeSha
        && run.checkoutSha === run.runtimeSha && run.repositorySha === run.checkoutSha
        && run.runtimeAttestation?.runtimeSha === run.runtimeSha && run.runtimeAttestation?.checkoutSha === run.checkoutSha
        && isSha(run.runtimeSha),
      runtimeAttestation: isRuntimeAttestationValid(run, expected.expectedRuntimeTreeSha),
      sidecarRuntimeAttestation: isRuntimeAttestationSidecarValid(run, provenance, expected.expectedRuntimeTreeSha),
      fingerprint: isSha(run.fingerprint, 64),
      manifestSha: run.manifestSha === expected.manifestSha && provenance.manifestSha256 === expected.manifestSha,
      runnerSha: isCaptureToolEvidenceValid(provenance, expected.runnerSha),
      runtimeSourceSha: isRuntimeSourceEvidenceValid(provenance, target.runtimeSource, target.runtimeSourceSha),
      view: provenance.activeView === target.view.id && provenance.role === target.role,
      runSelection: run.selections?.some((selection) => selection.captureKey === key
        && selection.capture_id === target.captureId && selection.captureType === target.captureType
        && selection.surface_id === target.surfaceId && selection.captureTitle === target.captureTitle
        && selection.sessionProfile === target.role && selection.viewport === target.viewport) === true,
      preferences: provenance.locale === expectedLocale && provenance.language === expectedLocale
        && provenance.mode === "exhaustif" && provenance.displayMode === "exhaustif" && provenance.theme === "mixed"
        && run.options?.locale === expectedLocale && run.options?.mode === "exhaustif"
        && run.options?.displayMode === "exhaustif" && run.options?.theme === "mixed",
      timestamp: Number.isFinite(capturedAt) && capturedAt <= Date.now() + 60_000,
    };
    const failures = Object.entries(checks).filter(([, passed]) => !passed).map(([name]) => name);
    const valid = failures.length === 0;
    return {
      valid,
      validationFailures: failures,
      image: path.relative(root, imagePath).split(path.sep).join("/"),
      provenance: path.relative(root, provenancePath).split(path.sep).join("/"),
      sha256: imageSha,
      capturedAt: provenance.capturedAt,
      browser: provenance.browser ?? null,
      mode: provenance.mode ?? null,
      displayMode: provenance.displayMode ?? null,
      theme: provenance.theme ?? null,
      language: provenance.language ?? null,
      captureTitle: provenance.captureTitle ?? null,
      surfaceId: provenance.surface_id ?? null,
      pageTitle: provenance.pageTitle ?? null,
      captureType: provenance.captureType ?? null,
      visualReview: getVisualReview(run, target, imageSha),
      runtimeSha: provenance.runtimeSha ?? null,
      runtimeSourceSha256: provenance.runtimeSourceSha256 ?? null,
      confidentialityFlag: hasConfidentialityFlag(provenance),
    };
  } catch { return { valid: false }; }
}

async function indexRunArtifacts(root, expected) {
  const index = new Map();
  for (const manifestFile of await listRunManifests(root)) {
    let run;
    const safeManifest = safePathWithin(root, path.relative(root, manifestFile));
    if (!safeManifest) continue;
    try { run = await readJson(safeManifest); } catch { continue; }
    const runDir = path.dirname(manifestFile);
    const runIdentityValid = run.schemaVersion === 2
      && typeof run.runId === "string"
      && (run.status === "completed" || (!run.status && !Object.values(run.captures ?? {}).some((entry) => entry?.status === "running")))
      && run.runtimeSha === run.checkoutSha
      && run.repositorySha === run.checkoutSha
      && run.runtimeAttestation?.runtimeSha === run.runtimeSha
      && run.runtimeAttestation?.checkoutSha === run.checkoutSha
      && isRuntimeAttestationValid(run, expected.expectedRuntimeTreeSha)
      && isSha(run.runtimeSha)
      && isSha(run.fingerprint, 64)
      && run.manifestSha === expected.manifestSha
      && run.options?.locale === "fr-FR"
      && run.options?.mode === "exhaustif"
      && run.options?.displayMode === "exhaustif"
      && run.options?.theme === "mixed";
    for (const [captureKey, capture] of Object.entries(run.captures ?? {})) {
      const parsed = parseCaptureKey(captureKey);
      if (!parsed) continue;
      const target = expected.targets.get(captureKey);
      if (!target) continue;
      let candidates = index.get(captureKey);
      if (!candidates) { candidates = []; index.set(captureKey, candidates); }
      const artifacts = [];
      if (runIdentityValid && capture.status === "success") {
        for (const artifact of capture.artifacts ?? []) {
          artifacts.push(await verifyArtifact(root, runDir, run, captureKey, target, artifact, expected));
        }
      }
      candidates.push({
        runId: run.runId,
        runtimeSha: run.runtimeSha ?? null,
        capturedAt: capture.updatedAt ?? run.createdAt ?? null,
        captureStatus: capture.status ?? "unknown",
        confidentialityFlag: hasConfidentialityFlag(run, capture),
        runIdentityValid,
        artifacts,
      });
    }
  }
  return index;
}

export async function buildGalleryData(manifest, artifactRoot = runRoot, { expectedRuntimeSha = process.env.CMM_CAPTURE_EXPECTED_RUNTIME_SHA ?? null, manifestFile = manifestPath, sourceRoot = repoRoot, expectedInput = null } = {}) {
  const input = expectedInput ?? await expectedCaptureInputs(manifest, manifestFile, { sourceRoot, expectedRuntimeSha });
  input.expectedRuntimeSha = expectedRuntimeSha;
  input.expectedRuntimeValid = isSha(expectedRuntimeSha);
  input.expectedRuntimeTreeSha = input.expectedRuntimeValid ? getCandidateTreeSha(repoRoot, expectedRuntimeSha) : "";
  const artifacts = await indexRunArtifacts(artifactRoot, input);
  const items = [];
  for (const [routeIndex, route] of (manifest.routes ?? []).entries()) {
    const views = route.captureViews?.length ? route.captureViews : [{ id: "default", route: route.captureUrl ?? route.route, sessionProfile: route.sessionProfile }];
    for (const [viewIndex, view] of views.entries()) {
      const captureId = view.capture_id ?? createDerivedCaptureId(route.routePattern, view.id);
      const role = view.sessionProfile ?? route.sessionProfile ?? route.accessScenarios?.[0]?.sessionProfile ?? "unknown";
      for (const viewport of ["desktop", "mobile"]) {
        let status;
        let technicalStatus;
        let visualStatus = "not-reviewed";
        let artifact = null;
        const key = buildCaptureKey({ routePattern: route.routePattern, viewId: view.id, sessionProfile: role, viewport, captureId });
        const records = artifacts.get(key) ?? [];
        const campaignRecords = input.expectedRuntimeValid ? records.filter((candidate) => candidate.runtimeSha === expectedRuntimeSha) : [];
        const sortedRecords = [...campaignRecords].sort((a, b) => String(b.capturedAt ?? "").localeCompare(String(a.capturedAt ?? "")) || String(b.runId).localeCompare(String(a.runId)));
        const successful = sortedRecords.find((candidate) => candidate.runIdentityValid && candidate.artifacts.some((entry) => entry.valid && !entry.confidentialityFlag));
        const record = successful ?? sortedRecords[0] ?? null;
        if (route.classification === "PURE_REDIRECT") status = technicalStatus = "redirect";
        else if (route.classification === "PATTERN_ONLY") status = technicalStatus = "pattern-no-render";
        else if (!input.expectedRuntimeValid && records.length) status = technicalStatus = "runtime-expectation-required";
        else if (!record && records.some((candidate) => candidate.runtimeSha !== expectedRuntimeSha)) status = technicalStatus = "runtime-mismatch";
        else if (record?.captureStatus === "failed") status = technicalStatus = "capture-failed";
        else if (hasConfidentialityFlag(route, view, record) || record?.artifacts.some((entry) => entry.confidentialityFlag)) {
          artifact = record?.artifacts.find((entry) => entry.valid) ?? null;
          status = technicalStatus = "confidential";
          visualStatus = "excluded";
        }
        else if (record?.runIdentityValid && record.artifacts.some((entry) => entry.valid && !entry.confidentialityFlag)) {
          artifact = record.artifacts.find((entry) => entry.valid && !entry.confidentialityFlag);
          status = artifact.visualReview?.decision === "accepted" ? "visually-validated"
            : artifact.visualReview?.decision === "rejected" ? "visual-review-rejected" : "awaiting-visual-review";
          technicalStatus = "valid";
          visualStatus = status === "visually-validated" ? "validated" : status === "visual-review-rejected" ? "rejected" : "pending";
        } else if (resolveCaptureViewAvailability(route, view).status === "required-before-capture") status = technicalStatus = "fixture-missing";
        else if (record) status = technicalStatus = "invalid-provenance";
        else status = technicalStatus = "missing";
        const reviewCategory = status === "awaiting-visual-review" ? "review"
          : status === "visual-review-rejected" ? "retry"
            : status === "capture-failed" ? "failed"
              : status === "fixture-missing" ? "fixture"
                : status === "confidential" ? "confidential"
                  : ["redirect", "pattern-no-render"].includes(status) ? "outside"
                    : ["missing", "runtime-mismatch", "runtime-expectation-required"].includes(status) ? "session"
                      : "other";
        items.push({
          family: route.ownerFiche?.replace(/^\.\//u, "").split(/[\\/]/u)[1] ?? "sans-famille",
          navigationOrder: routeIndex * 1000 + viewIndex,
          route: route.route,
          surface_id: route.surface_id ?? null,
          expectedCapture: !["PURE_REDIRECT", "PATTERN_ONLY"].includes(route.classification),
          capture_id: `${captureId}-${viewport}`,
          title: artifact?.captureTitle ?? view.title ?? route.pageTitle ?? view.id,
          pageTitle: artifact?.pageTitle ?? view.pageTitle ?? route.pageTitle ?? null,
          type: view.type ?? "PAGE",
          surfaceKind: view.type === "QA" || /local launcher only/u.test(route.fixture?.environment ?? "") ? "QA" : "réelle",
          captureType: view.type ?? null,
          routePattern: route.routePattern,
          url: view.route ?? route.captureUrl ?? route.route,
          role,
          view: view.id,
          tab: view.expectedQuery?.tab ?? null,
          viewport,
          status,
          reviewCategory,
          technicalStatus,
          visualStatus,
          classification: route.classification,
          ownerFiche: route.ownerFiche ?? null,
          runtimeSource: route.runtimeSource ?? null,
          runId: record?.runId ?? null,
          image: status === "confidential" ? null : artifact?.image ?? null,
          provenance: status === "confidential" ? null : artifact?.provenance ?? null,
          sha256: artifact?.sha256 ?? null,
          capturedAt: artifact?.capturedAt ?? null,
          browser: artifact?.browser ?? null,
          mode: artifact?.mode ?? null,
          theme: artifact?.theme ?? null,
          language: artifact?.language ?? null,
          runtimeSourceSha256: artifact?.runtimeSourceSha256 ?? null,
          runtimeSha: artifact?.runtimeSha ?? record?.runtimeSha ?? null,
          visualReview: artifact?.visualReview ?? null,
          validationFailures: record?.artifacts?.find((entry) => !entry.valid)?.validationFailures ?? (record && !record.runIdentityValid ? ["run-identity"] : []),
        });
      }
    }
  }
  return { generatedAt: new Date().toISOString(), manifestType: manifest.manifestType, expectedRuntimeSha, items };
}

export function renderGallery(data) {
  const browserData = {
    ...data,
    items: (data.items ?? []).map((item) => {
      if (item.reviewCategory !== "confidential" && !hasConfidentialityFlag(item)) return item;
      const {
        family, navigationOrder, surface_id, expectedCapture, capture_id, title, pageTitle,
        type, surfaceKind, captureType, route, routePattern, role, view, tab, viewport,
        status, reviewCategory, technicalStatus, visualStatus, classification, runId,
        sha256: imageSha256, capturedAt, browser, mode, theme, language,
        runtimeSourceSha256, runtimeSha, visualReview, validationFailures,
      } = item;
      return {
        family, navigationOrder, surface_id, expectedCapture, capture_id, title, pageTitle,
        type, surfaceKind, captureType, route, routePattern, role, view, tab, viewport,
        status, reviewCategory: "confidential", technicalStatus, visualStatus,
        classification, runId, sha256: imageSha256, capturedAt, browser, mode, theme,
        language, runtimeSourceSha256, runtimeSha, visualReview, validationFailures,
        image: null, provenance: null,
      };
    }),
  };
  const payload = safeJson(browserData);
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CleanMyMap · Revue des captures</title>
<style>
*{box-sizing:border-box}:root{font:15px/1.5 system-ui,sans-serif;color:#172820;background:#f5f7f5;--line:#d6dfd8;--green:#176343;--muted:#58695f}body{margin:0}button,select{font:inherit}button{cursor:pointer;background:white;border:1px solid var(--line);border-radius:8px;padding:.55rem .85rem;color:inherit}button:hover:not(:disabled){background:#e8f2eb}button:disabled{opacity:.48;cursor:default}button:focus-visible,select:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #228a65;outline-offset:3px}a{color:var(--green)}[hidden]{display:none!important}header{background:white;border-bottom:1px solid var(--line);padding:16px clamp(14px,3vw,40px);display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}h1{font-size:20px;margin:0}.muted{color:var(--muted);font-size:13px}nav.tabs{display:flex;gap:6px;flex-wrap:wrap}nav.tabs button[aria-pressed=true]{background:var(--green);color:white;border-color:var(--green)}main{max-width:1760px;margin:auto;padding:16px clamp(12px,3vw,36px)}.intro{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px}.progress{font-size:14px;font-weight:650}progress{width:160px;height:9px;accent-color:var(--green);vertical-align:middle;margin-left:8px}.nav{position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:8px;background:#f5f7f5;padding:10px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}.nav select{min-width:0;flex:1;background:white;border:1px solid var(--line);border-radius:8px;padding:.6rem;max-width:100%}.nav strong{min-width:65px;text-align:center}.heading{margin:18px 0 12px}.heading h2{font-size:22px;margin:0}.heading .meta{font-size:13px;color:var(--muted);overflow-wrap:anywhere}.pair{display:grid;grid-template-columns:minmax(0,1.9fr) minmax(0,1fr);gap:14px}.shot{background:white;border:1px solid var(--line);border-radius:12px;min-width:0;overflow:hidden}.shot-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid var(--line)}.shot-head h3{margin:0;font-size:15px}.image-area{height:clamp(280px,68vh,880px);overflow:auto;background:#edf1ee;padding:8px;overscroll-behavior:contain}.image-area img{display:block;width:100%;height:auto;margin:auto;max-width:1440px}.mobile .image-area img{max-width:430px}.image-area a{display:block}.placeholder{height:100%;min-height:110px;display:grid;place-items:center;text-align:center;color:var(--muted);padding:18px}.decision{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:12px 14px}.decision button[aria-pressed=true]{background:var(--green);color:white;border-color:var(--green)}.decision button[data-decision=rejected][aria-pressed=true]{background:#984622;border-color:#984622}.observation{display:block;width:100%;min-height:64px;border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit;resize:vertical}.pair-action{display:flex;justify-content:flex-end;margin-top:12px}.pair-action button{background:var(--green);color:white;border-color:var(--green);font-weight:650}.details{border-top:1px solid var(--line);padding:8px 14px;color:var(--muted);font-size:12px;overflow-wrap:anywhere}.details summary{cursor:pointer}.details dl{margin:8px 0;display:grid;grid-template-columns:max-content 1fr;gap:4px 12px}.details dd{margin:0}.error{color:#8f421f}.inventory-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:16px}.metric,.inventory-group{background:white;border:1px solid var(--line);border-radius:10px;padding:12px}.metric strong{display:block;font-size:22px}.inventory-group{margin:10px 0}.inventory-group summary{cursor:pointer;font-weight:650}.footer-note{margin-top:16px;font-size:13px;color:var(--muted)}@media(max-width:720px){.pair{grid-template-columns:1fr}.image-area{height:58vh}.nav select{flex-basis:100%;order:4}.heading h2{font-size:19px}.intro progress{width:90px}}
</style></head><body>
<header><div><h1>CleanMyMap · Revue des captures</h1><p class="muted" id="campaign"></p></div><nav class="tabs" aria-label="Vue de la galerie"><button id="reviewTab" aria-pressed="true">À examiner</button><button id="inventoryTab" aria-pressed="false">Inventaire et blocages</button></nav></header>
<main><section id="reviewView"><div class="intro"><div><span class="progress" id="progressText" aria-live="polite"></span><progress id="progressBar" value="0" max="1"></progress><p class="muted">Parcourez les captures éligibles. Vos décisions restent des brouillons locaux.</p></div><button id="export" disabled>Exporter mes décisions</button></div><nav class="nav" aria-label="Navigation entre les surfaces"><button id="previous">Précédent</button><strong id="position" aria-live="polite"></strong><button id="next">Suivant</button><select id="jump" aria-label="Aller directement à une surface"></select></nav><div class="heading" id="heading"></div><div class="pair" id="pair"></div><div class="pair-action" id="pairAction"></div><p class="footer-note">Ouvrez une image pour la voir en pleine résolution. Les flèches gauche et droite changent de surface. Une décision locale n’enregistre pas de validation canonique.</p><p id="storageNotice" class="footer-note" hidden>La sauvegarde locale est indisponible : exportez vos décisions avant de fermer cette page.</p></section><section id="inventoryView" hidden><h2>Inventaire et blocages</h2><p class="muted">Les captures manquantes, échouées, refusées et exclues restent dans cette vue secondaire.</p><div id="metrics" class="inventory-summary"></div><div id="inventory"></div></section></main>
<script type="application/json" id="data">${payload}</script><script>
"use strict";const data=JSON.parse(document.getElementById("data").textContent),items=data.items||[],byId=id=>document.getElementById(id),E=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const names={"00-homepage":"Accueil","01-accueil-pilotage":"Accueil et pilotage","02-agir":"Agir","03-cartographie-impact":"Cartographie et impact","04-reseau-discussions":"Réseau et discussions","05-apprendre":"Apprendre","06-auth-onboarding":"Connexion et inscription","07-legal":"Informations légales","08-systeme-utilitaires":"Système et utilitaires","09-admin-superadmin":"Administration","10-print-export":"Impression et export","sans-famille":"Autres surfaces"},reasons={retry:"À reprendre",failed:"Échec de capture",fixture:"Fixture requise",confidential:"Exclue pour confidentialité",outside:"Hors capture",session:"Capture ou session indisponible",other:"Autre statut"};
const expectedRuntimeSha=data.expectedRuntimeSha,eligible=items.filter(x=>x.reviewCategory==="review"&&x.technicalStatus==="valid"&&x.image&&/^[a-f0-9]{64}$/u.test(x.sha256||"")&&x.runtimeSha===expectedRuntimeSha&&!x.confidentialityFlag),eligibleIds=new Set(eligible.map(x=>x.capture_id)),byCaptureId=new Map(items.map(x=>[x.capture_id,x]));
const safeImagePath=p=>typeof p==="string"&&/^[A-Za-z0-9._/-]+$/u.test(p)&&!p.startsWith("/")&&!p.split("/").includes("..")&&p.endsWith(".webp"),key=x=>[x.surface_id||x.routePattern,x.capture_id?.replace(/-(?:desktop|mobile)$/u,"")||x.view,x.role].join("|"),groupMap=new Map();for(const x of items){if(!x.expectedCapture)continue;const k=key(x);if(!groupMap.has(k))groupMap.set(k,{});groupMap.get(k)[x.viewport]=x}const groups=[...groupMap.values()].filter(g=>Object.values(g).some(x=>eligibleIds.has(x.capture_id))).sort((a,b)=>{const x=a.desktop||a.mobile,y=b.desktop||b.mobile,fx=Number.parseInt(x.family,10),fy=Number.parseInt(y.family,10);return(Number.isFinite(fx)?fx:999)-(Number.isFinite(fy)?fy:999)||(x.navigationOrder??0)-(y.navigationOrder??0)||String(x.title).localeCompare(String(y.title),"fr")});
let index=0;const decisions=new Map(),notes=new Map(),loadedImages=new Set(),refreshers=new Map(),storageKey="cmm-human-draft-v1:"+(expectedRuntimeSha||"unknown");function identityMatches(v,x){return Boolean(x&&eligibleIds.has(v?.capture_id)&&v.runId===x.runId&&v.runtimeSha===x.runtimeSha&&v.imageSha256===x.sha256)}try{const saved=JSON.parse(localStorage.getItem(storageKey)||"[]"),savedDecisions=Array.isArray(saved)?saved:(saved.decisions||[]),savedNotes=Array.isArray(saved)?[]:(saved.notes||[]);for(const v of savedDecisions){const x=byCaptureId.get(v?.capture_id);if(identityMatches(v,x)&&["accepted","rejected"].includes(v.decision)){decisions.set(v.capture_id,v);if(typeof v.note==="string"&&v.note)notes.set(v.capture_id,{capture_id:v.capture_id,runId:x.runId,runtimeSha:x.runtimeSha,imageSha256:x.sha256,note:v.note})}}for(const v of savedNotes){const x=byCaptureId.get(v?.capture_id);if(identityMatches(v,x)&&typeof v.note==="string"&&v.note)notes.set(v.capture_id,{capture_id:x.capture_id,runId:x.runId,runtimeSha:x.runtimeSha,imageSha256:x.sha256,note:v.note})}const probe=storageKey+":probe";localStorage.setItem(probe,"1");localStorage.removeItem(probe)}catch{byId("storageNotice").hidden=false}function save(){try{localStorage.setItem(storageKey,JSON.stringify({decisions:[...decisions.values()],notes:[...notes.values()]}))}catch{byId("storageNotice").hidden=false}}function setDecision(x,decision){const prior=decisions.get(x.capture_id),note=notes.get(x.capture_id)?.note;decisions.set(x.capture_id,{capture_id:x.capture_id,runId:x.runId,runtimeSha:x.runtimeSha,imageSha256:x.sha256,decision,...(note?{note}:{}),reviewedAt:prior?.decision===decision?prior.reviewedAt:new Date().toISOString()})}function progress(){const n=decisions.size;byId("progressText").textContent=n+" / "+eligible.length+" images décidées";byId("progressBar").max=eligible.length||1;byId("progressBar").value=n;byId("export").disabled=!n}

function imageFor(x,viewport){const root=E("section","shot "+viewport),top=E("div","shot-head");top.append(E("h3",null,viewport==="desktop"?"Desktop":"Mobile"));root.append(top);const area=E("div","image-area");root.append(area);if(!x||!eligibleIds.has(x.capture_id)||!safeImagePath(x.image)){area.append(E("div","placeholder",x?reasons[x.reviewCategory]||"Capture indisponible":"Capture indisponible"));return root}const a=E("a");a.href=x.image;a.target="_blank";a.rel="noopener noreferrer";a.setAttribute("aria-label","Ouvrir la capture "+(x.title||x.route)+" en pleine résolution");top.append(a);const img=E("img");img.alt=(x.title||x.route)+" · "+viewport;a.append(img);area.append(a);const row=E("div","decision"),buttons=[],state=E("span","muted");function refresh(){const d=decisions.get(x.capture_id);for(const b of buttons)b.setAttribute("aria-pressed",String(d?.decision===b.dataset.decision));state.textContent=d?(d.decision==="accepted"?"Acceptée (brouillon)":"À reprendre (brouillon)"):"Non examinée"}refreshers.set(x.capture_id,refresh);for(const [decision,label] of [["accepted","Accepter"],["rejected","À reprendre"]]){const b=E("button",null,label);b.dataset.decision=decision;b.disabled=true;b.addEventListener("click",()=>{if(!img.complete||!img.naturalWidth)return;setDecision(x,decision);save();refresh();progress()});buttons.push(b);row.append(b)}row.append(state);root.append(row);const note=E("textarea","observation");note.maxLength=2000;note.setAttribute("aria-label","Observation facultative pour "+(x.title||x.route)+" · "+viewport);note.placeholder="Observation facultative";note.value=notes.get(x.capture_id)?.note||"";note.addEventListener("input",()=>{const value=note.value.slice(0,2000);if(value)notes.set(x.capture_id,{capture_id:x.capture_id,runId:x.runId,runtimeSha:x.runtimeSha,imageSha256:x.sha256,note:value});else notes.delete(x.capture_id);const prior=decisions.get(x.capture_id);if(prior){if(value)prior.note=value;else delete prior.note}save()});root.append(note);refresh();img.addEventListener("load",()=>{if(img.naturalWidth){loadedImages.add(x.capture_id);buttons.forEach(b=>b.disabled=false);updatePairAction()}});img.addEventListener("error",()=>{loadedImages.delete(x.capture_id);area.replaceChildren(E("div","placeholder error","Image introuvable dans le run de captures."));buttons.forEach(b=>b.disabled=true);updatePairAction()});img.src=x.image;const details=E("details","details");details.append(E("summary",null,"Détails techniques"));const dl=E("dl");for(const [label,value] of [["Identifiant",x.capture_id],["Run",x.runId],["Rôle",x.role],["SHA runtime",x.runtimeSha],["SHA-256 image",x.sha256],["Date UTC",x.capturedAt],["Navigateur",x.browser],["Provenance runtime",x.runtimeSourceSha256]])dl.append(E("dt",null,label),E("dd",null,value||"Non renseigné"));details.append(dl);if(x.provenance){const link=E("a",null,"Ouvrir le fichier de provenance");link.href=x.provenance;link.target="_blank";link.rel="noopener noreferrer";details.append(link)}root.append(details);return root}
function updatePairAction(){const host=byId("pairAction");host.replaceChildren();const g=groups[index];if(!g?.desktop||!g?.mobile||!eligibleIds.has(g.desktop.capture_id)||!eligibleIds.has(g.mobile.capture_id))return;const b=E("button",null,"Accepter les deux images de cette paire");b.disabled=!(loadedImages.has(g.desktop.capture_id)&&loadedImages.has(g.mobile.capture_id));b.addEventListener("click",()=>{if(b.disabled)return;for(const x of [g.desktop,g.mobile]){setDecision(x,"accepted");refreshers.get(x.capture_id)?.()}save();progress()});host.append(b)}function render(){const g=groups[index];loadedImages.clear();refreshers.clear();byId("position").textContent=groups.length?(index+1)+" / "+groups.length:"0 / 0";byId("previous").disabled=index<=0;byId("next").disabled=index>=groups.length-1;byId("jump").value=String(index);byId("heading").replaceChildren();byId("pair").replaceChildren();byId("pairAction").replaceChildren();if(!g){byId("heading").append(E("p",null,"Aucune capture éligible à examiner pour ce SHA."));return}const x=g.desktop||g.mobile;byId("heading").append(E("p","muted",names[x.family]||x.family),E("h2",null,[x.pageTitle&&x.pageTitle!==x.title?x.pageTitle:null,x.title||x.route].filter(Boolean).join(" · ")),E("p","heading meta",(x.url||x.route)+" · "+x.role+(x.surfaceKind==="QA"?" · Aperçu QA":"")));byId("pair").append(imageFor(g.desktop,"desktop"),imageFor(g.mobile,"mobile"));updatePairAction()}function move(n){index=Math.max(0,Math.min(groups.length-1,n));render()}
const familyOptions=new Map();groups.forEach((g,i)=>{const x=g.desktop||g.mobile;let og=familyOptions.get(x.family);if(!og){og=E("optgroup");og.label=names[x.family]||x.family;familyOptions.set(x.family,og);byId("jump").append(og)}const o=E("option",null,[x.pageTitle&&x.pageTitle!==x.title?x.pageTitle:null,x.title||x.route,x.role!=="anonymous"?"("+x.role+")":null].filter(Boolean).join(" · "));o.value=String(i);og.append(o)});
for(const category of ["retry","failed","fixture","confidential","outside","session","other"]){const rows=items.filter(x=>x.reviewCategory===category);if(!rows.length)continue;const metric=E("div","metric");metric.append(E("strong",null,String(rows.length)),E("span","muted",reasons[category]));byId("metrics").append(metric);const detail=E("details","inventory-group");detail.append(E("summary",null,reasons[category]+" ("+rows.length+")"));for(const x of rows)detail.append(E("p","muted",[x.title||x.route,x.viewport,x.role].filter(Boolean).join(" · ")));byId("inventory").append(detail)}
byId("previous").onclick=()=>move(index-1);byId("next").onclick=()=>move(index+1);byId("jump").onchange=e=>move(Number(e.target.value));document.addEventListener("keydown",e=>{if(byId("reviewView").hidden||e.altKey||e.ctrlKey||e.metaKey||/^(INPUT|SELECT|TEXTAREA|BUTTON|A|SUMMARY)$/u.test(e.target.tagName)||e.target.closest(".image-area"))return;if(e.key==="ArrowLeft")move(index-1);if(e.key==="ArrowRight")move(index+1)});byId("export").onclick=()=>{const decided=[...decisions.values()];if(!decided.length)return;const out={schemaVersion:1,kind:"human-review-draft",runtimeSha:expectedRuntimeSha,canonicalReview:false,decisions:decided},url=URL.createObjectURL(new Blob([JSON.stringify(out,null,2)+"\\n"],{type:"application/json"})),a=E("a");a.href=url;a.download="cleanmymap-revue-humaine-brouillon.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)};function switchView(review){byId("reviewView").hidden=!review;byId("inventoryView").hidden=review;byId("reviewTab").setAttribute("aria-pressed",String(review));byId("inventoryTab").setAttribute("aria-pressed",String(!review))}byId("reviewTab").onclick=()=>switchView(true);byId("inventoryTab").onclick=()=>switchView(false);byId("campaign").textContent="SHA "+(expectedRuntimeSha||"non déterminé")+" · "+eligible.length+" captures recevables";progress();render();
</script></body></html>`;
}

async function generateGallery({ manifestFile = manifestPath, artifactRoot = runRoot, outputFile = path.join(artifactRoot, "gallery.html"), expectedRuntimeSha = process.env.CMM_CAPTURE_EXPECTED_RUNTIME_SHA ?? null } = {}) {
  const materialization = isSha(expectedRuntimeSha) ? materializeCandidate(repoRoot, expectedRuntimeSha, ["documentation/pages_site/screen/capture-manifest.json", "documentation/pages_site/screen/capture-pages.mjs"]) : null;
  try {
  const sourceRoot = materialization?.candidateTreeRoot ?? repoRoot;
  const candidateFingerprint = materialization ? fingerprintCandidateTree(sourceRoot, materialization.trackedPaths) : null;
  const candidateManifest = materialization ? path.join(sourceRoot, "documentation/pages_site/screen/capture-manifest.json") : manifestFile;
  const manifest = await readJson(candidateManifest);
  const data = await buildGalleryData(manifest, artifactRoot, { expectedRuntimeSha, manifestFile: candidateManifest, sourceRoot });
  if (materialization && fingerprintCandidateTree(sourceRoot, materialization.trackedPaths) !== candidateFingerprint) throw new Error("Materialized capture candidate changed while generating the gallery.");
  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  await fs.writeFile(outputFile, renderGallery(data), { flag: "w" });
  return { outputFile, itemCount: data.items.length, counts: Object.fromEntries([...new Set(data.items.map((item) => item.status))].map((status) => [status, data.items.filter((item) => item.status === status).length])) };
  } finally { materialization?.cleanup(); }
}

export async function createReviewValidationContext(expectedRuntimeSha, artifactRoot) {
  const materialization = materializeCandidate(repoRoot, expectedRuntimeSha, ["documentation/pages_site/screen/capture-manifest.json", "documentation/pages_site/screen/capture-pages.mjs"]);
  try {
    const sourceRoot = materialization.candidateTreeRoot;
    const candidateFingerprint = fingerprintCandidateTree(sourceRoot, materialization.trackedPaths);
    const candidateManifest = path.join(sourceRoot, "documentation/pages_site/screen/capture-manifest.json");
    const manifest = await readJson(candidateManifest);
    const expected = await expectedCaptureInputs(manifest, candidateManifest, { sourceRoot, expectedRuntimeSha });
    expected.expectedRuntimeSha = expectedRuntimeSha;
    expected.expectedRuntimeTreeSha = getCandidateTreeSha(repoRoot, expectedRuntimeSha);
    const data = await buildGalleryData(manifest, artifactRoot, { expectedRuntimeSha, manifestFile: candidateManifest, sourceRoot, expectedInput: expected });
    if (fingerprintCandidateTree(sourceRoot, materialization.trackedPaths) !== candidateFingerprint) throw new Error("Materialized capture candidate changed while validating a visual review.");
    return { materialization, sourceRoot, candidateFingerprint, manifest, expected, data, expectedRuntimeSha, artifactRoot: path.resolve(artifactRoot) };
  } catch (error) {
    materialization.cleanup();
    throw error;
  }
}

async function revalidateReviewArtifact({ context, run, runId, captureId, examinedImageSha256, artifactRoot }) {
  if (fingerprintCandidateTree(context.sourceRoot, context.materialization.trackedPaths) !== context.candidateFingerprint) {
    throw new Error("Batch visual review candidate changed while validating reviews.");
  }
  const item = context.data.items.find((candidate) => candidate.runId === runId && candidate.capture_id === captureId);
  if (!item || item.technicalStatus !== "valid" || !item.sha256) {
    throw new Error("Visual review can only be recorded for a technically valid capture with its examined image SHA-256.");
  }
  if (item.sha256 !== examinedImageSha256) throw new Error("Examined image SHA-256 does not match the captured image.");
  const expectedEntry = [...context.expected.targets.entries()].find(([, target]) => target.captureId === captureId
    && target.route.routePattern === item.routePattern && target.role === item.role);
  if (!expectedEntry) throw new Error("Visual review capture is absent from the attested capture manifest.");
  const [captureKey, target] = expectedEntry;
  const capture = run.captures?.[captureKey];
  if (!capture || capture.status !== "success" || hasConfidentialityFlag(run, capture, target.route, target.view)) {
    throw new Error("Visual review is forbidden for confidential or changed capture data.");
  }
  const selectedArtifact = (capture.artifacts ?? []).find((artifact) => {
    const imagePath = safePathWithin(path.join(artifactRoot, runId), artifact.image);
    const provenancePath = safePathWithin(path.join(artifactRoot, runId), artifact.provenance);
    return imagePath && provenancePath
      && path.relative(artifactRoot, imagePath).split(path.sep).join("/") === item.image
      && path.relative(artifactRoot, provenancePath).split(path.sep).join("/") === item.provenance;
  });
  if (!selectedArtifact) throw new Error("Visual review image or provenance paths changed after prevalidation.");
  const fresh = await verifyArtifact(artifactRoot, path.join(artifactRoot, runId), run, captureKey, target, selectedArtifact, context.expected);
  if (!fresh.valid || fresh.confidentialityFlag || hasConfidentialityFlag(run, capture, target.route, target.view, fresh)) {
    throw new Error("Visual review image, provenance, or confidentiality status changed after prevalidation.");
  }
  if (fresh.sha256 !== examinedImageSha256 || fresh.runtimeSha !== context.expectedRuntimeSha) {
    throw new Error("Visual review image or runtime digest changed after prevalidation.");
  }
  const selection = run.selections?.find((entry) => entry.capture_id === captureId);
  if (!selection || selection.captureKey !== captureKey || selection.surface_id !== target.surfaceId
    || selection.captureType !== target.captureType || selection.captureTitle !== target.captureTitle
    || selection.sessionProfile !== target.role || selection.viewport !== target.viewport) {
    throw new Error("Visual review selection identity no longer matches the attested capture.");
  }
  return fresh;
}

export async function applyVisualReview({ runId, captureId, reviewer, decision, examinedImageSha256, expectedRuntimeSha, note, reviewedAt, artifactRoot = runRoot } = {}, { dryRun = false, idempotent = false, validationContext = null } = {}) {
  if (!safeRunId(runId) || typeof captureId !== "string" || !captureId || !isSha(expectedRuntimeSha)
    || !/^[a-f0-9]{64}$/u.test(examinedImageSha256 ?? "") || !["accepted", "rejected"].includes(decision)) {
    throw new TypeError("Visual review requires a run id, capture id, exact examined image SHA-256, explicit decision, and runtime SHA.");
  }
  const runDir = safePathWithin(artifactRoot, runId);
  if (!runDir) throw new Error("Visual review run directory is invalid.");
  const releaseLock = await acquireCaptureRunWriteLock(runDir);
  let ownedContext = null;
  try {
    const runFile = safePathWithin(artifactRoot, `${runId}/run-manifest.json`);
    if (!runFile) throw new Error("Visual review run manifest path is invalid.");
    const initialBytes = (await readFileNoFollow(runFile, { maxBytes: 16 * 1024 * 1024, label: "capture run manifest" })).bytes;
    const run = JSON.parse(initialBytes.toString("utf8"));
    if (run.runId !== runId || run.runtimeSha !== expectedRuntimeSha) throw new Error("Visual review run identity changed during review.");
    const captureStatuses = Object.values(run.captures ?? {}).map((entry) => entry?.status);
    if (run.status === "running" || captureStatuses.includes("running")
      || (run.status !== "completed" && captureStatuses.some((status) => !["success", "failed"].includes(status)))) {
      throw new Error("Visual review is forbidden while the capture run is still being written.");
    }
    if (validationContext && (validationContext.expectedRuntimeSha !== expectedRuntimeSha || validationContext.artifactRoot !== path.resolve(artifactRoot))) {
      throw new Error("Batch visual review candidate or artifact scope changed while validating reviews.");
    }
    ownedContext = validationContext ? null : await createReviewValidationContext(expectedRuntimeSha, artifactRoot);
    const context = validationContext ?? ownedContext;
    await revalidateReviewArtifact({ context, run, runId, captureId, examinedImageSha256, artifactRoot });
    run.visualReviews ??= [];
    const review = createVisualReviewRecord({ captureId, imageSha256: examinedImageSha256, runtimeSha: expectedRuntimeSha, reviewer, decision, note, reviewedAt });
    const existing = run.visualReviews.find((candidate) => candidate.capture_id === captureId && candidate.imageSha256 === examinedImageSha256);
    if (existing) {
      const same = existing.schemaVersion === review.schemaVersion && existing.capture_id === review.capture_id
        && existing.imageSha256 === review.imageSha256 && existing.runtimeSha === review.runtimeSha
        && existing.reviewer === review.reviewer && existing.decision === review.decision
        && (existing.note ?? undefined) === (review.note ?? undefined) && existing.reviewedAt === review.reviewedAt;
      if (idempotent && same) return { review: existing, alreadyRecorded: true };
      throw new Error("A visual review already exists for this capture and image; use a new capture attempt to review a replacement.");
    }
    if (dryRun) return { review, alreadyRecorded: false };
    run.visualReviews.push(review);
    const currentBytes = (await readFileNoFollow(runFile, { maxBytes: 16 * 1024 * 1024, label: "capture run manifest" })).bytes;
    if (!currentBytes.equals(initialBytes)) throw new Error("Capture run manifest changed during visual review; retry against the current run.");
    const temporary = `${runFile}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(run, null, 2)}\n`, { flag: "wx" });
    try {
      const finalBytes = (await readFileNoFollow(runFile, { maxBytes: 16 * 1024 * 1024, label: "capture run manifest" })).bytes;
      if (!finalBytes.equals(initialBytes)) throw new Error("Capture run manifest changed during visual review; retry against the current run.");
      await revalidateReviewArtifact({ context, run: JSON.parse(finalBytes.toString("utf8")), runId, captureId, examinedImageSha256, artifactRoot });
      await fs.rename(temporary, runFile);
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
    return { review, alreadyRecorded: false };
  } finally {
    ownedContext?.materialization.cleanup();
    await releaseLock();
  }
}

export async function recordVisualReview(options = {}) {
  return (await applyVisualReview(options)).review;
}

export async function importVisualReviewBatch({ inputFile, reviewer, artifactRoot = runRoot } = {}) {
  if (typeof inputFile !== "string" || !inputFile || typeof reviewer !== "string" || !reviewer.trim()) {
    throw new TypeError("Batch visual review import requires a JSON file and a reviewer label.");
  }
  const resolvedInput = path.resolve(inputFile);
  const bytes = (await readFileNoFollow(resolvedInput, { maxBytes: 16 * 1024 * 1024, label: "human review export" })).bytes;
  const bundle = JSON.parse(bytes.toString("utf8"));
  if (bundle?.schemaVersion !== 1 || bundle?.kind !== "human-review-draft" || bundle?.canonicalReview !== false
    || !isSha(bundle.runtimeSha) || !Array.isArray(bundle.decisions) || !bundle.decisions.length) {
    throw new TypeError("Human review export has an unsupported schema or contains no decisions.");
  }
  const unique = new Set();
  const decisions = bundle.decisions.map((entry) => {
    if (!entry || !safeRunId(entry.runId) || typeof entry.capture_id !== "string" || !entry.capture_id
      || !isSha(entry.runtimeSha) || !/^[a-f0-9]{64}$/u.test(entry.imageSha256 ?? "")
      || entry.runtimeSha !== bundle.runtimeSha || !["accepted", "rejected"].includes(entry.decision)
      || typeof entry.reviewedAt !== "string") {
      throw new TypeError("Human review export contains an invalid decision identity or digest.");
    }
    const identity = `${entry.runId}\0${entry.capture_id}`;
    if (unique.has(identity)) throw new TypeError("Human review export contains duplicate capture decisions.");
    unique.add(identity);
    return { runId: entry.runId, captureId: entry.capture_id, reviewer, decision: entry.decision,
      examinedImageSha256: entry.imageSha256, expectedRuntimeSha: entry.runtimeSha, note: entry.note, reviewedAt: entry.reviewedAt, artifactRoot };
  });
  const validationContext = await createReviewValidationContext(bundle.runtimeSha, artifactRoot);
  try {
    // Validate every member before the first write; recordVisualReview repeats run/hash checks under each run lock.
    for (const decision of decisions) await applyVisualReview(decision, { dryRun: true, idempotent: true, validationContext });
    let recorded = 0;
    let unchanged = 0;
    for (const decision of decisions) {
      const result = await applyVisualReview(decision, { idempotent: true, validationContext });
      if (result.alreadyRecorded) unchanged += 1;
      else recorded += 1;
    }
    return { runtimeSha: bundle.runtimeSha, imported: decisions.length, recorded, unchanged };
  } finally { validationContext.materialization.cleanup(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let outputFile;
  let expectedRuntimeSha = process.env.CMM_CAPTURE_EXPECTED_RUNTIME_SHA ?? null;
  let reviewRunId;
  let reviewCaptureId;
  let reviewImportFile;
  let reviewer;
  let decision = null;
  let examinedImageSha256 = null;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--runtime-sha") expectedRuntimeSha = args[++index] ?? null;
    else if (args[index].startsWith("--runtime-sha=")) expectedRuntimeSha = args[index].slice("--runtime-sha=".length);
    else if (args[index] === "--record-review") reviewRunId = args[++index] ?? null;
    else if (args[index] === "--import-reviews") reviewImportFile = args[++index] ?? null;
    else if (args[index] === "--capture-id") reviewCaptureId = args[++index] ?? null;
    else if (args[index] === "--reviewer") reviewer = args[++index] ?? null;
    else if (args[index] === "--decision") decision = args[++index] ?? null;
    else if (args[index] === "--image-sha256") examinedImageSha256 = args[++index] ?? null;
    else if (!outputFile) outputFile = path.resolve(args[index]);
    else throw new Error("Gallery accepts an output path, --record-review <run-id>, or --import-reviews <json>.");
  }
  if (reviewImportFile) {
    const imported = await importVisualReviewBatch({ inputFile: path.resolve(reviewImportFile), reviewer });
    expectedRuntimeSha = imported.runtimeSha;
    console.log(JSON.stringify({ visualReviewImport: imported }, null, 2));
  } else if (reviewRunId) {
    const review = await recordVisualReview({ runId: reviewRunId, captureId: reviewCaptureId, reviewer, decision, examinedImageSha256, expectedRuntimeSha });
    console.log(JSON.stringify({ visualReview: review }, null, 2));
  } else if (reviewCaptureId || reviewer || decision || examinedImageSha256) {
    throw new Error("Visual review options require --record-review <run-id>.");
  }
  const result = await generateGallery({ outputFile, expectedRuntimeSha });
  console.log(JSON.stringify(result, null, 2));
}
