import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { open, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  buildPedestrianNetwork,
  PEDESTRIAN_NETWORK_IMPORTER_VERSION,
  PEDESTRIAN_NETWORK_KEY,
} from "../src/lib/route/pedestrian-network.ts";

const SNAPSHOT_PROVIDER = "Geofabrik";
const SNAPSHOT_PROVIDER_ENDPOINT = "https://download.geofabrik.de";
const SNAPSHOT_PROVIDER_HOST = "download.geofabrik.de";
const APP_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const ENV_LOCAL_PATH = join(APP_DIR, ".env.local");
const BATCH_SIZE = 500;
const MAX_SOURCE_FILES = 32;
const MAX_SOURCE_FILE_BYTES = 128 * 1024 * 1024;
const MAX_SOURCE_TOTAL_BYTES = 512 * 1024 * 1024;
const MAX_ARCHIVE_FILE_BYTES = 512 * 1024 * 1024;
const MAX_ARCHIVE_TOTAL_BYTES = 1024 * 1024 * 1024;
const MAX_SOURCE_WAYS = 250_000;

function decodeXml(value) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function parseAttributes(fragment) {
  const attributes = {};
  const pattern = /([:\w-]+)\s*=\s*(["'])(.*?)\2/g;
  for (const match of fragment.matchAll(pattern)) {
    attributes[match[1]] = decodeXml(match[3]);
  }
  return attributes;
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : Number.NaN;
}

export function parseOsmXml(xml) {
  const nodes = new Map();
  for (const match of xml.matchAll(/<node\b([^>]*?)(?:\/>|>)/g)) {
    const attributes = parseAttributes(match[1]);
    if (!attributes.id) continue;
    nodes.set(attributes.id, {
      id: attributes.id,
      latitude: finiteNumber(attributes.lat),
      longitude: finiteNumber(attributes.lon),
    });
  }

  const ways = [];
  for (const match of xml.matchAll(/<way\b([^>]*?)>([\s\S]*?)<\/way>/g)) {
    const attributes = parseAttributes(match[1]);
    if (!attributes.id) continue;
    const tags = {};
    for (const tagMatch of match[2].matchAll(/<tag\b([^>]*?)(?:\/>|>)/g)) {
      const tag = parseAttributes(tagMatch[1]);
      if (tag.k && tag.v !== undefined) {
        const containsCredentialLikeQuery = /[?&](?:pKey|token|secret|key|signature|sig|auth)=/i.test(tag.v);
        tags[tag.k] = containsCredentialLikeQuery ? tag.v.split("?", 1)[0] : tag.v;
      }
    }
    if (!tags.highway) continue;
    const wayNodes = [];
    for (const nodeMatch of match[2].matchAll(/<nd\b([^>]*?)(?:\/>|>)/g)) {
      const ref = parseAttributes(nodeMatch[1]).ref;
      if (!ref) continue;
      wayNodes.push(nodes.get(ref) ?? {
        id: ref,
        latitude: Number.NaN,
        longitude: Number.NaN,
      });
    }
    ways.push({ id: attributes.id, tags, nodes: wayNodes });
  }

  const uniqueWays = new Map();
  for (const way of ways.sort((left, right) => left.id.localeCompare(right.id))) {
    if (!uniqueWays.has(way.id)) uniqueWays.set(way.id, way);
  }
  return [...uniqueWays.values()];
}

function parseArgs(argv) {
  const values = new Map();
  const inputs = [];
  const urls = [];
  const archives = [];
  const bboxes = [];
  for (let index = 2; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--apply" || argument === "--help") {
      values.set(argument, true);
      continue;
    }
    if (!["--input", "--source-url", "--source-archive", "--bbox", "--source-output", "--source-json", "--output", "--retrieved-at"].includes(argument)) {
      throw new Error(`Argument inconnu: ${argument}`);
    }
    const value = argv[index + 1];
    if (!value) throw new Error(`Valeur manquante pour ${argument}`);
    index += 1;
    if (argument === "--input") inputs.push(value);
    else if (argument === "--source-url") urls.push(value);
    else if (argument === "--source-archive") archives.push(value);
    else if (argument === "--bbox") bboxes.push(value);
    else values.set(argument, value);
  }
  return {
    apply: values.has("--apply"),
    help: values.has("--help"),
    inputs,
    urls,
    archives,
    bboxes,
    sourceOutput: values.get("--source-output"),
    sourceJson: values.get("--source-json"),
    output: values.get("--output"),
    retrievedAt: values.get("--retrieved-at"),
  };
}

export function parseBbox(value) {
  const values = value.split(",").map(Number);
  if (values.length !== 4 || values.some((part) => !Number.isFinite(part)) ||
    values[0] < -90 || values[0] > 90 || values[2] < -90 || values[2] > 90 ||
    values[1] < -180 || values[1] > 180 || values[3] < -180 || values[3] > 180 ||
    values[0] >= values[2] || values[1] >= values[3]) {
    throw new Error(`BBox invalide: ${value} (attendu south,west,north,east)`);
  }
  return { south: values[0], west: values[1], north: values[2], east: values[3] };
}

export function validateSnapshotSourceUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("URL de snapshot invalide.");
  }
  if (url.protocol !== "https:" || url.hostname !== SNAPSHOT_PROVIDER_HOST ||
    url.username || url.password || url.search || url.hash || !/-\d{6}\.osm\.pbf$/.test(url.pathname)) {
    throw new Error(`L’URL source doit être un instantané .osm.pbf daté de ${SNAPSHOT_PROVIDER_HOST}, sans paramètres.`);
  }
  return url.toString();
}

