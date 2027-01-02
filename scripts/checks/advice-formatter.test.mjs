import assert from "node:assert/strict";
import test from "node:test";
import { complexityAdvice, coverageAdvice, duplicationAdvice, formatQualityAdvice, sortQualityAdvice, topHeavyAdvice } from "./advice-formatter.mjs";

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
