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

test("la consultation --query streame, filtre, paggine sans troncature silencieuse et résout les relations", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quality-index-query-cli-"));
  const indexPath = path.join(dir, "index.json");
  const edge = { id: "edge:1", from: "apps/web/src/components/actions/a.ts", to: "apps/web/src/lib/shared.ts", toDomain: "lib/shared", kind: "runtime", sourceKind: "runtime", line: 1 };
  const sampleIndex = {
    schemaVersion: 10,
    kind: "quality-file-index",
    auditedHead: "a".repeat(40),
    runId: "query-run",
    source: { provenance: "COMMITTED_SNAPSHOT" },
    architecture: {
      schemaVersion: 2,
      edges: { [edge.id]: edge },
      files: [{ path: "apps/web/src/components/actions/a.ts", domain: "components/actions", relations: { dependencies: [edge.id], dependents: [] } }],
    },
    candidateGroups: [{ id: "dup:1", domain: "duplication", files: ["apps/web/src/components/actions/a.ts"] }],
    comparison: { candidates: [{ path: "apps/web/src/components/actions/a.ts", functionIdentity: "planRoute", comparability: "EXACT", changes: [] }] },
    files: [
      {
        path: "apps/web/src/components/actions/a.ts",
        functionalDomains: ["components/actions"],
        auditCategories: ["complexity"],
        findings: {
          complexity: {
            state: "PRESENT",
            items: [
              { id: "c1", functionIdentity: "planRoute", line: 10, severity: "HIGH", status: "FAIL", isNew: true },
              { id: "c2", functionIdentity: "planZone", line: 20, severity: "MEDIUM", status: "FAIL", isNew: true },
            ],
          },
        },
        metrics: { coverage: { state: "MEASURED" }, cognitiveComplexity: { state: "PRESENT" } },
      },
      {
        path: "apps/mobile/src/m.ts",
        functionalDomains: ["mobile"],
        auditCategories: ["complexity"],
        findings: { complexity: { state: "PRESENT", items: [{ id: "c3", functionIdentity: "planMobile", line: 5, severity: "HIGH", status: "FAIL", isNew: true }] } },
        metrics: { coverage: { state: "NOT_MEASURED" }, cognitiveComplexity: { state: "NOT_MEASURED" } },
      },
    ],
  };
  fs.writeFileSync(indexPath, JSON.stringify(sampleIndex));
  const previousCanonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
  process.env.CMM_CANONICAL_REPO_ROOT = dir;
  const originalLog = console.log;
  const originalWrite = process.stdout.write.bind(process.stdout);
  try {
    const page1Lines = [];
    console.log = (line) => page1Lines.push(line);
    await runQualityFileIndexCli({
      args: ["--query", "--index=index.json", "--audit=complexity", "--runtime=web", "--domain=actions", "--function=plan", "--origin=new", "--with-relations", "--page=1", "--limit=1", "--json"],
    });
    const page1 = JSON.parse(page1Lines[0]);
    assert.equal(page1.pagination.totalMatched, 2);
    assert.equal(page1.pagination.returnedCount, 1);
    assert.equal(page1.pagination.truncated, true);
    assert.equal(page1.pagination.exhaustive, false);
    assert.equal(page1.pagination.hasNextPage, true);
    assert.equal(page1.items[0].id, "c1");
    assert.equal(page1.items[0].relations.dependencies[0].path, "apps/web/src/lib/shared.ts");

    const mdChunks = [];
    process.stdout.write = (chunk) => { mdChunks.push(String(chunk)); return true; };
    await runQualityFileIndexCli({
      args: ["--query", "--index=index.json", "--audit=complexity", "--runtime=web", "--page=2", "--limit=1"],
    });
    const md = mdChunks.join("");
    assert.match(md, /PAGINATED_TRUNCATED/);
    assert.match(md, /c2/);

    const groupLines = [];
    console.log = (line) => groupLines.push(line);
    await runQualityFileIndexCli({
      args: ["--query", "--index=index.json", "--view=groups", "--group=dup:1", "--json"],
    });
    const groups = JSON.parse(groupLines[0]);
    assert.equal(groups.pagination.totalMatched, 1);
    assert.equal(groups.pagination.exhaustive, true);

    const evoLines = [];
    console.log = (line) => evoLines.push(line);
    await runQualityFileIndexCli({
      args: ["--query", "--index=index.json", "--view=evolution", "--function=planRoute", "--json"],
    });
    const evo = JSON.parse(evoLines[0]);
    assert.equal(evo.pagination.totalMatched, 1);
    assert.equal(evo.items[0].functionIdentity, "planRoute");
  } finally {
    console.log = originalLog;
    process.stdout.write = originalWrite;
    if (previousCanonicalRoot === undefined) delete process.env.CMM_CANONICAL_REPO_ROOT;
    else process.env.CMM_CANONICAL_REPO_ROOT = previousCanonicalRoot;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
