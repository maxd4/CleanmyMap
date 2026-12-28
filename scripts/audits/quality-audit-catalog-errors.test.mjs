import assert from "node:assert/strict";
import test from "node:test";

import { executeQualityPlan, normalizeProducerError } from "./quality-audit-catalog.mjs";

test("producer errors retain a useful diagnostic for Error and non-Error throws", () => {
  assert.deepEqual(normalizeProducerError(new Error("fixture failure")), {
    name: "Error", message: "fixture failure", code: null,
  });
  assert.deepEqual(normalizeProducerError(new Error("")), {
    name: "Error", message: "Error was thrown without a message.", code: null,
  });
  assert.deepEqual(normalizeProducerError(undefined), {
    name: "NonErrorThrown", message: "Producer threw undefined (non-Error value).", code: null,
  });
});

test("quality-plan producer failures serialize an explicit error message", async () => {
  const [result] = (await executeQualityPlan({
    ordered: [{ id: "type-safety", dependencies: [], applicable: true, policy: "informational" }],
  }, () => Promise.reject(undefined))).values();

  assert.equal(result.executionStatus, "FAIL");
  assert.equal(result.measurementStatus, "NOT_MEASURED");
  assert.deepEqual(result.error, {
    name: "NonErrorThrown", message: "Producer threw undefined (non-Error value).", code: null,
  });
});
