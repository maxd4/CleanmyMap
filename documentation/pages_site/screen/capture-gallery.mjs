import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { getCandidateTreeSha } from "../../../scripts/ci/validation-evidence.mjs";
import { readFileNoFollow, resolvePathWithinRoot } from "../../../scripts/ci/safe-paths.mjs";
import { buildCaptureKey, parseCaptureKey } from "./capture-key.mjs";
import { hashCaptureRuntimeSource, isCaptureToolEvidenceValid, isRuntimeAttestationSidecarValid, isRuntimeAttestationValid, isRuntimeSourceEvidenceValid } from "./capture-provenance.mjs";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(screenRoot, "../../..");
const manifestPath = path.join(screenRoot, "capture-manifest.json");
const runRoot = path.join(repoRoot, "artifacts/validation/pages-site-captures");

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const safeJson = (value) => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");

async function readJson(filePath) {
  const { bytes } = await readFileNoFollow(filePath, { maxBytes: Number.MAX_SAFE_INTEGER });
  return JSON.parse(bytes.toString("utf8"));
}

async function hashFile(filePath) {
  const { bytes } = await readFileNoFollow(filePath, { maxBytes: Number.MAX_SAFE_INTEGER });
  return sha256(bytes);
}

const isSha = (value, length = 40) => typeof value === "string" && new RegExp(`^[a-f0-9]{${length}}$`, "u").test(value);

function safePathWithin(root, relativePath) {
  if (typeof relativePath !== "string" || !relativePath || path.isAbsolute(relativePath)) return null;
  try {
    const resolved = resolvePathWithinRoot(root, relativePath);
    return path.relative(root, resolved) ? resolved : null;
  } catch { return null; }
}

