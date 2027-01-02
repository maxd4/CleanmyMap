import assert from "node:assert/strict";
import test from "node:test";
import { complexityAdvice, coverageAdvice, cyclesAdvice, documentationMaintainabilityAdvice, duplicationAdvice,
  formatQualityAdvice, overFragmentationAdvice, sortQualityAdvice, topHeavyAdvice, typeSafetyAdvice } from "./advice-formatter.mjs";

test("top-heavy advice uses the total file size and a durable review margin", () => {
  assert.deepEqual(topHeavyAdvice({ file: "src/large.ts", currentLines: 720, reviewLines: 600, hardLines: 1000,
    baselineLines: 710, kind: "runtime" }), {
    family: "top-heavy", file: "src/large.ts", symbol: null, metric: "lines", current: 720,
    threshold: 600, delta: 120, recommendedTarget: 480, source: "baseline",
    action: "runtime: ramener le fichier à 480 lignes ou moins (marge durable de 20 % sous REVIEW)",
  });
  assert.equal(topHeavyAdvice({ file: "src/small.ts", currentLines: null, reviewLines: 600, hardLines: 1000 }), null);
});

test("complexity and function length advice report total distance and recommended margin", () => {
  const complexity = complexityAdvice({ file: "src/flow.ts", symbol: "named:flow#1", metric: "complexity",
    current: 24, target: 15, blockAbove: 20, baselineValue: 22 });
  assert.equal(complexity.delta, 9);
  assert.equal(complexity.recommendedTarget, 15);
  assert.equal(complexity.source, "baseline");
  assert.match(complexity.action, /0 point\(s\) avant le seuil bloquant 20/);

  const length = complexityAdvice({ family: "functionLength", file: "src/flow.ts", symbol: "named:flow#1",
    metric: "functionLength", current: 140, target: 100, blockAbove: 150 });
  assert.equal(length.delta, 40);
  assert.equal(length.recommendedTarget, 112);
  assert.equal(length.source, "new");
});

test("duplication advice retains unknown totals and identifies the mirror", () => {
  const advice = duplicationAdvice({ file: "src/a.ts", clones: 2, duplicatedLines: null,
    mirrorFile: "src/b.ts", baselineClones: null, targetClones: null });
  assert.equal(advice.current, 2);
  assert.equal(advice.threshold, null);
  assert.equal(advice.delta, null);
  assert.equal(advice.recommendedTarget, null);
  assert.equal(advice.source, "new");
  assert.match(advice.action, /src\/b.ts/);
  assert.equal(duplicationAdvice({ file: "src/a.ts", clones: null, duplicatedLines: null }), null);
});

test("coverage advice measures all four ratios and estimates missing elements", () => {
  const advice = coverageAdvice({ file: "src/a.ts", metrics: {
    statements: { covered: 3, total: 10, pct: 30 },
    branches: { covered: 1, total: 4, pct: 25 },
    functions: { covered: 5, total: 10, pct: 50 },
    lines: { covered: 2, total: 8, pct: 25 },
  } });
  assert.deepEqual(advice.map((item) => item.metric), ["statements", "branches", "lines"]);
  assert.match(advice[0].action, /combler 20 point\(s\), soit au moins 2 élément\(s\) couvert\(s\) sur 10/);
  const unknown = coverageAdvice({ file: "src/unknown.ts", metrics: { lines: null } });
  assert.equal(unknown.length, 4);
  assert.equal(unknown.every((item) => item.current === null && item.delta === null), true);
  assert.match(unknown[0].action, /mesure inconnue/);
});

test("advice sorting and compact output are deterministic", () => {
  const items = [
    duplicationAdvice({ file: "z.ts", clones: 1 }),
    topHeavyAdvice({ file: "b.ts", currentLines: 700, reviewLines: 600, hardLines: 1000 }),
    complexityAdvice({ file: "a.ts", symbol: "run", metric: "complexity", current: 18, target: 15, blockAbove: 20 }),
  ];
  const sorted = sortQualityAdvice(items);
  assert.deepEqual(sorted.map((item) => item.family), ["top-heavy", "complexity", "duplication"]);
  assert.match(formatQualityAdvice(sorted)[0], /^QUALITY_ADVICE \[top-heavy\] b\.ts : 700 \/ 600 \(distance \+100\) — /);
});

