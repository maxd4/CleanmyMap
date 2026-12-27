import { COVERAGE_ENFORCEMENT_POLICY, COVERAGE_METRICS, COVERAGE_RISK_FAMILIES, coverageMetricRatio, thresholdReached } from "./coverage-policy-config.mjs";
import { COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT, COVERAGE_RISK_POLICY_FINGERPRINT, COVERAGE_UNCLASSIFIED_RISK_DOMAIN } from "./coverage-policy-rules.mjs";
import { getEnforcementScope, validateCoverageEnforcementPolicy } from "./coverage-policy-classification.mjs";

export function evaluateCoveragePolicy(current, { scope = "web", policy = COVERAGE_ENFORCEMENT_POLICY } = {}) {
  validateCoverageEnforcementPolicy(policy);
  if (current?.scope !== scope) {
    return {
      status: "NOT_MEASURED",
      scope,
      failures: [],
      observations: [],
      assessments: [],
      diagnostics: [`Coverage scope mismatch: expected ${scope}.`],
    };
  }
  if (scope === "web" && current.riskPolicyFingerprint !== COVERAGE_RISK_POLICY_FINGERPRINT) {
    return {
      status: "NOT_MEASURED",
      scope,
      failures: [],
      observations: [],
      assessments: [],
      diagnostics: ["Coverage risk classification fingerprint is incompatible with the current policy."],
    };
  }
  const scopePolicy = getEnforcementScope(scope, policy);
  if (scope !== "web") {
    const metrics = current?.metrics;
    const thresholds = Object.entries(scopePolicy.minimum ?? {});
    const observations = [];
    const failures = [];
    try {
      for (const metric of COVERAGE_METRICS) coverageMetricRatio(metrics?.[metric], `${scope}.${metric}`);
    } catch (error) {
      return { status: "NOT_MEASURED", scope, failures: [], observations: [], assessments: [], diagnostics: [error instanceof Error ? error.message : String(error)] };
    }
    for (const [metric, threshold] of thresholds) {
      const currentMetric = metrics[metric];
      const ratio = coverageMetricRatio(currentMetric, `${scope}.${metric}`);
      const observation = {
        scope,
        metric,
        covered: currentMetric.covered,
        total: currentMetric.total,
        current: ratio * 100,
        target: threshold,
        gapPp: Number(((ratio * 100) - threshold).toFixed(2)),
        state: scopePolicy.state,
      };
      observations.push(observation);
      if (scopePolicy.state === "ENFORCE" && !thresholdReached(currentMetric.covered, currentMetric.total, threshold)) {
        failures.push({ ...observation, code: "ENFORCE_THRESHOLD_NOT_MET" });
      }
    }
    const status = failures.length > 0 ? "FAIL" : scopePolicy.state === "ENFORCE" ? "PASS" : "OBSERVE";
    return { status, scope, failures, observations, assessments: [{ scope, state: scopePolicy.state, status, failures }], diagnostics: [] };
  }

  const assessments = [];
  const failures = [];
  const observations = [];
  const hasEnforcedRiskDomain = Object.entries(scopePolicy.domains)
    .some(([domain, entry]) => domain !== COVERAGE_UNCLASSIFIED_RISK_DOMAIN && entry.state === "ENFORCE");
  let hasUnclassifiedFiles = false;
  for (const [domain, entry] of Object.entries(scopePolicy.domains)) {
    const family = COVERAGE_RISK_FAMILIES[domain];
    const thresholds = Object.entries(family.minimum).filter(([, value]) => value !== null);
    if (domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN || thresholds.length === 0) {
      const currentDomain = current?.riskDomains?.[domain];
      if (domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN) {
        if (!currentDomain || currentDomain.files === 0) {
          assessments.push({ domain, state: entry.state, status: "OBSERVE", reason: "NO_UNCLASSIFIED_FILES" });
          continue;
        }
        hasUnclassifiedFiles = true;
        const unclassified = {
          domain,
          state: entry.state,
          status: "NOT_MEASURED",
          reason: "RISK_CLASSIFICATION_REQUIRED",
          files: currentDomain.files,
        };
        assessments.push(unclassified);
        if (hasEnforcedRiskDomain) {
          failures.push({ ...unclassified, code: "ENFORCE_CLASSIFICATION_UNQUALIFIED" });
        }
        continue;
      }
      assessments.push({ domain, state: entry.state, status: "OBSERVE", reason: "NO_UNIFORM_THRESHOLD" });
      continue;
    }
    const currentDomain = current?.riskDomains?.[domain];
    if (!currentDomain) {
      const missing = { domain, state: entry.state, status: "NOT_MEASURED", reason: "DOMAIN_NOT_IN_REPORT" };
      assessments.push(missing);
      if (entry.state === "ENFORCE") failures.push({ ...missing, code: "ENFORCE_DOMAIN_NOT_MEASURED" });
      continue;
    }
    const domainFailures = [];
    for (const [metric, threshold] of thresholds) {
      try {
        const ratio = coverageMetricRatio(currentDomain.metrics?.[metric], `${domain}.${metric}`);
        const pct = ratio * 100;
        const observation = { domain, metric, covered: currentDomain.metrics[metric].covered, total: currentDomain.metrics[metric].total, current: pct, target: threshold, gapPp: Number((pct - threshold).toFixed(2)), state: entry.state };
        observations.push(observation);
        if (!thresholdReached(currentDomain.metrics[metric].covered, currentDomain.metrics[metric].total, threshold)) domainFailures.push({ ...observation, code: entry.state === "ENFORCE" ? "ENFORCE_THRESHOLD_NOT_MET" : "OBSERVE_THRESHOLD_NOT_MET" });
      } catch (error) {
        domainFailures.push({ domain, metric, state: entry.state, code: entry.state === "ENFORCE" ? "ENFORCE_METRIC_NOT_MEASURED" : "OBSERVE_METRIC_NOT_MEASURED", reason: error instanceof Error ? error.message : String(error) });
      }
    }
    const status = entry.state === "ENFORCE" && domainFailures.length > 0 ? "FAIL" : entry.state === "ENFORCE" ? "PASS" : "OBSERVE";
    assessments.push({ domain, state: entry.state, status, failures: domainFailures });
    if (entry.state === "ENFORCE") failures.push(...domainFailures);
  }
  const enforceAssessments = assessments.filter(({ state }) => state === "ENFORCE");
  const status = failures.length > 0
    ? "FAIL"
    : hasUnclassifiedFiles
      ? "NOT_MEASURED"
    : enforceAssessments.length > 0 && enforceAssessments.every(({ status: domainStatus }) => domainStatus === "PASS")
      ? "PASS"
      : assessments.some(({ status: domainStatus }) => ["OBSERVE", "PASS"].includes(domainStatus))
        ? "OBSERVE"
        : "NOT_MEASURED";
  return { status, scope, failures, observations, assessments, diagnostics: [] };
}

\n