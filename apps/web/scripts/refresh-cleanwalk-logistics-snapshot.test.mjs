import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildSnapshot, fetchMatchingRows, refreshSnapshot } from "./refresh-cleanwalk-logistics-snapshot.mjs";

const sampleDataset = {
  id: "fixture-dataset",
  query: "Paris",
  queryFields: "city",
  maxRows: 10,
  license: "Licence Ouverte / Open Licence 2.0",
  licenseUrl: "https://www.etalab.gouv.fr/licence-ouverte-open-licence",
  requiredKeys: ["identifiant"],
};

const sampleMetadata = {
  updatedAt: "2026-12-21T06:00:00Z",
  license: {
    title: "Licence Ouverte / Open Licence 2.0",
    href: "https://www.etalab.gouv.fr/licence-ouverte-open-licence",
  },
  schema: [{ key: "identifiant" }],
};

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

test("deduplicates source IDs deterministically and omits contact identifiers", () => {
  const rows = [
    { identifiant: "same-id", code_commune: "75101", code_postal: "75001", type_dacteur: "pav_public", nom: "Point Paris", latitude: 48.86, longitude: 2.34, paternite: "ADEME", siren: "123456789", siret: "12345678900001" },
    { identifiant: "same-id", code_commune: "75101", code_postal: "75001", type_dacteur: "pav_public", nom: "Point Paris", latitude: 48.86, longitude: 2.34, paternite: "ADEME" },
    { identifiant: "", code_commune: "75101", code_postal: "75001", type_dacteur: "pav_public", nom: "No ID", latitude: 48.86, longitude: 2.34, paternite: "ADEME" },
    { identifiant: "bad-coordinate", code_commune: "75101", code_postal: "75001", type_dacteur: "pav_public", nom: "Invalid coordinate", latitude: 999, longitude: 2.34, paternite: "ADEME" },
  ];
  const input = {
    ademe: { metadata: { updatedAt: sampleMetadata.updatedAt }, rows },
    sinoe: { metadata: { updatedAt: sampleMetadata.updatedAt }, rows: [] },
    retrievedAt: "2026-12-25T00:00:00Z",
  };
  const first = buildSnapshot(input);
  const second = buildSnapshot(input);

  assert.deepEqual(first, second);
  assert.equal(first.facilities.length, 1);
  assert.equal(first.facilities[0].id, "same-id");
  assert.equal("siren" in first.facilities[0], false);
  assert.equal("siret" in first.facilities[0], false);
  assert.equal(first.facilities[0].latitude, 48.86);
});

test("accepts only a complete bounded page sequence under the declared license", async () => {
  const seen = [];
  const result = await fetchMatchingRows(sampleDataset, {
    fetchJson: async (url) => {
      const parsed = new URL(url);
      seen.push(parsed.pathname);
      if (parsed.pathname.endsWith("/fixture-dataset/")) return sampleMetadata;
      if (parsed.searchParams.get("page") === "2") return { total: 2, results: [{ identifiant: "b" }] };
      return {
        total: 2,
        results: [{ identifiant: "a" }],
        next: "https://data.ademe.fr/data-fair/api/v1/datasets/fixture-dataset/lines?page=2",
      };
    },
  });

  assert.equal(result.rows.length, 2);
  assert.equal(seen.length, 3);
});

test("rejects withdrawn licenses, partial responses, and pagination outside ADEME", async () => {
  await assert.rejects(fetchMatchingRows(sampleDataset, {
    fetchJson: async (url) => new URL(url).pathname.endsWith("/fixture-dataset/")
      ? { ...sampleMetadata, license: null }
      : { total: 0, results: [] },
  }), /Licence source absente ou différente/);

  await assert.rejects(fetchMatchingRows(sampleDataset, {
    fetchJson: async (url) => new URL(url).pathname.endsWith("/fixture-dataset/")
      ? sampleMetadata
      : { total: 2, results: [{ identifiant: "partial" }] },
  }), /Réponse ADEME partielle/);

  await assert.rejects(fetchMatchingRows(sampleDataset, {
    fetchJson: async (url) => new URL(url).pathname.endsWith("/fixture-dataset/")
      ? sampleMetadata
      : { total: 1, results: [{ identifiant: "unsafe" }], next: "https://example.invalid/collect" },
  }), /URL de page suivante hors origine ADEME/);
});

test("leaves the prior snapshot untouched when one source request fails", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cleanwalk-snapshot-"));
  const output = join(directory, "snapshot.json");
  const original = "existing snapshot\n";
  await import("node:fs/promises").then(({ writeFile }) => writeFile(output, original, "utf8"));
  try {
    await assert.rejects(refreshSnapshot({
      output,
      fetchJson: async (url) => {
        const path = new URL(url).pathname;
        if (path.includes("longue-vie-aux-objets")) return { ...sampleMetadata, license: null };
        throw new Error("simulated network failure");
      },
    }));
    assert.equal(await readFile(output, "utf8"), original);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
