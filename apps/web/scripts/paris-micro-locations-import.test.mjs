import test from "node:test";
import assert from "node:assert/strict";
import { CLEANWALK_PARIS_DATA_SOURCES, importCleanwalkParisData, normalizeParisMicroLocations, fetchParisDataset } from "./paris-micro-locations-import.mjs";

const at = "2026-12-13T10:00:00.000Z";

test("importe les sources expérimentales, déduplique les identifiants et conserve les signaux hors classement", () => {
  const marketAt = "2026-12-14T10:00:00.000Z";
  const snapshot = normalizeParisMicroLocations({ generatedAt: marketAt, datasets: {
    velib: [
      { stationcode: "100", name: "Station", capacity: 20, coordonnees_geo: { lat: 48.85, lon: 2.35 } },
      { stationcode: "100", name: "Station dupliquée", capacity: 20, coordonnees_geo: { lat: 48.85, lon: 2.35 } },
      { stationcode: "outside", name: "Hors emprise", capacity: 20, coordonnees_geo: { lat: 0, lon: 0 } },
    ],
    markets: [
      { id_marche: 1, nom_long: "Actif", produit: "Alimentaire", geo_shape: { type: "Polygon", coordinates: [[[2.35, 48.85], [2.36, 48.85], [2.36, 48.86], [2.35, 48.85]]] }, lundi: 1, h_deb_sem_1: "08:00", h_fin_sem_1: "14:00" },
      { id_marche: 2, nom_long: "Inactif", geo_shape: { type: "Point", coordinates: [2.35, 48.85] }, lundi: 0, h_deb_sem_1: "08:00", h_fin_sem_1: "14:00" },
      { id_marche: 3, nom_long: "Inconnu", geo_shape: { type: "Point", coordinates: [2.35, 48.85] } },
    ],
    events: [
      { id: "past", title: "Passé", date_start: "2026-12-01T10:00:00+01:00", date_end: "2026-12-01T11:00:00+01:00", lat_lon: { lat: 48.85, lon: 2.35 } },
      { id: "future", title: "Futur", date_start: "2026-12-20T10:00:00+01:00", date_end: "2026-12-20T11:00:00+01:00", lat_lon: { lat: 48.85, lon: 2.35 } },
      { id: "recurring", title: "Récurrent", occurrences: "chaque semaine", lat_lon: { lat: 48.85, lon: 2.35 } },
      { id: "undated", title: "Sans date", lat_lon: { lat: 48.85, lon: 2.35 } },
    ],
    greenSpaces: [{ nsq_espace_vert: 7, nom_ev: "Square", categorie: "Jardin", type_ev: "Promenades ouvertes", geom: { type: "Feature", geometry: { type: "Polygon", coordinates: [[[2.35, 48.85], [2.36, 48.85], [2.36, 48.86], [2.35, 48.85]]] } } }],
  } });
  assert.equal(snapshot.schemaVersion, "paris-experimental-micro-locations-v2");
  assert.equal(snapshot.records.filter((row) => row.source === "velib").length, 1);
  assert.equal(snapshot.records.find((row) => row.id === "100")?.attributes.operationStatus, "unknown");
  assert.equal(snapshot.records.find((row) => row.id === "1")?.temporal.state, "active");
  assert.equal(snapshot.records.find((row) => row.id === "2")?.temporal.state, "inactive");
  assert.equal(snapshot.records.find((row) => row.id === "3")?.temporal.state, "unknown");
  assert.equal(snapshot.records.find((row) => row.id === "past")?.temporal.state, "past");
  assert.equal(snapshot.records.find((row) => row.id === "future")?.temporal.state, "future");
  assert.equal(snapshot.records.find((row) => row.id === "recurring")?.temporal.state, "recurrence_unknown");
  assert.equal(snapshot.records.find((row) => row.id === "undated")?.temporal.state, "date_unknown");
  assert.deepEqual(snapshot.records.find((row) => row.source === "greenSpaces")?.geometry, { type: "Polygon", coordinates: [[[2.35, 48.85], [2.36, 48.85], [2.36, 48.86], [2.35, 48.85]]] });
  assert.ok(snapshot.records.every((row) => row.rankingContribution === "inactive"));
  assert.equal(snapshot.rankingContribution, "inactive");
  assert.deepEqual(snapshot.territorialCoverage, { country: "FR", sourceScope: "catalogue-defined", spatialFilter: "broad_bbox_guard_only", exactCommuneAttribution: false, sourceGeometryPreserved: true });
});

