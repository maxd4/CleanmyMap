import assert from "node:assert/strict";
import test from "node:test";

import { buildCoverageZoneCatalog } from "./coverage-zone-catalog.mjs";

const metrics = (covered, total) => Object.fromEntries(["statements", "branches", "functions", "lines"].map((name) => [name, { covered, total, pct: total ? covered / total * 100 : null, state: total ? "MEASURED" : "METRIC_UNAVAILABLE" }]));
function file(path, state, covered, total, domain = "actions/map") {
  const measurement = state === "NOT_MEASURED" ? null : { state, metrics: metrics(covered, total), uncoveredStatements: [{ id: "s3", startLine: 3, startColumn: 2 }], uncoveredFunctions: [{ name: "refresh", line: 2, column: 0 }], uncoveredBranchesDetailed: [{ id: "b5", startLine: 5, startColumn: 4 }], uncoveredLines: [{ line: 3, count: 0 }] };
  return { path, metrics: { coverage: measurement ? { state: "PRESENT", items: [measurement] } : { state: "NOT_MEASURED", items: [] } }, architecture: { domain, relations: { dependencies: [], dependents: [] } } };
}

function indexFixture() {
  const ui = file("apps/web/src/components/actions/map.tsx", "MEASURED", 7, 10);
  const service = file("apps/web/src/lib/actions/map.ts", "MEASURED", 2, 10, "lib/actions");
  const unmeasured = file("apps/mobile/screens/MapScreen.tsx", "NOT_MEASURED", 0, 0, "screens/map");
  ui.architecture.relations.dependencies.push({ from: ui.path, to: "apps/web/src/lib/shared/cache.ts", crossDomain: true, sourceKind: "runtime" });
  ui.architecture.relations.dependents.push({ from: "apps/web/src/components/actions/map.test.tsx", to: ui.path, sourceKind: "test" });
  service.architecture.relations.dependents.push({ from: "apps/web/src/components/actions/map.test.tsx", to: service.path, sourceKind: "test" });
  return {
    metadata: { auditedSha: "a".repeat(40) },
    files: [ui, service, unmeasured],
    architecture: { state: "PRESENT", gitSha: "a".repeat(40), provenance: { gitRef: "a".repeat(40), verified: true }, graphSummary: { unresolvedInternalImports: 0 }, domains: [
      { domain: "components/actions", files: [ui.path] },
      { domain: "lib/actions", files: [service.path] },
      { domain: "screens/map", files: [unmeasured.path] },
    ], files: [{ path: "apps/web/src/lib/shared/cache.ts", domain: "lib/shared", relations: { dependents: [{ fromDomain: "components/actions" }, { fromDomain: "lib/actions" }] } }] },
  };
}

test("catalogue par runtime et domaine, distingue Web et Mobile, et agrège les compteurs", () => {
  const result = buildCoverageZoneCatalog(indexFixture(), { runtime: "web" });
  assert.equal(result.zones.length, 2);
  const zone = result.zones.find((entry) => entry.domain === "components");
  assert.equal(zone.state, "DEFICIT");
  assert.deepEqual(zone.metrics.statements, { covered: 7, total: 10, uncovered: 3, pct: 70, state: "MEASURED" });
  assert.deepEqual(zone.files[0].locations, {
    statements: [{ id: "s3", startLine: 3, startColumn: 2 }],
    functions: [{ name: "refresh", line: 2, column: 0 }],
    branches: [{ id: "b5", startLine: 5, startColumn: 4 }],
    lines: [{ line: 3, count: 0 }],
  });
  assert.equal(zone.provenance.indexSha, "a".repeat(40));
  assert.equal(zone.provenance.candidateSha, "a".repeat(40));
  assert.equal(zone.files[0].tests[0].path, "apps/web/src/components/actions/map.test.tsx");
  assert.deepEqual(zone.sharedDependencies, ["apps/web/src/lib/shared/cache.ts"]);
  const catalog = buildCoverageZoneCatalog(indexFixture());
  assert.equal(catalog.contractGroups.length, 1);
  assert.deepEqual(catalog.contractGroups[0].participants.map((entry) => entry.domain).sort(), ["components", "lib"]);
});

test("signale les zones partiellement instrumentables et qualifie l'attribution des consommateurs", () => {
  const index = indexFixture();
  const stylesheet = file("apps/web/src/components/actions/map.css", "NOT_MEASURED", 0, 0, "components/actions");
  index.files.push(stylesheet);
  index.architecture.domains.find((entry) => entry.domain === "components/actions").files.push(stylesheet.path);
  const catalog = buildCoverageZoneCatalog(index, { runtime: "web", domain: "components" });
  const zone = catalog.zones.find((entry) => entry.domain === "components");
  assert.equal(zone.files.find((entry) => entry.path === stylesheet.path).state, "OUT_OF_INSTRUMENTATION");
  assert.equal(catalog.summary.outOfInstrumentationFiles, 1);
  assert.equal(zone.testAttribution.state, "COMPLETE");
  assert.ok(zone.files.some((entry) => entry.tests.length > 0));
});

test("un graphe architectural incomplet ne transforme pas l'absence de tests référencés en preuve", () => {
  const index = indexFixture();
  index.architecture.graphSummary.unresolvedInternalImports = 7;
  index.files.find((entry) => entry.path === "apps/web/src/lib/actions/map.ts").architecture.relations.dependents = [];
  const catalog = buildCoverageZoneCatalog(index, { runtime: "web", domain: "lib" });
  assert.equal(catalog.testAttribution.state, "INCOMPLETE");
  assert.equal(catalog.zones[0].testAttribution.state, "INCOMPLETE");
  assert.equal(catalog.zones[0].files[0].tests.length, 0);
});

test("un index sans provenance de graphe attestée est signalé UNVERIFIED", () => {
  const index = indexFixture();
  delete index.architecture.provenance;
  const catalog = buildCoverageZoneCatalog(index, { runtime: "web" });
  assert.equal(catalog.testAttribution.state, "UNVERIFIED");
});

test("unifie les sous-domaines uniquement dans le runtime concerné et expose le filtrage", () => {
  const result = buildCoverageZoneCatalog(indexFixture(), { runtime: "mobile", domain: "screens", subdomain: "map" });
  assert.equal(result.zones.length, 1);
  assert.equal(result.zones[0].state, "UNMEASURED");
  assert.equal(result.zones[0].files[0].state, "UNMEASURED");
});

test("préserve l'état de preuve périmée, les déficits critiques par fichier et les compteurs exacts", () => {
  const index = indexFixture();
  const target = index.files[0];
  target.metrics.coverage.items[0].state = "STALE_EVIDENCE";
  const result = buildCoverageZoneCatalog(index, { zone: "web:components:actions" });
  assert.equal(result.zones[0].state, "STALE_EVIDENCE");
  assert.ok(result.zones[0].criticalDeficits.some((entry) => entry.path === target.path));
});
