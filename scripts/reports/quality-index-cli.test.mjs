import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildQualityFileIndex } from "./quality-file-index.mjs";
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

test("la consultation --query sur un index réel buildQualityFileIndex respecte les origines, testability, structure, ui-density et échoue fermé", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quality-index-real-query-"));
  const indexPath = path.join(dir, "index.json");
  const realSha = "b".repeat(40);
  const realRunId = "real-query-run";
  const realReports = {
    "top-heavy": { error: { code: "NOT_MEASURED" } },
    duplication: { error: { code: "NOT_MEASURED" } },
    cycles: { error: { code: "NOT_MEASURED" } },
    "dead-code": {
      status: "FAIL",
      currentFindings: [],
      baseline: { findings: [] },
      justifications: { justifications: [] },
      comparison: {
        currentCount: 2,
        newFindings: [{ id: "dc-new", file: "apps/web/src/components/actions/plan.ts", line: 15, type: "unlisted", name: "unusedDep", severity: "HIGH" }],
        historicalActionableFindings: [],
        keepJustifiedFindings: [{ id: "dc-hist", file: "apps/web/src/components/actions/plan.ts", line: 3, type: "exports", name: "legacyFn", severity: "LOW", baselineId: "base-1", justification: "keep" }],
        resolvedFindings: [],
        staleKeepJustifications: [],
      },
    },
    complexity: {
      status: "FAIL",
      metrics: [{ metric: "complexity", path: "apps/web/src/components/actions/plan.ts", value: 22, line: 22, endLine: 22 }],
      result: {
        failures: [{ metric: "complexity", path: "apps/web/src/components/actions/plan.ts", functionIdentity: "planRoute", line: 22, value: 22 }],
        reviews: [],
        improvements: [],
        stale: [],
      },
    },
    "ui-density": {
      status: "PASS",
      measurementStatus: "MEASURED",
      summary: { componentsMeasured: 2, signals: 1 },
    },
    testability: {
      status: "PASS",
      measurementStatus: "PARTIAL",
      domains: [{ domain: "components/actions", state: "MEASURED", score: 74, coveragePct: 80 }],
    },
    structure: {
      kind: "quality-structure",
      status: "PASS",
      auditedHead: realSha,
      runId: realRunId,
      scope: "all",
      folders: [{ path: "apps/web/src/components/actions", review: { recommendation: "REVIEW", requiresReview: true, reason: "trop de fichiers" } }],
      foldersRequiringReview: [{ folder: "apps/web/src/components/actions", severity: "MEDIUM", status: "REVIEW", reason: "trop de fichiers" }],
      summary: { foldersMeasured: 1, foldersRequiringReview: 1, descriptiveSignals: 0 },
      diagnostics: [],
    },
  };
  const realManifests = Object.fromEntries(
    Object.keys(realReports).map((audit) => [audit, {
      schemaVersion: 1,
      audit,
      runId: realRunId,
      auditedHead: realSha,
      originMain: realSha,
      baselineStable: true,
      worktreeClean: true,
      readProvenance: "COMMITTED_SNAPSHOT",
      reproducible: true,
      resultClass: "REPRODUCIBLE",
      status: realReports[audit].status,
      attentionRequired: realReports[audit].status === "FAIL",
      generatedAt: "2026-10-21T20:00:00.000Z",
    }]),
  );
  const realIndex = buildQualityFileIndex({
    mode: "ALL",
    run: {
      auditedSha: realSha,
      runId: realRunId,
      reports: realReports,
      manifests: realManifests,
      aggregateManifest: { schemaVersion: 1, audit: "all", scope: "all", runId: realRunId, auditedHead: realSha, originMain: realSha, baselineStable: true, worktreeClean: true, readProvenance: "COMMITTED_SNAPSHOT", reproducible: true, resultClass: "REPRODUCIBLE", status: "FAIL", attentionRequired: true },
      aggregateReport: { audits: Object.keys(realReports).map((audit) => ({ audit, status: realReports[audit].status })) },
      provenance: "COMMITTED_SNAPSHOT",
    },
    architecture: {
      state: "PRESENT",
      schemaVersion: 2,
      edges: {
        "edge:real": { id: "edge:real", from: "apps/web/src/components/actions/plan.ts", to: "apps/web/src/lib/shared.ts", toDomain: "lib/shared", kind: "runtime", sourceKind: "runtime", line: 2 },
      },
      files: [{ path: "apps/web/src/components/actions/plan.ts", domain: "components/actions", relations: { dependencies: ["edge:real"], dependents: [] } }],
      domains: [],
      boundary: { state: "PRESENT", blocking: [], current: [] },
    },
  });
  fs.writeFileSync(indexPath, JSON.stringify(realIndex));

  const previousCanonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
  process.env.CMM_CANONICAL_REPO_ROOT = dir;
  const originalLog = console.log;
  const originalError = console.error;
  const originalWrite = process.stdout.write.bind(process.stdout);
  const previousExitCode = process.exitCode;
  try {
    const runJson = async (args) => {
      const lines = [];
      console.log = (line) => lines.push(line);
      await runQualityFileIndexCli({ args: ["--query", "--index=index.json", "--json", ...args] });
      return JSON.parse(lines[0]);
    };
    const runMd = async (args) => {
      const chunks = [];
      process.stdout.write = (chunk) => { chunks.push(String(chunk)); return true; };
      await runQualityFileIndexCli({ args: ["--query", "--index=index.json", ...args] });
      return chunks.join("");
    };
    const expectCliError = async (args, pattern) => {
      const errors = [];
      console.error = (line) => errors.push(String(line));
      process.exitCode = 0;
      await runQualityFileIndexCli({ args: ["--query", "--index=index.json", "--json", ...args] });
      assert.equal(process.exitCode, 1);
      assert.match(errors.join("\n"), pattern);
      process.exitCode = 0;
    };

    const dcNew = await runJson(["--audit=dead-code", "--origin=new"]);
    assert.equal(dcNew.pagination.totalMatched, 1);
    assert.equal(dcNew.items[0].file, "apps/web/src/components/actions/plan.ts");
    assert.equal(dcNew.items[0].origin, "new");

    const dcHist = await runJson(["--audit=dead-code", "--origin=historical"]);
    assert.equal(dcHist.pagination.totalMatched, 1);
    assert.equal(dcHist.items[0].file, "apps/web/src/components/actions/plan.ts");
    assert.equal(dcHist.items[0].origin, "historical");

    const cxNew = await runJson(["--audit=complexity", "--origin=new"]);
    assert.equal(cxNew.pagination.totalMatched, 1);
    assert.equal(cxNew.items[0].function, "planRoute");
    assert.equal(cxNew.items[0].origin, "new");

    const uiUnknown = await runJson(["--audit=ui-density", "--origin=unknown"]);
    assert.equal(uiUnknown.pagination.totalMatched, 1);
    assert.equal(uiUnknown.items[0].id, "uiDensity:summary");
    assert.equal(uiUnknown.items[0].origin, "unknown");

    const strRes = await runJson(["--audit=structure"]);
    assert.equal(strRes.pagination.totalMatched, 1);
    assert.equal(strRes.items[0].id, "structure:apps/web/src/components/actions");
    assert.equal(strRes.items[0].category, "structure");

    const uiRes = await runJson(["--audit=ui-density"]);
    assert.equal(uiRes.pagination.totalMatched, 1);
    assert.equal(uiRes.items[0].id, "uiDensity:summary");
    assert.equal(uiRes.items[0].category, "uiDensity");

    const testJson = await runJson(["--view=testability"]);
    assert.equal(testJson.pagination.totalMatched, 1);
    assert.equal(testJson.items[0].domain, "components/actions");
    assert.equal(testJson.metadata.measurementStatus, "PARTIAL");
    const testMd = await runMd(["--view=testability"]);
    assert.match(testMd, /État de mesure de la vue : \*\*PARTIAL\*\*/);
    assert.match(testMd, /components\/actions/);

    const mdRel = await runMd(["--audit=dead-code", "--origin=new", "--with-relations"]);
    assert.match(mdRel, /deps=1/);
    assert.match(mdRel, /apps\/web\/src\/lib\/shared\.ts/);

    await expectCliError(["--audit=inexistant"], /Audit inconnu/);
    await expectCliError(["--view=inexistant"], /Vue inconnue/);
    await expectCliError(["--origin=inexistant"], /Origine inconnue/);
    await expectCliError(["--runtime=inexistant"], /Runtime inconnu/);
    await expectCliError(["--view=testability", "--function=planRoute"], /non supporté/);

    // Vérifie le comportement fail-closed si une arête référencée est corrompue/absente
    const brokenIndex = structuredClone(realIndex);
    brokenIndex.architecture.files[0].relations.dependencies.push("edge:missing");
    fs.writeFileSync(indexPath, JSON.stringify(brokenIndex));
    await expectCliError(["--audit=dead-code", "--with-relations"], /edge:missing|Arête/);
  } finally {
    console.log = originalLog;
    console.error = originalError;
    process.stdout.write = originalWrite;
    process.exitCode = previousExitCode;
    if (previousCanonicalRoot === undefined) delete process.env.CMM_CANONICAL_REPO_ROOT;
    else process.env.CMM_CANONICAL_REPO_ROOT = previousCanonicalRoot;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
