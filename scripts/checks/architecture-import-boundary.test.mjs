import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { buildArchitectureImportGraph } from "../reports/generate-architecture-import-graph.mjs";
import { createIndexRepositoryView } from "./repository-view.mjs";
import { AUTHORIZED_BOUNDARY_RULES, collectBoundaryViolations, evaluateBoundary, stableJson } from "./check-architecture-import-boundary.mjs";

const fixtureRoot = path.join(import.meta.dirname, "fixtures/architecture-import-boundary");
const fixtureSurface = {
  id: "web",
  root: path.join(fixtureRoot, "web/src"),
  aliases: [["@/", path.join(fixtureRoot, "web/src")]],
};

function fixtureGraph() {
  if (cachedFixtureGraph) return cachedFixtureGraph;
  cachedFixtureGraph = freezeGraph(buildArchitectureImportGraph({
    root: fixtureRoot,
    source: "fixture",
    gitSha: "fixture-sha",
    surfaces: [fixtureSurface],
  }));
  return cachedFixtureGraph;
}

let cachedFixtureGraph;
let cachedWorktreeGraph;

function freezeGraph(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freezeGraph(child);
  return Object.freeze(value);
}

const worktreeEntries = [
  "apps/web/src/app/learn/comprendre/page.tsx",
  "apps/web/src/app/learn/comprendre/client.tsx",
  "apps/web/src/app/learn/comprendre/learn-comprendre-tabs.tsx",
  "apps/web/src/app/learn/comprendre/learn-comprendre-sections.tsx",
  "apps/web/src/app/error.tsx",
  "apps/web/src/app/global-error.tsx",
  "apps/web/src/lib/observability/sentry-client.ts",
  "apps/web/src/lib/observability/sentry-metadata.mjs",
  "apps/web/src/components/actions/quick-signalement-form.tsx",
  "apps/web/src/lib/browser/geolocation.ts",
  "apps/web/src/lib/actions/action-media/action-media-client.ts",
  "apps/web/src/lib/supabase/client.ts",
  "apps/web/src/components/ui/site-preferences-provider.tsx",
  "apps/web/src/lib/storage/local-storage.ts",
  "apps/web/src/lib/storage/ui-state-storage.ts",
  "apps/web/src/components/sections/rubriques/route/route-pdf-export.ts",
  "apps/web/src/lib/security/html-escape.ts",
  "apps/web/src/components/posthog-provider.tsx",
  "apps/web/src/lib/posthog/client.ts",
  "apps/web/src/components/actions/map-feed/actions-map-feed.tsx",
  "apps/web/src/lib/logging/failure-log.ts",
  "apps/web/src/components/dashboard/system-status-panel.tsx",
  "apps/web/src/lib/http/fetch-json.ts",
  "apps/web/src/lib/reports/csv.ts",
  "apps/web/src/lib/http/query-params.ts",
  "apps/web/src/components/dashboard/storage-business-contribution-donut.tsx",
  "apps/web/src/lib/supabase/storage-business-contribution.ts",
  "apps/web/src/lib/supabase/storage-business-classification.ts",
  "apps/web/src/lib/supabase/storage-business-taxonomy.ts",
  "apps/web/src/lib/dashboard/storage-usage-view-model.ts",
  "apps/web/src/lib/supabase/storage-usage-cron.ts",
  "apps/web/src/lib/partners/onboarding-types.ts",
  "apps/web/src/lib/validation/public-input.ts",
  "apps/web/src/lib/dashboard/storage-business-contribution-donut-view-model.ts",
  "apps/web/src/lib/supabase/storage-business-contribution-policy.ts",
  "apps/web/src/lib/supabase/storage-usage.ts",
  "apps/web/src/lib/supabase/storage-usage-pagination.ts",
];

function actualWorktreeGraph() {
  if (cachedWorktreeGraph) return cachedWorktreeGraph;
  const root = path.resolve(".");
  const relativeFiles = worktreeEntries.filter((entry) => fs.existsSync(path.join(root, ...entry.split("/"))));
  const fileSet = new Set(relativeFiles);
  const view = {
    mode: "worktree",
    listFiles: (prefix = "") => relativeFiles.filter((file) => !prefix || file.startsWith(`${prefix}/`)),
    isFile: (file) => fileSet.has(file),
    readText: (file) => fs.readFileSync(path.join(root, ...file.split("/")), "utf8"),
  };
  cachedWorktreeGraph = freezeGraph(buildArchitectureImportGraph({ source: "worktree", view }));
  return cachedWorktreeGraph;
}

