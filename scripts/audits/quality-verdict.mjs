// Execution, measurement and policy are independent axes. A failed reader has
// no policy verdict unless the producer explicitly supplies one.
const policyValues = new Set(["PASS", "PASS_WITH_GRACE", "FAIL", "NOT_MEASURED", "NOT_APPLICABLE"]);
const nativeValues = new Set([...policyValues, "WARN", "PASS_WITH_TOLERANCE", "SKIPPED_BY_POLICY",
  "NOT_RUN", "PARTIAL", "STALE", "MEASURED", "MEASURED_NOT_RATCHETED", "MEASURED_WITH_LIMITS",
  "MIXED", "MEASUREMENT_FAILED"]);
const isPresent = (value) => value !== null && value !== undefined;

export function qualityVerdict(result, { measurementStatus, complete, informational = false }) {
  const invalid = !result || typeof result !== "object"
    || (isPresent(result.executionStatus) && !["PASS", "FAIL", "NOT_RUN"].includes(result.executionStatus))
    || (isPresent(result.policyStatus) && !policyValues.has(result.policyStatus))
    || (isPresent(result.status) && !nativeValues.has(result.status))
    || (isPresent(result.measurementStatus) && !nativeValues.has(result.measurementStatus)
      && !["EXCLUDED_JUSTIFIED", "NOT_APPLICABLE"].includes(result.measurementStatus));
  const failed = invalid || Boolean(result?.error) || result?.executionStatus === "FAIL"
    || result?.measurementStatus === "MEASUREMENT_FAILED" || result?.status === "MEASUREMENT_FAILED";
  const native = result?.policyStatus ?? result?.status;
  const explicitFailure = result?.policyStatus === "FAIL";
  let policyStatus;
  if (explicitFailure || (!failed && native === "FAIL")) policyStatus = "FAIL";
  else if (failed || !complete) policyStatus = "NOT_MEASURED";
  else if (["EXCLUDED_JUSTIFIED", "NOT_APPLICABLE"].includes(measurementStatus)) policyStatus = "NOT_APPLICABLE";
  else if (informational) policyStatus = "NOT_APPLICABLE";
  else if (["PASS_WITH_GRACE", "PASS_WITH_TOLERANCE", "WARN"].includes(native)) policyStatus = "PASS_WITH_GRACE";
  else if (native === "PASS") policyStatus = "PASS";
  else if (native === "NOT_APPLICABLE") policyStatus = "NOT_APPLICABLE";
  else policyStatus = "NOT_MEASURED";
  return { executionStatus: failed ? "FAIL" : result?.executionStatus === "NOT_RUN" ? "NOT_RUN" : "PASS", policyStatus,
    ...(invalid ? { verdictDiagnostic: "INVALID_PRODUCER_VERDICT" } : {}) };
}

export function summarizeQualityVerdicts(producers, requested, diagnostics = []) {
  const byId = new Map(producers.map((producer) => [producer.id, producer]));
  const relevant = requested.map((id) => byId.get(id));
  const executionStatus = diagnostics.length || producers.some((entry) => entry.executionStatus === "FAIL") ? "FAIL" : "PASS";
  const complete = diagnostics.length === 0 && relevant.every((entry) => entry && entry.measurementComplete
    && entry.executionStatus !== "FAIL" && entry.policyStatus !== "NOT_MEASURED");
  const policyStatus = relevant.some((entry) => entry?.policyStatus === "FAIL") ? "FAIL"
    : !complete || relevant.some((entry) => entry.policyStatus === "NOT_MEASURED") ? "NOT_MEASURED"
      : relevant.some((entry) => entry.policyStatus === "PASS_WITH_GRACE") ? "PASS_WITH_GRACE"
        : relevant.some((entry) => entry.policyStatus === "PASS") ? "PASS" : "NOT_APPLICABLE";
  return { executionStatus, policyStatus, completeness: complete && executionStatus === "PASS" ? "COMPLETE" : "PARTIAL" };
}

export function qualityResultExitCode(result, { strict = false } = {}) {
  const report = result?.orchestration ?? result;
  return result?.status === "FAIL" || result?.projectionStatus === "FAIL"
    || report?.executionStatus === "FAIL" || report?.policyStatus === "FAIL"
    || (strict && (report?.completeness !== "COMPLETE" || report?.policyStatus === "NOT_MEASURED")) ? 1 : 0;
}

// Only these native report shapes may establish measurement without an
// explicit measurementStatus. Empty arrays are valid inventories.
export function hasNativeMeasurement(id, result) {
  if (!result || result.error) return false;
  const arrays = {
    "top-heavy": ["rows"], complexity: ["metrics"], "dead-code": ["currentFindings"],
    duplication: ["results"], cycles: ["cycleObjects"], structure: ["folders"],
    "scope-integrity": ["findings"],
  };
  if (!arrays[id] || !arrays[id].every((key) => Array.isArray(result[key]))) return false;
  if (id === "top-heavy") return Boolean(result.evaluation && result.baseline);
  if (id === "complexity") return ["failures", "reviews", "improvements", "stale"].every((key) => Array.isArray(result.result?.[key]));
  if (id === "dead-code") return ["newFindings", "historicalActionableFindings", "staleKeepJustifications"]
    .every((key) => Array.isArray(result.comparison?.[key]));
  if (id === "duplication") return result.results.length > 0 && result.results.every((entry) => Array.isArray(entry.occurrences)
    && ["PASS", "PASS_WITH_GRACE", "FAIL"].includes(entry.comparison?.status));
  if (id === "cycles") return Boolean(result.report && Array.isArray(result.comparison?.added)
    && Array.isArray(result.comparison?.stale) && ["PASS", "FAIL_NEW_CYCLE", "FAIL_STALE_BASELINE"].includes(result.gateStatus));
  return true;
}
