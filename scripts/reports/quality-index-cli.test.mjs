import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runQualityFileIndexCli } from "./quality-index-cli.mjs";

test("la consultation zones lit un index offline, applique les filtres et n'appelle pas le générateur", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quality-zone-cli-"));
  const indexPath = path.join(dir, "index.json");
  fs.writeFileSync(indexPath, JSON.stringify({ marker: true }));
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(line);
  let generated = false;
  try {
    await runQualityFileIndexCli({
      args: ["--zones", `--index=${indexPath}`, "--runtime=web", "--domain=actions", "--json"],
      generate: () => { generated = true; throw new Error("must not generate"); },
      buildZones: (index, filters) => ({ schemaVersion: 1, candidateSha: index.marker ? "sha" : null, filters }),
    });
  } finally {
    console.log = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(generated, false);
  assert.deepEqual(JSON.parse(lines[0]), { schemaVersion: 1, candidateSha: "sha", filters: { runtime: "web", domain: "actions", subdomain: null, zone: null } });
});

test("la génération catalogue autonome ne requiert ni rapports quality ni agrégat all", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quality-zone-catalog-cli-"));
  const outputPath = path.join(dir, "artifacts", "catalog.json");
  const lines = [];
  const original = console.log;
  const previousCanonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
  console.log = (line) => lines.push(line);
  process.env.CMM_CANONICAL_REPO_ROOT = dir;
  try {
    await runQualityFileIndexCli({
      args: ["--catalog", `--sha=${"a".repeat(40)}`, "--output=artifacts/catalog.json", "--runtime=web"],
      generate: () => { throw new Error("full quality index must not run"); },
      generateCatalog: ({ candidateSha, filters }) => ({ kind: "cleanmymap-coverage-zone-catalog", candidateSha, filters }),
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(outputPath, "utf8")), {
      kind: "cleanmymap-coverage-zone-catalog", candidateSha: "a".repeat(40), filters: { runtime: "web", domain: null, subdomain: null, zone: null },
    });
    assert.match(lines[0], /Coverage zone catalog generated/);
  } finally {
    console.log = original;
    if (previousCanonicalRoot === undefined) delete process.env.CMM_CANONICAL_REPO_ROOT;
    else process.env.CMM_CANONICAL_REPO_ROOT = previousCanonicalRoot;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("la consultation filtre directement un catalogue autonome pour une zone", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quality-zone-catalog-read-"));
  const catalogPath = path.join(dir, "catalog.json");
  fs.writeFileSync(catalogPath, JSON.stringify({ kind: "cleanmymap-coverage-zone-catalog", zones: [{ id: "web:lib:backpressure" }] }));
  const lines = [];
  const original = console.log;
  const previousCanonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
  console.log = (line) => lines.push(line);
  process.env.CMM_CANONICAL_REPO_ROOT = dir;
  try {
    await runQualityFileIndexCli({
      args: ["--zones", "--index=catalog.json", "--zone=web:lib:backpressure", "--json"],
      generate: () => { throw new Error("offline index generator must not run"); },
      buildZones: () => { throw new Error("full quality index projection must not run"); },
      filterCatalog: (catalog, filters) => ({ ...catalog, filters }),
    });
  } finally {
    console.log = original;
    if (previousCanonicalRoot === undefined) delete process.env.CMM_CANONICAL_REPO_ROOT;
    else process.env.CMM_CANONICAL_REPO_ROOT = previousCanonicalRoot;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(JSON.parse(lines[0]), {
    kind: "cleanmymap-coverage-zone-catalog", zones: [{ id: "web:lib:backpressure"}],
    filters: { runtime: null, domain: null, subdomain: null, zone: "web:lib:backpressure" },
  });
});