test("cycle advice reports a shortest path and does not invent an unavailable graph", () => {
  const measured = cyclesAdvice({ file: "src/a.ts", status: "MEASURED", cyclePath: ["src/a.ts", "src/b.ts", "src/a.ts"] });
  assert.equal(measured.length, 1);
  assert.equal(measured[0].current, 2);
  assert.match(formatQualityAdvice(measured)[0], /src\/a\.ts -> src\/b\.ts -> src\/a\.ts; couper au minimum 1 arête/);
  assert.deepEqual(cyclesAdvice({ file: "src/a.ts", status: "MEASURED", cyclePath: null }), []);
  assert.match(formatQualityAdvice(cyclesAdvice({ file: "src/a.ts", status: "NOT_MEASURED" }))[0], /NOT_MEASURED/);
});

test("type-safety advice displays total counts, net categories, and explicit unknown state", () => {
  const advice = typeSafetyAdvice({ file: "src/a.ts", status: "MEASURED",
    current: { any: 2, doubleAssertion: 1, nonNull: 3 },
    baseline: { any: 1, doubleAssertion: 0, nonNull: 4 },
    delta: { any: 1, doubleAssertion: 1, nonNull: -1 } });
  assert.equal(advice[0].current, 6);
  assert.deepEqual(advice[0].details.delta, { any: 1, doubleAssertion: 1, nonNull: -1 });
  assert.match(advice[0].action, /any 2 \(\+1\), doubleAssertion 1 \(\+1\), nonNull 3 \(-1\)/);
  assert.deepEqual(typeSafetyAdvice({ file: "src/clean.ts", status: "MEASURED",
    current: { any: 0, doubleAssertion: 0, nonNull: 0 }, baseline: { any: 0, doubleAssertion: 0, nonNull: 0 },
    delta: { any: 0, doubleAssertion: 0, nonNull: 0 } }), []);
  assert.match(formatQualityAdvice(typeSafetyAdvice({ file: "src/a.ts", status: "NOT_MEASURED" }))[0], /NOT_MEASURED/);
});

test("documentation advice uses the line budget and reports net bytes without inventing a byte budget", () => {
  const advice = documentationMaintainabilityAdvice({ file: "docs/current.md", status: "MEASURED", currentLines: 640,
    thresholdLines: 601, baselineLines: 620, currentBytes: 65536, baselineBytes: 61440 });
  assert.equal(advice[0].delta, 39);
  assert.match(advice[0].action, /39 ligne\(s\).*4\.00 Ko nets/);
  assert.deepEqual(documentationMaintainabilityAdvice({ file: "docs/small.md", status: "MEASURED", currentLines: 600,
    thresholdLines: 601, baselineLines: 580, currentBytes: 100, baselineBytes: 90 }), []);
  assert.match(formatQualityAdvice(documentationMaintainabilityAdvice({ file: "docs/missing.md", status: "NOT_MEASURED" }))[0], /NOT_MEASURED/);
});

test("over-fragmentation advice limits output to the calibrated high and one-instruction medium signals", () => {
  const advice = overFragmentationAdvice({ file: "src/a.ts", findings: [
    { rule: "TRIVIAL_WRAPPER", confidence: "high", function: "wrap", instructionCount: 1, callChain: ["wrap", "target"] },
    { rule: "SINGLE_USE_TRIVIAL_HELPER", confidence: "medium", function: "alias", instructionCount: 1, callChain: ["alias", "direct"] },
    { rule: "SINGLE_USE_TRIVIAL_HELPER", confidence: "low", function: "multi", instructionCount: 2, callChain: ["multi", "target"] },
    { rule: "SINGLE_USE_SMALL_EXTRACTION", confidence: "low", function: "small", instructionCount: 2, callChain: ["small", "target"] },
  ] });
  assert.equal(advice.length, 2);
  assert.match(advice[0].action, /->/);
  assert.deepEqual(overFragmentationAdvice({ file: "src/empty.ts", findings: [] }), []);
  assert.match(formatQualityAdvice(overFragmentationAdvice({ file: "src/a.ts", status: "NOT_MEASURED" }))[0], /NOT_MEASURED/);
});
