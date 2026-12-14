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

async function readJson(filePath) {
  const { bytes } = await readFileNoFollow(filePath, { maxBytes: Number.MAX_SAFE_INTEGER });
  return JSON.parse(bytes.toString("utf8"));
}

async function hashFile(filePath) {
  const { bytes } = await readFileNoFollow(filePath, { maxBytes: Number.MAX_SAFE_INTEGER });
  return sha256(bytes);
}

const isSha = (value, length = 40) => typeof value === "string" && new RegExp(`^[a-f0-9]{${length}}$`, "u").test(value);

export function createVisualReviewRecord({ captureId, imageSha256, runtimeSha, reviewer, decision, reviewedAt = new Date().toISOString() }) {
  if (typeof captureId !== "string" || !captureId
    || !/^[a-f0-9]{64}$/u.test(imageSha256 ?? "")
    || !/^[a-f0-9]{40}$/u.test(runtimeSha ?? "")
    || typeof reviewer !== "string" || !reviewer.trim() || reviewer.trim().length > 120
    || !["accepted", "rejected"].includes(decision)
    || !Number.isFinite(Date.parse(reviewedAt)) || Date.parse(reviewedAt) > Date.now() + 60_000) {
    throw new TypeError("Visual review requires a capture id, exact image/runtime hashes, reviewer, decision, and valid timestamp.");
  }
  return { schemaVersion: 1, capture_id: captureId, imageSha256, runtimeSha, reviewer: reviewer.trim(), decision, reviewedAt };
}

