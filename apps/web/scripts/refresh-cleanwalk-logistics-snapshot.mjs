import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DATASETS = {
  ademeQfdmo: {
    id: "longue-vie-aux-objets-acteurs-de-leconomie-circulaire",
    query: "Paris",
    queryFields: "ville",
    maxRows: 10_000,
    license: "Licence Ouverte / Open Licence 2.0",
    licenseUrl: "https://www.etalab.gouv.fr/licence-ouverte-open-licence",
    requiredKeys: ["identifiant", "paternite", "type_dacteur", "code_commune", "code_postal", "latitude", "longitude"],
  },
  sinoeDma: {
    id: "sinoe-%28r%29-annuaire-des-decheteries-dma",
    query: "Paris",
    queryFields: "L_VILLE_SITE",
    maxRows: 1_000,
    license: "Licence Ouverte / Open Licence",
    licenseUrl: "https://www.etalab.gouv.fr/licence-ouverte-open-licence",
    requiredKeys: ["C_SERVICE", "ANNEE", "C_DEPT", "GPS_LAT", "GPS_LONG", "GPS_PRECISION", "LST_TYPE_DECHET", "ORIGINE_DECHET_ACC"],
  },
};

const API_ROOT = "https://data.ademe.fr/data-fair/api/v1/datasets";
const OUTPUT = resolve(process.cwd(), "data/geospatial/cleanwalk-logistics-paris.snapshot.json");
const REQUEST_TIMEOUT_MS = 30_000;
const PAGE_SIZE = 1_000;

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`ADEME Data Fair ${response.status} for ${new URL(url).pathname}`);
  return response.json();
}

function hasExpectedLicense(value, dataset) {
  return value && typeof value === "object"
    && typeof value.title === "string" && value.title.trim() === dataset.license
    && typeof value.href === "string" && value.href.trim() === dataset.licenseUrl;
}

function checkedNextUrl(value, dataset) {
  if (typeof value !== "string" || !value) return "";
  const expectedPath = new URL(`${API_ROOT}/${dataset.id}/lines`).pathname;
  const next = new URL(value, `${API_ROOT}/${dataset.id}/`);
  if (next.protocol !== "https:" || next.origin !== new URL(API_ROOT).origin || next.pathname !== expectedPath) {
    throw new Error(`URL de page suivante hors origine ADEME pour ${dataset.id}`);
  }
  return next.toString();
}

export async function fetchMatchingRows(dataset, { fetchJson = getJson } = {}) {
  const root = `${API_ROOT}/${dataset.id}/`;
  const metadata = await fetchJson(root);
  if (typeof metadata.updatedAt !== "string" || !Array.isArray(metadata.schema)) {
    throw new Error(`Métadonnées sans updatedAt/schema pour ${dataset.id}`);
  }
  if (!hasExpectedLicense(metadata.license, dataset)) {
    throw new Error(`Licence source absente ou différente pour ${dataset.id}`);
  }
  const firstUrl = new URL(`${root}lines`);
  firstUrl.searchParams.set("q", dataset.query);
  firstUrl.searchParams.set("q_fields", dataset.queryFields);
  firstUrl.searchParams.set("size", String(PAGE_SIZE));
  let url = firstUrl.toString();
  const rows = [];
  let expectedTotal = null;
  let pageCount = 0;
  while (url) {
    if (++pageCount > Math.ceil(dataset.maxRows / PAGE_SIZE) + 1) {
      throw new Error(`Pagination hors borne pour ${dataset.id}`);
    }
    const page = await fetchJson(url);
    if (!Array.isArray(page.results)) throw new Error(`Réponse ADEME sans tableau results: ${dataset.id}`);
    if (!Number.isInteger(page.total) || page.total < page.results.length) {
      throw new Error(`Total de lignes absent ou incohérent pour ${dataset.id}`);
    }
    if (expectedTotal !== null && page.total !== expectedTotal) {
      throw new Error(`Total de lignes modifié pendant la pagination pour ${dataset.id}`);
    }
    expectedTotal = page.total;
    rows.push(...page.results);
    if (rows.length > dataset.maxRows || page.total > dataset.maxRows) {
      throw new Error(`Résultat non borné pour ${dataset.id}: ${page.total ?? rows.length} lignes, plafond ${dataset.maxRows}`);
    }
    url = checkedNextUrl(page.next, dataset);
    if (!url && rows.length !== expectedTotal) {
      throw new Error(`Réponse ADEME partielle pour ${dataset.id}: ${rows.length}/${expectedTotal} lignes`);
    }
  }
  const schemaKeys = new Set(metadata.schema.map((field) => field.key));
  if (dataset.requiredKeys.some((key) => !schemaKeys.has(key))) {
    throw new Error(`Schéma source incompatible pour ${dataset.id}: champ requis absent`);
  }
  return { metadata, rows };
}

function finiteCoordinate(value, minimum, maximum) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number : null;
}

function parseServices(value) {
  if (typeof value !== "string") return [];
  try {
    const services = JSON.parse(value);
    if (!Array.isArray(services)) return [];
    return services.flatMap((item) => {
      if (!item || typeof item.action !== "string" || !Array.isArray(item.sous_categories)) return [];
      return item.sous_categories.filter((category) => typeof category === "string").map((category) => `${item.action}:${category}`);
    });
  } catch {
    return [];
  }
}

