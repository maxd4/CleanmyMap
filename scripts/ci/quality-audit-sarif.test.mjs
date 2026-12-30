import assert from "node:assert/strict";
import test from "node:test";
import { toQualitySarif } from "./quality-audit-sarif.mjs";

const finding = (overrides = {}) => ({
  id: "stable-finding-id",
  defectId: "stable-defect-id",
  file: "apps/web/src/example.ts",
  line: 12,
  rule: "complexity",
  sources: ["complexity"],
  disposition: "ACTIONABLE",
  policyImpact: "BLOCKING",
  finding: { message: "Complexity exceeds the limit" },
  ...overrides,
});

test("exports active errors and warnings and excludes all note, noisy or informational findings", () => {
  const sarif = toQualitySarif([
    finding(),
    finding({ id: "warning", disposition: "ACTIONABLE", policyImpact: "WARNING", severity: "WARNING", rule: "reviews" }),
    finding({ id: "type-safety", disposition: "UNCLASSIFIED", policyImpact: "UNKNOWN", sources: ["type-safety"], rule: "no-unsafe-assignment" }),
    finding({ id: "gaming", disposition: "ACTIONABLE", policyImpact: "BLOCKING", sources: ["quality-gaming"], rule: "test-deleted" }),
    finding({ id: "note-a", disposition: "INFORMATIONAL", policyImpact: "INFORMATIONAL" }),
    finding({ id: "note-b", disposition: "JUSTIFIED", policyImpact: "INFORMATIONAL" }),
    finding({ id: "dup", disposition: "ACTIONABLE", policyImpact: "WARNING", sources: ["duplication"], rule: "clone" }),
    finding({ id: "doc-maint", disposition: "ACTIONABLE", policyImpact: "WARNING", sources: ["documentation-maintainability"], rule: "length" }),
    finding({ id: "near", disposition: "ACTIONABLE", policyImpact: "WARNING", sources: ["quality-gaming"], rule: "near-complexity-threshold" }),
  ]);
  assert.equal(sarif.version, "2.1.0");
  assert.deepEqual(sarif.runs[0].results.map((result) => result.level), ["error", "warning", "error", "warning"]);
  for (const result of sarif.runs[0].results) {
    assert.ok(result.ruleId.startsWith("cleanmymap/"));
    assert.ok(result.message.text);
    assert.match(result.locations[0].physicalLocation.artifactLocation.uri, /^apps\//);
    assert.ok(result.locations[0].physicalLocation.region.startLine >= 1);
    assert.match(result.partialFingerprints["cleanmymap/v1"], /^[a-f0-9]{64}$/);
  }
});

test("excludes historical non-ratchet complexity and keeps ratcheted complexity as error", () => {
  const sarif = toQualitySarif([
    finding({ id: "historical", baselineStatus: "HISTORICAL", policyImpact: "INFORMATIONAL", ratchetViolation: false }),
    finding({ id: "ratchet", baselineStatus: "HISTORICAL", policyImpact: "BLOCKING", ratchetViolation: true }),
    finding({ id: "cycles-historical", sources: ["cycles"], rule: "import-cycle", baselineStatus: "HISTORICAL", policyImpact: "INFORMATIONAL", ratchetViolation: false }),
  ]);
  assert.deepEqual(sarif.runs[0].results.map((result) => result.level), ["error", "warning"]);
});

test("normalizes paths and missing or invalid lines and fingerprints deterministically", () => {
  const first = toQualitySarif([finding({ file: "apps\\web\\src\\sample file.ts", line: 0 })]).runs[0].results[0];
  const second = toQualitySarif([finding({ file: "apps/web/src/sample file.ts", line: -2 })]).runs[0].results[0];
  assert.equal(first.locations[0].physicalLocation.artifactLocation.uri, "apps/web/src/sample%20file.ts");
  assert.equal(first.locations[0].physicalLocation.region.startLine, 1);
  assert.equal(first.partialFingerprints["cleanmymap/v1"], second.partialFingerprints["cleanmymap/v1"]);
  assert.deepEqual(toQualitySarif([finding({ file: "../outside.ts" })]).runs[0].results, []);
});
