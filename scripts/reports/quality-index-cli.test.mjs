import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildQualityFileIndex } from "./quality-file-index.mjs";
import { queryQualityIndex } from "./quality-index-query.mjs";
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
    triage: { decision: { candidates: [
      { findingId: "c1", auditCategory: "complexity", files: ["apps/web/src/components/actions/a.ts"], proposedPriority: "P2" },
      { findingId: "c2", auditCategory: "complexity", files: ["apps/web/src/components/actions/a.ts"], proposedPriority: "P1" },
    ] } },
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

    const priorityLines = [];
    console.log = (line) => priorityLines.push(line);
    await runQualityFileIndexCli({ args: ["--query", "--index=index.json", "--audit=complexity", "--runtime=web", "--sort-by=priority", "--group-by=priority", "--json"] });
    const prioritized = JSON.parse(priorityLines[0]);
    assert.deepEqual(prioritized.items.map((item) => item.id), ["c2", "c1"]);
    assert.equal(prioritized.items[0].priority, "P1");
    assert.deepEqual(prioritized.grouping.groups, [{ value: "P1", count: 1 }, { value: "P2", count: 1 }]);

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

test("les findings se trient et se regroupent sans confondre priorité, gravité et qualification", () => {
  const index = {
    schemaVersion: 10,
    files: [{
      path: "apps/web/src/lib/debt.ts",
      functionalDomains: ["security"],
      findings: { complexity: { state: "PRESENT", items: [
        { id: "critical-new", severity: "CRITICAL", status: "FAIL", origin: "new", baselineStatus: "NEW", policyImpact: "BLOCKING", disposition: "ACTIONABLE" },
        { id: "historical-medium", severity: "MEDIUM", status: "FAIL", origin: "historical", baselineStatus: "HISTORICAL", policyImpact: "WARNING", disposition: "ACTIONABLE" },
        { id: "info-kept", severity: "INFORMATIONAL", status: "PRESENT", origin: "historical", baselineStatus: "HISTORICAL", policyImpact: "INFORMATIONAL", disposition: "JUSTIFIED" },
        { id: "unqualified", status: "FAIL", origin: "unknown" },
      ] } },
    }],
    triage: { decision: { candidates: [
      { findingId: "critical-new", auditCategory: "complexity", files: ["apps/web/src/lib/debt.ts"], proposedPriority: "P1" },
      { findingId: "historical-medium", auditCategory: "complexity", files: ["apps/web/src/lib/debt.ts"], proposedPriority: "P2" },
      { findingId: "info-kept", auditCategory: "complexity", files: ["apps/web/src/lib/debt.ts"], proposedPriority: "P3" },
    ] } },
  };
  const result = queryQualityIndex(index, { view: "findings", sortBy: "priority", groupBy: "policy-impact", limit: 2 });
  assert.deepEqual(result.items.map((item) => item.id), ["critical-new", "historical-medium"]);
  assert.equal(result.items[0].severity, "CRITICAL");
  assert.equal(result.items[0].policyImpact, "BLOCKING");
  assert.equal(result.items[0].baselineStatus, "NEW");
  assert.equal(result.items[0].priority, "P1");
  assert.equal(result.pagination.totalMatched, 4);
  assert.equal(result.grouping.totalMatched, 4);
  assert.deepEqual(result.grouping.groups, [
    { value: "BLOCKING", count: 1 },
    { value: "WARNING", count: 1 },
    { value: "INFORMATIONAL", count: 1 },
    { value: "UNKNOWN", count: 1 },
  ]);
  const unqualified = queryQualityIndex(index, { view: "findings", file: "debt.ts", sortBy: "priority", limit: 10 }).items.find((item) => item.id === "unqualified");
  assert.equal(unqualified.priority, "NOT_ASSESSED");
  assert.equal(unqualified.severity, "NOT_MEASURED");
  assert.equal(unqualified.policyImpact, "UNKNOWN");
  assert.equal(unqualified.baselineStatus, "UNKNOWN");
  assert.equal(unqualified.disposition, "UNCLASSIFIED");
  assert.throws(() => queryQualityIndex(index, { view: "findings", sortBy: "risk-score" }), /Tri inconnu/);
  assert.throws(() => queryQualityIndex(index, { view: "coverage", groupBy: "priority" }), /non supporté/);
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
      currentFindings: [
        { file: "apps/web/src/components/actions/plan.ts", line: 15, type: "unlisted", name: "unusedDep" },
        { file: "apps/web/src/components/actions/plan.ts", line: 3, type: "exports", name: "legacyFn" },
      ],
      baseline: { findings: [{ id: "base-1", file: "apps/web/src/components/actions/plan.ts", type: "exports", name: "legacyFn" }] },
      justifications: { justifications: [{ id: "base-1", classification: "KEEP_JUSTIFIED", reason: "keep" }] },
      comparison: {
        currentCount: 2,
        newFindings: [{ file: "apps/web/src/components/actions/plan.ts", line: 15, type: "unlisted", name: "unusedDep" }],
        historicalActionableFindings: [],
        keepJustifiedFindings: [{ file: "apps/web/src/components/actions/plan.ts", line: 3, type: "exports", name: "legacyFn", baselineId: "base-1", justification: "keep" }],
        resolvedFindings: [{ file: "apps/web/src/components/actions/old.ts", line: 8, type: "files", name: "old.ts", classification: "historical-debt" }],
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
  for (const [view, availability] of [
    ["files", "MEASURED"],
    ["groups", "NO_MATCH"],
    ["relations", "MEASURED"],
    ["coverage", "NOT_MEASURED"],
    ["testability", "MEASURED"],
    ["maintainability", "NOT_MEASURED"],
    ["evolution", "NOT_MEASURED"],
    ["findings", "MEASURED"],
  ]) {
    const result = queryQualityIndex(realIndex, { view });
    const field = view === "files" ? "metadata" : "measurement";
    assert.equal(Object.hasOwn(result, "metadata"), view === "files", view);
    assert.equal(result[field].availability, availability, view);
    assert.deepEqual(JSON.parse(JSON.stringify(result))[field], result[field], view);
  }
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
    assert.equal(dcHist.pagination.totalMatched, 2);
    assert.ok(dcHist.items.every((item) => item.origin === "historical"));

    const dupGroups = await runJson(["--view=groups", "--audit=duplication"]);
    assert.equal(dupGroups.measurement.availability, "NO_MATCH");

    const measuredStatus = await runJson(["--audit=structure", "--status=MEASURED"]);
    assert.equal(measuredStatus.pagination.totalMatched, 0);
    assert.equal(measuredStatus.measurement.availability, "NO_MATCH");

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
    assert.equal(testJson.measurement.measurementStatus, "PARTIAL");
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
    await expectCliError(["--audit=structure", "--domain=actions"], /non supporté/);
    await expectCliError(["--audit=structure", "--function=planRoute"], /non supporté/);
    await expectCliError(["--audit=ui-density", "--file=plan"], /non supporté/);

    // Vérifie que --view=groups --audit=duplication associe duplication:runtime et duplication:tests
    // et que --status=MEASURED ne correspond pas à NOT_MEASURED
    const groupIndex = structuredClone(realIndex);
    groupIndex.candidateGroups = [
      { id: "g-rt", domain: "duplication:runtime", files: ["apps/web/src/components/actions/plan.ts"] },
      { id: "g-ts", domain: "duplication:tests", files: ["apps/web/src/components/actions/plan.test.ts"] },
    ];
    groupIndex.files[0].metrics.coverage = { state: "NOT_MEASURED" };
    fs.writeFileSync(indexPath, JSON.stringify(groupIndex));
    const dupMatches = await runJson(["--view=groups", "--audit=duplication"]);
    assert.equal(dupMatches.pagination.totalMatched, 2);
    const covNotMeasured = await runJson(["--view=coverage", "--status=MEASURED"]);
    assert.equal(covNotMeasured.pagination.totalMatched, 0);
    assert.equal(covNotMeasured.measurement.availability, "NOT_MEASURED");
    groupIndex.audits.coverage = { state: "PRESENT", measurementStatus: "MEASURED", scopes: [] };
    fs.writeFileSync(indexPath, JSON.stringify(groupIndex));
    const covExact = await runJson(["--view=coverage", "--status=MEASURED"]);
    assert.equal(covExact.pagination.totalMatched, 0);
    assert.equal(covExact.measurement.availability, "NO_MATCH");

    // Vérifie PROJECTION_UNAVAILABLE si structure absente
    const noStructIndex = structuredClone(realIndex);
    delete noStructIndex.architecture.structure;
    fs.writeFileSync(indexPath, JSON.stringify(noStructIndex));
    const noStruct = await runJson(["--audit=structure"]);
    assert.equal(noStruct.pagination.totalMatched, 0);
    assert.equal(noStruct.measurement.availability, "PROJECTION_UNAVAILABLE");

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

test("les vues de mesure distinguent une projection absente, filtrée et mesurée", () => {
  const index = {
    files: [
      { path: "apps/web/src/lib/alpha.ts", functionalDomains: ["lib/alpha"], metrics: { coverage: { state: "PRESENT" }, cognitiveComplexity: { state: "PRESENT" } } },
      { path: "apps/mobile/src/beta.ts", functionalDomains: ["mobile/beta"], metrics: { coverage: { state: "NOT_MEASURED" } } },
    ],
    audits: {
      coverage: { state: "PRESENT", measurementStatus: "PARTIAL", scopes: ["web"] },
      testability: { state: "PRESENT", domains: [
        { domain: "lib/alpha", criticalEvidence: "MEASURED" },
        { domain: "mobile/beta", criticalEvidence: "NOT_MEASURED" },
        { domain: "scripts/checks", criticalEvidence: "MEASURED" },
      ] },
      maintainability: { state: "PRESENT" },
    },
    comparison: { state: "PRESENT", comparability: "COMPARABLE", candidates: [
      { path: "apps/web/src/lib/alpha.ts", functionIdentity: "calculateAlpha" },
      { path: "apps/mobile/src/beta.ts", functionIdentity: "calculateBeta" },
    ] },
  };
  const coverage = queryQualityIndex(index, { view: "coverage", runtime: "web", status: "PRESENT" });
  assert.deepEqual(coverage.items.map((item) => item.file), ["apps/web/src/lib/alpha.ts"]);
  assert.equal(coverage.measurement.measurementStatus, "PARTIAL");
  assert.equal(queryQualityIndex(index, { view: "coverage", file: "missing" }).measurement.availability, "NO_MATCH");
  assert.deepEqual(queryQualityIndex(index, { view: "testability", runtime: "web", status: "MEASURED" }).items.map((item) => item.domain), ["lib/alpha"]);
  assert.deepEqual(queryQualityIndex(index, { view: "testability", runtime: "mobile" }).items.map((item) => item.domain), ["mobile/beta"]);
  assert.equal(queryQualityIndex(index, { view: "maintainability", status: "PRESENT" }).pagination.totalMatched, 1);
  const evolution = queryQualityIndex(index, { view: "evolution", runtime: "web", functionName: "alpha" });
  assert.deepEqual(evolution.items.map((item) => item.functionIdentity), ["calculateAlpha"]);
  assert.equal(evolution.measurement.comparability, "COMPARABLE");
  assert.throws(() => queryQualityIndex(index, { view: "coverage", origin: "new" }), /non supporté/);
});

test("les projections structure et densité conservent leurs états et leurs limites de filtrage", () => {
  const index = {
    files: [],
    architecture: { structure: { status: "PRESENT", folders: [
      { path: "apps/web/src/lib/alpha", review: { requiresReview: true, recommendation: "REVIEW", reason: "couplage" }, humanDecision: { approved: true } },
      { path: "apps/web/src/lib/beta" },
    ] } },
    audits: { uiDensity: { state: "PRESENT", measurementStatus: "PARTIAL", reviewSignals: 1, componentsMeasured: 4 } },
  };
  const structure = queryQualityIndex(index, { audit: "structure", status: "REVIEW", origin: "historical" });
  assert.deepEqual(structure.items.map((item) => [item.file, item.detail]), [["apps/web/src/lib/alpha", "couplage"]]);
  assert.equal(structure.items[0].severity, "NOT_MEASURED");
  assert.equal(structure.measurement.availability, "MEASURED");
  assert.equal(queryQualityIndex(index, { audit: "structure", status: "ABSENT" }).measurement.availability, "NO_MATCH");
  const summary = queryQualityIndex(index, { audit: "ui-density", status: "PARTIAL" });
  assert.equal(summary.items[0].id, "uiDensity:summary");
  assert.equal(summary.measurement.measurementStatus, "PARTIAL");
  assert.throws(() => queryQualityIndex(index, { audit: "ui-density", file: "alpha" }), /sans projection par fichier/);
  index.audits.uiDensity.files = [{ path: "apps/web/src/lib/alpha.ts", priority: "REVIEW_REQUIRED", staticTextCharacters: 42 }];
  const projected = queryQualityIndex(index, { audit: "ui-density", file: "alpha" });
  assert.equal(projected.items[0].detail, "42 chars");
  assert.equal(projected.items[0].severity, "NOT_MEASURED");
  assert.equal(projected.measurement.availability, "MEASURED");
});

test("dead-code query preserves symbols in dedup key, distinguishes ACTIVE/JUSTIFIED/RESOLVED, and keeps 512/9/36 cardinalities", () => {
  const newFindings = Array.from({ length: 512 }, (_, idx) => ({
    type: idx < 2 ? "unused-symbols" : "exports",
    file: idx < 2 ? "apps/web/src/lib/symbols.ts" : `apps/web/src/lib/new-${idx}.ts`,
    name: idx < 2 ? "sharedName" : `unusedExport${idx}`,
    namespace: null,
    kind: idx < 2 ? "symbol" : "export",
    specifier: null,
    symbols: idx < 2 ? [idx === 0 ? "alpha" : "beta"] : null,
  }));
  const keepJustifiedFindings = Array.from({ length: 9 }, (_, idx) => ({
    type: "exports",
    file: `apps/web/src/lib/justified-${idx}.ts`,
    name: `justifiedExport${idx}`,
    namespace: null,
    kind: "export",
    specifier: null,
  }));
  const baselineFindings = keepJustifiedFindings.map((entry, idx) => ({
    id: `base-${idx}`,
    ...entry,
  }));
  const justifications = baselineFindings.map((entry) => ({
    id: entry.id,
    classification: "KEEP_JUSTIFIED",
    reason: "intentional public contract",
  }));
  const resolvedFindings = Array.from({ length: 36 }, (_, idx) => ({
    id: `resolved-${idx}`,
    type: "exports",
    file: `apps/web/src/lib/resolved-${idx}.ts`,
    name: `resolvedExport${idx}`,
    namespace: null,
    kind: "export",
    specifier: null,
    classification: "historical-debt",
  }));

  const sha = "c".repeat(40);
  const runId = "dead-code-contract-run";
  const reports = {
    "top-heavy": { error: { code: "NOT_MEASURED" }, status: "FAIL" },
    duplication: { error: { code: "NOT_MEASURED" }, status: "FAIL" },
    cycles: { error: { code: "NOT_MEASURED" }, status: "FAIL" },
    "dead-code": {
      status: "FAIL",
      currentFindings: [...newFindings, ...keepJustifiedFindings],
      baseline: { findings: baselineFindings },
      justifications: { justifications },
      comparison: {
        currentCount: newFindings.length + keepJustifiedFindings.length,
        newFindings,
        historicalActionableFindings: [],
        keepJustifiedFindings,
        resolvedFindings,
        staleKeepJustifications: [],
      },
    },
    complexity: { error: { code: "NOT_MEASURED" }, status: "FAIL" },
  };
  const manifests = Object.fromEntries(
    Object.keys(reports).map((audit) => [audit, {
      schemaVersion: 1,
      audit,
      runId,
      auditedHead: sha,
      originMain: sha,
      baselineStable: true,
      worktreeClean: true,
      readProvenance: "COMMITTED_SNAPSHOT",
      reproducible: true,
      resultClass: "REPRODUCIBLE",
      status: reports[audit].status,
      attentionRequired: reports[audit].status === "FAIL",
      generatedAt: "2026-12-08T19:00:00.000Z",
    }]),
  );
  const run = {
    auditedSha: sha,
    runId,
    reports,
    manifests,
    aggregateManifest: { schemaVersion: 1, audit: "all", scope: "all", runId, auditedHead: sha, originMain: sha, baselineStable: true, worktreeClean: true, readProvenance: "COMMITTED_SNAPSHOT", reproducible: true, resultClass: "REPRODUCIBLE", status: "FAIL", attentionRequired: true },
    aggregateReport: { audits: Object.keys(reports).map((audit) => ({ audit, status: reports[audit].status })) },
    provenance: "COMMITTED_SNAPSHOT",
  };

  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const active = queryQualityIndex(index, { audit: "dead-code", status: "ACTIVE", limit: 200, page: 1 });
  const justified = queryQualityIndex(index, { audit: "dead-code", status: "JUSTIFIED", limit: 200, page: 1 });
  const resolved = queryQualityIndex(index, { audit: "dead-code", status: "RESOLVED", limit: 200, page: 1 });
  const present = queryQualityIndex(index, { audit: "dead-code", status: "PRESENT", limit: 200, page: 1 });
  const symbolsFile = queryQualityIndex(index, { audit: "dead-code", file: "apps/web/src/lib/symbols.ts", limit: 50, page: 1 });

  assert.equal(active.pagination.totalMatched, 512);
  assert.equal(justified.pagination.totalMatched, 9);
  assert.equal(resolved.pagination.totalMatched, 36);
  assert.equal(present.pagination.totalMatched, 0);
  assert.equal(symbolsFile.pagination.totalMatched, 2);
  assert.ok(active.items.every((item) => item.status === "ACTIVE" && item.origin === "new"));
  assert.ok(justified.items.every((item) => item.status === "JUSTIFIED" && item.origin === "historical"));
  assert.ok(resolved.items.every((item) => item.status === "RESOLVED" && item.origin === "historical"));
});