function normalizeAdeme(rows) {
  return rows.flatMap((row) => {
    const id = String(row.identifiant ?? row._id ?? "").trim();
    const commune = String(row.code_commune ?? "");
    const postalCode = String(row.code_postal ?? "");
    const latitude = finiteCoordinate(row.latitude, 48, 49.5);
    const longitude = finiteCoordinate(row.longitude, 1, 4);
    const kind = String(row.type_dacteur ?? "");
    if (!id || !commune.startsWith("751") || !postalCode.startsWith("75") || !["decheterie", "pav_public", "pav_ponctuel"].includes(kind)) return [];
    if (row.lieu_prestation === "A_DOMICILE" || latitude === null || longitude === null || typeof row.paternite !== "string" || !row.paternite.trim()) return [];
    const acceptedWaste = typeof row.trier === "string" ? row.trier.split("|").map((value) => value.trim()).filter(Boolean) : [];
    const services = parseServices(row.propositions_de_services);
    const name = String(row.nom_commercial || row.nom || "").trim();
    if (!name) return [];
    return [{
      id, source: "ademe-qfdmo", name,
      kind, latitude, longitude,
      address: [row.adresse, row.complement_dadresse].filter((value) => typeof value === "string" && value.trim()).join(", ") || null,
      postalCode, sourceUrl: "https://quefairedemesdechets.ademe.fr/", acceptedWasteCodes: acceptedWaste,
      acceptedWasteOrigin: null, services, attribution: row.paternite, sourceYear: null,
      sourceUpdatedAt: typeof row.date_de_derniere_modification === "string" ? row.date_de_derniere_modification : null,
      geolocationQuality: null,
    }];
  });
}

function normalizeSinoe(rows) {
  const latestByService = new Map();
  for (const row of rows) {
    if (String(row.C_DEPT ?? "") !== "75") continue;
    const id = String(row.C_SERVICE ?? "");
    const year = Number(row.ANNEE);
    if (!id || !Number.isInteger(year)) continue;
    const current = latestByService.get(id);
    if (!current || year > Number(current.ANNEE)) latestByService.set(id, row);
  }
  return [...latestByService.values()].flatMap((row) => {
    const latitude = finiteCoordinate(row.GPS_LAT, 48, 49.5);
    const longitude = finiteCoordinate(row.GPS_LONG, 1, 4);
    if (latitude === null || longitude === null || !String(row.GPS_PRECISION ?? "").toLowerCase().includes("qualité suffisante")) return [];
    const name = String(row.N_SERVICE ?? "").trim();
    if (!name) return [];
    const acceptedWasteCodes = typeof row.LST_TYPE_DECHET === "string" ? row.LST_TYPE_DECHET.split("|").map((value) => value.trim()).filter(Boolean) : [];
    return [{
      id: `${row.C_SERVICE}:${row.ANNEE}`, source: "sinoe-dma", name, kind: "decheterie",
      latitude, longitude, address: [row.AD1_SITE, row.AD2_SITE].filter((value) => typeof value === "string" && value.trim()).join(", ") || null,
      postalCode: typeof row.CP_SITE === "string" ? row.CP_SITE : null,
      sourceUrl: "https://data.ademe.fr/datasets/sinoe-%28r%29-annuaire-des-decheteries-dma",
      acceptedWasteCodes, acceptedWasteOrigin: typeof row.ORIGINE_DECHET_ACC === "string" ? row.ORIGINE_DECHET_ACC : null,
      services: [], attribution: "ADEME — SINOE® Annuaire des déchèteries DMA",
      sourceYear: Number(row.ANNEE), sourceUpdatedAt: typeof row.D_MODIF === "string" ? row.D_MODIF : null,
      geolocationQuality: String(row.GPS_PRECISION),
    }];
  });
}

export function buildSnapshot({ ademe, sinoe, retrievedAt = new Date().toISOString() }) {
  const bySourceId = new Map();
  for (const facility of [...normalizeAdeme(ademe.rows), ...normalizeSinoe(sinoe.rows)]) {
    const key = `${facility.source}:${facility.id}`;
    if (!bySourceId.has(key)) bySourceId.set(key, facility);
  }
  const facilities = [...bySourceId.values()]
    .sort((left, right) => left.name.localeCompare(right.name, "fr") || left.source.localeCompare(right.source));
  return {
    schemaVersion: 1,
    retrievedAt,
    coverage: { department: "75", exhaustive: false, note: "Présélection ADEME Data Fair par recherche Paris, puis filtrage des codes commune/département 75; cette recherche textuelle ne garantit pas l’exhaustivité." },
    sources: {
      ademeQfdmo: { updatedAt: ademe.metadata.updatedAt, rowCount: ademe.rows.length, license: DATASETS.ademeQfdmo.license },
      sinoeDma: { updatedAt: sinoe.metadata.updatedAt, rowCount: sinoe.rows.length, license: DATASETS.sinoeDma.license },
    },
    facilities,
  };
}

async function writeSnapshot(snapshot, output = OUTPUT) {
  await mkdir(dirname(output), { recursive: true });
  const temporary = `${output}.tmp`;
  await writeFile(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  await rename(temporary, output);
}

export async function refreshSnapshot({ output = OUTPUT, fetchJson = getJson } = {}) {
  const [ademe, sinoe] = await Promise.all([
    fetchMatchingRows(DATASETS.ademeQfdmo, { fetchJson }),
    fetchMatchingRows(DATASETS.sinoeDma, { fetchJson }),
  ]);
  const snapshot = buildSnapshot({ ademe, sinoe });
  await writeSnapshot(snapshot, output);
  return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const snapshot = await refreshSnapshot();
    console.log(`Snapshot logistique Paris écrit: ${snapshot.facilities.length} lieux (${snapshot.retrievedAt})`);
  } catch (error) {
    console.error(`Échec de rafraîchissement du snapshot logistique: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
