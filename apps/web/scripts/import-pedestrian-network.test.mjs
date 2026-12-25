import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertApplicableSource, buildGraphDocument, parseBbox, parseOsmXml, sourceFromXml, validateSnapshotSourceUrl } from "./import-pedestrian-network.mjs";

const xml = `<?xml version="1.0"?>
<osm version="0.6">
  <node id="1" lat="48.8400" lon="2.3400" />
  <node id="2" lat="48.8410" lon="2.3400" />
  <node id="3" lat="48.8420" lon="2.3400" />
  <way id="10"><nd ref="1"/><nd ref="2"/><tag k="highway" v="footway"/><tag k="name" v="Rue &amp; Test"/></way>
  <way id="10"><nd ref="2"/><nd ref="3"/><tag k="highway" v="footway"/></way>
</osm>`;

test("pedestrian network import script parses OSM ways deterministically and decodes XML tags", () => {
    const ways = parseOsmXml(xml);
    assert.equal(ways.length, 1);
    assert.deepEqual(ways[0], {
      id: "10",
      tags: { highway: "footway", name: "Rue & Test" },
      nodes: [
        { id: "1", latitude: 48.84, longitude: 2.34 },
        { id: "2", latitude: 48.841, longitude: 2.34 },
      ],
    });
});

test("pedestrian network import script builds the same document twice for the same normalized source", () => {
    const source = {
      schemaVersion: 1,
      networkKey: "paris-pantheon-jardin-des-plantes",
      importerVersion: "pedestrian-network-v3",
      retrievedAt: "2026-11-04T11:00:00.000Z",
      endpoint: "https://api.openstreetmap.org/api/0.6/map",
      sha256: "b".repeat(64),
      tiles: [],
      bounds: { south: 48.8, west: 2.3, north: 48.9, east: 2.4 },
      ways: parseOsmXml(xml),
    };
    assert.deepEqual(buildGraphDocument(source), buildGraphDocument(source));
});

test("pedestrian network snapshots require explicit valid bboxes and the approved download provider", () => {
  assert.deepEqual(parseBbox("48.8,2.2,48.9,2.4"), { south: 48.8, west: 2.2, north: 48.9, east: 2.4 });
  assert.throws(() => parseBbox("48.9,2.2,48.8,2.4"), /BBox invalide/);
  assert.throws(() => validateSnapshotSourceUrl("https://api.openstreetmap.org/api/0.6/map"), /download\.geofabrik\.de/);
  assert.throws(() => validateSnapshotSourceUrl("https://download.geofabrik.de/europe/france-latest.osm.pbf"), /instantané .* daté/);
  assert.equal(validateSnapshotSourceUrl("https://download.geofabrik.de/europe/france/ile-de-france-261201.osm.pbf"), "https://download.geofabrik.de/europe/france/ile-de-france-261201.osm.pbf");
});

test("pedestrian network snapshot import records provider, license, explicit coverage, dates and hashes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cmm-pedestrian-import-"));
  const input = join(directory, "clipped.osm");
  const archive = join(directory, "ile-de-france-261201.osm.pbf");
  try {
    await writeFile(input, xml, "utf8");
    await writeFile(archive, "bounded test archive", "utf8");
    const source = await sourceFromXml({
      inputs: [input],
      urls: ["https://download.geofabrik.de/europe/france/ile-de-france-261201.osm.pbf"],
      archives: [archive],
      bboxes: ["48.838,2.338,48.851,2.365"],
      retrievedAt: "2026-12-01T04:00:00Z",
    });
    assert.equal(source.schemaVersion, 2);
    assert.equal(source.provider, "Geofabrik");
    assert.equal(source.license, "ODbL-1.0");
    assert.equal(source.attribution, "© OpenStreetMap contributors");
    assert.deepEqual(source.coverage, { status: "declared-bbox-union", complete: null });
    assert.equal(source.bounds.south, 48.838);
    assert.equal(source.retrievedAt, "2026-12-01T04:00:00.000Z");
    assert.match(source.sha256, /^[0-9a-f]{64}$/);
    assert.match(source.tiles[0].sha256, /^[0-9a-f]{64}$/);
    assert.equal(source.tiles[0].coverageStatus, "declared-bbox");
    assert.match(source.tiles[0].sourceSha256, /^[0-9a-f]{64}$/);
    assert.equal(assertApplicableSource(source), true);
    const changedSource = structuredClone(source);
    changedSource.tiles[0].sourceSha256 = "c".repeat(64);
    assert.throws(() => assertApplicableSource(changedSource), /empreinte du manifeste/);
    assert.equal(buildGraphDocument(source).importerVersion, "pedestrian-network-v3");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("pedestrian network does not activate the historical edit-API source manifest", () => {
  assert.throws(() => assertApplicableSource({
    schemaVersion: 1,
    endpoint: "https://api.openstreetmap.org/api/0.6/map",
    license: "ODbL-1.0",
    attribution: "© OpenStreetMap contributors",
  }), /Application refusée/);
});

test("pedestrian network snapshot import rejects missing bounds and divergent duplicate ways", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cmm-pedestrian-import-"));
  const first = join(directory, "first.osm");
  const second = join(directory, "second.osm");
  const archive = join(directory, "ile-de-france-261201.osm.pbf");
  try {
    await writeFile(first, xml, "utf8");
    await writeFile(archive, "bounded test archive", "utf8");
    await assert.rejects(() => sourceFromXml({
      inputs: [first],
      urls: ["https://download.geofabrik.de/europe/france/ile-de-france-261201.osm.pbf"],
      archives: [archive],
      bboxes: [],
      retrievedAt: "2026-12-01T04:00:00Z",
    }), /bbox explicite/);

    await writeFile(second, xml.replace('lat="48.8400"', 'lat="48.8401"'), "utf8");
    await assert.rejects(() => sourceFromXml({
      inputs: [first, second],
      urls: [
        "https://download.geofabrik.de/europe/france/ile-de-france-261201.osm.pbf",
        "https://download.geofabrik.de/europe/france/ile-de-france-261201.osm.pbf",
      ],
      archives: [archive, archive],
      bboxes: ["48.8,2.2,48.9,2.4", "48.8,2.4,48.9,2.6"],
      retrievedAt: "2026-12-01T04:00:00Z",
    }), /contenu divergent/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
