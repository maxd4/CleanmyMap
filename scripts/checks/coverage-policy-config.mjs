import { COVERAGE_ENFORCEMENT_SUSPENDED } from "./coverage-enforcement-state.mjs";
export { COVERAGE_ENFORCEMENT_SUSPENDED };

export const COVERAGE_METRICS = Object.freeze([
  "statements",
  "branches",
  "functions",
  "lines",
]);

export function coverageMetricRatio(metric, label) {
  if (!metric || !Number.isInteger(metric.covered) || !Number.isInteger(metric.total) || metric.total <= 0 || metric.covered < 0 || metric.covered > metric.total) {
    throw new Error(`Coverage metric is incomplete: ${label}.`);
  }
  return metric.covered / metric.total;
}

export function thresholdReached(covered, total, threshold) {
  return covered * 100 >= threshold * total;
}

export const COVERAGE_GRACE = Object.freeze({
  global: 0.25,
  "auth-authz": 0.25,
  actions: 0.75,
  formalities: 0.75,
  "route-calculs": 0.75,
  persistence: 0.75,
});

// A bounded candidate-file allowance applies once to each nominal metric;
// it is not stacked with historical regression grace values.
export const COVERAGE_PER_FILE_TOLERANCE_PP = 5;

// Per-file targets apply to the exact runtime diff at publication time;
// historical aggregates remain governed by their existing policy state.
export const COVERAGE_RISK_FAMILIES = Object.freeze({
  security: Object.freeze({
    minimum: Object.freeze({ statements: 90, lines: 90, branches: 80, functions: 90 }),
    target: Object.freeze({ statements: 90, lines: 90, branches: 80, functions: 90 }),
  }),
  business: Object.freeze({
    minimum: Object.freeze({ statements: 80, lines: 80, branches: 70, functions: 80 }),
    target: Object.freeze({ statements: 80, lines: 80, branches: 70, functions: 80 }),
  }),
  "api-persistence": Object.freeze({
    minimum: Object.freeze({ statements: 80, lines: 80, branches: 70, functions: 80 }),
    target: Object.freeze({ statements: 80, lines: 80, branches: 70, functions: 80 }),
  }),
  "ui-presentational": Object.freeze({
    minimum: Object.freeze({ statements: 70, lines: 70, branches: 70, functions: 70 }),
    target: Object.freeze({ statements: 70, lines: 70, branches: 70, functions: 70 }),
  }),
  "new-code-non-critical": Object.freeze({
    minimum: Object.freeze({ statements: 70, lines: 70, branches: 70, functions: 70 }),
    target: Object.freeze({ statements: 70, lines: 70, branches: 70, functions: 70 }),
  }),
  unclassified: Object.freeze({
    minimum: Object.freeze({ statements: 70, lines: 70, branches: 70, functions: 70 }),
    target: Object.freeze({ statements: 70, lines: 70, branches: 70, functions: 70 }),
  }),
});

export const NODE_PYTHON_RISK_FAMILIES = Object.freeze({
  "security-authz-integrity": Object.freeze({
    label: "Sécurité, AuthZ, intégrité des données et preuves",
    minimum: Object.freeze({ statements: 90, lines: 90, branches: 80, functions: 90 }),
    target: Object.freeze({ statements: 90, lines: 90, branches: 80, functions: 90 }),
  }),
  "ci-migrations-publication": Object.freeze({
    label: "CI, migrations, publication et gates critiques",
    minimum: Object.freeze({ statements: 90, lines: 90, branches: 80, functions: 90 }),
    target: Object.freeze({ statements: 90, lines: 90, branches: 80, functions: 90 }),
  }),
  "business-api-persistence": Object.freeze({
    label: "Métier, API et persistance",
    minimum: Object.freeze({ statements: 80, lines: 80, branches: 70, functions: 80 }),
    target: Object.freeze({ statements: 80, lines: 80, branches: 70, functions: 80 }),
  }),
  "other-node-python": Object.freeze({
    label: "Autres modules Node et Python",
    minimum: Object.freeze({ statements: 80, lines: 80, branches: 75, functions: 80 }),
    target: Object.freeze({ statements: 80, lines: 80, branches: 75, functions: 80 }),
  }),
  "ui-presentational": Object.freeze({
    label: "UI présentative",
    minimum: Object.freeze({ statements: 70, lines: 70, branches: 70, functions: 70 }),
    target: Object.freeze({ statements: 70, lines: 70, branches: 70, functions: 70 }),
  }),
});

