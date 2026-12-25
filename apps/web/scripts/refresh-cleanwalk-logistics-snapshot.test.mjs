import assert from "node:assert/strict";
import test from "node:test";
import { buildSnapshot } from "./refresh-cleanwalk-logistics-snapshot.mjs";

test("keeps only Paris service locations with source supplied logistics fields", () => {
  const ademe = {
    metadata: { updatedAt: "2026-12-21T06:00:00Z" },
    rows: [
      { identifiant: "a1", code_commune: "75101", code_postal: "75001", type_dacteur: "pav_public", nom: "Point Paris", latitude: 48.86, longitude: 2.34, paternite: "Que faire de mes objets et déchets | ADEME | CITEO", trier: "verre | carton", propositions_de_services: '[{"action":"trier","sous_categories":["verre"]}]' },
      { identifiant: "a2", code_commune: "75101", code_postal: "75001", type_dacteur: "artisan", nom: "Réparation", latitude: 48.86, longitude: 2.34, paternite: "ADEME" },
      { identifiant: "a3", code_commune: "75101", code_postal: "75001", type_dacteur: "decheterie", nom: "Domicile", latitude: 48.86, longitude: 2.34, paternite: "ADEME", lieu_prestation: "A_DOMICILE" },
    ],
  };
  const sinoe = {
    metadata: { updatedAt: "2026-12-20T06:00:00Z" },
    rows: [
      { C_DEPT: "75", C_SERVICE: 11, ANNEE: 2019, N_SERVICE: "Ancienne ligne", GPS_LAT: 48.86, GPS_LONG: 2.34, GPS_PRECISION: "Géolocalisation effectuée - Qualité suffisante", LST_TYPE_DECHET: "A", D_MODIF: "2020-01-01" },
      { C_DEPT: "75", C_SERVICE: 11, ANNEE: 2023, N_SERVICE: "Déchèterie Paris", GPS_LAT: 48.87, GPS_LONG: 2.35, GPS_PRECISION: "Géolocalisation effectuée - Qualité suffisante", LST_TYPE_DECHET: "A|B", ORIGINE_DECHET_ACC: "DMA/PRO", D_MODIF: "2025-01-01" },
      { C_DEPT: "75", C_SERVICE: 12, ANNEE: 2023, N_SERVICE: "Point incertain", GPS_LAT: 48.87, GPS_LONG: 2.35, GPS_PRECISION: "Géolocalisation approximative" },
    ],
  };
  const snapshot = buildSnapshot({ ademe, sinoe, retrievedAt: "2026-12-25T00:00:00Z" });
  assert.equal(snapshot.facilities.length, 2);
  assert.deepEqual(snapshot.facilities.map(({ source }) => source).sort(), ["ademe-qfdmo", "sinoe-dma"]);
  assert.deepEqual(snapshot.facilities.find(({ source }) => source === "ademe-qfdmo")?.acceptedWasteCodes, ["verre", "carton"]);
  assert.deepEqual(snapshot.facilities.find(({ source }) => source === "sinoe-dma")?.acceptedWasteCodes, ["A", "B"]);
  assert.equal(snapshot.facilities.find(({ source }) => source === "sinoe-dma")?.acceptedWasteOrigin, "DMA/PRO");
  assert.equal(snapshot.facilities.find(({ source }) => source === "sinoe-dma")?.sourceYear, 2023);
  assert.equal(snapshot.coverage.exhaustive, false);
});