export function assertApplicableSource(source) {
  if (source?.provider !== SNAPSHOT_PROVIDER || source?.license !== "ODbL-1.0" ||
    source?.attribution !== "© OpenStreetMap contributors" || source?.schemaVersion !== 2 ||
    source?.networkKey !== PEDESTRIAN_NETWORK_KEY || source?.importerVersion !== PEDESTRIAN_NETWORK_IMPORTER_VERSION ||
    source?.endpoint !== SNAPSHOT_PROVIDER_ENDPOINT || !Array.isArray(source?.tiles) ||
    source.tiles.length === 0 || source.tiles.length > MAX_SOURCE_FILES ||
    source?.coverage?.status !== "declared-bbox-union" || source?.coverage?.complete !== null ||
    !/^[0-9a-f]{64}$/.test(source?.sha256 ?? "") || !Array.isArray(source?.ways) ||
    source.ways.length === 0 || source.ways.length > MAX_SOURCE_WAYS) {
    throw new Error("Application refusée: seul un snapshot Geofabrik versionné avec provenance ODbL vérifiée peut remplacer le réseau actif.");
  }
  parseRetrievedAt(source.retrievedAt);
  const declaredBounds = source.bounds;
  parseBbox(`${declaredBounds?.south},${declaredBounds?.west},${declaredBounds?.north},${declaredBounds?.east}`);
  let totalBytes = 0;
  let totalArchiveBytes = 0;
  const tileBounds = [];
  for (const tile of source.tiles) {
    validateSnapshotSourceUrl(tile?.url);
    if (tile?.provider !== SNAPSHOT_PROVIDER || tile?.license !== "ODbL-1.0" ||
      tile?.attribution !== "© OpenStreetMap contributors" || tile?.coverageStatus !== "declared-bbox" ||
      !/^[0-9a-f]{64}$/.test(tile?.sha256 ?? "") || !/^[0-9a-f]{64}$/.test(tile?.sourceSha256 ?? "") ||
      !Number.isInteger(tile?.bytes) || tile.bytes <= 0 || tile.bytes > MAX_SOURCE_FILE_BYTES ||
      !Number.isInteger(tile?.sourceArchiveBytes) || tile.sourceArchiveBytes <= 0 || tile.sourceArchiveBytes > MAX_ARCHIVE_FILE_BYTES) {
      throw new Error("Application refusée: métadonnées de snapshot Geofabrik invalides.");
    }
    tileBounds.push(parseBbox(`${tile.bbox?.south},${tile.bbox?.west},${tile.bbox?.north},${tile.bbox?.east}`));
    totalBytes += tile.bytes;
    totalArchiveBytes += tile.sourceArchiveBytes;
  }
  if (totalBytes > MAX_SOURCE_TOTAL_BYTES) throw new Error("Application refusée: le lot dépasse la borne de taille.");
  if (totalArchiveBytes > MAX_ARCHIVE_TOTAL_BYTES) throw new Error("Application refusée: les archives dépassent la borne de taille.");
  const expectedBounds = mergeBounds(tileBounds);
  if (["south", "west", "north", "east"].some((key) => expectedBounds[key] !== declaredBounds[key])) {
    throw new Error("Application refusée: l’emprise déclarée diffère de l’union des bboxes sources.");
  }
  const expectedSha256 = sha256(source.tiles.map((tile) => `${tile.sourceSha256}:${tile.sha256}:${tile.url}:${JSON.stringify(tile.bbox)}`).join("\n"));
  if (source.sha256 !== expectedSha256) throw new Error("Application refusée: empreinte du manifeste différente des sources.");
  return true;
}

