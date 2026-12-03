import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const screenRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(screenRoot, "../../..");
const manifestPath = path.join(screenRoot, "capture-manifest.json");
const runRoot = path.join(repoRoot, "artifacts/validation/pages-site-captures");

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const safeJson = (value) => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

async function hashFile(filePath) {
  return sha256(await fs.readFile(filePath));
}

async function listRunManifests(root) {
  let names;
  try { names = await fs.readdir(root, { withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
  return names.filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, entry.name, "run-manifest.json"));
}

async function indexRunArtifacts(root) {
  const index = new Map();
  const expectedManifestSha = await hashFile(manifestPath);
  for (const manifestFile of await listRunManifests(root)) {
    let run;
    try { run = await readJson(manifestFile); } catch { continue; }
    const runDir = path.dirname(manifestFile);
    for (const [captureKey, capture] of Object.entries(run.captures ?? {})) {
      const [routePattern, viewId, role, viewport] = captureKey.split("|");
      if (!routePattern || !viewId || !role || !viewport) continue;
      const key = [routePattern, viewId, role, viewport].join("|");
      const artifacts = [];
      for (const artifact of capture.artifacts ?? []) {
        const imagePath = path.resolve(runDir, artifact.image ?? "");
        const provenancePath = artifact.provenance ? path.resolve(runDir, artifact.provenance) : null;
        const imageRelative = path.relative(runDir, imagePath);
        const provenanceRelative = provenancePath ? path.relative(runDir, provenancePath) : "..";
        if (imageRelative.startsWith("..") || path.isAbsolute(imageRelative) || provenanceRelative.startsWith("..") || path.isAbsolute(provenanceRelative)) continue;
        let valid = false;
        let provenance;
        try {
          [provenance] = await Promise.all([readJson(provenancePath)]);
          valid = await hashFile(imagePath) === artifact.sha256
            && provenance.imageSha256 === artifact.sha256
            && run.manifestSha === expectedManifestSha
            && provenance.routePattern === routePattern
            && provenance.activeView === viewId
            && provenance.role === role
            && provenance.viewport?.name === viewport
            && Number.isInteger(provenance.viewport?.width)
            && Number.isInteger(provenance.viewport?.height)
            && provenance.viewport?.zoomPercent === 100
            && Number.isInteger(provenance.viewport?.capturedPixelWidth)
            && Number.isInteger(provenance.viewport?.capturedPixelHeight)
            && provenance.lossless === true
            && provenance.fullPage === true
            && Boolean(provenance.capturedAt && provenance.captureTool && provenance.repositoryCommit
              && provenance.locale && provenance.language && provenance.mode && provenance.theme)
            && /^[a-f0-9]{64}$/u.test(provenance.captureToolSha256 ?? "")
            && /^[a-f0-9]{64}$/u.test(provenance.runtimeSourceSha256 ?? "");
        } catch { /* Missing or malformed files are invalid evidence. */ }
        artifacts.push({
          image: path.relative(root, imagePath).split(path.sep).join("/"),
          provenance: path.relative(root, provenancePath).split(path.sep).join("/"),
          sha256: artifact.sha256 ?? "",
          capturedAt: provenance?.capturedAt ?? null,
          browser: provenance?.browser ?? null,
          mode: provenance?.mode ?? null,
          theme: provenance?.theme ?? null,
          language: provenance?.language ?? null,
          runtimeSourceSha256: provenance?.runtimeSourceSha256 ?? null,
          valid,
        });
      }
      const item = { status: capture.status === "success" && artifacts.some((artifact) => artifact.valid) ? "success" : capture.status, artifacts, runId: run.runId ?? path.basename(runDir) };
      if (!index.has(key) || (item.status === "success" && item.artifacts.some((artifact) => artifact.valid))) index.set(key, item);
    }
  }
  return index;
}

export async function buildGalleryData(manifest, artifactRoot = runRoot) {
  const artifacts = await indexRunArtifacts(artifactRoot);
  const items = [];
  for (const route of manifest.routes ?? []) {
    const views = route.captureViews?.length ? route.captureViews : [{ id: "default", route: route.captureUrl ?? route.route, sessionProfile: route.sessionProfile }];
    for (const view of views) {
      const role = view.sessionProfile ?? route.sessionProfile ?? route.accessScenarios?.[0]?.sessionProfile ?? "unknown";
      for (const viewport of ["desktop", "mobile"]) {
        let status;
        let artifact = null;
        const key = [route.routePattern, view.id, role, viewport].join("|");
        const record = artifacts.get(key);
        if (route.classification === "MANUAL_OWNER") status = "manual";
        else if (route.classification === "PURE_REDIRECT") status = "redirect";
        else if (route.classification === "PATTERN_ONLY" || route.fixture?.status === "required-before-capture") status = "blocked";
        else if (record?.artifacts?.length) {
          artifact = record.artifacts.find((candidate) => candidate.valid) ?? record.artifacts.at(-1);
          status = record.status === "success" && artifact?.valid ? "verified" : "invalid";
        } else status = "missing";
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
const labels={verified:'Vérifiée',invalid:'Invalide',missing:'Manquante',blocked:'Bloquée',manual:'Manuelle',redirect:'Redirection'};
function render(){const query=document.getElementById('search').value.toLocaleLowerCase('fr');let filtered=items.filter(x=>['family','route','role','status'].every(k=>!document.getElementById(k).value||x[k]===document.getElementById(k).value)&&(!query||[x.route,x.routePattern,x.url,x.view,x.family].join(' ').toLocaleLowerCase('fr').includes(query)));const groups=new Map();for(const x of filtered){const key=[x.routePattern,x.view,x.role].join('|');if(!groups.has(key))groups.set(key,{});groups.get(key)[x.viewport]=x}document.getElementById('counts').textContent=filtered.length+' surfaces viewport affichées · '+[...new Set(filtered.map(x=>x.status))].map(s=>labels[s]+': '+filtered.filter(x=>x.status===s).length).join(' · ');const html=[];for(const pair of groups.values()){const a=pair.desktop||pair.mobile;html.push('<article class="card"><h2>'+esc(a.route)+' · '+esc(a.view)+'</h2><div class="meta">'+esc(a.family)+' · rôle '+esc(a.role)+' · onglet '+esc(a.tab||'défaut')+' · '+esc(a.url)+'</div><div class="pair">'+[pair.desktop,pair.mobile].map(x=>x?'<section class="shot"><span class="tag status-'+esc(x.status)+'">'+esc(x.viewport)+' · '+esc(labels[x.status])+'</span>'+(x.image?'<a class="open" target="_blank" rel="noopener" href="'+esc(x.image)+'">Ouvrir en pleine résolution</a><a href="'+esc(x.image)+'"><img loading="lazy" src="'+esc(x.image)+'" alt="Capture '+esc(x.route)+' '+esc(x.viewport)+'"></a>':'<div class="placeholder">'+esc(labels[x.status])+(x.status==='blocked'?' · fixture requise':x.status==='manual'?' · propriétaire requis':'')+'</div>')+(x.sha256?'<div class="meta">SHA-256 '+esc(x.sha256)+'<br>Rendu '+esc(x.capturedAt||'')+' · '+esc(x.browser||'')+' · '+esc(x.mode||'')+' · thème '+esc(x.theme||'')+' · '+esc(x.language||'')+'<br>Runtime SHA-256 '+esc(x.runtimeSourceSha256||'')+'<br><a href="'+esc(x.provenance||'#')+'">Métadonnées de provenance</a></div>':'')+'</section>':'<section class="placeholder">Non sélectionnée</section>').join('')+'</div><div class="meta"><a href="'+esc(a.ownerFiche?'../../../documentation/pages_site/'+a.ownerFiche.replace(/^\.\//,''):'#')+'">Fiche propriétaire</a> · '+esc(a.classification)+'</div></article>')}document.getElementById('grid').innerHTML=html.join('')||'<p class="empty">Aucun résultat.</p>'}
for(const element of document.querySelectorAll('.filters input,.filters select'))element.addEventListener('input',render);render();
</script></html>`;
}

export async function generateGallery({ manifestFile = manifestPath, artifactRoot = runRoot, outputFile = path.join(artifactRoot, "gallery.html") } = {}) {
  const manifest = await readJson(manifestFile);
  const data = await buildGalleryData(manifest, artifactRoot);
  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  await fs.writeFile(outputFile, renderGallery(data), { flag: "w" });
  return { outputFile, itemCount: data.items.length, counts: Object.fromEntries([...new Set(data.items.map((item) => item.status))].map((status) => [status, data.items.filter((item) => item.status === status).length])) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await generateGallery({ outputFile: process.argv[2] ? path.resolve(process.argv[2]) : undefined });
  console.log(JSON.stringify(result, null, 2));
}