function edge(graph, from, to) {
  return graph.edges.find((candidate) => candidate.from.endsWith(from) && candidate.to.endsWith(to));
}

test("architecture graph resolves relative, alias, facade, test and type-only imports", () => {
  const graph = fixtureGraph();
  const allowed = edge(graph, "components/allowed.ts", "lib/actions/workflow.ts");
  const inverted = edge(graph, "components/inverted.ts", "lib/supabase/adapter.ts");
  const route = edge(graph, "app/route.ts", "lib/supabase/adapter.ts");
  const aliased = edge(graph, "components/alias.ts", "lib/domain/contracts.ts");
  const testTypeOnly = edge(graph, "components/fixture.test.ts", "lib/domain/contracts.ts");
  const ownFacade = edge(graph, "lib/domain/facade-internal.ts", "lib/domain/index.ts");
  const reexports = graph.edges.filter((candidate) => candidate.from.endsWith("lib/domain/reexports.ts"));
  const typeReexport = reexports.find((candidate) => candidate.kind === "type-only");

  assert.equal(allowed?.kind, "runtime");
  assert.equal(allowed?.uiToInfrastructure, false);
  assert.equal(inverted?.uiToInfrastructure, true);
  assert.equal(route?.fromLayer, "application");
  assert.equal(route?.uiToInfrastructure, false);
  assert.equal(aliased?.specifier, "@/lib/domain/contracts");
  assert.equal(testTypeOnly?.sourceKind, "test");
  assert.equal(testTypeOnly?.kind, "type-only");
  assert.equal(ownFacade?.targetsPublicFacade, true);
  assert.equal(ownFacade?.importsOwnFacade, true);
  assert.equal(typeReexport?.kind, "type-only");
  assert.equal(reexports.length, 3);
  assert.equal(reexports.filter((candidate) => candidate.kind === "type-only").length, 2);
  assert.equal(reexports.filter((candidate) => candidate.kind === "runtime").length, 1);
});

test("server app routes and pages remain application entrypoints", () => {
  const graph = fixtureGraph();
  for (const entrypoint of ["app/route.ts", "app/api/route.ts", "app/page.tsx"]) {
    const node = graph.nodes.find((candidate) => candidate.path.endsWith(entrypoint));
    const importedInfrastructure = edge(graph, entrypoint, "lib/supabase/adapter.ts");
    assert.equal(node?.layer, "application");
    assert.equal(importedInfrastructure?.uiToInfrastructure, false);
  }
});

test("server components remain application entrypoints while client components are UI", () => {
  const graph = fixtureGraph();
  const serverComponent = graph.nodes.find((candidate) => candidate.path.endsWith("components/server-component.tsx"));
  const clientComponent = graph.nodes.find((candidate) => candidate.path.endsWith("components/inverted.ts"));
  const serverImport = edge(graph, "components/server-component.tsx", "lib/supabase/adapter.ts");
  const clientImport = edge(graph, "components/inverted.ts", "lib/supabase/adapter.ts");

  assert.equal(serverComponent?.layer, "application");
  assert.equal(serverImport?.uiToInfrastructure, false);
  assert.equal(clientComponent?.layer, "ui");
  assert.equal(clientImport?.uiToInfrastructure, true);
});

