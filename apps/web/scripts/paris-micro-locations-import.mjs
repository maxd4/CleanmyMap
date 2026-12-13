import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API_ROOT = "https://opendata.paris.fr/api/explore/v2.1/catalog/datasets";
export const MICRO_LOCATION_SOURCES = {
  velib: { id: "velib-emplacement-des-stations", dataset: "Vélib’ - Localisation et caractéristiques des stations", url: "https://opendata.paris.fr/explore/dataset/velib-emplacement-des-stations/", license: "ODbL", publisher: "Ville de Paris / Vélib’ Métropole" },
  markets: { id: "marches-decouverts", dataset: "Marchés découverts", url: "https://opendata.paris.fr/explore/dataset/marches-decouverts/", license: "ODbL", publisher: "Ville de Paris" },
  events: { id: "que-faire-a-paris-", dataset: "Que faire à Paris ? - Évènements et activités", url: "https://opendata.paris.fr/explore/dataset/que-faire-a-paris-/information/", license: "ODbL", publisher: "Ville de Paris" },
  greenSpaces: { id: "espaces_verts", dataset: "Espaces verts et assimilés", url: "https://opendata.paris.fr/explore/dataset/espaces_verts/", license: "ODbL", publisher: "Direction des espaces verts et de l’environnement - Ville de Paris" },
};

const text = (value) => typeof value === "string" && value.trim() ? value.trim() : null;
function geoShape(value) {
  const candidate = value?.geometry ?? value;
  if (!candidate || !Array.isArray(candidate.coordinates)) return null;
  const isPosition = (position) => Array.isArray(position) && position.length >= 2 &&
    typeof position[0] === "number" && Number.isFinite(position[0]) && position[0] >= -180 && position[0] <= 180 &&
    typeof position[1] === "number" && Number.isFinite(position[1]) && position[1] >= -90 && position[1] <= 90;
  const isLine = (line) => Array.isArray(line) && line.length >= 2 && line.every(isPosition);
  let valid = false;
  if (candidate.type === "Point") valid = isPosition(candidate.coordinates);
  if (candidate.type === "LineString") valid = isLine(candidate.coordinates);
  if (candidate.type === "MultiLineString") valid = candidate.coordinates.length > 0 && candidate.coordinates.every(isLine);
  const isRing = (ring) => Array.isArray(ring) && ring.length >= 4 && ring.every(isPosition) &&
    ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
  if (candidate.type === "Polygon") valid = candidate.coordinates.length > 0 && candidate.coordinates.every(isRing);
  if (candidate.type === "MultiPolygon") valid = candidate.coordinates.length > 0 && candidate.coordinates.every((polygon) => Array.isArray(polygon) && polygon.length > 0 && polygon.every(isRing));
  return valid ? { type: candidate.type, coordinates: candidate.coordinates } : null;
}
function pointGeometry(value) {
  const lat = Number(value?.lat ?? value?.latitude);
  const lon = Number(value?.lon ?? value?.longitude);
  // Broad Paris extent guard only; a later spatial join must use the official
  // IRIS polygons before any territorial projection or ranking is considered.
  return Number.isFinite(lat) && lat >= 48.80 && lat <= 48.92 && Number.isFinite(lon) && lon >= 2.20 && lon <= 2.50
    ? { type: "Point", coordinates: [lon, lat] }
    : null;
}
function eventTemporalState(record, at) {
  const start = Date.parse(record.date_start ?? "");
  const end = Date.parse(record.date_end ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(end)) return record.occurrences ? "recurrence_unknown" : "date_unknown";
  const instant = Date.parse(at);
  if (!Number.isFinite(instant)) return "date_unknown";
  return end < instant ? "past" : start > instant ? "future" : "current";
}
function marketScheduleState(record, at) {
  const instant = new Date(at);
  if (!Number.isFinite(instant.getTime())) return "unknown";
  const paris = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant);
  const parts = Object.fromEntries(paris.map(({ type, value }) => [type, value]));
  const day = ({ monday: "lundi", tuesday: "mardi", wednesday: "mercredi", thursday: "jeudi", friday: "vendredi", saturday: "samedi", sunday: "dimanche" })[parts.weekday?.toLowerCase()];
  const flag = day ? record[day] : null;
  const opening = day === "samedi" ? record.h_deb_sam : day === "dimanche" ? record.h_deb_dim : record.h_deb_sem_1;
  const closing = day === "samedi" ? record.h_fin_sam : day === "dimanche" ? record.h_fin_dim : record.h_fin_sem_1;
  if (!day || flag === undefined || flag === null || (flag !== 0 && flag !== 1) || !opening || !closing) return "unknown";
  if (flag !== 1) return "inactive";
  const time = `${parts.hour}:${parts.minute}`;
  return time >= opening && time <= closing ? "active" : "inactive";
}

