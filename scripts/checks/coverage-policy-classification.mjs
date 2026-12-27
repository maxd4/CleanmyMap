import { normalizeCoverageSourcePath, normalizeCoverageSummarySources } from "./coverage-source-paths.mjs";
import { classifyRepositoryFile } from "./quality-scope.mjs";
import { COVERAGE_CHANGED_LINE_POLICY, COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_SCHEMA_VERSION, COVERAGE_METRICS, COVERAGE_PER_FILE_TOLERANCE_PP, COVERAGE_RISK_FAMILIES, NODE_PYTHON_RISK_FAMILIES, coverageMetricRatio, getApplicableCoverageMetrics, thresholdReached } from "./coverage-policy-config.mjs";
import { COVERAGE_DOMAINS, COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT, COVERAGE_RISK_CLASSIFICATION_REQUIRED_REASONS, COVERAGE_RISK_CLASSIFICATION_RULES, COVERAGE_SCOPES, COVERAGE_UNCLASSIFIED_RISK_DOMAIN, NODE_RISK_CLASSIFICATION_RULES, PYTHON_RISK_CLASSIFICATION_RULES, TYPE_ONLY_COVERAGE_PATHS } from "./coverage-policy-rules.mjs";

export function getCoverageScope(scope = "web") {
  const config = COVERAGE_SCOPES[scope];
  if (!config) throw new Error(`Unknown coverage scope: ${scope}.`);
  return config;
}

export function getEnforcementScope(scope, policy) {
  const entry = policy?.scopes?.[scope];
  if (!entry) throw new Error(`Coverage enforcement policy has no scope: ${scope}.`);
  return entry;
}

export function validatePolicyEntry(entry, label, { requireActivation = true } = {}) {
  if (!entry || !["OBSERVE", "ENFORCE"].includes(entry.state)) {
    throw new Error(`Coverage enforcement policy is invalid: ${label}.state must be OBSERVE or ENFORCE.`);
  }
  if (!Number.isInteger(entry.policyVersion) || entry.policyVersion < 1) {
    throw new Error(`Coverage enforcement policy is invalid: ${label}.policyVersion is required.`);
  }
  if (entry.state !== "ENFORCE") return entry;
  if (requireActivation && !entry.activation) {
    throw new Error(`Coverage enforcement policy is invalid: ${label} has no explicit activation.`);
  }
  if (entry.activation) {
    if (!Number.isInteger(entry.activation.version) || entry.activation.version < 1) {
      throw new Error(`Coverage enforcement policy is invalid: ${label}.activation.version is required.`);
    }
    if (!/^[0-9a-f]{40}$/i.test(entry.activation.sourceCommit ?? "")) {
      throw new Error(`Coverage enforcement policy is invalid: ${label}.activation.sourceCommit must be a full Git SHA.`);
    }
  }
  return entry;
}

export function validateMinimums(minimum, label) {
  if (!minimum || typeof minimum !== "object") {
    throw new Error(`Coverage enforcement policy is invalid: ${label} has no implemented numeric threshold.`);
  }
  const entries = Object.entries(minimum);
  if (entries.length === 0) {
    throw new Error(`Coverage enforcement policy is invalid: ${label} has no implemented numeric threshold.`);
  }
  for (const [metric, threshold] of entries) {
    if (!COVERAGE_METRICS.includes(metric) || !Number.isInteger(threshold) || threshold < 0 || threshold > 100) {
      throw new Error(`Coverage enforcement policy is invalid: ${label}.${metric} must be a percentage between 0 and 100.`);
    }
  }
  return minimum;
}

export function validateChangedLineTargets(targets, label) {
  if (!targets || typeof targets !== "object") {
    throw new Error(`Coverage enforcement policy is invalid: ${label} has no implemented numeric threshold.`);
  }
  for (const key of ["critical", "nonCritical"]) {
    if (!Number.isInteger(targets[key]) || targets[key] < 0 || targets[key] > 100) {
      throw new Error(`Coverage enforcement policy is invalid: ${label}.targets.${key} must be a percentage between 0 and 100.`);
    }
  }
  return targets;
}

