import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { COVERAGE_GRACE, COVERAGE_METRICS } from "./coverage-policy-config.mjs";
import { getCoverageScope, normalizeMetricRecord } from "./coverage-policy-classification.mjs";

export function loadCoverageSummary(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

export function loadCoverageBaseline(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

export function validateBaseline(baseline, { scope = "web" } = {}) {
  const scopeConfig = getCoverageScope(scope);
  if (!baseline || baseline.schemaVersion !== 1) {
    throw new Error("Coverage baseline is malformed: unsupported schemaVersion.");
  }
  if (!baseline.sourceCommit || !/^[0-9a-f]{40}$/i.test(baseline.sourceCommit)) {
    throw new Error("Coverage baseline is malformed: sourceCommit must be a full Git SHA.");
  }
  if (baseline.scopeFingerprint !== scopeConfig.fingerprint) {
    throw new Error("Coverage baseline is stale: its scope fingerprint no longer matches the policy.");
  }
  for (const metric of COVERAGE_METRICS) normalizeMetricRecord(baseline.metrics?.[metric], metric);
  for (const [domain, entry] of Object.entries(baseline.domains ?? {})) {
    if (!Object.hasOwn(scopeConfig.domains, domain)) {
      throw new Error(`Coverage baseline is malformed: unexpected domain ${domain}.`);
    }
    if (!Array.isArray(entry.patterns) || entry.patterns.length === 0) {
      throw new Error(`Coverage baseline is malformed: domain ${domain} has no patterns.`);
    }
    if (JSON.stringify(entry.patterns) !== JSON.stringify(scopeConfig.domains[domain])) {
      throw new Error(`Coverage baseline is stale: domain ${domain} patterns no longer match the policy.`);
    }
    for (const metric of COVERAGE_METRICS) normalizeMetricRecord(entry.metrics?.[metric], `${domain}.${metric}`);
  }
  for (const domain of Object.keys(scopeConfig.domains)) {
    if (!baseline.domains?.[domain]) throw new Error(`Coverage baseline is malformed: missing domain ${domain}.`);
  }
  return baseline;
}

export function assertBaselineFresh(baseline, { currentCommit = null, scope = "web" } = {}) {
  validateBaseline(baseline, { scope });
  const head = currentCommit ?? execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  try {
    execFileSync(gitExecutable(), ["cat-file", "-e", `${baseline.sourceCommit}^{commit}`], { stdio: "ignore" });
    execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", baseline.sourceCommit, head], { stdio: "ignore" });
  } catch {
    throw new Error(`Coverage baseline is stale: ${baseline.sourceCommit} is not an ancestor of ${head}.`);
  }
  return head;
}

export function compareMetric(current, baseline, scope, metric) {
  const currentRatio = current.covered / current.total;
  const baselineRatio = baseline.covered / baseline.total;
  if (currentRatio >= baselineRatio) return null;

  const drop = (baselineRatio - currentRatio) * 100;
  const configuredTolerance = COVERAGE_GRACE[scope];
  const unitPercentage = 100 / baseline.total;
  const allowedDrop = Math.max(configuredTolerance, unitPercentage);
  const result = {
    scope,
    metric,
    baseline: baselineRatio * 100,
    current: currentRatio * 100,
    drop,
    allowed: allowedDrop,
  };

  return drop <= allowedDrop + 1e-9
    ? { kind: "grace", ...result }
    : { kind: "failure", ...result };
}

export function compareScope(currentMetrics, baselineMetrics, scope) {
  return COVERAGE_METRICS.flatMap((metric) => {
    const result = compareMetric(currentMetrics[metric], baselineMetrics[metric], scope, metric);
    return result ? [result] : [];
  });
}

export function compareCoverage(current, baseline) {
  for (const metric of COVERAGE_METRICS) {
    if (!current.metrics[metric] || !baseline.metrics[metric]) {
      throw new Error(`Coverage metric is missing: global.${metric}.`);
    }
  }
  const regressions = [...compareScope(current.metrics, baseline.metrics, "global")];
  const missingDomains = [];
  for (const [domain, baselineDomain] of Object.entries(baseline.domains ?? {})) {
    const currentDomain = current.domains[domain];
    if (!currentDomain) {
      missingDomains.push(domain);
      continue;
    }
    for (const metric of COVERAGE_METRICS) {
      if (!currentDomain.metrics[metric] || !baselineDomain.metrics[metric]) {
        throw new Error(`Coverage metric is missing: ${domain}.${metric}.`);
      }
    }
    regressions.push(...compareScope(currentDomain.metrics, baselineDomain.metrics, domain));
  }
  const grace = regressions.filter(({ kind }) => kind === "grace");
  const failures = regressions.filter(({ kind }) => kind === "failure");
  return {
    status: failures.length > 0
      ? "INFORMATIVE_REGRESSION"
      : missingDomains.length > 0
        ? "NOT_MEASURED"
      : grace.length > 0
        ? "PASS_WITH_GRACE"
        : "PASS",
    failures,
    grace,
    ...(missingDomains.length > 0 ? { missingDomains } : {}),
  };
}

export function formatCoverageGrace(entry) {
  return [
    `COVERAGE_GRACE ${entry.scope}.${entry.metric}:`,
    `baseline=${entry.baseline.toFixed(2)}`,
    `current=${entry.current.toFixed(2)}`,
    `drop=${entry.drop.toFixed(2)}pp`,
    `allowed=${entry.allowed.toFixed(2)}pp`,
  ].join("\n");
}

export function getDefaultCoveragePaths(repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), scope = "web") {
  const scopeConfig = getCoverageScope(scope);
  return {
    summary: path.join(repositoryRoot, scopeConfig.root, "coverage", "coverage-summary.json"),
    lcov: path.join(repositoryRoot, scopeConfig.root, "coverage", "lcov.info"),
    baseline: path.join(repositoryRoot, "scripts", "checks", scope === "mobile" ? "coverage-mobile-baseline.json" : "coverage-baseline.json"),
  };
}

\n