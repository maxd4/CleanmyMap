#!/usr/bin/env node

import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CATALOG_PATH = path.join(ROOT, "apps/web/src/lib/environmental-impact-estimator/model-catalog.ts");
const OPENROUTER_API = "https://openrouter.ai/api/v1";
const WATCH_MARKER_PREFIX = "cmm-ai-model-watch-id:";
const requireWeb = createRequire(path.join(ROOT, "apps/web/package.json"));

export class WatchError extends Error {
  constructor(category, message) {
    super(message);
    this.name = "WatchError";
    this.category = category;
  }
}

function loadCanonicalCatalog() {
  const Module = requireWeb("node:module");
  const ts = requireWeb("typescript");
  const previous = Module._extensions[".ts"];
  Module._extensions[".ts"] = (module, filename) => {
    const source = requireWeb("node:fs").readFileSync(filename, "utf8");
    const output = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      fileName: filename,
    }).outputText;
    module._compile(output, filename);
  };
  try {
    return requireWeb(CATALOG_PATH);
  } finally {
    if (previous) Module._extensions[".ts"] = previous;
    else delete Module._extensions[".ts"];
  }
}

const canonical = loadCanonicalCatalog();

export function getUtcWindow(now = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 6);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

export function validateRankingsPayload(payload, { startDate, endDate }) {
  if (!payload || !Array.isArray(payload.data) || !payload.meta || typeof payload.meta !== "object") {
    throw new WatchError("INCOMPLETE_DATA", "OpenRouter rankings response is missing data or meta.");
  }
  if (payload.meta.start_date !== startDate || payload.meta.end_date !== endDate || payload.meta.version !== "v1" ||
      typeof payload.meta.as_of !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(payload.meta.as_of) || !Number.isFinite(Date.parse(payload.meta.as_of))) {
    throw new WatchError("INCOMPLETE_DATA", "OpenRouter rankings metadata does not match the requested UTC window.");
  }
  const expectedDates = new Set();
  for (let day = new Date(`${startDate}T00:00:00Z`); day <= new Date(`${endDate}T00:00:00Z`); day.setUTCDate(day.getUTCDate() + 1)) {
    expectedDates.add(day.toISOString().slice(0, 10));
  }
  if (expectedDates.size !== 7) throw new WatchError("CONFIGURATION", "The model watch must request exactly seven complete UTC days.");

  const seen = new Set();
  const dayCounts = new Map([...expectedDates].map((date) => [date, 0]));
  const previousTokens = new Map();
  const aggregateSeen = new Set();
  const models = new Map();
  for (const row of payload.data) {
    if (!row || typeof row.date !== "string" || !expectedDates.has(row.date) || typeof row.model_permaslug !== "string" || !row.model_permaslug.trim()) {
      throw new WatchError("INCOMPLETE_DATA", "OpenRouter rankings contain an invalid date or model identifier.");
    }
    const tokenText = typeof row.total_tokens === "string" ? row.total_tokens : String(row.total_tokens ?? "");
    if (!/^\d+$/.test(tokenText)) throw new WatchError("INCOMPLETE_DATA", "OpenRouter rankings contain an invalid token count.");
    if (BigInt(tokenText) === 0n) throw new WatchError("INCOMPLETE_DATA", "OpenRouter rankings must omit zero-token model rows.");
    const key = `${row.date}\0${row.model_permaslug}`;
    if (seen.has(key)) throw new WatchError("INCOMPLETE_DATA", "OpenRouter rankings contain duplicate date/model rows.");
    seen.add(key);
    if (row.model_permaslug === "other") {
      aggregateSeen.add(row.date);
      continue;
    }
    if (aggregateSeen.has(row.date)) throw new WatchError("INCOMPLETE_DATA", "OpenRouter aggregate row must follow the daily model rankings.");
    const tokens = BigInt(tokenText);
    const previous = previousTokens.get(row.date);
    if (previous !== undefined && tokens > previous) throw new WatchError("INCOMPLETE_DATA", "OpenRouter daily rankings are not ordered by descending token volume.");
    previousTokens.set(row.date, tokens);
    dayCounts.set(row.date, dayCounts.get(row.date) + 1);
    const aggregate = models.get(row.model_permaslug) ?? { id: row.model_permaslug, dates: [], bestRank: Infinity, volumes: [] };
    aggregate.dates.push(row.date);
    aggregate.bestRank = Math.min(aggregate.bestRank, dayCounts.get(row.date));
    aggregate.volumes.push({ date: row.date, tokens: tokenText });
    models.set(row.model_permaslug, aggregate);
  }
  if ([...dayCounts.values()].some((count) => count === 0 || count > 50)) {
    throw new WatchError("INCOMPLETE_DATA", "OpenRouter rankings must contain between 1 and 50 real models for each requested day.");
  }
  return [...models.values()].map((model) => ({ ...model, dates: model.dates.sort(), volumes: model.volumes.sort((a, b) => a.date.localeCompare(b.date)) }));
}