function parseRetrievedAt(value) {
  const match = typeof value === "string"
    ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(value)
    : null;
  if (!match) {
    throw new Error("--retrieved-at doit être un horodatage RFC3339 avec fuseau explicite.");
  }
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , offsetHourText = "0", offsetMinuteText = "0"] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHour = Number(offsetHourText);
  const offsetMinute = Number(offsetMinuteText);
  const lastDay = month >= 1 && month <= 12 ? new Date(Date.UTC(year, month, 0)).getUTCDate() : 0;
  if (!lastDay || day < 1 || day > lastDay || hour > 23 || minute > 59 || second > 59 ||
    offsetHour > 23 || offsetMinute > 59 || Number.isNaN(Date.parse(value))) {
    throw new Error("--retrieved-at doit être un horodatage RFC3339 valide avec fuseau explicite.");
  }
  return new Date(value).toISOString();
}

function mergeBounds(bounds) {
  return bounds.reduce((merged, current) => ({
    south: Math.min(merged.south, current.south),
    west: Math.min(merged.west, current.west),
    north: Math.max(merged.north, current.north),
    east: Math.max(merged.east, current.east),
  }));
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function hashArchive(path) {
  const handle = await open(path, "r");
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size <= 0 || before.size > MAX_ARCHIVE_FILE_BYTES) {
      throw new Error(`Archive OSM absente, vide ou supérieure à la borne (${MAX_ARCHIVE_FILE_BYTES} octets): ${basename(path)}.`);
    }
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    const after = await handle.stat();
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino) {
      throw new Error(`Archive OSM modifiée pendant le calcul de son empreinte: ${basename(path)}.`);
    }
    return { bytes: before.size, sha256: hash.digest("hex") };
  } finally { await handle.close(); }
}