function getVisualReview(run, target, artifactSha256) {
  const reviews = (run.visualReviews ?? []).filter((review) => review?.capture_id === target.captureId
    && review.imageSha256 === artifactSha256 && review.runtimeSha === run.runtimeSha);
  if (reviews.length !== 1) return null;
  const review = reviews[0];
  try {
    const normalized = createVisualReviewRecord({
      captureId: review.capture_id, imageSha256: review.imageSha256, runtimeSha: review.runtimeSha,
      reviewer: review.reviewer, decision: review.decision, reviewedAt: review.reviewedAt,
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
  for (const route of manifest.routes ?? []) {
    if (route.classification !== "AUTOMATED") continue;
    const views = route.captureViews?.length ? route.captureViews : [{ id: "default", route: route.captureUrl ?? route.route, sessionProfile: route.sessionProfile }];
    const runtimeSourceSha = await hashCaptureRuntimeSource(repoRoot, route.runtimeSource, { sourceRoot, expectedRuntimeSha });
    for (const view of views) {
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
        runIdentityValid,
        artifacts,
      });
    }
  }
  return index;
}

export async function buildGalleryData(manifest, artifactRoot = runRoot, { expectedRuntimeSha = process.env.CMM_CAPTURE_EXPECTED_RUNTIME_SHA ?? null, manifestFile = manifestPath, sourceRoot = repoRoot } = {}) {
  const input = await expectedCaptureInputs(manifest, manifestFile, { sourceRoot, expectedRuntimeSha });
  input.expectedRuntimeSha = expectedRuntimeSha;
  input.expectedRuntimeValid = isSha(expectedRuntimeSha);
  input.expectedRuntimeTreeSha = input.expectedRuntimeValid ? getCandidateTreeSha(repoRoot, expectedRuntimeSha) : "";
  const artifacts = await indexRunArtifacts(artifactRoot, input);
  const items = [];
  for (const route of manifest.routes ?? []) {
    const views = route.captureViews?.length ? route.captureViews : [{ id: "default", route: route.captureUrl ?? route.route, sessionProfile: route.sessionProfile }];
    for (const view of views) {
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
        const successful = sortedRecords.find((candidate) => candidate.runIdentityValid && candidate.artifacts.some((entry) => entry.valid));
        const record = successful ?? sortedRecords[0] ?? null;
        if (route.classification === "PURE_REDIRECT") status = technicalStatus = "redirect";
        else if (route.classification === "PATTERN_ONLY") status = technicalStatus = "pattern-no-render";
        else if (!input.expectedRuntimeValid && records.length) status = technicalStatus = "runtime-expectation-required";
        else if (!record && records.some((candidate) => candidate.runtimeSha !== expectedRuntimeSha)) status = technicalStatus = "runtime-mismatch";
        else if (record?.captureStatus === "failed") status = technicalStatus = "capture-failed";
        else if (record?.runIdentityValid && record.artifacts.some((entry) => entry.valid)) {
          artifact = record.artifacts.find((entry) => entry.valid);
          status = artifact.visualReview?.decision === "accepted" ? "visually-validated"
            : artifact.visualReview?.decision === "rejected" ? "visual-review-rejected" : "awaiting-visual-review";
          technicalStatus = "valid";
          visualStatus = status === "visually-validated" ? "validated" : status === "visual-review-rejected" ? "rejected" : "pending";
        } else if (resolveCaptureViewAvailability(route, view).status === "required-before-capture") status = technicalStatus = "fixture-missing";
        else if (record) status = technicalStatus = "invalid-provenance";
        else status = technicalStatus = "missing";
        items.push({
          family: route.ownerFiche?.replace(/^\.\//u, "").split(/[\\/]/u)[1] ?? "sans-famille",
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
          technicalStatus,
          visualStatus,
          classification: route.classification,
          ownerFiche: route.ownerFiche ?? null,
          runtimeSource: route.runtimeSource ?? null,
          runId: record?.runId ?? null,
          image: artifact?.image ?? null,
          provenance: artifact?.provenance ?? null,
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
  return { generatedAt: new Date().toISOString(), manifestType: manifest.manifestType, items };
}

export function renderGallery(data) {
  const payload = safeJson(data);
  return `<!doctype html>
<html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Galerie des captures du site</title>
<style>
:root{font:15px/1.45 system-ui,sans-serif;color:#17221e;background:#f4f6f3}body{margin:0}header{position:sticky;top:0;background:#fff;border-bottom:1px solid #d5ded8;padding:1rem 2vw;z-index:2}h1{font-size:1.35rem;margin:0 0 .75rem}.filters{display:flex;flex-wrap:wrap;gap:.55rem}input,select{font:inherit;padding:.45rem;border:1px solid #aebbb2;border-radius:.35rem;background:#fff}.grid{padding:1rem 2vw;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:1rem}.card{background:white;border:1px solid #d5ded8;border-radius:.5rem;padding:.8rem;min-width:0}.card h2{font-size:1rem;margin:.1rem 0}.meta{font-size:.84rem;color:#42534a;overflow-wrap:anywhere}.pair{display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin-top:.7rem}.shot{min-width:0}.shot img{width:100%;height:auto;display:block;border:1px solid #d5ded8}.placeholder{min-height:100px;display:grid;place-items:center;text-align:center;background:#f3f5f3;color:#526158;border:1px dashed #aebbb2}.tag{display:inline-block;background:#e8eee9;border-radius:1rem;padding:.12rem .5rem;margin:.25rem .25rem 0 0}.status-invalid,.status-blocked{background:#ffeadf}.status-manual{background:#eee9fa}.counts{margin-top:.45rem;color:#526158}.open{display:block;font-size:.82rem;margin:.3rem 0}.empty{padding:2rem;text-align:center}@media(max-width:650px){header{position:static}.grid{padding:.65rem}.pair{grid-template-columns:1fr 1fr;font-size:.8rem}.card{padding:.55rem}}
</style>
<header><h1>Galerie des captures documentaires</h1><p>Comparaison desktop/mobile des surfaces du manifeste.</p><div class="filters"><input id="search" type="search" placeholder="Rechercher titre ou URL"><select id="family"><option value="">Toutes les familles</option></select><select id="route"><option value="">Toutes les routes</option></select><select id="subview"><option value="">Toutes les sous-vues</option></select><select id="role"><option value="">Tous les rôles</option></select><select id="type"><option value="">Tous les types</option></select><select id="status"><option value="">Tous les statuts</option></select></div><div class="counts" id="counts"></div></header><main class="grid" id="grid"></main>
<script type="application/json" id="data">${payload}</script><script>
const data=JSON.parse(document.getElementById('data').textContent),items=data.items;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={'awaiting-visual-review':'Provenance valide · revue visuelle requise','visually-validated':'Validation visuelle effective','visual-review-rejected':'Revue visuelle refusée','invalid-provenance':'Provenance invalide',missing:'Capture manquante','runtime-expectation-required':'SHA de campagne requis','runtime-mismatch':'Runtime différent','capture-failed':'Échec de capture','fixture-missing':'Fixture manquante',manual:'Surface manuelle','pattern-no-render':'Pattern sans rendu',redirect:'Redirection'};
const fields={family:'family',route:'route',subview:'view',role:'role',type:'type',status:'status'};
for(const [id,key] of Object.entries(fields)){const select=document.getElementById(id);for(const value of [...new Set(items.map(x=>x[key]).filter(Boolean))].sort()){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option)}}
function render(){const query=document.getElementById('search').value.toLocaleLowerCase('fr');const groups=new Map();for(const x of items){const key=[x.surface_id||x.routePattern,x.capture_id?.replace(/-(?:desktop|mobile)$/,'')||x.view,x.role].join('|');if(!groups.has(key))groups.set(key,{});groups.get(key)[x.viewport]=x}const filtered=[...groups.values()].filter(pair=>{const a=pair.desktop||pair.mobile;return Object.entries(fields).every(([id,key])=>{const value=document.getElementById(id).value;return !value||[pair.desktop,pair.mobile].filter(Boolean).some(x=>x[key]===value)})&&(!query||[a.title,a.pageTitle,a.route,a.routePattern,a.url,a.view,a.family].join(' ').toLocaleLowerCase('fr').includes(query))});const expected=filtered.flatMap(pair=>Object.values(pair).filter(x=>x?.expectedCapture!==false));const validated=expected.filter(x=>x.visualStatus==='validated').length;const noRender=filtered.flatMap(pair=>Object.values(pair).filter(x=>x?.expectedCapture===false)).length;document.getElementById('counts').textContent=validated+'/'+expected.length+' cibles viewport validées · '+noRender+' entrées sans rendu (hors progression)';const html=[];for(const pair of filtered){const a=pair.desktop||pair.mobile;const shots=['desktop','mobile'].map(viewport=>{const x=pair[viewport];if(!x)return '<section class="placeholder">Cible '+viewport+' absente</section>';return '<section class="shot"><span class="tag">'+esc(viewport)+' · '+esc(labels[x.status]||x.status)+'</span><span class="tag">'+esc(x.surfaceKind||'réelle')+' · '+esc(x.type)+'</span>'+(x.image?'<a class="open" target="_blank" rel="noopener" href="'+esc(x.image)+'">Ouvrir en pleine résolution</a><a href="'+esc(x.image)+'"><img loading="lazy" src="'+esc(x.image)+'" alt="'+esc(x.title)+' · '+esc(viewport)+'"></a>':'<div class="placeholder">'+esc(labels[x.status]||x.status)+(x.status==='fixture-missing'?' · fixture requise':'')+'</div>')+(x.sha256?'<div class="meta">SHA-256 '+esc(x.sha256)+'<br>Rendu '+esc(x.capturedAt||'')+' · '+esc(x.browser||'')+' · '+esc(x.mode||'')+' · thème '+esc(x.theme||'')+' · '+esc(x.language||'')+'<br>Runtime SHA-256 '+esc(x.runtimeSourceSha256||'')+'<br><a href="'+esc(x.provenance||'#')+'">Métadonnées de provenance</a></div>':'')+'</section>'}).join('');html.push('<article class="card"><h2>'+esc(a.title||a.pageTitle||a.route)+' <small>('+esc(a.view)+')</small></h2><div class="meta">'+esc(a.family)+' · '+esc(a.surfaceKind||'réelle')+' · '+esc(a.type)+' · '+esc(a.route)+' · rôle '+esc(a.role)+' · '+esc(a.url)+'</div><div class="pair">'+shots+'</div><div class="meta"><a href="'+esc(a.ownerFiche?'../../../documentation/pages_site/'+a.ownerFiche.replace('./',''):'#')+'">Fiche propriétaire</a> · '+esc(a.classification)+'</div></article>')}document.getElementById('grid').innerHTML=html.join('')||'<p class="empty">Aucun résultat.</p>'}
for(const element of document.querySelectorAll('.filters input,.filters select'))element.addEventListener('input',render);render();
</script></html>`;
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

export async function recordVisualReview({ runId, captureId, reviewer, decision, examinedImageSha256, expectedRuntimeSha, artifactRoot = runRoot } = {}) {
  if (!safeRunId(runId) || typeof captureId !== "string" || !captureId || !isSha(expectedRuntimeSha)
    || !/^[a-f0-9]{64}$/u.test(examinedImageSha256 ?? "") || !["accepted", "rejected"].includes(decision)) {
    throw new TypeError("Visual review requires a run id, capture id, exact examined image SHA-256, explicit decision, and runtime SHA.");
  }
  const runDir = safePathWithin(artifactRoot, runId);
  if (!runDir) throw new Error("Visual review run directory is invalid.");
  const releaseLock = await acquireCaptureRunWriteLock(runDir);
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
    const materialization = materializeCandidate(repoRoot, expectedRuntimeSha, ["documentation/pages_site/screen/capture-manifest.json", "documentation/pages_site/screen/capture-pages.mjs"]);
    let data;
    try {
      const sourceRoot = materialization.candidateTreeRoot;
      const candidateFingerprint = fingerprintCandidateTree(sourceRoot, materialization.trackedPaths);
      const candidateManifest = path.join(sourceRoot, "documentation/pages_site/screen/capture-manifest.json");
      data = await buildGalleryData(await readJson(candidateManifest), artifactRoot, { expectedRuntimeSha, manifestFile: candidateManifest, sourceRoot });
      if (fingerprintCandidateTree(sourceRoot, materialization.trackedPaths) !== candidateFingerprint) throw new Error("Materialized capture candidate changed while validating a visual review.");
    } finally { materialization.cleanup(); }
    const item = data.items.find((candidate) => candidate.runId === runId && candidate.capture_id === captureId);
    if (!item || item.technicalStatus !== "valid" || !item.sha256) {
      throw new Error("Visual review can only be recorded for a technically valid capture in the expected runtime.");
    }
    if (item.sha256 !== examinedImageSha256) throw new Error("Examined image SHA-256 does not match the captured image.");
    const selection = run.selections?.find((entry) => entry.capture_id === captureId);
    if (!selection || selection.surface_id !== item.surface_id || selection.captureType !== item.type || selection.captureTitle !== item.title) {
      throw new Error("Visual review selection identity does not match surface_id, capture_id, type, and title.");
    }
    run.visualReviews ??= [];
    if (run.visualReviews.some((review) => review.capture_id === captureId && review.imageSha256 === examinedImageSha256)) {
      throw new Error("A visual review already exists for this capture and image; use a new capture attempt to review a replacement.");
    }
    const review = createVisualReviewRecord({ captureId, imageSha256: examinedImageSha256, runtimeSha: expectedRuntimeSha, reviewer, decision });
    run.visualReviews.push(review);
    const currentBytes = (await readFileNoFollow(runFile, { maxBytes: 16 * 1024 * 1024, label: "capture run manifest" })).bytes;
    if (!currentBytes.equals(initialBytes)) throw new Error("Capture run manifest changed during visual review; retry against the current run.");
    const temporary = `${runFile}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(run, null, 2)}\n`, { flag: "wx" });
    await fs.rename(temporary, runFile);
    return review;
  } finally {
    await releaseLock();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let outputFile;
  let expectedRuntimeSha = process.env.CMM_CAPTURE_EXPECTED_RUNTIME_SHA ?? null;
  let reviewRunId;
  let reviewCaptureId;
  let reviewer;
  let decision = null;
  let examinedImageSha256 = null;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--runtime-sha") expectedRuntimeSha = args[++index] ?? null;
    else if (args[index].startsWith("--runtime-sha=")) expectedRuntimeSha = args[index].slice("--runtime-sha=".length);
    else if (args[index] === "--record-review") reviewRunId = args[++index] ?? null;
    else if (args[index] === "--capture-id") reviewCaptureId = args[++index] ?? null;
    else if (args[index] === "--reviewer") reviewer = args[++index] ?? null;
    else if (args[index] === "--decision") decision = args[++index] ?? null;
    else if (args[index] === "--image-sha256") examinedImageSha256 = args[++index] ?? null;
    else if (!outputFile) outputFile = path.resolve(args[index]);
    else throw new Error("Gallery accepts an output path or --record-review <run-id> with --capture-id, --reviewer, --decision and --runtime-sha.");
  }
  if (reviewRunId) {
    const review = await recordVisualReview({ runId: reviewRunId, captureId: reviewCaptureId, reviewer, decision, examinedImageSha256, expectedRuntimeSha });
    console.log(JSON.stringify({ visualReview: review }, null, 2));
  } else if (reviewCaptureId || reviewer || decision || examinedImageSha256) {
    throw new Error("Visual review options require --record-review <run-id>.");
  }
  const result = await generateGallery({ outputFile, expectedRuntimeSha });
  console.log(JSON.stringify(result, null, 2));
}