function slugBase(id) {
  return id.replace(/:[^/]+$/, "").toLowerCase();
}

export function classifyModel(model, catalog = canonical) {
  const { findAiModelSelection, findAiModelArchitectureReference } = catalog;
  const resolvedIdentifier = typeof model.id === "string" ? findAiModelSelection(model.id) : undefined;
  if (resolvedIdentifier && slugBase(model.id) === slugBase(resolvedIdentifier.id)) {
    const reference = findAiModelArchitectureReference(resolvedIdentifier.id);
    const exact = model.id.toLowerCase() === resolvedIdentifier.id.toLowerCase();
    return { kind: exact ? "present" : "alias", resolvedId: resolvedIdentifier.id, resolvedName: resolvedIdentifier.name, evidence: reference?.evidence ?? "CATALOG" };
  }

  const id = slugBase(model.id);
  const versionedMatches = catalog.listAiModelSelections().filter((selection) => {
    const base = slugBase(selection.id);
    return id.startsWith(`${base}-`) && /-\d{4}(?:\d{2}){0,2}(?:[-:]|$)/.test(id.slice(base.length));
  });
  if (versionedMatches.length === 1) {
    const selection = versionedMatches[0];
    return { kind: "new_version", candidateId: selection.id, candidateName: selection.name, version: model.name ?? model.id };
  }
  if (versionedMatches.length > 1) return { kind: "ambiguous", candidates: versionedMatches.map(({ id: candidateId, name }) => ({ id: candidateId, name })) };

  const canonicalResolution = typeof model.canonicalSlug === "string" ? findAiModelSelection(model.canonicalSlug) : undefined;
  if (canonicalResolution) {
    const reference = findAiModelArchitectureReference(canonicalResolution.id);
    return { kind: "alias", resolvedId: canonicalResolution.id, resolvedName: canonicalResolution.name, evidence: reference?.evidence ?? "CATALOG" };
  }

  const nameResolution = typeof model.name === "string" ? findAiModelSelection(model.name) : undefined;
  if (nameResolution) {
    const reference = findAiModelArchitectureReference(nameResolution.id);
    return { kind: "alias", resolvedId: nameResolution.id, resolvedName: nameResolution.name, evidence: reference?.evidence ?? "CATALOG" };
  }

  const similar = catalog.listAiModelSelections().filter((selection) => {
    const tokens = selection.id.toLowerCase().split(/[\/-]+/).filter((token) => token.length > 2);
    const slugTokens = id.split(/[\/-]+/);
    return tokens.at(-1) && slugTokens.some((token) => token === tokens.at(-1));
  });
  if (similar.length > 1) return { kind: "ambiguous", candidates: similar.slice(0, 8).map(({ id: candidateId, name }) => ({ id: candidateId, name })) };
  return { kind: "missing" };
}

export function buildModelObservations(rankings, modelMetadata) {
  const metadataById = new Map(modelMetadata.map((model) => [model.id, model]));
  return rankings.map((ranking) => {
    const metadata = metadataById.get(ranking.id);
    const classification = classifyModel({
      id: ranking.id,
      canonicalSlug: metadata?.canonical_slug,
      name: metadata?.name,
    });
    return {
      ...ranking,
      name: metadata?.name ?? ranking.id,
      canonicalSlug: metadata?.canonical_slug ?? null,
      creator: "Unknown; verify against the model owner's official source.",
      namespaceHint: ranking.id.split("/", 1)[0] || "not reported",
      hoster: typeof metadata?.top_provider?.name === "string" ? metadata.top_provider.name : "Not reported",
      openRouterModelUrl: `https://openrouter.ai/${encodeURI(metadata?.canonical_slug ?? ranking.id)}`,
      classification,
    };
  });
}

