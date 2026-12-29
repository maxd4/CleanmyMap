import test from "node:test";
import assert from "node:assert/strict";
import { discoverRelatedTests } from "./discover-related-tests.mjs";

const sha = "a".repeat(40);
const graph = {
  gitSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  provenance: { gitRef: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", verified: true, measuredSource: "git" },
  source: "git",
  surfaces: [{ id: "web", root: "" }],
  schemaVersion: 1,
  report: "architecture-import-graph",
  nodes: [
    { path: "a.ts", surface: "web", sourceKind: "runtime" },
    { path: "b.ts", surface: "web", sourceKind: "runtime" },
    { path: "c.test.ts", surface: "web", sourceKind: "test" },
    { path: "d.test.ts", surface: "mobile", sourceKind: "test" },
  ],
  edges: [
    { from: "b.ts", to: "a.ts" },
    { from: "a.ts", to: "b.ts" },
    { from: "c.test.ts", to: "b.ts" },
    { from: "d.test.ts", to: "a.ts" },
  ],
};

test("reverse traversal includes indirect and cross-surface tests and terminates cycles", () => {
  const result = discoverRelatedTests(graph, sha, ["a.ts", "missing.ts"], { depth: 2, limit: 1 });
  assert.deepEqual(result.missingTargets, ["missing.ts"]);
  assert.equal(result.runtimeConsumers.total, 1);
  assert.equal(result.testCandidates.web.items[0].importDistance, 2);
  assert.equal(result.testCandidates.mobile.items[0].importDistance, 1);
  assert.equal(result.depthBoundary, true);
  assert.deepEqual(result.mandatoryPolicyGroups, ["security", "regression"]);
});

test("depth and per-surface output limit are explicit", () => {
  const limited = discoverRelatedTests(graph, sha, ["a.ts"], { depth: 1 });
  assert.equal(limited.testCandidates.web, undefined);
  const second = { path: "e.test.ts", surface: "web", sourceKind: "test" };
  const expanded = { ...graph, nodes: [...graph.nodes, second], edges: [...graph.edges, { from: second.path, to: "a.ts" }] };
  const result = discoverRelatedTests(expanded, sha, ["a.ts"], { limit: 1 });
  assert.equal(result.testCandidates.web.total, 2);
  assert.equal(result.testCandidates.web.omitted, 1);
});

test("rejects stale reports and invalid edges or bounds", () => {
  assert.throws(() => discoverRelatedTests(graph, "b".repeat(40), ["a.ts"]), /provenance/);
  assert.throws(() => discoverRelatedTests(graph, sha, ["a.ts"], { depth: 0 }), /bounds/);
  assert.throws(() => discoverRelatedTests({ ...graph, edges: [{ from: "absent", to: "a.ts" }] }, sha, ["a.ts"]), /edge/);
  assert.throws(() => discoverRelatedTests({ ...graph, source: "worktree" }, sha, ["a.ts"]), /provenance/);
  assert.throws(() => discoverRelatedTests({ ...graph, provenance: { ...graph.provenance, gitRef: "b".repeat(40) } }, sha, ["a.ts"]), /provenance/);
  assert.throws(() => discoverRelatedTests(graph, sha, Array.from({ length: 21 }, (_, index) => `target-${index}`)), /At most 20/);
  assert.throws(() => discoverRelatedTests({ ...graph, surfaces: [{ id: "web", root: "src" }] }, sha, ["a.ts"]), /perimeter/);
});

test("bounds and reports the number of surface groups deterministically", () => {
  const manySurfaces = Array.from({ length: 10 }, (_, index) => ({ path: `t${index}.test.ts`, surface: `surface-${index}`, sourceKind: "test" }));
  const expanded = {
    ...graph,
    surfaces: [...graph.surfaces, ...manySurfaces.map(({ surface }, index) => ({ id: surface, root: `extra${index}` }))],
    nodes: [...graph.nodes, ...manySurfaces.map(({ path, surface, sourceKind }, index) => ({ path: `extra${index}/${path}`, surface, sourceKind }))],
    edges: [...graph.edges, ...manySurfaces.map(({ path }, index) => ({ from: `extra${index}/${path}`, to: "a.ts" }))],
  };
  const first = discoverRelatedTests(expanded, sha, ["a.ts"]);
  const second = discoverRelatedTests(expanded, sha, ["a.ts"]);
  assert.deepEqual(first, second);
  assert.deepEqual(first.testCandidateSurfaces, { total: 12, items: ["mobile", "surface-0", "surface-1", "surface-2", "surface-3", "surface-4", "surface-5", "surface-6"], omitted: 4 });
  assert.equal(Object.keys(first.testCandidates).length, 8);
  assert.equal(first.limit, 20);
});