export const PYTHON_MEASURABLE_METRICS = Object.freeze(["lines", "branches"]);

export function getApplicableCoverageMetrics(scope = "web") {
  if (scope === "python") return PYTHON_MEASURABLE_METRICS;
  return COVERAGE_METRICS;
}

export const COVERAGE_ENFORCEMENT_SCHEMA_VERSION = 2;


export const WEB_CANDIDATE_FILES_ACTIVATION = Object.freeze({
  version: 1,
  sourceCommit: "c7d81741f215927e1d620555498738552a3ae510",
});
export const MOBILE_COVERAGE_ACTIVATION = Object.freeze({
  version: 1,
  sourceCommit: "27d3d7554359aa1d6e93c777c456ac5916a4fefb",
});

export function observePolicyEntry() {
  return Object.freeze({ state: "OBSERVE", policyVersion: COVERAGE_ENFORCEMENT_SCHEMA_VERSION, activation: null });
}

export const COVERAGE_CHANGED_LINE_POLICY = Object.freeze({
  policyVersion: COVERAGE_ENFORCEMENT_SCHEMA_VERSION,
  state: "OBSERVE",
  targets: Object.freeze({ critical: 90, nonCritical: 80 }),
  uiPresentationalTarget: null,
});

export function createCoverageEnforcementPolicy(suspended) {
  return Object.freeze({
    schemaVersion: COVERAGE_ENFORCEMENT_SCHEMA_VERSION,
    policyVersion: COVERAGE_ENFORCEMENT_SCHEMA_VERSION,
    suspension: Object.freeze({
      active: suspended,
      since: "2026-11-29",
      reason: suspended
        ? "User instruction: suspend mandatory coverage enforcement for all repository lots until further notice."
        : "Repository-wide coverage enforcement is active.",
    }),
    scopes: Object.freeze({
      web: Object.freeze({
        kind: "risk-domains",
        domains: Object.freeze(Object.fromEntries(
          Object.keys(COVERAGE_RISK_FAMILIES).map((domain) => [domain, observePolicyEntry()]),
        )),
        historical: observePolicyEntry(),
        changedLines: COVERAGE_CHANGED_LINE_POLICY,
        candidateFiles: Object.freeze({
          state: suspended ? "OBSERVE" : "ENFORCE",
          policyVersion: COVERAGE_ENFORCEMENT_SCHEMA_VERSION,
          activation: suspended ? null : WEB_CANDIDATE_FILES_ACTIVATION,
        }),
      }),
      // Numeric targets remain unchanged and reports remain observable; the
      // repository-wide suspension disables their publication enforcement.
      mobile: Object.freeze({
        kind: "global-metrics",
        minimum: Object.freeze({ statements: 80, branches: 80, functions: 80, lines: 80 }),
        state: suspended ? "OBSERVE" : "ENFORCE",
        policyVersion: COVERAGE_ENFORCEMENT_SCHEMA_VERSION,
        activation: suspended ? null : MOBILE_COVERAGE_ACTIVATION,
      }),
      node: Object.freeze({
        kind: "external-report",
        reportPath: "scripts/coverage/coverage-summary.json",
        reportFormat: "lcov",
        minimum: null,
        ...observePolicyEntry(),
      }),
      python: Object.freeze({
        kind: "external-report",
        reportPath: "maintenance/python/coverage.xml",
        reportFormat: "cobertura",
        minimum: null,
        ...observePolicyEntry(),
      }),
    }),
  });
}

export const COVERAGE_ENFORCEMENT_POLICY = createCoverageEnforcementPolicy(COVERAGE_ENFORCEMENT_SUSPENDED);

// The first matching rule owns a file. A file may match more than one rule for
// compatibility reasons (for example, an account API route), but risk metrics
// are aggregated through this primary selection exactly once per file.