async function fetchJson(url, { token, fetchImpl, stage }) {
  let response;
  try {
    response = await fetchImpl(url, { headers: { authorization: `Bearer ${token}`, accept: "application/json", "user-agent": "CleanMyMap-AI-model-catalog-watch" }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new WatchError("NETWORK", `${stage} request failed before an HTTP response was received.`);
  }
  if (!response.ok) throw new WatchError("API", `${stage} API returned HTTP ${response.status}.`);
  try { return await response.json(); }
  catch { throw new WatchError("INCOMPLETE_DATA", `${stage} API returned invalid JSON.`); }
}

async function githubRequest(url, { token, fetchImpl, method = "GET", body }) {
  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "content-type": "application/json", "user-agent": "CleanMyMap-AI-model-catalog-watch" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new WatchError("GITHUB", "GitHub issue API request failed before an HTTP response was received.");
  }
  if (!response.ok) throw new WatchError("GITHUB", `GitHub issue API returned HTTP ${response.status}.`);
  try { return await response.json(); }
  catch { throw new WatchError("GITHUB", "GitHub issue API returned invalid JSON."); }
}

async function loadExistingIssueMarkers({ repo, token, fetchImpl }) {
  const markers = new Set();
  for (let page = 1; ; page += 1) {
    const url = `https://api.github.com/repos/${repo}/issues?state=all&per_page=100&page=${page}`;
    const result = await githubRequest(url, { token, fetchImpl });
    if (!Array.isArray(result)) throw new WatchError("GITHUB", "GitHub issue listing returned an incomplete response.");
    for (const item of result) {
      if (item?.pull_request !== undefined || typeof item?.body !== "string") continue;
      for (const match of item.body.matchAll(/cmm-ai-model-watch-id:[a-f0-9]{64}/g)) markers.add(match[0]);
    }
    if (result.length < 100) return markers;
  }
}

function formatIssueBody(model, window, sourceUrls) {
  const daily = model.volumes.map(({ date, tokens }) => `| ${date} | ${tokens} |`).join("\n");
  const classification = model.classification.kind === "new_version"
    ? `Nouvelle version probable de **${model.classification.candidateName}** (${model.classification.candidateId}); confirmer la version exacte avant toute intégration.`
    : "Nouvelle identité non résolue dans le catalogue canonique; confirmer l'identité avant toute intégration.";
  const urls = [...new Set(sourceUrls)].filter((url) => /^https:\/\//.test(url));
  return [
    `<!-- ${model.issueMarker} -->`,
    "## Détection OpenRouter",
    `- Modèle : **${model.name}**`,
    `- Créateur : ${model.creator}`,
    `- Espace de nom OpenRouter (indice non vérifié, ni créateur ni hébergeur) : \`${model.namespaceHint}\``,
    `- Identifiant exact : \`${model.id}\``,
    `- Version : ${model.classification.version ?? "non confirmée par le fournisseur"} (identifiant OpenRouter exact indiqué ci-dessus)`,
    `- Hébergeur (métadonnée OpenRouter facultative) : ${model.hoster}`,
    `- Qualification : ${classification}`,
    `- Meilleur rang du ${window.startDate} au ${window.endDate} UTC : **#${model.bestRank}**`,
    `- Dates de présence : ${model.dates.join(", ")}`,
    "- Volumes quotidiens (tokens OpenRouter, tokenizers amont non comparables entre créateurs) :",
    "| Date UTC | Tokens |", "| --- | ---: |", daily,
    `- Source du classement et fiche OpenRouter (source de plateforme, pas source du créateur) : ${model.openRouterModelUrl}`,
    "- Source fournisseur du créateur, version et architecture : non établie; à ajouter durant la revue. Aucun chiffre scientifique ni architecture n'est inféré de cette alerte.",
    "- EcoLogits : disponibilité non déterminée par ce flux; vérifier la version exacte dans le registre EcoLogits intégré.",
    "- Données scientifiques CleanMyMap : identité absente ou nouvelle version non référencée; capacité de calcul reste indisponible jusqu'à qualification et intégration manuelle.",
    "- Source officielle du créateur : non établie par les métadonnées publiques de l'API; la déterminer pendant la revue.",
    urls.length ? `- Source de plateforme OpenRouter : ${urls.join(", ")}` : "- Source de plateforme OpenRouter : fiche du modèle à retrouver depuis son identifiant.",
    "- Portée statistique : usages mondiaux observés sur OpenRouter uniquement; ce n'est pas un classement représentatif de la France.",
    "- Procédure : vérifier l'identité/créateur/alias/version et les sources officielles; qualifier architecture, poids/licence, modalités, raisonnement et limites; vérifier EcoLogits; décider séparément de la sélection et des moteurs; ajouter les tests comportementaux et mises à jour documentaires; publier le lot. Fermer cette issue après décision d'intégration ou de rejet documentée.",
  ].join("\n");
}

export async function runModelCatalogWatch({ env = process.env, fetchImpl = fetch, now = new Date(), stdout = process.stdout, stderr = process.stderr } = {}) {
  const token = env.OPENROUTER_API_KEY;
  const githubToken = env.GITHUB_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  if (!token || !token.trim()) throw new WatchError("CONFIGURATION", "OPENROUTER_API_KEY is missing.");
  if (!githubToken || !repo || !/^[^/]+\/[^/]+$/.test(repo)) throw new WatchError("CONFIGURATION", "GitHub issue API credentials or repository context are missing.");

  const window = getUtcWindow(now);
  const query = new URLSearchParams({ start_date: window.startDate, end_date: window.endDate });
  const payload = await fetchJson(`${OPENROUTER_API}/datasets/rankings-daily?${query}`, { token, fetchImpl, stage: "OpenRouter rankings" });
  const rankings = validateRankingsPayload(payload, window);
  const modelPayload = await fetchJson(`${OPENROUTER_API}/models?limit=1000&output_modalities=text`, { token, fetchImpl, stage: "OpenRouter models" });
  if (!modelPayload || !Array.isArray(modelPayload.data) || modelPayload.data.some((model) => !model || typeof model.id !== "string" || !model.id)) {
    throw new WatchError("INCOMPLETE_DATA", "OpenRouter models response has invalid or incomplete model entries.");
  }
  const observations = buildModelObservations(rankings, modelPayload.data);
  const unknown = observations.filter((model) => ["missing", "new_version"].includes(model.classification.kind));
  const ambiguities = observations.filter((model) => model.classification.kind === "ambiguous");
  for (const model of ambiguities) stdout.write(`::warning::Ambiguous model identity requires review: ${model.id}\n`);

  const existingMarkers = unknown.length ? await loadExistingIssueMarkers({ repo, token: githubToken, fetchImpl }) : new Set();
  let created = 0;
  for (const model of unknown) {
    const identity = model.classification.kind === "new_version" ? `${model.classification.candidateId}@${model.id}` : model.id;
    const digest = createHash("sha256").update(identity.toLowerCase()).digest("hex");
    model.issueMarker = `${WATCH_MARKER_PREFIX}${digest}`;
    if (existingMarkers.has(model.issueMarker)) continue;
    const sourceUrls = [model.openRouterModelUrl];
    const body = formatIssueBody(model, window, sourceUrls);
    await githubRequest(`https://api.github.com/repos/${repo}/issues`, {
      token: githubToken,
      fetchImpl,
      method: "POST",
      body: { title: `[AI model watch] ${model.name} (${model.id})`, body, assignees: ["maxd4"] },
    });
    existingMarkers.add(model.issueMarker);
    created += 1;
  }
  stdout.write(`AI model watch: ${window.startDate}..${window.endDate} UTC; ${observations.length} observed, ${unknown.length} missing/new-version, ${ambiguities.length} ambiguous, ${created} issue(s) created.\n`);
  return { window, observed: observations.length, missing: unknown.length, ambiguous: ambiguities.length, created };
}

async function main() {
  try { await runModelCatalogWatch(); }
  catch (error) {
    const category = error instanceof WatchError ? error.category : "UNEXPECTED";
    process.stderr.write(`::error title=AI model catalog watch ${category}::${error.message}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
