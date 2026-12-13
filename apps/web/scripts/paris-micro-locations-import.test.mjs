import test from "node:test";
import assert from "node:assert/strict";
import { normalizeParisMicroLocations, fetchParisDataset } from "./paris-micro-locations-import.mjs";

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