test("a client app entrypoint is ui and detects an unauthorized infrastructure import", () => {
  const graph = fixtureGraph();
  const node = graph.nodes.find((candidate) => candidate.path.endsWith("app/client-page.tsx"));
  const helper = graph.nodes.find((candidate) => candidate.path.endsWith("app/client-helper.ts"));
  const importedInfrastructure = edge(graph, "app/client-deeper.ts", "lib/supabase/adapter.ts");
  const clientViolation = collectBoundaryViolations(graph).find((violation) => violation.from.endsWith("app/client-deeper.ts"));
  assert.equal(node?.layer, "ui");
  assert.equal(node?.clientEntry, true);
  assert.equal(node?.clientReachable, true);
  assert.equal(helper?.layer, "application");
  assert.equal(helper?.clientReachable, true);
  assert.equal(helper?.effectiveLayer, "ui");
  assert.equal(importedInfrastructure?.uiToInfrastructure, true);
  assert.equal(importedInfrastructure?.fromClientContext, true);
  assert.equal(clientViolation?.rule, "UI_TO_INFRASTRUCTURE");
  const retiredResult = evaluateBoundary(graph, {
    schemaVersion: 1,
    rules: [...AUTHORIZED_BOUNDARY_RULES],
    exceptions: [],
    retired: [{ ...clientViolation, reason: "fixture", reviewedRef: "fixture-sha" }],
  });
  assert.equal(retiredResult.status, "FAIL");
  assert.equal(retiredResult.reintroduced.length, 1);
});

test("client propagation follows runtime imports but stops at type-only and server-function boundaries", () => {
  const graph = fixtureGraph();
  const typeOnlyTarget = graph.nodes.find((candidate) => candidate.path.endsWith("lib/domain/client-type-only-target.ts"));
  const typeOnlyEdge = edge(graph, "app/client-type-only.tsx", "lib/domain/client-type-only-target.ts");
  const shared = graph.nodes.find((candidate) => candidate.path.endsWith("lib/domain/shared-client-server.ts"));
  const serverToShared = edge(graph, "app/server-shared-page.tsx", "lib/domain/shared-client-server.ts");
  const sharedToInfrastructure = edge(graph, "lib/domain/shared-client-server.ts", "lib/supabase/adapter.ts");
  const serverAction = graph.nodes.find((candidate) => candidate.path.endsWith("lib/actions/server-action.ts"));
  const clientToServerAction = edge(graph, "app/client-server-action.tsx", "lib/actions/server-action.ts");
  const serverActionToInfrastructure = edge(graph, "lib/actions/server-action.ts", "lib/supabase/adapter.ts");

  assert.equal(typeOnlyEdge?.kind, "type-only");
  assert.equal(typeOnlyEdge?.toClientContext, false);
  assert.equal(typeOnlyTarget?.clientReachable, false);
  assert.equal(shared?.layer, "domain");
  assert.equal(shared?.clientReachable, true);
  assert.equal(serverToShared?.uiToInfrastructure, false);
  assert.equal(sharedToInfrastructure?.uiToInfrastructure, true);
  assert.equal(serverAction?.serverBoundary, true);
  assert.equal(serverAction?.clientReachable, false);
  assert.equal(serverAction?.effectiveLayer, "application");
  assert.equal(clientToServerAction?.toClientContext, false);
  assert.equal(serverActionToInfrastructure?.uiToInfrastructure, false);
});

test("the server-only package marker stops client reachability", () => {
  const graph = fixtureGraph();
  const client = graph.nodes.find((candidate) => candidate.path.endsWith("app/client-server-only.ts"));
  const serverOnly = graph.nodes.find((candidate) => candidate.path.endsWith("lib/actions/server-only-module.ts"));
  const edgeToServerOnly = edge(graph, "app/client-server-only.ts", "lib/actions/server-only-module.ts");

  assert.equal(client?.clientReachable, true);
  assert.equal(serverOnly?.serverBoundary, true);
  assert.equal(serverOnly?.clientReachable, false);
  assert.equal(edgeToServerOnly?.toClientContext, false);
  assert.equal(edgeToServerOnly?.uiToInfrastructure, false);
});