export function normalizeParisMicroLocations({ datasets, sourceMetadata = {}, generatedAt }) {
  const records = [];
  const sources = [];
  for (const [key, source] of Object.entries(MICRO_LOCATION_SOURCES)) {
    const rows = datasets[key] ?? [];
    const metadata = sourceMetadata[key] ?? {};
    const catalogueCountNote = metadata.catalogueRecordsCount !== undefined && metadata.catalogueRecordsCount !== metadata.recordsCount
      ? `Compteur catalogue ${metadata.catalogueRecordsCount}, compteur de pages au téléchargement ${metadata.recordsCount}; le compteur des pages fait foi pour ce snapshot.`
      : `${metadata.recordsCount ?? rows.length} enregistrements fournis par l’export au téléchargement.`;
    sources.push({ family: key, publisher: source.publisher, dataset: source.dataset, url: source.url, license: text(metadata.license) ?? source.license, datasetVersion: metadata.modified ? `catalogue-modified:${metadata.modified}` : "catalogue-modified-unknown", observedAt: null, refreshedAt: generatedAt, geographicLevel: "feature", status: rows.length ? "available" : "unavailable", notes: [catalogueCountNote, "Signal expérimental brut, sans contribution au classement actif.", "L’absence d’enregistrement ne signifie pas absence de pollution."] });
    for (const row of rows) {
      let id; let label; let category; let geometry; let temporal = null; let attributes = {};
      if (key === "velib") {
        id = text(row.stationcode); label = text(row.name); geometry = pointGeometry(row.coordonnees_geo);
        attributes = { capacity: typeof row.capacity === "number" && Number.isFinite(row.capacity) ? row.capacity : null, stationOpeningHours: row.station_opening_hours ?? null, operationStatus: "unknown" };
      } else if (key === "markets") {
        id = String(row.id_marche ?? ""); label = text(row.nom_long ?? row.nom_court); category = text(row.produit); geometry = geoShape(row.geo_shape);
        temporal = { state: marketScheduleState(row, generatedAt), weekdays: Object.fromEntries(["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"].map((day) => [day, row[day] === 1 ? true : row[day] === 0 ? false : null])), hours: { weekdayStart: row.h_deb_sem_1 ?? null, weekdayEnd: row.h_fin_sem_1 ?? null, saturdayStart: row.h_deb_sam ?? null, saturdayEnd: row.h_fin_sam ?? null, sundayStart: row.h_deb_dim ?? null, sundayEnd: row.h_fin_dim ?? null }, exceptions: "unknown" };
      } else if (key === "events") {
        id = text(row.id ?? row.event_id); label = text(row.title); geometry = pointGeometry(row.lat_lon);
        temporal = { state: eventTemporalState(row, generatedAt), startsAt: row.date_start ?? null, endsAt: row.date_end ?? null, occurrences: row.occurrences ?? null };
        attributes = { eventIndoor: row.event_indoor ?? null, audience: row.audience ?? null };
      } else {
        id = String(row.nsq_espace_vert ?? ""); label = text(row.nom_ev); category = text(row.categorie ?? row.type_ev); geometry = geoShape(row.geom);
        attributes = { typology: text(row.type_ev), area: text(row.surface_totale_reelle), opening: text(row.ouvert_ferme) };
      }
      if (!id || !geometry) continue;
      records.push({ source: key, id, label, category: category ?? null, geometry, temporal, attributes, rankingContribution: "inactive" });
    }
  }
  const unique = new Map();
  for (const record of records) unique.set(`${record.source}:${record.id}`, record);
  return { schemaVersion: "paris-experimental-micro-locations-v2", generatedAt, refreshedAt: generatedAt, rankingContribution: "inactive", territorialCoverage: { country: "FR", sourceScope: "catalogue-defined", spatialFilter: "broad_bbox_guard_only", exactCommuneAttribution: false, sourceGeometryPreserved: true }, sources, records: [...unique.values()].sort((a, b) => a.source.localeCompare(b.source) || a.id.localeCompare(b.id)) };
}

export async function fetchParisDataset(datasetId, fetchImpl = fetch) {
  const url = `${API_ROOT}/${encodeURIComponent(datasetId)}/exports/json`;
  const response = await fetchImpl(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Paris Data ${datasetId}: HTTP ${response.status}`);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))) throw new Error(`Paris Data ${datasetId}: export JSON incomplet ou inattendu`);
  return rows;
}

export async function fetchParisDatasetMetadata(datasetId, fetchImpl = fetch) {
  const response = await fetchImpl(`${API_ROOT}/${encodeURIComponent(datasetId)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Catalogue Paris Data ${datasetId}: HTTP ${response.status}`);
  const dataset = await response.json();
  const metadata = dataset?.metas?.default;
  if (!metadata || typeof metadata !== "object") throw new Error(`Catalogue Paris Data ${datasetId}: métadonnées manquantes`);
  return { modified: text(metadata.modified), license: text(metadata.license), recordsCount: typeof metadata.records_count === "number" ? metadata.records_count : null };
}

export async function importParisMicroLocations({ fetchImpl = fetch, generatedAt = new Date().toISOString() } = {}) {
  const datasets = {};
  const sourceMetadata = {};
  for (const [key, source] of Object.entries(MICRO_LOCATION_SOURCES)) {
    const metadata = await fetchParisDatasetMetadata(source.id, fetchImpl);
    datasets[key] = await fetchParisDataset(source.id, fetchImpl);
    sourceMetadata[key] = { ...metadata, recordsCount: datasets[key].length, catalogueRecordsCount: metadata.recordsCount };
  }
  return normalizeParisMicroLocations({ datasets, sourceMetadata, generatedAt });
}

async function main() {
  const outputIndex = process.argv.indexOf("--output");
  const output = outputIndex >= 0 ? process.argv[outputIndex + 1] : null;
  if (!output) throw new Error("Usage: node scripts/paris-micro-locations-import.mjs --output <fichier-json>");
  const snapshot = await importParisMicroLocations();
  const target = path.resolve(output);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(snapshot)}\n`, { flag: "wx" });
  fs.renameSync(temporary, target);
  console.log(`Sources expérimentales Paris importées: ${snapshot.records.length} enregistrements; ${snapshot.sources.filter((source) => source.status === "unavailable").length} source(s) vide(s); ${target}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