export async function sourceFromXml(args) {
  if (args.inputs.length === 0) throw new Error("Au moins un --input est requis.");
  if (args.inputs.length > MAX_SOURCE_FILES) throw new Error(`Nombre de snapshots supérieur à la limite (${MAX_SOURCE_FILES}).`);
  if (args.urls.length !== args.inputs.length) throw new Error("Chaque --input exige exactement un --source-url.");
  if (args.archives.length !== args.inputs.length) throw new Error("Chaque --input exige exactement un --source-archive local.");
  if (args.bboxes.length !== args.inputs.length) throw new Error("Chaque --input exige exactement un --bbox explicite.");
  const retrievedAt = parseRetrievedAt(args.retrievedAt);
  const sourceUrls = args.urls.map(validateSnapshotSourceUrl);
  const sourceBounds = args.bboxes.map(parseBbox);
  const files = [];
  const waysById = new Map();
  let totalBytes = 0;
  let totalArchiveBytes = 0;
  for (let index = 0; index < args.inputs.length; index += 1) {
    const path = args.inputs[index];
    const archivePath = args.archives[index];
    if (basename(archivePath) !== basename(new URL(sourceUrls[index]).pathname)) {
      throw new Error(`L’archive locale doit correspondre au nom de l’URL source: ${basename(archivePath)}.`);
    }
    const archive = await hashArchive(archivePath);
    totalArchiveBytes += archive.bytes;
    if (totalArchiveBytes > MAX_ARCHIVE_TOTAL_BYTES) throw new Error("Taille cumulée des archives OSM supérieure à la borne d’import.");
    const input = await open(path, "r");
    let bytes;
    try {
      const inputBefore = await input.stat();
      if (!inputBefore.isFile() || inputBefore.size <= 0 || inputBefore.size > MAX_SOURCE_FILE_BYTES) {
        throw new Error(`Snapshot XML absent, vide ou supérieur à la borne (${MAX_SOURCE_FILE_BYTES} octets): ${basename(path)}.`);
      }
      totalBytes += inputBefore.size;
      if (totalBytes > MAX_SOURCE_TOTAL_BYTES) throw new Error("Taille des snapshots OSM supérieure à la borne d’import.");
      bytes = await input.readFile();
      const inputAfter = await input.stat();
      if (inputBefore.size !== inputAfter.size || inputBefore.mtimeMs !== inputAfter.mtimeMs || inputBefore.ino !== inputAfter.ino || bytes.byteLength !== inputBefore.size) {
        throw new Error(`Snapshot XML modifié pendant sa lecture: ${basename(path)}.`);
      }
    } finally { await input.close(); }
    const xml = bytes.toString("utf8");
    if (!/^\s*(?:<\?xml[^>]*>\s*)?<osm\b/.test(xml) || !/<\/osm>\s*$/.test(xml)) {
      throw new Error(`Snapshot XML OSM incomplet ou invalide: ${basename(path)}.`);
    }
    const parsedWays = parseOsmXml(xml);
    if (parsedWays.length === 0) throw new Error(`Aucun way OSM dans le snapshot: ${basename(path)}.`);
    const tileSha256 = sha256(bytes);
    files.push({
      name: basename(path),
      provider: SNAPSHOT_PROVIDER,
      url: sourceUrls[index],
      sourceSha256: archive.sha256,
      sourceArchiveBytes: archive.bytes,
      bbox: sourceBounds[index],
      license: "ODbL-1.0",
      attribution: "© OpenStreetMap contributors",
      coverageStatus: "declared-bbox",
      bytes: bytes.byteLength,
      sha256: tileSha256,
    });
    for (const way of parsedWays) {
      const previous = waysById.get(way.id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(way)) {
        throw new Error(`Way OSM dupliqué avec contenu divergent: ${way.id}. Fusionner les extraits localement avant l’import.`);
      }
      waysById.set(way.id, way);
      if (waysById.size > MAX_SOURCE_WAYS) throw new Error(`Nombre de ways supérieur à la borne d’import (${MAX_SOURCE_WAYS}).`);
    }
  }
  files.sort((left, right) => left.url.localeCompare(right.url) ||
    JSON.stringify(left.bbox).localeCompare(JSON.stringify(right.bbox)) || left.name.localeCompare(right.name));
  const sourceSha256 = sha256(files.map((file) => `${file.sourceSha256}:${file.sha256}:${file.url}:${JSON.stringify(file.bbox)}`).join("\n"));
  const bounds = mergeBounds(sourceBounds);
  return {
    schemaVersion: 2,
    networkKey: PEDESTRIAN_NETWORK_KEY,
    importerVersion: PEDESTRIAN_NETWORK_IMPORTER_VERSION,
    retrievedAt,
    provider: SNAPSHOT_PROVIDER,
    endpoint: SNAPSHOT_PROVIDER_ENDPOINT,
    license: "ODbL-1.0",
    attribution: "© OpenStreetMap contributors",
    coverage: { status: "declared-bbox-union", complete: null },
    sha256: sourceSha256,
    tiles: files,
    bounds,
    ways: [...waysById.values()].sort((left, right) => left.id.localeCompare(right.id)),
  };
}