async function expectedCaptureInputs(manifest, sourceManifestFile = manifestPath) {
  const manifestSha = await hashFile(sourceManifestFile);
  const runnerSha = await hashFile(path.join(screenRoot, "capture-pages.mjs"));
  const targets = new Map();
  for (const route of manifest.routes ?? []) {
    const views = route.captureViews?.length ? route.captureViews : [{ id: "default", route: route.captureUrl ?? route.route, sessionProfile: route.sessionProfile }];
    const runtimeSourceSha = await hashCaptureRuntimeSource(repoRoot, route.runtimeSource);
    for (const view of views) {
      const role = view.sessionProfile ?? route.sessionProfile ?? route.accessScenarios?.[0]?.sessionProfile ?? "unknown";
      for (const viewport of ["desktop", "mobile"]) {
        const key = buildCaptureKey({ routePattern: route.routePattern, viewId: view.id, sessionProfile: role, viewport });
        targets.set(key, { route, view, role, viewport, runtimeSourceSha, runtimeSource: route.runtimeSource ?? null });
      }
    }
  }
  return { manifestSha, runnerSha, targets };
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
    const metadata = await sharp(imageBytes, { failOn: "error" }).metadata();
    const width = target.viewport === "desktop" ? 1440 : 390;
    const height = target.viewport === "desktop" ? 960 : 844;
    const capturedAt = Date.parse(provenance.capturedAt);
    const expectedLocale = "fr-FR";
    const checks = {
      webp: metadata.format === "webp",
      imageWidth: metadata.width === width,
      imageHeight: metadata.height === provenance.viewport?.capturedPixelHeight && metadata.height >= height,
      imageSha: imageSha === artifact.sha256 && provenance.imageSha256 === imageSha,
      sidecarSha: provenanceSha === artifact.provenanceSha256,
      captureKey: provenance.captureKey === key && parseCaptureKey(key)?.routePattern === target.route.routePattern,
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
        && selection.sessionProfile === target.role && selection.viewport === target.viewport) === true,
      viewport: provenance.viewport?.name === target.viewport && provenance.viewport?.width === width
        && provenance.viewport?.height === height && provenance.viewport?.zoomPercent === 100
        && provenance.viewport?.capturedPixelWidth === metadata.width && provenance.viewport?.capturedPixelHeight === metadata.height,
      preferences: provenance.locale === expectedLocale && provenance.language === expectedLocale
        && provenance.mode === "exhaustif" && provenance.displayMode === "exhaustif" && provenance.theme === "mixed"
        && run.options?.locale === expectedLocale && run.options?.mode === "exhaustif"
        && run.options?.displayMode === "exhaustif" && run.options?.theme === "mixed",
      renderFlags: provenance.lossless === true && provenance.fullPage === true,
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

export async function buildGalleryData(manifest, artifactRoot = runRoot, { expectedRuntimeSha = process.env.CMM_CAPTURE_EXPECTED_RUNTIME_SHA ?? null, manifestFile = manifestPath } = {}) {
  const input = await expectedCaptureInputs(manifest, manifestFile);
  input.expectedRuntimeSha = expectedRuntimeSha;
  input.expectedRuntimeValid = isSha(expectedRuntimeSha);
  input.expectedRuntimeTreeSha = input.expectedRuntimeValid ? getCandidateTreeSha(repoRoot, expectedRuntimeSha) : "";
  const artifacts = await indexRunArtifacts(artifactRoot, input);
  const items = [];
  for (const route of manifest.routes ?? []) {
    const views = route.captureViews?.length ? route.captureViews : [{ id: "default", route: route.captureUrl ?? route.route, sessionProfile: route.sessionProfile }];
    for (const view of views) {
      const role = view.sessionProfile ?? route.sessionProfile ?? route.accessScenarios?.[0]?.sessionProfile ?? "unknown";
      for (const viewport of ["desktop", "mobile"]) {
        let status;
        let technicalStatus;
        let visualStatus = "not-reviewed";
        let artifact = null;
        const key = buildCaptureKey({ routePattern: route.routePattern, viewId: view.id, sessionProfile: role, viewport });
        const records = artifacts.get(key) ?? [];
        const campaignRecords = input.expectedRuntimeValid ? records.filter((candidate) => candidate.runtimeSha === expectedRuntimeSha) : [];
        const sortedRecords = [...campaignRecords].sort((a, b) => String(b.capturedAt ?? "").localeCompare(String(a.capturedAt ?? "")) || String(b.runId).localeCompare(String(a.runId)));
        const successful = sortedRecords.find((candidate) => candidate.runIdentityValid && candidate.artifacts.some((entry) => entry.valid));
        const record = successful ?? sortedRecords[0] ?? null;
        if (route.classification === "MANUAL_OWNER") status = technicalStatus = "manual";
        else if (route.classification === "PURE_REDIRECT") status = technicalStatus = "redirect";
        else if (route.classification === "PATTERN_ONLY") status = technicalStatus = "pattern-no-render";
        else if (!input.expectedRuntimeValid && records.length) status = technicalStatus = "runtime-expectation-required";
        else if (!record && records.some((candidate) => candidate.runtimeSha !== expectedRuntimeSha)) status = technicalStatus = "runtime-mismatch";
        else if (record?.captureStatus === "failed") status = technicalStatus = "capture-failed";
        else if (record?.runIdentityValid && record.artifacts.some((entry) => entry.valid)) {
          artifact = record.artifacts.find((entry) => entry.valid);
          status = "awaiting-visual-review";
          technicalStatus = "valid";
          visualStatus = "pending";
        } else if (route.fixture?.status === "required-before-capture" || view.fixture?.status === "required-before-capture") status = technicalStatus = "fixture-missing";
        else if (record) status = technicalStatus = "invalid-provenance";
        else status = technicalStatus = "missing";
        items.push({
          family: route.ownerFiche?.replace(/^\.\//u, "").split(/[\\/]/u)[1] ?? "sans-famille",
          route: route.route,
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
<header><h1>Galerie des captures documentaires</h1><p>Comparaison desktop/mobile des vues recensées dans le manifeste.</p><div class="filters"><input id="search" type="search" placeholder="Rechercher nom ou URL"><select id="family"><option value="">Toutes les familles</option></select><select id="route"><option value="">Toutes les routes</option></select><select id="role"><option value="">Tous les rôles</option></select><select id="status"><option value="">Tous les statuts</option></select></div><div class="counts" id="counts"></div></header><main class="grid" id="grid"></main>
<script type="application/json" id="data">${payload}</script><script>
const data=JSON.parse(document.getElementById('data').textContent),items=data.items;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fields={family:[...new Set(items.map(x=>x.family))].sort(),route:[...new Set(items.map(x=>x.route))].sort(),role:[...new Set(items.map(x=>x.role))].sort(),status:[...new Set(items.map(x=>x.status))].sort()};
for(const [id,values] of Object.entries(fields)){const select=document.getElementById(id);for(const value of values){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option)}}
const labels={'awaiting-visual-review':'Provenance valide · revue visuelle requise','invalid-provenance':'Provenance invalide',missing:'Manquante','runtime-expectation-required':'SHA de campagne requis','runtime-mismatch':'Runtime différent','capture-failed':'Échec de capture','fixture-missing':'Fixture manquante','pattern-no-render':'Pattern sans rendu',manual:'Manuelle',redirect:'Redirection'};
function render(){const query=document.getElementById('search').value.toLocaleLowerCase('fr');let filtered=items.filter(x=>['family','route','role','status'].every(k=>!document.getElementById(k).value||x[k]===document.getElementById(k).value)&&(!query||[x.route,x.routePattern,x.url,x.view,x.family].join(' ').toLocaleLowerCase('fr').includes(query)));const groups=new Map();for(const x of filtered){const key=[x.routePattern,x.view,x.role].join('|');if(!groups.has(key))groups.set(key,{});groups.get(key)[x.viewport]=x}document.getElementById('counts').textContent=filtered.length+' surfaces viewport affichées · '+[...new Set(filtered.map(x=>x.status))].map(s=>labels[s]+': '+filtered.filter(x=>x.status===s).length).join(' · ');const html=[];for(const pair of groups.values()){const a=pair.desktop||pair.mobile;html.push('<article class="card"><h2>'+esc(a.route)+' · '+esc(a.view)+'</h2><div class="meta">'+esc(a.family)+' · rôle '+esc(a.role)+' · onglet '+esc(a.tab||'défaut')+' · '+esc(a.url)+'</div><div class="pair">'+[pair.desktop,pair.mobile].map(x=>x?'<section class="shot"><span class="tag status-'+esc(x.status)+'">'+esc(x.viewport)+' · '+esc(labels[x.status])+'</span>'+(x.image?'<a class="open" target="_blank" rel="noopener" href="'+esc(x.image)+'">Ouvrir en pleine résolution</a><a href="'+esc(x.image)+'"><img loading="lazy" src="'+esc(x.image)+'" alt="Capture '+esc(x.route)+' '+esc(x.viewport)+'"></a>':'<div class="placeholder">'+esc(labels[x.status])+(x.status==='blocked'?' · fixture requise':x.status==='manual'?' · propriétaire requis':'')+'</div>')+(x.sha256?'<div class="meta">SHA-256 '+esc(x.sha256)+'<br>Rendu '+esc(x.capturedAt||'')+' · '+esc(x.browser||'')+' · '+esc(x.mode||'')+' · thème '+esc(x.theme||'')+' · '+esc(x.language||'')+'<br>Runtime SHA-256 '+esc(x.runtimeSourceSha256||'')+'<br><a href="'+esc(x.provenance||'#')+'">Métadonnées de provenance</a></div>':'')+'</section>':'<section class="placeholder">Non sélectionnée</section>').join('')+'</div><div class="meta"><a href="'+esc(a.ownerFiche?'../../../documentation/pages_site/'+a.ownerFiche.replace(/^\.\//,''):'#')+'">Fiche propriétaire</a> · '+esc(a.classification)+'</div></article>')}document.getElementById('grid').innerHTML=html.join('')||'<p class="empty">Aucun résultat.</p>'}
for(const element of document.querySelectorAll('.filters input,.filters select'))element.addEventListener('input',render);render();
</script></html>`;
}

export async function generateGallery({ manifestFile = manifestPath, artifactRoot = runRoot, outputFile = path.join(artifactRoot, "gallery.html"), expectedRuntimeSha = process.env.CMM_CAPTURE_EXPECTED_RUNTIME_SHA ?? null } = {}) {
  const manifest = await readJson(manifestFile);
  const data = await buildGalleryData(manifest, artifactRoot, { expectedRuntimeSha, manifestFile });
  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  await fs.writeFile(outputFile, renderGallery(data), { flag: "w" });
  return { outputFile, itemCount: data.items.length, counts: Object.fromEntries([...new Set(data.items.map((item) => item.status))].map((status) => [status, data.items.filter((item) => item.status === status).length])) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let outputFile;
  let expectedRuntimeSha = process.env.CMM_CAPTURE_EXPECTED_RUNTIME_SHA ?? null;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--runtime-sha") expectedRuntimeSha = args[++index] ?? null;
    else if (args[index].startsWith("--runtime-sha=")) expectedRuntimeSha = args[index].slice("--runtime-sha=".length);
    else if (!outputFile) outputFile = path.resolve(args[index]);
    else throw new Error("Gallery accepts only an output path and --runtime-sha <40-character commit SHA>.");
  }
  const result = await generateGallery({ outputFile, expectedRuntimeSha });
  console.log(JSON.stringify(result, null, 2));
}