test("the real Learn Comprendre client entry propagates its context to the local section module", () => {
  const graph = actualWorktreeGraph();
  const page = graph.nodes.find((candidate) => candidate.path === "apps/web/src/app/learn/comprendre/page.tsx");
  const client = graph.nodes.find((candidate) => candidate.path === "apps/web/src/app/learn/comprendre/client.tsx");
  const tabs = graph.nodes.find((candidate) => candidate.path === "apps/web/src/app/learn/comprendre/learn-comprendre-tabs.tsx");
  const sections = graph.nodes.find((candidate) => candidate.path === "apps/web/src/app/learn/comprendre/learn-comprendre-sections.tsx");
  const pageToClient = edge(graph, "apps/web/src/app/learn/comprendre/page.tsx", "apps/web/src/app/learn/comprendre/client.tsx");
  const clientToTabs = edge(graph, "apps/web/src/app/learn/comprendre/client.tsx", "apps/web/src/app/learn/comprendre/learn-comprendre-tabs.tsx");
  const tabsToSections = edge(graph, "apps/web/src/app/learn/comprendre/learn-comprendre-tabs.tsx", "apps/web/src/app/learn/comprendre/learn-comprendre-sections.tsx");

  assert.equal(page?.layer, "application");
  assert.equal(page?.clientEntry, false);
  assert.equal(client?.layer, "ui");
  assert.equal(client?.clientEntry, true);
  assert.equal(pageToClient?.kind, "runtime");
  assert.equal(pageToClient?.toClientContext, true);
  assert.equal(clientToTabs?.kind, "runtime");
  assert.equal(clientToTabs?.fromClientContext, true);
  assert.equal(clientToTabs?.toClientContext, true);
  assert.equal(tabs?.effectiveLayer, "ui");
  assert.equal(tabs?.clientReachable, true);
  assert.equal(sections?.layer, "application");
  assert.equal(sections?.clientReachable, true);
  assert.equal(sections?.effectiveLayer, "ui");
  assert.equal(tabsToSections?.kind, "runtime");
  assert.equal(tabsToSections?.fromClientContext, true);
  assert.equal(tabsToSections?.toClientContext, true);
});

test("comments and ordinary strings do not create a use-client directive", () => {
  const graph = fixtureGraph();
  for (const entrypoint of ["app/commented-client.tsx", "app/string-client.tsx"]) {
    const node = graph.nodes.find((candidate) => candidate.path.endsWith(entrypoint));
    const importedInfrastructure = edge(graph, entrypoint, "lib/supabase/adapter.ts");
    assert.equal(node?.layer, "application");
    assert.equal(importedInfrastructure?.uiToInfrastructure, false);
  }
});

test("precisely reviewed browser-safe shared modules do not become false positives", () => {
  const graph = actualWorktreeGraph();
  const errorPage = edge(graph, "apps/web/src/app/error.tsx", "apps/web/src/lib/observability/sentry-client.ts");
  const globalErrorPage = edge(graph, "apps/web/src/app/global-error.tsx", "apps/web/src/lib/observability/sentry-client.ts");
  const geolocation = edge(graph, "apps/web/src/components/actions/quick-signalement-form.tsx", "apps/web/src/lib/browser/geolocation.ts");
  const browserClient = edge(graph, "apps/web/src/lib/actions/action-media/action-media-client.ts", "apps/web/src/lib/supabase/client.ts");
  const sentryMetadata = edge(graph, "apps/web/src/lib/observability/sentry-client.ts", "apps/web/src/lib/observability/sentry-metadata.mjs");
  const localStorage = edge(graph, "apps/web/src/components/ui/site-preferences-provider.tsx", "apps/web/src/lib/storage/local-storage.ts");
  const uiStateStorage = edge(graph, "apps/web/src/components/ui/site-preferences-provider.tsx", "apps/web/src/lib/storage/ui-state-storage.ts");
  const htmlEscape = edge(graph, "apps/web/src/components/sections/rubriques/route/route-pdf-export.ts", "apps/web/src/lib/security/html-escape.ts");
  const posthog = edge(graph, "apps/web/src/components/posthog-provider.tsx", "apps/web/src/lib/posthog/client.ts");
  const failureLog = edge(graph, "apps/web/src/components/actions/map-feed/actions-map-feed.tsx", "apps/web/src/lib/logging/failure-log.ts");
  const fetchJson = edge(graph, "apps/web/src/components/dashboard/system-status-panel.tsx", "apps/web/src/lib/http/fetch-json.ts");
  const queryParams = edge(graph, "apps/web/src/lib/reports/csv.ts", "apps/web/src/lib/http/query-params.ts");
  const storageContribution = edge(graph, "apps/web/src/components/dashboard/storage-business-contribution-donut.tsx", "apps/web/src/lib/supabase/storage-business-contribution.ts");
  const storageTaxonomy = edge(graph, "apps/web/src/lib/supabase/storage-business-classification.ts", "apps/web/src/lib/supabase/storage-business-taxonomy.ts");
  const storageCronContract = edge(graph, "apps/web/src/lib/dashboard/storage-usage-view-model.ts", "apps/web/src/lib/supabase/storage-usage-cron.ts");
  const publicInput = edge(graph, "apps/web/src/lib/partners/onboarding-types.ts", "apps/web/src/lib/validation/public-input.ts");
  const contributionPolicy = edge(graph, "apps/web/src/lib/dashboard/storage-business-contribution-donut-view-model.ts", "apps/web/src/lib/supabase/storage-business-contribution-policy.ts");
  const privilegedStorageBarrel = edge(graph, "apps/web/src/components/dashboard/storage-business-contribution-donut.tsx", "apps/web/src/lib/supabase/storage-usage.ts");
  assert.equal(graph.nodes.find((node) => node.path === "apps/web/src/app/error.tsx")?.layer, "ui");
  assert.equal(graph.nodes.find((node) => node.path === "apps/web/src/app/global-error.tsx")?.layer, "ui");
  for (const allowed of [errorPage, globalErrorPage, geolocation, browserClient, sentryMetadata, localStorage, uiStateStorage, htmlEscape, posthog, failureLog, fetchJson, queryParams, storageContribution, storageTaxonomy, storageCronContract, publicInput, contributionPolicy]) {
    assert.equal(allowed?.uiToInfrastructure, false);
  }
  const privilegedStorage = graph.nodes.find((node) => node.path === "apps/web/src/lib/supabase/storage-usage.ts");
  assert.equal(privilegedStorage?.layer, "infrastructure");
  assert.equal(graph.nodes.find((node) => node.path === "apps/web/src/lib/supabase/storage-usage-pagination.ts")?.layer, "infrastructure");
  assert.equal(privilegedStorageBarrel, undefined);
  assert.equal(errorPage?.fromClientContext, true);
  assert.equal(globalErrorPage?.fromClientContext, true);
  assert.equal(geolocation?.fromClientContext, true);
  assert.equal(browserClient?.fromClientContext, true);
});