test("un calendrier marché incomplet reste inconnu et les dates manquantes ne deviennent pas des événements passés", () => {
  const snapshot = normalizeParisMicroLocations({ generatedAt: at, datasets: { markets: [{ id_marche: 1, geo_shape: { type: "Point", coordinates: [2.35, 48.85] } }], events: [{ id: "x", lat_lon: { lat: 48.85, lon: 2.35 } }] } });
  assert.equal(snapshot.records.find((row) => row.source === "markets")?.temporal.state, "unknown");
  assert.equal(snapshot.records.find((row) => row.source === "events")?.temporal.state, "date_unknown");
  assert.equal(snapshot.sources.find((source) => source.family === "greenSpaces")?.status, "unavailable");
});

test("l'import Opendatasoft refuse un export JSON tronqué ou de forme inattendue", async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ total_count: 2, results: [{ id: 1 }] }) });
  await assert.rejects(() => fetchParisDataset("dataset", fetchImpl), /export JSON incomplet/);
});

test("l'import Paris cleanwalk borne Dans Ma Rue, vérifie le schéma et sépare signalements et infrastructures", async () => {
  const calls = [];
  const fieldSets = {
    dmrWaste: ["id_dmr", "type", "soustype", "datedecl", "geo_point_2d", "adresse", "arrondissement"],
    composters: ["nom", "adr", "geo_point_2d"],
    textile: ["adresse", "type_emplacement", "geo_point_2d"],
    trilib: ["identifiant", "adr", "emplacement_statut", "geo_point_2d"],
    foodShelters: ["pavda_idt", "adr", "pavda_etat", "geo_point_2d"],
    glassColumns: ["id_emplacement", "adr", "type_mobilier", "geo_point_2d"],
  };
  const rows = {
    dmrWaste: [
      { id_dmr: "dmr-1", type: "Propreté", soustype: "Mégots", datedecl: "2026-09-20", adresse: "Rue A", geo_point_2d: { lat: 48.85, lon: 2.35 } },
      { id_dmr: "dmr-2", type: "Propreté", soustype: "Déchets et/ou salissures divers", datedecl: "2026-09-24", adresse: "Rue B", geo_point_2d: { lat: 48.86, lon: 2.36 } },
    ],
    composters: [{ nom: "compost-1", adr: "Rue C", geo_point_2d: { lat: 48.87, lon: 2.37 } }],
    textile: [{ adresse: "Rue D", type_emplacement: "Public", geo_point_2d: { lat: 48.88, lon: 2.38 } }],
    trilib: [{ identifiant: "tri-1", adr: "Rue E", emplacement_statut: "Mobilier en service", geo_point_2d: { lat: 48.89, lon: 2.39 } }],
    foodShelters: [{ pavda_idt: "food-1", adr: "Rue F", pavda_etat: "ENPLACE", geo_point_2d: { lat: 48.90, lon: 2.40 } }],
    glassColumns: [{ id_emplacement: 10, id_mobilier: "glass-1", adr: "Rue G", type_mobilier: "Aérienne", geo_point_2d: { lat: 48.91, lon: 2.41 } }],
  };
  const fetchImpl = async (input) => {
    const url = new URL(input);
    calls.push(url);
    const sourceKey = Object.keys(fieldSets).find((key) => url.pathname.includes({
      dmrWaste: "dans-ma-rue", composters: "composteurs", textile: "conteneur-textile", trilib: "stations-trilib", foodShelters: "pavda", glassColumns: "colonnes-a-verre",
    }[key]));
    assert.ok(sourceKey, url.pathname);
    const sourceId = { dmrWaste: "dans-ma-rue", composters: "dechets-menagers-points-dapport-volontaire-composteurs", textile: "dechets-menagers-points-dapport-volontaire-conteneur-textile", trilib: "dechets-menagers-points-dapport-volontaire-stations-trilib", foodShelters: "dechets-menagers-pavda", glassColumns: "dechets-menagers-points-dapport-volontaire-colonnes-a-verre" }[sourceKey];
    if (url.pathname.endsWith(`/${sourceId}`)) return { ok: true, json: async () => ({ metas: { default: { modified: "2026-12-25T00:00:00Z", license: sourceKey === "dmrWaste" ? "Open Database License (ODbL)" : "Licence Ouverte (Etalab)", records_count: rows[sourceKey].length } }, fields: fieldSets[sourceKey].map((name) => ({ name })) }) };
    if (url.pathname.endsWith("/records")) {
      if (url.searchParams.get("select") === "datedecl") return { ok: true, json: async () => ({ results: [{ datedecl: "2026-09-24" }] }) };
      if (url.searchParams.get("select") === "count(*) as n") return { ok: true, json: async () => ({ results: [{ n: 2 }] }) };
      throw new Error(`unexpected records request ${url}`);
    }
    return { ok: true, json: async () => rows[sourceKey] };
  };
  const snapshot = await importCleanwalkParisData({ fetchImpl, generatedAt: at });
  assert.equal(snapshot.schemaVersion, "paris-experimental-micro-locations-v3");
  assert.deepEqual(CLEANWALK_PARIS_DATA_SOURCES, ["dmrWaste", "composters", "textile", "trilib", "foodShelters", "glassColumns"]);
  assert.equal(snapshot.records.filter((record) => record.recordKind === "report").length, 2);
  assert.equal(snapshot.records.filter((record) => record.recordKind === "infrastructure").length, 5);
  assert.equal(snapshot.records.find((record) => record.id === "dmr-1").observedAt, "2026-09-20");
  assert.equal(snapshot.records.find((record) => record.id === "dmr-1").attributes.publicationLag, "about_3_months");
  assert.equal(snapshot.sources.find((source) => source.family === "dmrWaste").observationWindow.startDate, "2026-09-11");
  const dmrExport = calls.find((url) => url.pathname.endsWith("/dans-ma-rue/exports/json"));
  assert.match(dmrExport.searchParams.get("select"), /datedecl/);
  assert.match(dmrExport.searchParams.get("where"), /soustype=/);
  assert.equal(snapshot.records.every((record) => record.rankingContribution === "inactive"), true);
});

