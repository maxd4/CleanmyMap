import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API_ROOT = "https://opendata.paris.fr/api/explore/v2.1/catalog/datasets";
export const MICRO_LOCATION_SOURCES = {
  velib: { id: "velib-emplacement-des-stations", dataset: "Vélib’ - Localisation et caractéristiques des stations", url: "https://opendata.paris.fr/explore/dataset/velib-emplacement-des-stations/", license: "ODbL", publisher: "Ville de Paris / Vélib’ Métropole" },
  markets: { id: "marches-decouverts", dataset: "Marchés découverts", url: "https://opendata.paris.fr/explore/dataset/marches-decouverts/", license: "ODbL", publisher: "Ville de Paris" },
  events: { id: "que-faire-a-paris-", dataset: "Que faire à Paris ? - Évènements et activités", url: "https://opendata.paris.fr/explore/dataset/que-faire-a-paris-/information/", license: "ODbL", publisher: "Ville de Paris" },
  greenSpaces: { id: "espaces_verts", dataset: "Espaces verts et assimilés", url: "https://opendata.paris.fr/explore/dataset/espaces_verts/", license: "ODbL", publisher: "Direction des espaces verts et de l’environnement - Ville de Paris" },
  dmrWaste: { id: "dans-ma-rue", dataset: "Dans Ma Rue - Anomalies signalées", url: "https://opendata.paris.fr/explore/dataset/dans-ma-rue/", license: "ODbL", publisher: "Ville de Paris", recordKind: "report" },
  composters: { id: "dechets-menagers-points-dapport-volontaire-composteurs", dataset: "Points d’apport volontaire - Composteurs", url: "https://opendata.paris.fr/explore/dataset/dechets-menagers-points-dapport-volontaire-composteurs/", license: "Licence Ouverte (Etalab)", publisher: "Ville de Paris", recordKind: "infrastructure" },
  textile: { id: "dechets-menagers-points-dapport-volontaire-conteneur-textile", dataset: "Points d’apport volontaire - Conteneurs textiles", url: "https://opendata.paris.fr/explore/dataset/dechets-menagers-points-dapport-volontaire-conteneur-textile/", license: "Licence Ouverte (Etalab)", publisher: "Ville de Paris", recordKind: "infrastructure" },
  trilib: { id: "dechets-menagers-points-dapport-volontaire-stations-trilib", dataset: "Points d’apport volontaire - Stations Trilib’", url: "https://opendata.paris.fr/explore/dataset/dechets-menagers-points-dapport-volontaire-stations-trilib/", license: "Licence Ouverte (Etalab)", publisher: "Ville de Paris", recordKind: "infrastructure" },
  foodShelters: { id: "dechets-menagers-pavda", dataset: "Points d’apport volontaire - Abri-bacs alimentaires", url: "https://opendata.paris.fr/explore/dataset/dechets-menagers-pavda/", license: "Licence Ouverte (Etalab)", publisher: "Ville de Paris", recordKind: "infrastructure" },
  glassColumns: { id: "dechets-menagers-points-dapport-volontaire-colonnes-a-verre", dataset: "Points d’apport volontaire - Colonnes à verre", url: "https://opendata.paris.fr/explore/dataset/dechets-menagers-points-dapport-volontaire-colonnes-a-verre/", license: "Licence Ouverte (Etalab)", publisher: "Ville de Paris", recordKind: "infrastructure" },
};
const BASE_EXPERIMENTAL_SOURCES = ["velib", "markets", "events", "greenSpaces"];
export const CLEANWALK_PARIS_DATA_SOURCES = ["dmrWaste", "composters", "textile", "trilib", "foodShelters", "glassColumns"];
const DMR_MAX_ROWS = 10_000;
const DMR_WINDOW_DAYS = 14;
const CLEANWALK_INFRASTRUCTURE_ROW_LIMITS = { composters: 500, textile: 1_000, trilib: 1_000, foodShelters: 1_000, glassColumns: 2_000 };
const DMR_SUBTYPES = ["Déchets et/ou salissures divers", "Mégots", "Propreté des équipements de collecte des déchets : Poubelle de rue sale ou débordante"];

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

