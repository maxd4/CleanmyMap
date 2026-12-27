import assert from "node:assert/strict";
import test from "node:test";

import { scopeCoverageSummary } from "./quality-scope-summary.mjs";

test("la matrice distingue les producteurs mesurés et fournit les commandes des scopes non couverts", () => {
  const summary = scopeCoverageSummary({ producers: [
    { id: "cycles", measurementStatus: "NOT_MEASURED", reason: "GRAPH_INCOMPLETE" },
    { id: "type-safety", measurementStatus: "MEASURED" },
  ] }).join("\n");
  assert.match(summary, /\*\*web\*\*/);
  assert.match(summary, /cycles \(GRAPH_INCOMPLETE\)/);
  assert.match(summary, /npm run audit:quality -- cycles --scope=web/);
  assert.match(summary, /\*\*sql\*\*/);
  assert.match(summary, /npm run audit:quality -- scope-integrity --scope=sql/);
  assert.match(summary, /npm run test:coverage:python/);
});