async function readSourceDocument(path) {
  const handle = await open(path, "r");
  let document;
  try {
    const fileStat = await handle.stat();
    if (!fileStat.isFile() || fileStat.size > MAX_SOURCE_TOTAL_BYTES) throw new Error("Document source piéton supérieur à la borne d’import.");
    document = JSON.parse(await handle.readFile("utf8"));
  } finally { await handle.close(); }
  if (!document || ![1, 2].includes(document.schemaVersion) || !Array.isArray(document.ways)) {
    throw new Error("Document source piéton invalide.");
  }
  return document;
}

export function buildGraphDocument(source) {
  const graph = buildPedestrianNetwork({
    ways: source.ways,
    bounds: source.bounds,
    sourceSha256: source.sha256,
    sourceRetrievedAt: source.retrievedAt,
  });
  return {
    schemaVersion: 2,
    networkKey: PEDESTRIAN_NETWORK_KEY,
    importerVersion: PEDESTRIAN_NETWORK_IMPORTER_VERSION,
    source: {
      provider: source.provider ?? "legacy-source-manifest",
      endpoint: source.endpoint,
      retrievedAt: source.retrievedAt,
      sha256: source.sha256,
      license: source.license ?? null,
      attribution: source.attribution ?? null,
      coverage: source.coverage ?? { status: "legacy-source-bounds-only", complete: null },
      tiles: source.tiles,
    },
    bounds: source.bounds,
    graph,
  };
}