test("stable JSON keeps the historical UTF-16 key order while using an explicit comparator", () => {
  assert.equal(stableJson({ z: 1, a: 2, A: 3, _: 4 }), '{\n  "A": 3,\n  "_": 4,\n  "a": 2,\n  "z": 1\n}\n');
});

test("architecture graph reports a runtime A -> B -> A cycle", () => {
  const graph = fixtureGraph();
  assert.ok(graph.findings.cyclesRuntime.some((cycle) => cycle.some((file) => file.endsWith("lib/domain/cycle-a.ts")) && cycle.some((file) => file.endsWith("lib/domain/cycle-b.ts"))));
});

test("boundary evaluation fails new violations and recognizes exact historical exceptions", () => {
  const graph = fixtureGraph();
  const violations = collectBoundaryViolations(graph);
  assert.equal(violations.filter((violation) => violation.rule === "UI_TO_INFRASTRUCTURE").length, 3);
  const result = evaluateBoundary(graph, {
    schemaVersion: 1,
    rules: [...AUTHORIZED_BOUNDARY_RULES],
    exceptions: [],
    retired: [],
  });
  assert.equal(result.status, "FAIL");
  assert.equal(result.newViolations.length, 4);
  const allowedResult = evaluateBoundary(graph, {
    schemaVersion: 1,
    rules: [...AUTHORIZED_BOUNDARY_RULES],
    exceptions: result.newViolations.map(({ id, signature, rule, from, to, kind, sourceKind }) => ({ id, signature, rule, from, to, kind, sourceKind, reason: "fixture", reviewedRef: "fixture-sha" })),
    retired: [],
  });
  assert.equal(allowedResult.status, "PASS");
});

function runGit(root, args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function createGitFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-architecture-view-"));
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  runGit(root, ["init", "--quiet"]);
  runGit(root, ["config", "user.email", "architecture-test"]);
  runGit(root, ["config", "user.name", "Architecture Boundary Test"]);
  fs.writeFileSync(path.join(root, "src", "entry.ts"), 'import { value } from "./a";\nexport { value };\n');
  fs.writeFileSync(path.join(root, "src", "a.ts"), 'export const value = "a";\n');
  fs.writeFileSync(path.join(root, "src", "b.ts"), 'export const value = "b";\n');
  runGit(root, ["add", "."]);
  runGit(root, ["commit", "--quiet", "-m", "first"]);
  const first = runGit(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "src", "entry.ts"), 'import { value } from "./b";\nexport { value };\n');
  runGit(root, ["add", "."]);
  runGit(root, ["commit", "--quiet", "-m", "second"]);
  const second = runGit(root, ["rev-parse", "HEAD"]);
  return { root, first, second };
}