export function normalizeParisMicroLocations({ datasets, sourceMetadata = {}, generatedAt, sourceKeys = BASE_EXPERIMENTAL_SOURCES, schemaVersion = "paris-experimental-micro-locations-v2" }) {
  const records = [];
  const sources = [];
  const includeCleanwalkFields = sourceKeys.some((key) => !BASE_EXPERIMENTAL_SOURCES.includes(key));
  for (const key of sourceKeys) {
    const source = MICRO_LOCATION_SOURCES[key];
    if (!source) throw new Error(`Source Paris Data inconnue: ${key}`);
    const rows = datasets[key] ?? [];
    const metadata = sourceMetadata[key] ?? {};
    const catalogueCountNote = metadata.catalogueRecordsCount !== undefined && metadata.catalogueRecordsCount !== metadata.recordsCount
      ? `Compteur catalogue ${metadata.catalogueRecordsCount}, compteur de pages au téléchargement ${metadata.recordsCount}; le compteur des pages fait foi pour ce snapshot.`
      : `${metadata.recordsCount ?? rows.length} enregistrements fournis par l’export au téléchargement.`;
    sources.push({
      family: key, publisher: text(metadata.publisher) ?? source.publisher, dataset: source.dataset, url: source.url,
      license: text(metadata.license) ?? source.license,
      datasetVersion: metadata.modified ? `catalogue-modified:${metadata.modified}` : "catalogue-modified-unknown",
      ...(includeCleanwalkFields ? { recordKind: source.recordKind ?? "infrastructure", catalogueModifiedAt: metadata.modified ?? null, catalogueRecordsCount: metadata.catalogueRecordsCount ?? null, importedRecordsCount: rows.length, observationWindow: metadata.observationWindow ?? null, publicationLag: metadata.publicationLag ?? null } : {}),
      observedAt: null, refreshedAt: generatedAt, geographicLevel: "feature", status: rows.length ? "available" : "unavailable",
      notes: [catalogueCountNote, "Signal expérimental brut, sans contribution au classement actif.", "L’absence d’enregistrement ne signifie pas absence de pollution."],
    });
    for (const row of rows) {
      let id; let label; let category; let geometry; let temporal = null; let attributes = {};
      let observedAt = null;
      let recordKind = source.recordKind ?? "infrastructure";
      if (key === "dmrWaste") {
        id = text(row.id_dmr); label = text(row.soustype); category = "waste_or_soiling_report"; geometry = pointGeometry(row.geo_point_2d);
        observedAt = text(row.datedecl);
        attributes = { reportType: text(row.type), subtype: text(row.soustype), address: text(row.adresse), arrondissement: row.arrondissement ?? null, observationDate: observedAt, publicationLag: "about_3_months" };
      } else if (key === "composters") {
        const point = row.geo_point_2d;
        id = `${text(row.nom) ?? "Composteur"}:${point?.lat ?? "unknown"}:${point?.lon ?? "unknown"}`; label = text(row.nom) ?? "Composteur"; category = "compost_dropoff"; geometry = pointGeometry(point);
        attributes = { address: text(row.adr), operator: text(row.operateur) };
      } else if (key === "textile") {
        id = text(row.id_emplacement) ?? `${row.adresse}:${row.latitude}:${row.longitude}`; label = "Conteneur textile"; category = "textile_dropoff"; geometry = pointGeometry(row.geo_point_2d ?? { lat: row.latitude, lon: row.longitude });
        attributes = { address: text(row.adresse), postalCode: row.code_postal ?? null, sourceStatus: text(row.type_emplacement) };
      } else if (key === "trilib") {
        id = text(row.identifiant); label = "Station Trilib’"; category = "multi-stream_dropoff"; geometry = pointGeometry(row.geo_point_2d);
        attributes = { address: text(row.adr), arrondissement: text(row.arrdt), sourceStatus: text(row.emplacement_statut), acceptedWaste: "emballages, papiers, verre et déchets alimentaires (description du jeu; modules variables)" };
      } else if (key === "foodShelters") {
        id = text(row.pavda_idt); label = "Abri-bac alimentaire"; category = "food_waste_dropoff"; geometry = pointGeometry(row.geo_point_2d);
        attributes = { address: text(row.adr), arrondissement: text(row.arrdt), sourceStatus: text(row.pavda_etat), acceptedWaste: "déchets alimentaires (description du jeu)" };
      } else if (key === "glassColumns") {
        id = text(row.id_mobilier) ?? String(row.id_emplacement ?? ""); label = "Colonne à verre"; category = "glass_dropoff"; geometry = pointGeometry(row.geo_point_2d);
        attributes = { address: text(row.adr), arrondissement: text(row.arrdt), sourceStatus: text(row.emplacement_statut), acceptedWaste: "verre (d’après le jeu)" };
      } else if (key === "velib") {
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
      records.push({ source: key, ...(includeCleanwalkFields ? { recordKind, observedAt } : {}), id, label, category: category ?? null, geometry, temporal, attributes, rankingContribution: "inactive" });
    }
  }
  const unique = new Map();
  for (const record of records) unique.set(`${record.source}:${record.id}`, record);
  return { schemaVersion, generatedAt, refreshedAt: generatedAt, rankingContribution: "inactive", territorialCoverage: { country: "FR", sourceScope: "catalogue-defined", spatialFilter: "broad_bbox_guard_only", exactCommuneAttribution: false, sourceGeometryPreserved: true }, sources, records: [...unique.values()].sort((a, b) => a.source.localeCompare(b.source) || a.id.localeCompare(b.id)) };
}

export async function fetchParisDataset(datasetId, fetchImpl = fetch, query = {}) {
  const url = new URL(`${API_ROOT}/${encodeURIComponent(datasetId)}/exports/json`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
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
  return { modified: text(metadata.modified), license: text(metadata.license), publisher: text(metadata.publisher), recordsCount: typeof metadata.records_count === "number" ? metadata.records_count : null, fieldNames: Array.isArray(dataset.fields) ? dataset.fields.map((field) => field.name) : [] };
}

async function fetchParisRecords(datasetId, fetchImpl, query) {
  const url = new URL(`${API_ROOT}/${encodeURIComponent(datasetId)}/records`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const response = await fetchImpl(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Paris Data ${datasetId}: HTTP ${response.status}`);
  const body = await response.json();
  if (!Array.isArray(body?.results)) throw new Error(`Paris Data ${datasetId}: réponse records invalide`);
  return body.results;
}

function dmrWhere(startDate) {
  const subtypeFilter = DMR_SUBTYPES.map((subtype) => `soustype="${subtype}"`).join(" OR ");
  return `type="Propreté" AND (${subtypeFilter}) AND datedecl >= date'${startDate}'`;
}

function dateMinusDays(value, days) {
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) throw new Error(`Date de signalement DMR invalide: ${value}`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export async function importCleanwalkParisData({ fetchImpl = fetch, generatedAt = new Date().toISOString() } = {}) {
  const datasets = {};
  const sourceMetadata = {};
  for (const key of CLEANWALK_PARIS_DATA_SOURCES) {
    const source = MICRO_LOCATION_SOURCES[key];
    const metadata = await fetchParisDatasetMetadata(source.id, fetchImpl);
    const required = key === "dmrWaste" ? ["id_dmr", "type", "soustype", "datedecl", "geo_point_2d"]
      : key === "composters" ? ["nom", "adr", "geo_point_2d"]
        : key === "textile" ? ["adresse", "type_emplacement", "geo_point_2d"]
          : key === "trilib" ? ["identifiant", "adr", "emplacement_statut", "geo_point_2d"]
            : key === "foodShelters" ? ["pavda_idt", "adr", "pavda_etat", "geo_point_2d"]
              : ["id_emplacement", "adr", "type_mobilier", "geo_point_2d"];
    if (required.some((name) => !metadata.fieldNames.includes(name))) throw new Error(`Schéma Paris Data incompatible pour ${source.id}: champ requis absent`);
    if (key === "dmrWaste") {
      const filter = `type="Propreté" AND (${DMR_SUBTYPES.map((subtype) => `soustype="${subtype}"`).join(" OR ")})`;
      const newest = await fetchParisRecords(source.id, fetchImpl, { where: filter, select: "datedecl", order_by: "datedecl desc", limit: "1" });
      const latestDate = newest[0]?.datedecl;
      if (typeof latestDate !== "string") throw new Error("Dans Ma Rue: date d’observation la plus récente introuvable");
      const startDate = dateMinusDays(latestDate, DMR_WINDOW_DAYS - 1);
      const where = dmrWhere(startDate);
      const countRows = await fetchParisRecords(source.id, fetchImpl, { where, select: "count(*) as n", limit: "1" });
      const count = Number(countRows[0]?.n);
      if (!Number.isInteger(count) || count < 0 || count > DMR_MAX_ROWS) throw new Error(`Dans Ma Rue: fenêtre non bornée (${countRows[0]?.n ?? "inconnue"}; plafond ${DMR_MAX_ROWS})`);
      datasets[key] = await fetchParisDataset(source.id, fetchImpl, { where, select: "id_dmr,type,soustype,datedecl,geo_point_2d,adresse,arrondissement" });
      if (datasets[key].length !== count) throw new Error(`Dans Ma Rue: export incomplet (${datasets[key].length}/${count})`);
      sourceMetadata[key] = { ...metadata, recordsCount: datasets[key].length, catalogueRecordsCount: metadata.recordsCount, observationWindow: { startDate, endDate: latestDate, days: DMR_WINDOW_DAYS }, publicationLag: "about_3_months" };
    } else {
      const maxRows = CLEANWALK_INFRASTRUCTURE_ROW_LIMITS[key];
      if (!Number.isInteger(metadata.recordsCount) || metadata.recordsCount < 0 || metadata.recordsCount > maxRows) {
        throw new Error(`Paris Data ${source.id}: compteur catalogue invalide ou supérieur au plafond ${maxRows}`);
      }
      datasets[key] = await fetchParisDataset(source.id, fetchImpl);
      if (datasets[key].length !== metadata.recordsCount) throw new Error(`Paris Data ${source.id}: export incomplet (${datasets[key].length}/${metadata.recordsCount})`);
      sourceMetadata[key] = { ...metadata, recordsCount: datasets[key].length, catalogueRecordsCount: metadata.recordsCount };
    }
  }
  return normalizeParisMicroLocations({ datasets, sourceMetadata, generatedAt, sourceKeys: CLEANWALK_PARIS_DATA_SOURCES, schemaVersion: "paris-experimental-micro-locations-v3" });
}

export async function importParisMicroLocations({ fetchImpl = fetch, generatedAt = new Date().toISOString() } = {}) {
  const datasets = {};
  const sourceMetadata = {};
  for (const key of BASE_EXPERIMENTAL_SOURCES) {
    const source = MICRO_LOCATION_SOURCES[key];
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
  const profileIndex = process.argv.indexOf("--profile");
  const profile = profileIndex >= 0 ? process.argv[profileIndex + 1] : null;
  if (profile && profile !== "cleanwalk-paris-data") throw new Error(`Profil d’import Paris Data inconnu: ${profile}`);
  const snapshot = profile === "cleanwalk-paris-data"
    ? await importCleanwalkParisData()
    : await importParisMicroLocations();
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