async function insertChunks(client, table, rows) {
  for (let index = 0; index < rows.length; index += BATCH_SIZE) {
    const { error } = await client.from(table).upsert(rows.slice(index, index + BATCH_SIZE));
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

function geoJsonPoint([latitude, longitude]) {
  return { type: "Point", coordinates: [longitude, latitude] };
}

function geoJsonLine(coordinates) {
  return {
    type: "LineString",
    coordinates: coordinates.map(([latitude, longitude]) => [longitude, latitude]),
  };
}

function geoJsonBounds(bounds) {
  return {
    type: "Polygon",
    coordinates: [[
      [bounds.west, bounds.south],
      [bounds.east, bounds.south],
      [bounds.east, bounds.north],
      [bounds.west, bounds.north],
      [bounds.west, bounds.south],
    ]],
  };
}

async function loadDotEnv() {
  const values = {};
  if (!existsSync(ENV_LOCAL_PATH)) return values;
  const content = await readFile(ENV_LOCAL_PATH, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    values[trimmed.slice(0, separator).trim()] = value;
  }
  return values;
}

async function applyPedestrianNetwork(document) {
  const env = await loadDotEnv();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis avec --apply.");
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const graph = document.graph;
  const source = document.source;
  const versionPayload = {
    network_key: document.networkKey,
    importer_version: document.importerVersion,
    source_sha256: source.sha256,
    source_retrieved_at: source.retrievedAt,
    source_endpoint: source.endpoint,
    source_tiles: source.tiles,
    bounds: geoJsonBounds(document.bounds),
    status: "superseded",
    counts: graph.counts,
  };
  const { data: version, error: versionError } = await client
    .from("pedestrian_network_versions")
    .upsert(versionPayload, { onConflict: "network_key,importer_version,source_sha256" })
    .select("id")
    .single();
  if (versionError || !version?.id) throw new Error(`pedestrian_network_versions: ${versionError?.message ?? "id absent"}`);
  const versionId = version.id;
  await insertChunks(client, "pedestrian_network_nodes", graph.nodes.map((node) => ({
    network_version_id: versionId,
    osm_node_id: node.id,
    latitude: node.latitude,
    longitude: node.longitude,
    component_id: node.componentId,
    geom: geoJsonPoint([node.latitude, node.longitude]),
  })));
  await insertChunks(client, "pedestrian_network_edges", graph.edges.map((edge) => ({
    network_version_id: versionId,
    edge_key: edge.edgeKey,
    osm_way_id: edge.osmWayId,
    segment_index: edge.segmentIndex,
    direction: edge.direction,
    from_osm_node_id: edge.fromNodeId,
    to_osm_node_id: edge.toNodeId,
    highway: edge.highway,
    name: edge.name,
    pedestrian_access_status: edge.accessStatus,
    length_m: edge.lengthM,
    geom: geoJsonLine(edge.coordinates),
    tags: edge.tags,
  })));
  await insertChunks(client, "pedestrian_network_connections", graph.connections.map((connection) => ({
    network_version_id: versionId,
    from_osm_node_id: connection.fromNodeId,
    to_osm_node_id: connection.toNodeId,
    edge_key: connection.edgeKey,
  })));
  await insertChunks(client, "pedestrian_network_diagnostics", graph.diagnostics.map((diagnostic) => ({
    network_version_id: versionId,
    entity_type: diagnostic.entityType,
    osm_way_id: diagnostic.osmWayId,
    segment_index: diagnostic.segmentIndex,
    reason_code: diagnostic.reasonCode,
    message: diagnostic.message,
    metadata: diagnostic.metadata,
  })));
  const { error: supersedeError } = await client
    .from("pedestrian_network_versions")
    .update({ status: "superseded" })
    .eq("network_key", document.networkKey)
    .neq("id", versionId)
    .eq("status", "active");
  if (supersedeError) throw new Error(`pedestrian_network_versions supersede: ${supersedeError.message}`);
  const { error: activateError } = await client
    .from("pedestrian_network_versions")
    .update({ status: "active" })
    .eq("id", versionId);
  if (activateError) throw new Error(`pedestrian_network_versions activate: ${activateError.message}`);
  return { versionId, counts: graph.counts };
}

function showHelp() {
  console.log("Usage: node --experimental-strip-types scripts/import-pedestrian-network.mjs --input CLIPPED.osm --source-url https://download.geofabrik.de/...-YYMMDD.osm.pbf --source-archive LOCAL_ARCHIVE.osm.pbf --bbox south,west,north,east --retrieved-at RFC3339 --source-output SOURCE.json --output GRAPH.json [--apply]");
  console.log("       node --experimental-strip-types scripts/import-pedestrian-network.mjs --source-json SOURCE.json --output GRAPH.json [--apply]");
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) return showHelp();
  if (!args.output) throw new Error("--output est requis.");
  let source;
  if (args.inputs.length > 0) {
    source = await sourceFromXml(args);
    if (args.sourceOutput) await writeFile(args.sourceOutput, `${JSON.stringify(source, null, 2)}\n`, "utf8");
  } else if (args.sourceJson) {
    source = await readSourceDocument(args.sourceJson);
  } else {
    throw new Error("--input ou --source-json est requis.");
  }
  if (args.apply) assertApplicableSource(source);
  const document = buildGraphDocument(source);
  await writeFile(args.output, `${JSON.stringify(document)}\n`, "utf8");
  if (args.apply) {
    const result = await applyPedestrianNetwork(document);
    console.log(JSON.stringify({ applied: true, ...result }));
  } else {
    console.log(JSON.stringify({ applied: false, counts: document.graph.counts }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