function gitFixtureSurface(root) {
  return { id: "web", root: path.join(root, "src"), aliases: [] };
}

test("Git-ref graph provenance is exact and ignores dirty worktree contents", () => {
  const fixture = createGitFixture();
  try {
    fs.writeFileSync(path.join(fixture.root, "src", "entry.ts"), 'import { value } from "./a";\nexport { value };\n');
    const exact = buildArchitectureImportGraph({ root: fixture.root, ref: fixture.second, surfaces: [gitFixtureSurface(fixture.root)] });
    const worktree = buildArchitectureImportGraph({ root: fixture.root, source: "worktree", surfaces: [gitFixtureSurface(fixture.root)] });
    assert.equal(exact.provenance.gitRef, fixture.second);
    assert.equal(exact.provenance.measuredSource, "git");
    assert.equal(exact.provenance.verified, true);
    assert.ok(edge(exact, "src/entry.ts", "src/b.ts"));
    assert.ok(edge(worktree, "src/entry.ts", "src/a.ts"));
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("two Git refs and the index each measure their own candidate contents", () => {
  const fixture = createGitFixture();
  try {
    const first = buildArchitectureImportGraph({ root: fixture.root, ref: fixture.first, surfaces: [gitFixtureSurface(fixture.root)] });
    const second = buildArchitectureImportGraph({ root: fixture.root, ref: fixture.second, surfaces: [gitFixtureSurface(fixture.root)] });
    assert.ok(edge(first, "src/entry.ts", "src/a.ts"));
    assert.ok(edge(second, "src/entry.ts", "src/b.ts"));

    fs.writeFileSync(path.join(fixture.root, "src", "entry.ts"), 'import { value } from "./a";\nexport { value };\n');
    runGit(fixture.root, ["add", "src/entry.ts"]);
    fs.writeFileSync(path.join(fixture.root, "src", "entry.ts"), 'import { value } from "./b";\nexport { value };\n');
    const staged = buildArchitectureImportGraph({
      root: fixture.root,
      source: "staged",
      view: createIndexRepositoryView(fixture.root),
      surfaces: [gitFixtureSurface(fixture.root)],
    });
    assert.equal(staged.provenance.measuredSource, "index");
    assert.equal(staged.provenance.verified, false);
    assert.ok(edge(staged, "src/entry.ts", "src/a.ts"));
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("exception identity and registry state are validated before boundary comparison", () => {
  const graph = fixtureGraph();
  const violation = collectBoundaryViolations(graph)[0];
  const valid = { ...violation, reason: "fixture", reviewedRef: "fixture-sha" };
  const base = { schemaVersion: 1, rules: [...AUTHORIZED_BOUNDARY_RULES], exceptions: [valid], retired: [] };

  const wrongId = evaluateBoundary(graph, { ...base, exceptions: [{ ...valid, id: "000000000000000000000000" }] });
  assert.ok(wrongId.invalidExceptions.some((issue) => issue.code === "ID_MISMATCH"));
  assert.equal(wrongId.status, "FAIL");

  const duplicate = evaluateBoundary(graph, { ...base, exceptions: [valid, { ...valid }] });
  assert.ok(duplicate.invalidExceptions.some((issue) => issue.code === "DUPLICATE_SIGNATURE"));
  assert.ok(duplicate.invalidExceptions.some((issue) => issue.code === "DUPLICATE_ID"));

  const contradictory = evaluateBoundary(graph, { ...base, retired: [valid] });
  assert.ok(contradictory.invalidExceptions.some((issue) => issue.code === "CONTRADICTORY_STATE"));

  const reintroduced = evaluateBoundary(graph, { schemaVersion: 1, rules: [...AUTHORIZED_BOUNDARY_RULES], exceptions: [], retired: [valid] });
  assert.equal(reintroduced.reintroduced.length, 1);
  assert.equal(reintroduced.status, "FAIL");
});