export function validateCoverageEnforcementPolicy(policy = COVERAGE_ENFORCEMENT_POLICY) {
  if (!policy || policy.schemaVersion !== COVERAGE_ENFORCEMENT_SCHEMA_VERSION) {
    throw new Error("Coverage enforcement policy is malformed: unsupported schemaVersion.");
  }
  if (policy.policyVersion !== COVERAGE_ENFORCEMENT_SCHEMA_VERSION) {
    throw new Error("Coverage enforcement policy is malformed: unsupported policyVersion.");
  }

  const web = getEnforcementScope("web", policy);
  if (web.kind !== "risk-domains" || !web.domains || typeof web.domains !== "object") {
    throw new Error("Coverage enforcement policy is malformed: web risk domains are missing.");
  }
  for (const domain of Object.keys(COVERAGE_RISK_FAMILIES)) {
    const entry = web.domains[domain];
    if (!entry) throw new Error(`Coverage enforcement policy is malformed: missing web domain ${domain}.`);
    const minimums = Object.values(COVERAGE_RISK_FAMILIES[domain].minimum).filter((value) => value !== null);
    validatePolicyEntry(entry, `web.${domain}`);
    if (entry.state === "ENFORCE" && minimums.length === 0) {
      throw new Error(`Coverage enforcement policy is invalid: web.${domain} has no enforceable metric.`);
    }
  }
  validatePolicyEntry(web.historical, "web.historical");
  validatePolicyEntry(web.changedLines, "web.changedLines");
  validatePolicyEntry(web.candidateFiles, "web.candidateFiles");
  if (web.historical.state === "ENFORCE") {
    throw new Error("Coverage enforcement policy is invalid: web.historical has no implemented numeric threshold.");
  }
  if (web.changedLines.state === "ENFORCE") {
    validateChangedLineTargets(web.changedLines.targets, "web.changedLines");
  }

  for (const scope of ["mobile", "node", "python"]) {
    const entry = getEnforcementScope(scope, policy);
    validatePolicyEntry(entry, scope);
    if (entry.state === "ENFORCE") {
      if (scope !== "mobile") {
        throw new Error(`Coverage enforcement policy is invalid: ${scope} ENFORCE is not implemented.`);
      }
      validateMinimums(entry.minimum, scope);
    }
  }
  return policy;
}