test("l'import Dans Ma Rue s'arrête explicitement si la fenêtre dépasse le plafond", async () => {
  const fetchImpl = async (input) => {
    const url = new URL(input);
    const source = Object.keys({ dmrWaste: 1, composters: 1, textile: 1, trilib: 1, foodShelters: 1, glassColumns: 1 }).find((key) => url.pathname.includes(({ dmrWaste: "dans-ma-rue", composters: "composteurs", textile: "conteneur-textile", trilib: "stations-trilib", foodShelters: "pavda", glassColumns: "colonnes-a-verre" })[key]));
    const required = { dmrWaste: ["id_dmr", "type", "soustype", "datedecl", "geo_point_2d"], composters: ["nom", "adr", "geo_point_2d"], textile: ["adresse", "type_emplacement", "geo_point_2d"], trilib: ["identifiant", "adr", "emplacement_statut", "geo_point_2d"], foodShelters: ["pavda_idt", "adr", "pavda_etat", "geo_point_2d"], glassColumns: ["id_emplacement", "adr", "type_mobilier", "geo_point_2d"] }[source];
    const sourceId = { dmrWaste: "dans-ma-rue", composters: "dechets-menagers-points-dapport-volontaire-composteurs", textile: "dechets-menagers-points-dapport-volontaire-conteneur-textile", trilib: "dechets-menagers-points-dapport-volontaire-stations-trilib", foodShelters: "dechets-menagers-pavda", glassColumns: "dechets-menagers-points-dapport-volontaire-colonnes-a-verre" }[source];
    if (url.pathname.endsWith(`/${sourceId}`)) return { ok: true, json: async () => ({ metas: { default: { modified: at, license: "ODbL", records_count: 0 } }, fields: required.map((name) => ({ name })) }) };
    if (url.pathname.endsWith("/records") && url.searchParams.get("select") === "datedecl") return { ok: true, json: async () => ({ results: [{ datedecl: "2026-09-24" }] }) };
    if (url.pathname.endsWith("/records")) return { ok: true, json: async () => ({ results: [{ n: 10_001 }] }) };
    throw new Error("An export should not run after the count exceeds its bound");
  };
  await assert.rejects(() => importCleanwalkParisData({ fetchImpl, generatedAt: at }), /fenêtre non bornée/);
});

test("l'import Paris Data refuse un schéma sans les champs cartographiques requis", async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({
    metas: { default: { modified: at, license: "ODbL", records_count: 1 } },
    fields: ["id_dmr", "type", "soustype", "datedecl"].map((name) => ({ name })),
  }) });
  await assert.rejects(() => importCleanwalkParisData({ fetchImpl, generatedAt: at }), /champ requis absent/);
});