export function metricValue(metric, key, label) {
  const value = metric?.[key];
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid coverage metric ${label}.${key}: expected a non-negative integer.`);
  }
  return value;
}

export function normalizeCoveragePath(file, scope = "web") {
  const sourceRoot = getCoverageScope(scope).root;
  const canonical = normalizeCoverageSourcePath(file, { sourceRoot });
  return sourceRoot === "." ? canonical : canonical.slice(sourceRoot.length + 1);
}

export function normalizedSummary(summary, scope = "web") {
  const sourceRoot = getCoverageScope(scope).root;
  return normalizeCoverageSummarySources(summary, { sourceRoot });
}

export function riskMatches(normalizedPath, rules = COVERAGE_RISK_CLASSIFICATION_RULES) {
  return rules.flatMap(({ domain, patterns = [], regexes = [] }) => {
    const prefixMatches = patterns
      .filter((pattern) => normalizedPath.startsWith(pattern))
      .map((pattern) => ({ domain, pattern }));
    if (prefixMatches.length > 0) return prefixMatches;
    return regexes
      .filter((regex) => regex.test(normalizedPath))
      .map((regex) => ({ domain, pattern: regex.source }));
  });
}

export function classifyCoverageFile(file, { scope = "web" } = {}) {
  const normalizedPath = normalizeCoveragePath(file, scope);
  if (scope === "node" || scope === "python") {
    const rules = scope === "node" ? NODE_RISK_CLASSIFICATION_RULES : PYTHON_RISK_CLASSIFICATION_RULES;
    const matches = riskMatches(normalizedPath, rules);
    const primary = matches[0] ?? { domain: "other-node-python", pattern: null };
    return {
      scope,
      normalizedPath,
      domain: primary.domain,
      pattern: primary.pattern,
      attribution: primary.pattern ? "ordered-primary-prefix" : "default-runtime-fallback",
      classificationStatus: "QUALIFIED",
      qualificationReason: null,
      matches,
    };
  }
  if (scope !== "web") {
    return {
      scope,
      normalizedPath,
      domain: null,
      attribution: "scope-without-risk-families",
      matches: [],
    };
  }

  const matches = riskMatches(normalizedPath);
  const primary = matches[0] ?? { domain: COVERAGE_UNCLASSIFIED_RISK_DOMAIN, pattern: null };
  return {
    scope,
    normalizedPath,
    domain: primary.domain,
    pattern: primary.pattern,
    attribution: primary.pattern ? "ordered-primary-prefix" : "requires-risk-qualification",
    classificationStatus: primary.pattern ? "QUALIFIED" : "UNCLASSIFIED",
    qualificationReason: primary.pattern
      ? null
      : (COVERAGE_RISK_CLASSIFICATION_REQUIRED_REASONS[normalizedPath]
        ?? "No single canonical owner is proven by the current classification rules."),
    matches,
  };
}

export function normalizeMetricRecord(metric, label) {
  const total = metricValue(metric, "total", label);
  const covered = metricValue(metric, "covered", label);
  if (covered > total || total === 0) {
    throw new Error(`Invalid coverage metric ${label}: covered must be <= a positive total.`);
  }
  return { total, covered, pct: Number(((covered / total) * 100).toFixed(2)) };
}

export function aggregateRows(rows) {
  return Object.fromEntries(
    COVERAGE_METRICS.map((metric) => {
      const total = rows.reduce((sum, row) => sum + metricValue(row[metric], "total", metric), 0);
      const covered = rows.reduce((sum, row) => sum + metricValue(row[metric], "covered", metric), 0);
      if (total === 0) throw new Error(`Coverage domain has no measurable ${metric}.`);
      return [metric, { total, covered, pct: Number(((covered / total) * 100).toFixed(2)) }];
    }),
  );
}

export function aggregateRiskCoverage(summary, { scope = "web" } = {}) {
  if (!summary || typeof summary !== "object") throw new Error("Coverage summary must be an object.");
  if (scope !== "web") return {};

  const rowsByDomain = new Map();
  for (const [file, row] of Object.entries(normalizedSummary(summary, scope)).filter(([file]) => file !== "total")) {
    const { domain } = classifyCoverageFile(file, { scope });
    const rows = rowsByDomain.get(domain) ?? [];
    rows.push(row);
    rowsByDomain.set(domain, rows);
  }

  return Object.fromEntries([...rowsByDomain.entries()].map(([domain, rows]) => {
    const rule = COVERAGE_RISK_CLASSIFICATION_RULES.find((candidate) => candidate.domain === domain);
    return [domain, {
      files: rows.length,
      metrics: aggregateRows(rows),
      patterns: rule?.patterns ?? [],
      policy: COVERAGE_RISK_FAMILIES[domain],
      attribution: "primary-file-owner",
    }];
  }));
}

export function aggregateCoverage(summary, { scope = "web" } = {}) {
  if (!summary || typeof summary !== "object") throw new Error("Coverage summary must be an object.");
  const scopeConfig = getCoverageScope(scope);
  const canonical = normalizedSummary(summary, scope);
  const files = Object.entries(canonical).filter(([file]) => file !== "total");
  const total = Object.fromEntries(
    COVERAGE_METRICS.map((metric) => [metric, normalizeMetricRecord(summary.total?.[metric], metric)]),
  );
  const domains = Object.fromEntries(
    Object.entries(scopeConfig.domains).map(([domain, prefixes]) => {
      const rows = files
        .filter(([file]) => prefixes.some((prefix) => normalizeCoveragePath(file, scope).startsWith(prefix)))
        .map(([, row]) => row);
      // Historical domain views are optional in a targeted candidate report.
      // Enforced risk domains and exact changed-file thresholds are evaluated
      // separately from these compatibility aggregates.
      if (rows.length === 0) return null;
      // Some compatibility domains contain only declarative authorization
      // contracts, for which V8 has no branches or functions to observe. Keep
      // the domain out of this historical projection when any denominator is
      // absent; the primary risk-domain and per-file gates still evaluate all
      // four metrics (treating a zero denominator as not applicable).
      if (COVERAGE_METRICS.some((metric) => rows.reduce(
        (sum, row) => sum + metricValue(row[metric], "total", metric),
      0) === 0)) return null;
      return [domain, { files: rows.length, metrics: aggregateRows(rows), patterns: prefixes }];
    }).filter(Boolean),
  );
  return {
    metrics: total,
    files: files.length,
    domains,
    riskDomains: aggregateRiskCoverage(summary, { scope }),
    riskPolicyFingerprint: scopeConfig.riskPolicyFingerprint,
    enforcementPolicyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
    scope,
  };
}

export const APP_ROUTER_ENTRYPOINTS = new Set([
  "page",
  "layout",
  "loading",
  "error",
  "global-error",
  "not-found",
  "robots",
  "sitemap",
  "template",
  "default",
]);

export function isInstrumentableCoveragePath(file, { scope = "web" } = {}) {
  const normalized = normalizeCoveragePath(file, scope);
  const fullPath = scope === "web"
    ? (normalized.startsWith("apps/web/") ? normalized : `apps/web/${normalized}`)
    : scope === "mobile"
      ? (normalized.startsWith("apps/mobile/") ? normalized : `apps/mobile/${normalized}`)
      : scope === "python"
        ? (normalized.startsWith("maintenance/python/") ? normalized : `maintenance/python/${normalized}`)
        : normalized;
  const classified = classifyRepositoryFile(fullPath);
  if (classified.nature === "generated" || classified.nature === "type-declaration" || classified.nature === "test" || classified.nature === "test-support" || classified.nature === "documentation" || classified.nature === "migration") {
    return false;
  }
  if (scope === "python") {
    if (!normalized.endsWith(".py")) return false;
    if (!(normalized.startsWith("src/") || normalized.startsWith("scripts/"))) return false;
    if (normalized.startsWith("src/fixtures/") || normalized.includes("/__pycache__/")) return false;
    const basename = normalized.split("/").at(-1);
    if (basename.startsWith("test_") || basename.endsWith("_test.py")) return false;
    return true;
  }
  if (scope === "node") {
    if (!/\.(?:js|mjs|cjs|ts|mts|cts)$/.test(normalized)) return false;
    if (!(normalized.startsWith("scripts/") || normalized.startsWith("apps/web/scripts/"))) return false;
    if (/\.test\.(?:js|mjs|cjs|ts|mts|cts)$/.test(normalized) || normalized.includes("/__tests__/")) return false;
    if (normalized.startsWith("scripts/coverage/") || normalized.startsWith("apps/web/scripts/coverage/")) return false;
    return true;
  }
  if (!/\.(?:js|jsx|ts|tsx)$/.test(normalized)) return false;
  if (scope === "web") {
    if (!normalized.startsWith("src/")) return false;
    if (/\.test\.(?:js|jsx|ts|tsx)$/.test(normalized) || normalized.includes("/__tests__/")) return false;
    if (/\.d\.ts$/.test(normalized) || normalized.includes("/generated/")) return false;
    const basename = normalized.split("/").at(-1).replace(/\.[^.]+$/, "");
    if (normalized.startsWith("src/app/") && APP_ROUTER_ENTRYPOINTS.has(basename)) return false;
    if (TYPE_ONLY_COVERAGE_PATHS.includes(normalized)) return false;
    return true;
  }
  return !normalized.startsWith("vendor/")
    && !/\.test\.(?:js|jsx|ts|tsx)$/.test(normalized)
    && !normalized.includes("/__tests__/")
    && !/\.d\.ts$/.test(normalized);
}

export function evaluateCandidateFileCoverage(summary, candidateFiles, { scope = "web" } = {}) {
  if (!Array.isArray(candidateFiles)) throw new Error("Candidate coverage files must be derived from the Git diff.");
  const canonicalSummary = normalizedSummary(summary ?? {}, scope);
  const selected = [...new Set(candidateFiles.map((file) => normalizeCoveragePath(file, scope))) ]
    .filter((file) => isInstrumentableCoveragePath(file, { scope }))
    .sort((a, b) => a.localeCompare(b, "en"));
  const scopeRoot = getCoverageScope(scope).root;
  const families = scope === "node" || scope === "python"
    ? NODE_PYTHON_RISK_FAMILIES
    : COVERAGE_RISK_FAMILIES;
  const applicableMetrics = getApplicableCoverageMetrics(scope);
  const assessments = [];
  for (const file of selected) {
    const canonicalFile = scopeRoot === "." ? file : `${scopeRoot}/${file}`;
    const row = canonicalSummary[canonicalFile];
    const classification = classifyCoverageFile(file, { scope });
    const minimum = scope === "mobile"
      ? COVERAGE_ENFORCEMENT_POLICY.scopes.mobile.minimum
      : classification.domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN
        ? families["new-code-non-critical"].minimum
        : families[classification.domain]?.minimum;
    if (!row || !minimum) {
      assessments.push({ file, domain: classification.domain, status: "NOT_MEASURED", reason: !row ? "FILE_MISSING_FROM_REPORT" : "RISK_POLICY_MISSING" });
      continue;
    }
    const failures = [];
    const metrics = {};
    const toleratedMetrics = [];
    for (const metric of COVERAGE_METRICS) {
      if (!applicableMetrics.includes(metric)) {
        metrics[metric] = { status: "NOT_MEASURED", reason: scope === "python" ? "COBERTURA_METRIC_NOT_PUBLISHED" : "METRIC_NOT_APPLICABLE" };
        continue;
      }
      const record = row[metric];
      const threshold = minimum[metric];
      if (threshold === null || threshold === undefined) {
        failures.push({ metric, code: "THRESHOLD_MISSING" });
        continue;
      }
      try {
        const ratio = record?.total === 0 && record?.covered === 0
          ? 1
          : coverageMetricRatio(record, `${file}.${metric}`);
        const pct = ratio * 100;
        const acceptedFloor = Math.max(0, threshold - COVERAGE_PER_FILE_TOLERANCE_PP);
        metrics[metric] = { covered: record.covered, total: record.total, pct, nominalTarget: threshold, acceptedFloor };
        if (!thresholdReached(record.covered, record.total, acceptedFloor)) {
          failures.push({ metric, covered: record.covered, total: record.total, current: pct, target: threshold, acceptedFloor, code: "TOLERANCE_EXCEEDED" });
        } else if (!thresholdReached(record.covered, record.total, threshold)) {
          toleratedMetrics.push({ metric, current: pct, target: threshold, acceptedFloor });
        }
      } catch (error) {
        failures.push({ metric, code: "METRIC_NOT_MEASURED", reason: error instanceof Error ? error.message : String(error) });
      }
    }
    assessments.push({
      file,
      domain: classification.domain,
      status: failures.length ? "FAIL" : toleratedMetrics.length ? "PASS_WITH_TOLERANCE" : "PASS",
      metrics,
      toleratedMetrics,
      failures,
    });
  }
  const failures = assessments.filter(({ status }) => status !== "PASS" && status !== "PASS_WITH_TOLERANCE");
  const hasToleratedFiles = assessments.some(({ status }) => status === "PASS_WITH_TOLERANCE");
  return { status: failures.length ? "FAIL" : hasToleratedFiles ? "PASS_WITH_TOLERANCE" : "PASS", scope, files: selected, assessments, failures };
}

\n