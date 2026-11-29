import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

import {
  COVERAGE_GRACE,
  COVERAGE_CHANGED_LINE_POLICY,
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_METRICS,
  COVERAGE_PER_FILE_TOLERANCE_PP,
  COVERAGE_RISK_FAMILIES,
  COVERAGE_RISK_POLICY_FINGERPRINT,
  COVERAGE_SCOPE_FINGERPRINT,
  COVERAGE_UNCLASSIFIED_RISK_DOMAIN,
  MOBILE_COVERAGE_SCOPE_FINGERPRINT,
  aggregateRiskCoverage,
  aggregateCoverage,
  classifyCoverageFile,
  compareCoverage,
  changedLineTarget,
  evaluateCoveragePolicy,
  evaluateCandidateFileCoverage,
  getChangedInstrumentableCoverageFiles,
  formatCoverageGrace,
  measureChangedLineCoverage,
  parseChangedLinesFromDiff,
  validateCoverageEnforcementPolicy,
  validateBaseline,
} from "./coverage-policy.mjs";
import { runCoverageCheck } from "./check-coverage.mjs";

function metric(covered, total = 100) {
  return { total, covered, pct: Number(((covered / total) * 100).toFixed(2)) };
}

test("le périmètre Web instrumentable vient du diff réel entre commits", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-diff-"));
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    fs.mkdirSync(path.join(root, "apps", "web", "src", "lib", "actions"), { recursive: true });
    fs.writeFileSync(path.join(root, "apps", "web", "src", "lib", "actions", "source.ts"), "export const value = 1;\n", "utf8");
    git(["init", "--quiet"]);
    git(["config", "user.email", "coverage@example.invalid"]);
    git(["config", "user.name", "Coverage Test"]);
    git(["add", "."]);
    git(["commit", "--quiet", "-m", "base"]);
    const baseRef = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(root, "apps", "web", "src", "lib", "actions", "source.ts"), "export const value = 2;\n", "utf8");
    git(["commit", "--quiet", "-am", "runtime edit"]);
    const currentRef = git(["rev-parse", "HEAD"]);
    assert.deepEqual(getChangedInstrumentableCoverageFiles({ repositoryRoot: root, baseRef, currentRef }), ["src/lib/actions/source.ts"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function summary(overrides = {}) {
  const total = Object.fromEntries(COVERAGE_METRICS.map((name) => [name, metric(80)]));
  const row = () => ({
    statements: metric(80),
    branches: metric(80),
    functions: metric(80),
    lines: metric(80),
  });
  return {
    total: { ...total, ...overrides.total },
    "C:\\repo\\apps\\web\\src\\lib\\auth\\auth.ts": row(),
    "C:\\repo\\apps\\web\\src\\lib\\actions\\actions.ts": row(),
    "C:\\repo\\apps\\web\\src\\app\\api\\actions\\[actionId]\\formalities\\route.ts": row(),
    "C:\\repo\\apps\\web\\src\\lib\\route\\route.ts": row(),
    "C:\\repo\\apps\\web\\src\\lib\\supabase\\client.ts": row(),
  };
}

function baselineFrom(current) {
  return {
    schemaVersion: 1,
    sourceCommit: "a".repeat(40),
    scopeFingerprint: COVERAGE_SCOPE_FINGERPRINT,
    metrics: structuredClone(current.metrics),
    domains: Object.fromEntries(
      Object.entries(current.domains).map(([name, entry]) => [name, {
        patterns: entry.patterns,
        metrics: structuredClone(entry.metrics),
      }]),
    ),
  };
}

function coverageFixture({ global = {}, domains = {} } = {}) {
  const makeMetrics = (overrides) => Object.fromEntries(
    COVERAGE_METRICS.map((name) => {
      const override = overrides[name] ?? {};
      return [name, metric(override.covered ?? 800, override.total ?? 1000)];
    }),
  );
  return {
    metrics: makeMetrics(global),
    domains: Object.fromEntries(
      Object.keys(COVERAGE_GRACE)
        .filter((scope) => scope !== "global")
        .map((scope) => [scope, { metrics: makeMetrics(domains[scope] ?? {}) }]),
    ),
  };
}

function enforcedPolicy(domain = "security") {
  const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  policy.scopes.web.domains[domain] = {
    state: "ENFORCE",
    policyVersion: 1,
    activation: { version: 1, sourceCommit: "a".repeat(40) },
  };
  return policy;
}

function enforcedMobilePolicy({ minimum = { lines: 80 } } = {}) {
  const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  policy.scopes.mobile = {
    ...policy.scopes.mobile,
    state: "ENFORCE",
    minimum,
    policyVersion: 1,
    activation: { version: 1, sourceCommit: "a".repeat(40) },
  };
  return policy;
}

function setSummaryRowMetric(summaryValue, file, metricName, covered, total = 100) {
  summaryValue[file][metricName] = metric(covered, total);
}

test("baseline exacte => PASS", () => {
  const current = aggregateCoverage(summary());
  const baseline = baselineFrom(current);
  assert.deepEqual(compareCoverage(current, baseline), { status: "PASS", failures: [], grace: [] });
});

test("un rapport ciblé évalue les fichiers candidats sans inventer les domaines historiques absents", () => {
  const candidateFile = "C:\\repo\\apps\\web\\src\\components\\pilotage\\enterprise-organization-workspace.tsx";
  const candidateSummary = {
    total: Object.fromEntries(COVERAGE_METRICS.map((name) => [name, metric(95)])),
    [candidateFile]: {
      statements: metric(95),
      branches: metric(82),
      functions: metric(95),
      lines: metric(100),
    },
  };
  const current = aggregateCoverage(candidateSummary);
  assert.deepEqual(current.domains, {});
  assert.equal(evaluateCandidateFileCoverage(candidateSummary, [candidateFile]).status, "PASS");

  const historicalBaseline = baselineFrom(aggregateCoverage(summary()));
  const comparison = compareCoverage(current, historicalBaseline);
  assert.equal(comparison.status, "NOT_MEASURED");
  assert.deepEqual(comparison.missingDomains, Object.keys(historicalBaseline.domains));
});

test("JSON summary readers reject duplicate repository-relative identities", () => {
  const file = "C:\\repo\\apps\\web\\src\\lib\\actions\\feature.ts";
  const row = Object.fromEntries(COVERAGE_METRICS.map((name) => [name, metric(100)]));
  const summaryValue = {
    total: row,
    "src/lib/actions/feature.ts": row,
    [file]: row,
  };
  assert.throws(() => aggregateCoverage(summaryValue), /collide after normalization/);
  assert.throws(() => evaluateCandidateFileCoverage(summaryValue, ["src/lib/actions/feature.ts"]), /collide after normalization/);
});

test("le gate candidat ciblé applique toujours les quatre seuils au diff exact", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-candidate-"));
  const candidateFile = "src/components/pilotage/enterprise-organization-workspace.tsx";
  const absoluteFile = path.join(root, "apps", "web", candidateFile);
  const summaryPath = path.join(root, "coverage-summary.json");
  const lcovPath = path.join(root, "lcov.info");
  try {
    fs.mkdirSync(path.dirname(absoluteFile), { recursive: true });
    fs.mkdirSync(path.join(root, "apps", "web"), { recursive: true });
    fs.writeFileSync(absoluteFile, "export const component = true;\n", "utf8");
    fs.writeFileSync(lcovPath, "", "utf8");
    const fileRow = (branchCoverage) => ({
      statements: metric(95),
      branches: metric(branchCoverage),
      functions: metric(95),
      lines: metric(100),
    });
    const run = (branchCoverage) => {
      fs.writeFileSync(summaryPath, JSON.stringify({
        total: Object.fromEntries(COVERAGE_METRICS.map((name) => [name, metric(95)])),
        [absoluteFile]: fileRow(branchCoverage),
      }), "utf8");
      return runCoverageCheck({
        repositoryRoot: root,
        paths: { summary: summaryPath, lcov: lcovPath, baseline: path.join(root, "missing-baseline.json") },
        candidateFiles: [candidateFile],
        candidateFilesRequired: true,
        enforcementPolicy: (() => {
          const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
          policy.scopes.web.candidateFiles.state = "ENFORCE";
          policy.scopes.web.candidateFiles.activation = { version: 1, sourceCommit: "a".repeat(40) };
          return policy;
        })(),
        setProcessExitCode: false,
      });
    };

    assert.equal(run(82).enforcementStatus, "PASS");
    assert.equal(run(65).enforcementStatus, "PASS");
    assert.equal(run(64).enforcementStatus, "FAIL");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("la marge par fichier est explicite, bornée à cinq points et indépendante des marges de régression", () => {
  assert.equal(COVERAGE_PER_FILE_TOLERANCE_PP, 5);
  assert.equal(COVERAGE_GRACE.actions, 0.75);
  const file = "C:\\repo\\apps\\web\\src\\components\\pilotage\\enterprise-organization-workspace.tsx";
  const summaryValue = {
    [file]: { statements: metric(75), branches: metric(65), functions: metric(75), lines: metric(75) },
  };
  const tolerated = evaluateCandidateFileCoverage(summaryValue, [file]);
  assert.equal(tolerated.status, "PASS_WITH_TOLERANCE");
  assert.deepEqual(tolerated.assessments[0].toleratedMetrics.map(({ metric: name }) => name).sort(), COVERAGE_METRICS.slice().sort());
  assert.ok(tolerated.assessments[0].toleratedMetrics.every(({ metric: name, acceptedFloor }) => {
    const nominal = name === "branches" ? 70 : 80;
    return acceptedFloor === nominal - COVERAGE_PER_FILE_TOLERANCE_PP;
  }));

  summaryValue[file].branches = metric(64);
  const exceeded = evaluateCandidateFileCoverage(summaryValue, [file]);
  assert.equal(exceeded.status, "FAIL");
  assert.ok(exceeded.failures[0].failures.some(({ metric: name, code }) => name === "branches" && code === "TOLERANCE_EXCEEDED"));
});

test("amélioration => PASS", () => {
  const current = coverageFixture();
  const baseline = coverageFixture({ global: { lines: { covered: 799 } } });
  assert.equal(compareCoverage(current, baseline).status, "PASS");
});

test("baisse globale de 0.10 pp => PASS_WITH_GRACE et reporting explicite", () => {
  const current = coverageFixture({ global: { lines: { covered: 799 } } });
  const baseline = coverageFixture();
  const comparison = compareCoverage(current, baseline);
  assert.equal(comparison.status, "PASS_WITH_GRACE");
  assert.deepEqual(comparison.failures, []);
  assert.match(formatCoverageGrace(comparison.grace[0]), /COVERAGE_GRACE global\.lines:/);
  assert.match(formatCoverageGrace(comparison.grace[0]), /drop=0\.10pp/);
  assert.match(formatCoverageGrace(comparison.grace[0]), /allowed=0\.25pp/);
});

test("baisse globale au-delà de 0.25 pp => régression informative", () => {
  const current = coverageFixture({ global: { lines: { covered: 797 } } });
  const baseline = coverageFixture();
  const comparison = compareCoverage(current, baseline);
  assert.equal(comparison.status, "INFORMATIVE_REGRESSION");
  assert.ok(comparison.failures.some((failure) => failure.scope === "global" && failure.metric === "lines"));
});

test("petite baisse domaine => PASS_WITH_GRACE", () => {
  const current = coverageFixture({ domains: { actions: { lines: { covered: 799 } } } });
  const comparison = compareCoverage(current, coverageFixture());
  assert.equal(comparison.status, "PASS_WITH_GRACE");
  assert.ok(comparison.grace.some((entry) => entry.scope === "actions" && entry.metric === "lines"));
});

test("baisse domaine au-delà de l'enveloppe => régression informative", () => {
  const current = coverageFixture({ domains: { actions: { lines: { covered: 792 } } } });
  const comparison = compareCoverage(current, coverageFixture());
  assert.equal(comparison.status, "INFORMATIVE_REGRESSION");
  assert.ok(comparison.failures.some((failure) => failure.scope === "actions" && failure.metric === "lines"));
});

test("un petit domaine tolère une unité mesurée", () => {
  const baseline = coverageFixture({ domains: { persistence: { lines: { covered: 80, total: 100 } } } });
  const current = coverageFixture({ domains: { persistence: { lines: { covered: 79, total: 100 } } } });
  const comparison = compareCoverage(current, baseline);
  assert.equal(comparison.status, "PASS_WITH_GRACE");
  const grace = comparison.grace.find((entry) => entry.scope === "persistence" && entry.metric === "lines");
  assert.equal(grace.allowed, 1);
});

test("plusieurs unités mesurées dépassent la limite d'un petit domaine", () => {
  const baseline = coverageFixture({ domains: { persistence: { lines: { covered: 80, total: 100 } } } });
  const current = coverageFixture({ domains: { persistence: { lines: { covered: 78, total: 100 } } } });
  const comparison = compareCoverage(current, baseline);
  assert.equal(comparison.status, "INFORMATIVE_REGRESSION");
});

test("les tolérances auth-authz et des autres domaines restent distinctes", () => {
  assert.equal(COVERAGE_GRACE["auth-authz"], 0.25);
  for (const scope of ["actions", "formalities", "route-calculs", "persistence"]) {
    assert.equal(COVERAGE_GRACE[scope], 0.75);
  }
  const baseline = coverageFixture();
  const current = coverageFixture({
    domains: {
      "auth-authz": { lines: { covered: 795 } },
      actions: { lines: { covered: 795 } },
      formalities: { lines: { covered: 795 } },
      "route-calculs": { lines: { covered: 795 } },
      persistence: { lines: { covered: 795 } },
    },
  });
  const comparison = compareCoverage(current, baseline);
  assert.equal(comparison.status, "INFORMATIVE_REGRESSION");
  assert.ok(comparison.failures.some((failure) => failure.scope === "auth-authz"));
  for (const scope of ["actions", "formalities", "route-calculs", "persistence"]) {
    assert.ok(comparison.grace.some((entry) => entry.scope === scope));
  }
});

test("les minimums ciblés suivent le risque du fichier concerné", () => {
  assert.deepEqual(COVERAGE_RISK_FAMILIES.security.minimum, { statements: 90, lines: 90, branches: 80, functions: 90 });
  assert.deepEqual(COVERAGE_RISK_FAMILIES.business.minimum, { statements: 80, lines: 80, branches: 70, functions: 80 });
  assert.deepEqual(COVERAGE_RISK_FAMILIES["api-persistence"].target, { statements: 80, lines: 80, branches: 70, functions: 80 });
  assert.deepEqual(COVERAGE_RISK_FAMILIES["ui-presentational"].minimum, { statements: 70, lines: 70, branches: 70, functions: 70 });
  assert.deepEqual(COVERAGE_RISK_FAMILIES[COVERAGE_UNCLASSIFIED_RISK_DOMAIN].minimum, { statements: 70, lines: 70, branches: 70, functions: 70 });
});

test("la couverture ciblée par fichier refuse moyenne trompeuse, fichier omis et seuil individuel", () => {
  const file = "C:\\repo\\apps\\web\\src\\lib\\actions\\action.ts";
  const good = { statements: metric(80), branches: metric(70), functions: metric(80), lines: metric(80) };
  const summaryValue = { total: { statements: metric(100), branches: metric(100), functions: metric(100), lines: metric(100) }, [file]: good };
  assert.equal(evaluateCandidateFileCoverage(summaryValue, ["apps/web/src/lib/actions/action.ts"]).status, "PASS");
  assert.equal(evaluateCandidateFileCoverage(summaryValue, ["apps/web/src/lib/actions/action.ts", "apps/web/src/lib/actions/omitted.ts"]).status, "FAIL");
  const lowBranch = structuredClone(summaryValue);
  lowBranch[file].branches = metric(64);
  assert.ok(evaluateCandidateFileCoverage(lowBranch, ["apps/web/src/lib/actions/action.ts"]).failures[0].failures.some(({ metric: name }) => name === "branches"));
});

test("la politique versionnée valide ses états OBSERVE et ENFORCE", () => {
  assert.doesNotThrow(() => validateCoverageEnforcementPolicy());
  assert.doesNotThrow(() => validateCoverageEnforcementPolicy(enforcedPolicy()));
  const invalid = enforcedPolicy();
  invalid.scopes.web.domains.security.activation.sourceCommit = "not-a-sha";
  assert.throws(() => validateCoverageEnforcementPolicy(invalid), /full Git SHA/);
  const missingActivation = enforcedPolicy();
  missingActivation.scopes.web.domains.security.activation = null;
  assert.throws(() => validateCoverageEnforcementPolicy(missingActivation), /explicit activation/);
});

test("un seuil exactement atteint est PASS dans le domaine ENFORCE", () => {
  const currentSummary = summary();
  const securityFile = "C:\\repo\\apps\\web\\src\\lib\\auth\\auth.ts";
  for (const metricName of COVERAGE_METRICS) {
    setSummaryRowMetric(currentSummary, securityFile, metricName, metricName === "branches" ? 79 : 90);
  }
  const current = aggregateCoverage(currentSummary);
  const policy = evaluateCoveragePolicy(current, { policy: enforcedPolicy() });
  assert.equal(policy.status, "FAIL");
  const security = policy.assessments.find(({ domain }) => domain === "security");
  assert.equal(security.status, "FAIL");
  assert.ok(security.failures.some(({ metric }) => metric === "branches"));

  setSummaryRowMetric(currentSummary, securityFile, "branches", 80);
  const exact = evaluateCoveragePolicy(aggregateCoverage(currentSummary), { policy: enforcedPolicy() });
  assert.equal(exact.status, "PASS");
  assert.equal(exact.assessments.find(({ domain }) => domain === "security").status, "PASS");
});

test("OBSERVE conserve l'écart chiffré sans annoncer une conformité", () => {
  const current = aggregateCoverage(summary());
  const policy = evaluateCoveragePolicy(current);
  assert.equal(policy.status, "OBSERVE");
  const observation = policy.observations.find(({ domain, metric }) => domain === "security" && metric === "lines");
  assert.equal(observation.current, 80);
  assert.equal(observation.target, 90);
  assert.equal(observation.gapPp, -10);
  assert.equal(policy.assessments.find(({ domain }) => domain === "security").state, "OBSERVE");
});

test("une violation ENFORCE reste FAIL malgré une comparaison historique indisponible", () => {
  withCoverageFixture(({ paths }) => {
    const currentSummary = summary();
    fs.writeFileSync(paths.summary, JSON.stringify(currentSummary));
    const result = runCoverageCheck({
      paths,
      enforcementPolicy: enforcedPolicy(),
      validateEvidence: () => {},
      setProcessExitCode: true,
    });
    assert.equal(result.status, "UNAVAILABLE");
    assert.equal(result.policyStatus, "FAIL");
    assert.equal(result.enforcementStatus, "FAIL");
    assert.equal(process.exitCode, 1);
    process.exitCode = undefined;
  });
});

test("une comparaison historique UNAVAILABLE reste bloquante quand ENFORCE est conforme", () => {
  withCoverageFixture(({ paths }) => {
    const currentSummary = summary();
    const securityFile = "C:\\repo\\apps\\web\\src\\lib\\auth\\auth.ts";
    for (const metricName of COVERAGE_METRICS) setSummaryRowMetric(currentSummary, securityFile, metricName, 100);
    fs.writeFileSync(paths.summary, JSON.stringify(currentSummary), "utf8");
    const result = runCoverageCheck({
      paths,
      enforcementPolicy: enforcedPolicy(),
      validateEvidence: () => {},
      setProcessExitCode: true,
    });
    assert.equal(result.policyStatus, "PASS");
    assert.equal(result.status, "UNAVAILABLE");
    assert.equal(result.enforcementStatus, "FAIL");
    assert.equal(process.exitCode, 1);
    process.exitCode = undefined;
  });
});

test("une validation ENFORCE vérifie la preuve même sans mode checker-only", () => {
  withCoverageFixture(({ paths }) => {
    const currentSummary = summary();
    fs.writeFileSync(paths.summary, JSON.stringify(currentSummary), "utf8");
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    let evidenceArguments;
    assert.throws(
      () => runCoverageCheck({
        paths,
        enforcementPolicy: enforcedPolicy(),
        currentCommit: candidateSha,
        validateEvidence: () => {
          throw new Error("Coverage evidence incomplete or unreadable");
        },
      }),
      /Coverage evidence incomplete or unreadable/,
    );
    const result = runCoverageCheck({
      paths,
      enforcementPolicy: enforcedPolicy(),
      currentCommit: candidateSha,
      validateEvidence: (argumentsValue) => { evidenceArguments = argumentsValue; },
    });
    assert.equal(result.policyStatus, "FAIL");
    assert.equal(evidenceArguments.expectedCandidateSha, candidateSha);
  });
});

test("une politique ENFORCE non mesurée force l'échec du processus", () => {
  withCoverageFixture(({ paths }) => {
    const current = aggregateCoverage(summary());
    const baseline = baselineFrom(current);
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    baseline.sourceCommit = candidateSha;
    fs.writeFileSync(paths.summary, JSON.stringify(summary()), "utf8");
    fs.writeFileSync(paths.baseline, JSON.stringify(baseline), "utf8");
    const result = runCoverageCheck({
      paths,
      currentCommit: candidateSha,
      enforcementPolicy: enforcedPolicy(),
      validateEvidence: () => {},
      evaluatePolicy: () => ({ status: "NOT_MEASURED", scope: "web", failures: [], observations: [], assessments: [], diagnostics: ["fingerprint"] }),
      setProcessExitCode: true,
    });
    assert.equal(result.enforcementStatus, "FAIL");
    assert.equal(process.exitCode, 1);
    process.exitCode = undefined;
  });
});

test("un rapport falsifié est NOT_MEASURED par l'agrégateur et n'est pas un succès", () => {
  const invalid = summary();
  invalid.total.lines = { covered: 101, total: 100, pct: 101 };
  assert.throws(() => aggregateCoverage(invalid), /covered must be <=/);
});

test("une empreinte de classification incompatible rend la politique NOT_MEASURED", () => {
  const current = aggregateCoverage(summary());
  const incompatible = { ...current, riskPolicyFingerprint: "stale-classification" };
  const result = evaluateCoveragePolicy(incompatible);
  assert.equal(result.status, "NOT_MEASURED");
  assert.match(result.diagnostics[0], /classification fingerprint/);
});

test("la classification primaire donne priorité à la sécurité sur les routes API", () => {
  const accountRoute = classifyCoverageFile("C:\\repo\\apps\\web\\src\\app\\api\\account\\route.ts");
  assert.equal(accountRoute.domain, "security");
  assert.deepEqual(accountRoute.matches.map(({ domain }) => domain), ["security", "api-persistence"]);
  assert.equal(accountRoute.attribution, "ordered-primary-prefix");

  const apiRoute = classifyCoverageFile("C:\\repo\\apps\\web\\src\\app\\api\\actions\\route.ts");
  assert.equal(apiRoute.domain, "api-persistence");
  assert.equal(classifyCoverageFile("C:\\repo\\apps\\web\\src\\lib\\actions\\actions.ts").domain, "business");
  assert.equal(classifyCoverageFile("C:\\repo\\apps\\web\\src\\components\\ui\\button.tsx").domain, "ui-presentational");
});

test("les propriétaires sensibles connus sont qualifiés par le moteur canonique", () => {
  const securityFiles = [
    "src/lib/clerk-supabase-token.ts",
    "src/lib/chat/runtime-contracts.ts",
    "src/lib/admin/role-management.ts",
    "src/lib/organizations/report.ts",
  ];
  for (const file of securityFiles) {
    const result = classifyCoverageFile(file);
    assert.equal(result.domain, "security", file);
    assert.equal(result.classificationStatus, "QUALIFIED", file);
  }

  for (const file of ["src/lib/spogomi/preparation/preparation-service.ts", "src/lib/admin/moderation/transition.ts", "src/lib/organizations/report-summary.ts"]) {
    assert.equal(classifyCoverageFile(file).domain, "business", file);
  }
});

test("un chemin non reconnu reste visible et ne devient pas non critique par défaut", () => {
  const result = classifyCoverageFile("src/lib/undocumented-owner/server.ts");
  assert.equal(result.domain, COVERAGE_UNCLASSIFIED_RISK_DOMAIN);
  assert.equal(result.attribution, "requires-risk-qualification");
  assert.equal(result.classificationStatus, "UNCLASSIFIED");
  assert.match(result.qualificationReason, /No single canonical owner/);
  assert.deepEqual(result.matches, []);
});

test("les owners P2-A démontrés reçoivent une famille primaire", () => {
  const expected = new Map([
    ["src/lib/domain-language.ts", "security"],
    ["src/lib/time/civil-date.ts", "business"],
    ["src/lib/community/events-pagination.ts", "api-persistence"],
    ["src/lib/community/report-events.ts", "api-persistence"],
    ["src/lib/community/feedback-similarity.ts", "business"],
  ]);
  for (const [file, domain] of expected) {
    const result = classifyCoverageFile(file);
    assert.equal(result.domain, domain, file);
    assert.equal(result.classificationStatus, "QUALIFIED", file);
  }
  assert.equal(classifyCoverageFile("src/lib/domain-language.ts").matches.some(({ domain }) => domain === "ui-presentational"), false);
  assert.equal(classifyCoverageFile("src/lib/time/civil-date.ts").matches.some(({ domain }) => domain === "ui-presentational"), false);
});

test("un chemin réellement inconnu conserve RISK_CLASSIFICATION_REQUIRED", () => {
  const result = classifyCoverageFile("src/lib/unknown-owner/server.ts");
  assert.equal(result.domain, COVERAGE_UNCLASSIFIED_RISK_DOMAIN);
  assert.equal(result.classificationStatus, "UNCLASSIFIED");
  assert.equal(result.attribution, "requires-risk-qualification");
  assert.match(result.qualificationReason, /No single canonical owner/);
});

test("les composants d'actions relèvent du owner métier lorsqu'ils portent le workflow", () => {
  assert.equal(classifyCoverageFile("src/components/actions/action-creation-shell.tsx").domain, "business");
  assert.equal(classifyCoverageFile("src/components/actions/action-drawing-map.geometry.ts").domain, "business");
  assert.equal(classifyCoverageFile("src/components/ui/button.tsx").domain, "ui-presentational");
});

test("les owners P2-A sont qualifiés sans contourner la priorité des familles", () => {
  const expected = new Map([
    ["src/lib/gamification/progression.ts", "business"],
    ["src/components/spogomi/spogomi-event-cockpit.tsx", "business"],
    ["src/components/learn/learn-rubric-shell.tsx", "business"],
    ["src/lib/notifications/server.ts", "security"],
    ["src/components/chat/chat-shell.layout.tsx", "security"],
    ["src/lib/services/registry.ts", "api-persistence"],
    ["src/lib/public-surface-snapshot-service.ts", "api-persistence"],
    ["src/components/sections/rubriques/route/route-section.tsx", "business"],
    ["src/components/navigation/global-search.tsx", "ui-presentational"],
  ]);
  for (const [file, domain] of expected) {
    const result = classifyCoverageFile(file);
    assert.equal(result.domain, domain, file);
    assert.equal(result.classificationStatus, "QUALIFIED", file);
    assert.equal(new Set(result.matches.map(({ domain: matchDomain }) => matchDomain)).size, 1, file);
  }
});

test("les collisions P2-A respectent l'ordre security > api-persistence > business > UI", () => {
  const collisions = [
    ["src/app/api/account/route.ts", "security", ["security", "api-persistence"]],
    ["src/components/reports/admin-workflow/overview.tsx", "security", ["security", "business"]],
    ["src/components/sections/rubriques/feedback/feedback.tsx", "security", ["security", "business"]],
  ];
  for (const [file, primary, orderedDomains] of collisions) {
    const result = classifyCoverageFile(file);
    assert.equal(result.domain, primary, file);
    assert.deepEqual(result.matches.map(({ domain }) => domain), orderedDomains, file);
  }
  assert.equal(classifyCoverageFile("src/lib/domain-language.ts").domain, "security");
  assert.equal(classifyCoverageFile("src/lib/time/civil-date.ts").domain, "business");
});

test("l'agrégation de risque compte chaque fichier instrumenté une seule fois", () => {
  const current = aggregateCoverage(summary());
  const riskFiles = Object.values(current.riskDomains).reduce((total, domain) => total + domain.files, 0);
  assert.equal(riskFiles, current.files);
  assert.equal(current.riskPolicyFingerprint, COVERAGE_RISK_POLICY_FINGERPRINT);
  assert.equal(current.riskDomains["api-persistence"].files, 2);
  assert.equal(current.riskDomains.business.files, 2);
  assert.equal(current.riskDomains.security.files, 1);
  assert.equal(aggregateRiskCoverage(summary())["api-persistence"].attribution, "primary-file-owner");
});

test("l'agrégation conserve les fichiers non qualifiés sans double comptage", () => {
  const currentSummary = summary();
  currentSummary["C:\\repo\\apps\\web\\src\\lib\\unknown-owner\\server.ts"] = currentSummary["C:\\repo\\apps\\web\\src\\lib\\auth\\auth.ts"];
  const current = aggregateCoverage(currentSummary);
  const riskFiles = Object.values(current.riskDomains).reduce((total, domain) => total + domain.files, 0);
  assert.equal(current.files, 6);
  assert.equal(riskFiles, current.files);
  assert.equal(current.riskDomains[COVERAGE_UNCLASSIFIED_RISK_DOMAIN].files, 1);
  assert.equal(current.riskDomains[COVERAGE_UNCLASSIFIED_RISK_DOMAIN].attribution, "primary-file-owner");
});

test("les projections historiques ignorent un domaine uniquement déclaratif sans branches mesurables", () => {
  const currentSummary = summary();
  delete currentSummary["C:\\repo\\apps\\web\\src\\lib\\auth\\auth.ts"];
  currentSummary["C:\\repo\\apps\\web\\src\\lib\\auth\\api-authorization-contract.platform.ts"] = {
    statements: metric(4, 4),
    branches: { total: 0, covered: 0, pct: 100 },
    functions: { total: 0, covered: 0, pct: 100 },
    lines: metric(4, 4),
  };
  currentSummary["C:\\repo\\apps\\web\\src\\components\\account\\roles.ts"] = {
    statements: metric(4, 4), branches: metric(2, 2), functions: metric(1, 1), lines: metric(4, 4),
  };

  const current = aggregateCoverage(currentSummary);

  assert.equal(current.domains["auth-authz"], undefined);
  assert.equal(current.riskDomains.security.metrics.branches.total, 2);
  assert.equal(current.files, 6);
});

function withCoverageFixture(callback) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-check-"));
  const paths = {
    summary: path.join(root, "coverage-summary.json"),
    baseline: path.join(root, "coverage-baseline.json"),
  };
  try {
    return callback({ root, paths });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("une forte baisse reste réussie au niveau de la commande", () => {
  withCoverageFixture(({ paths }) => {
    const currentSummary = summary({ total: { lines: metric(0) } });
    const baseline = baselineFrom(aggregateCoverage(summary()));
    baseline.sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    fs.writeFileSync(paths.summary, JSON.stringify(currentSummary));
    fs.writeFileSync(paths.baseline, JSON.stringify(baseline));

    const result = runCoverageCheck({ paths, currentCommit: baseline.sourceCommit });
    assert.equal(result.status, "INFORMATIVE_REGRESSION");
    assert.ok(result.failures.some((failure) => failure.scope === "global" && failure.metric === "lines"));
    assert.equal(process.exitCode, undefined);
  });
});

test("une baseline absente rend la comparaison indisponible sans invalider la mesure", () => {
  withCoverageFixture(({ paths }) => {
    fs.writeFileSync(paths.summary, JSON.stringify(summary()));
    const result = runCoverageCheck({ paths });
    assert.equal(result.status, "UNAVAILABLE");
    assert.equal(result.current.metrics.lines.covered, 80);
  });
});

test("une preuve obligatoire invalide reste bloquante", () => {
  withCoverageFixture(({ paths }) => {
    fs.writeFileSync(paths.summary, JSON.stringify(summary()));
    assert.throws(
      () => runCoverageCheck({
        paths,
        fromExistingSummary: true,
        enforcementPolicy: (() => {
          const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
          policy.scopes.web.domains.business.state = "ENFORCE";
          policy.scopes.web.domains.business.activation = { version: 1, sourceCommit: "a".repeat(40) };
          return policy;
        })(),
        validateEvidence: () => { throw new Error("mandatory coverage evidence is invalid"); },
      }),
      /mandatory coverage evidence is invalid/,
    );
  });
});

test("malformed or stale baseline fails explicitly", () => {
  const current = aggregateCoverage(summary());
  const baseline = baselineFrom(current);
  assert.throws(() => validateBaseline({ ...baseline, schemaVersion: 0 }), /malformed/);
  const missingDomain = structuredClone(baseline);
  delete missingDomain.domains.persistence;
  assert.throws(() => validateBaseline(missingDomain), /missing domain persistence/);
  assert.throws(
    () => validateBaseline({ ...baseline, scopeFingerprint: "stale" }),
    /stale/,
  );
});

test("la couverture mobile reste un scope indépendant sans domaines web", () => {
  const mobileSummary = {
    total: Object.fromEntries(COVERAGE_METRICS.map((name) => [name, metric(30, 100)])),
    "C:\\repo\\apps\\mobile\\features\\tracking\\tracking-service.ts": {
      statements: metric(30, 100),
      branches: metric(30, 100),
      functions: metric(30, 100),
      lines: metric(30, 100),
    },
  };
  const current = aggregateCoverage(mobileSummary, { scope: "mobile" });
  assert.deepEqual(current.domains, {});
  assert.deepEqual(current.riskDomains, {});
  const baseline = {
    schemaVersion: 1,
    sourceCommit: "a".repeat(40),
    scopeFingerprint: MOBILE_COVERAGE_SCOPE_FINGERPRINT,
    metrics: structuredClone(current.metrics),
    domains: {},
  };
  assert.doesNotThrow(() => validateBaseline(baseline, { scope: "mobile" }));
  assert.deepEqual(compareCoverage(current, baseline), { status: "PASS", failures: [], grace: [] });
  assert.throws(() => validateBaseline({ ...baseline, scopeFingerprint: COVERAGE_SCOPE_FINGERPRINT }, { scope: "mobile" }), /stale/);
  const enforced = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  enforced.scopes.mobile.state = "ENFORCE";
  enforced.scopes.mobile.activation = { version: 1, sourceCommit: "a".repeat(40) };
  assert.equal(evaluateCoveragePolicy(current, { scope: "mobile", policy: enforced }).status, "FAIL");
});

test("la suspension globale laisse les métriques Web et mobile en observation sans changer leurs objectifs", () => {
  const mobilePolicy = COVERAGE_ENFORCEMENT_POLICY.scopes.mobile;

  assert.equal(COVERAGE_ENFORCEMENT_POLICY.suspension.active, true);
  const expectedState = COVERAGE_ENFORCEMENT_POLICY.suspension.active ? "OBSERVE" : "ENFORCE";
  assert.equal(COVERAGE_ENFORCEMENT_POLICY.scopes.web.candidateFiles.state, expectedState);
  assert.equal(mobilePolicy.state, expectedState);
  assert.deepEqual(mobilePolicy.minimum, {
    statements: 80,
    branches: 80,
    functions: 80,
    lines: 80,
  });
  assert.equal(mobilePolicy.activation, null);
});

test("un résumé existant reste informatif sans exiger une preuve pendant la suspension", () => {
  withCoverageFixture(({ root, paths }) => {
    const current = aggregateCoverage(summary());
    fs.writeFileSync(paths.summary, JSON.stringify(summary()), "utf8");
    fs.writeFileSync(paths.baseline, JSON.stringify(baselineFrom(current)), "utf8");
    const result = runCoverageCheck({
      repositoryRoot: root,
      paths,
      fromExistingSummary: true,
      validateEvidence: () => { throw new Error("proof must not be required while suspended"); },
      enforcementPolicy: COVERAGE_ENFORCEMENT_POLICY,
    });
    assert.equal(result.enforcementStatus, "OBSERVE");
  });
});

test("un rapport absent ne bloque pas le contrôle checker-only pendant la suspension", () => {
  withCoverageFixture(({ paths }) => {
    const result = runCoverageCheck({
      paths,
      fromExistingSummary: true,
      enforcementPolicy: COVERAGE_ENFORCEMENT_POLICY,
    });
    assert.equal(result.status, "NOT_MEASURED");
    assert.equal(result.enforcementStatus, "OBSERVE");
  });
});

test("une activation mobile compare un ratio exact et refuse un seuil non atteint", () => {
  const mobileSummary = {
    scope: "mobile",
    metrics: Object.fromEntries(COVERAGE_METRICS.map((name) => [name, metric(79, 100)])),
  };
  const policy = evaluateCoveragePolicy(mobileSummary, { scope: "mobile", policy: enforcedMobilePolicy({ minimum: { lines: 80 } }) });
  assert.equal(policy.status, "FAIL");
  assert.equal(policy.failures[0].code, "ENFORCE_THRESHOLD_NOT_MET");
  assert.equal(policy.failures[0].metric, "lines");
});

test("une activation sans mesure numérique est refusée avant toute évaluation", () => {
  const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  policy.scopes.node.state = "ENFORCE";
  policy.scopes.node.activation = { version: 1, sourceCommit: "a".repeat(40) };
  assert.throws(() => validateCoverageEnforcementPolicy(policy), /node ENFORCE is not implemented/);
});

test("le diff Git des lignes ajoutées et le LCOV restent bornés au candidat", () => {
  const diff = [
    "diff --git a/apps/web/src/lib/actions/feature.ts b/apps/web/src/lib/actions/feature.ts",
    "--- a/apps/web/src/lib/actions/feature.ts",
    "+++ b/apps/web/src/lib/actions/feature.ts",
    "@@ -1,0 +1,2 @@",
    "+export const first = 1;",
    "+export const second = 2;",
  ].join("\n");
  const changed = parseChangedLinesFromDiff(diff);
  assert.deepEqual([...changed.get("apps/web/src/lib/actions/feature.ts")], [1, 2]);

  const measured = measureChangedLineCoverage({
    changedLines: changed,
    lcovContent: [
      "SF:apps/web/src/lib/actions/feature.ts",
      "DA:1,1",
      "DA:2,0",
      "end_of_record",
    ].join("\n"),
  });
  assert.equal(measured.status, "OBSERVE");
  assert.deepEqual(measured.lines, { covered: 1, total: 2, pct: 50 });
  assert.equal(measured.observations[0].target, 90);
  assert.equal(measured.observations[0].gapPp, -40);
});

test("LCOV Windows absolu correspond au même identifiant relatif et rejette les doublons", () => {
  const changedLines = [{ path: "apps/web/src/lib/actions/feature.ts", lines: [1] }];
  const winLcov = [
    "SF:C:\\agent\\_work\\checkout\\apps\\web\\src\\lib\\actions\\feature.ts",
    "DA:1,1",
    "end_of_record",
  ].join("\n");
  const measured = measureChangedLineCoverage({ changedLines, lcovContent: winLcov });
  assert.equal(measured.status, "OBSERVE");
  assert.deepEqual(measured.lines, { covered: 1, total: 1, pct: 100 });

  const duplicate = measureChangedLineCoverage({
    changedLines,
    lcovContent: [
      winLcov,
      "SF:/tmp/relocated/apps/web/src/lib/actions/feature.ts",
      "DA:1,1",
      "end_of_record",
    ].join("\n"),
  });
  assert.equal(duplicate.status, "NOT_MEASURED");
  assert.match(duplicate.message, /collide after normalization/);
});

test("changedLines applique le ratio exact au seuil et échoue juste en dessous", () => {
  const policyEntry = {
    ...COVERAGE_CHANGED_LINE_POLICY,
    state: "ENFORCE",
    activation: { version: 1, sourceCommit: "a".repeat(40) },
  };
  const changedLines = [{ path: "apps/web/src/lib/actions/feature.ts", lines: Array.from({ length: 10 }, (_, index) => index + 1) }];
  const lcov = (covered) => [
    "SF:apps/web/src/lib/actions/feature.ts",
    ...Array.from({ length: 10 }, (_, index) => `DA:${index + 1},${index < covered ? 1 : 0}`),
    "end_of_record",
  ].join("\n");
  assert.equal(measureChangedLineCoverage({ changedLines, lcovContent: lcov(9), policyEntry }).status, "PASS");
  const below = measureChangedLineCoverage({ changedLines, lcovContent: lcov(8), policyEntry });
  assert.equal(below.status, "FAIL");
  assert.equal(below.failures[0].target, 90);
});

test("changedLines utilise les cibles versionnées du périmètre et non les valeurs globales", () => {
  const policyEntry = {
    ...COVERAGE_CHANGED_LINE_POLICY,
    state: "ENFORCE",
    targets: { critical: 95, nonCritical: 77 },
    activation: { version: 1, sourceCommit: "a".repeat(40) },
  };
  const changedLines = [{ path: "apps/web/src/lib/auth/feature.ts", lines: Array.from({ length: 20 }, (_, index) => index + 1) }];
  const lcov = (covered) => [
    "SF:apps/web/src/lib/auth/feature.ts",
    ...Array.from({ length: 20 }, (_, index) => `DA:${index + 1},${index < covered ? 1 : 0}`),
    "end_of_record",
  ].join("\n");
  const below = measureChangedLineCoverage({ changedLines, lcovContent: lcov(18), policyEntry });
  assert.equal(below.status, "FAIL");
  assert.equal(below.failures[0].target, 95);
  const exact = measureChangedLineCoverage({ changedLines, lcovContent: lcov(19), policyEntry });
  assert.equal(exact.status, "PASS");
  assert.equal(exact.observations[0].target, 95);
  assert.equal(changedLineTarget("new-code-non-critical", policyEntry), 77);
});

test("changedLines ENFORCE indisponible force le code de sortie non nul", () => {
  withCoverageFixture(({ paths }) => {
    const current = aggregateCoverage(summary());
    const baseline = baselineFrom(current);
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    baseline.sourceCommit = candidateSha;
    fs.writeFileSync(paths.summary, JSON.stringify(summary()), "utf8");
    fs.writeFileSync(paths.baseline, JSON.stringify(baseline), "utf8");
    const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
    policy.scopes.web.changedLines = {
      ...policy.scopes.web.changedLines,
      state: "ENFORCE",
      activation: { version: 1, sourceCommit: candidateSha },
    };
    const result = runCoverageCheck({
      paths,
      currentCommit: candidateSha,
      baseRef: "HEAD",
      currentRef: "HEAD",
      enforcementPolicy: policy,
      validateEvidence: () => {},
      setProcessExitCode: true,
    });
    assert.equal(result.changedLineCoverage.status, "NOT_MEASURED");
    assert.equal(result.enforcementStatus, "FAIL");
    assert.equal(process.exitCode, 1);
    process.exitCode = undefined;
  });
});

test("un rapport ENFORCE sous le seuil donne un code de sortie non nul dans un processus enfant", () => {
  withCoverageFixture(({ root, paths }) => {
    const current = aggregateCoverage(summary());
    const baseline = baselineFrom(current);
    const currentSha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    baseline.sourceCommit = currentSha;
    fs.writeFileSync(paths.summary, JSON.stringify(summary()), "utf8");
    fs.writeFileSync(paths.baseline, JSON.stringify(baseline), "utf8");
    const policy = enforcedPolicy();
    const checkerUrl = pathToFileURL(path.join(process.cwd(), "scripts", "checks", "check-coverage.mjs")).href;
    const child = spawnSync(process.execPath, [
      "--input-type=module",
      "-e",
      `import { runCoverageCheck } from ${JSON.stringify(checkerUrl)}; runCoverageCheck({ paths: ${JSON.stringify(paths)}, currentCommit: ${JSON.stringify(currentSha)}, enforcementPolicy: ${JSON.stringify(policy)}, validateEvidence: () => {}, setProcessExitCode: true });`,
    ], { cwd: process.cwd(), encoding: "utf8" });
    assert.equal(child.status, 1, child.stderr);
    assert.match(child.stdout, /COVERAGE_ENFORCEMENT_STATUS: FAIL/);
  });
});

test("les lignes exécutables, non exécutées et non exécutables sont distinguées", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-changed-lines-source-"));
  const source = path.join(root, "apps", "web", "src", "lib", "actions", "feature.ts");
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fs.writeFileSync(source, [
    "// documentation",
    "export const value = 1;",
    "export type Value = { id: string };",
    "export const uncovered = value + 1;",
    "}",
  ].join("\n"), "utf8");
  try {
    const result = measureChangedLineCoverage({
      repositoryRoot: root,
      changedLines: [{ path: "apps/web/src/lib/actions/feature.ts", lines: [1, 2, 3, 4, 5] }],
      lcovContent: [
        "SF:apps/web/src/lib/actions/feature.ts",
        "DA:2,1",
        "DA:4,0",
        "end_of_record",
      ].join("\n"),
    });
    assert.equal(result.status, "OBSERVE");
    assert.deepEqual(result.lines, { covered: 1, total: 2, pct: 50 });
    assert.deepEqual(result.files[0].nonExecutable, [1, 3, 5]);
    assert.deepEqual(result.files[0].missing, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("les lignes ajoutées non instrumentables ou sans LCOV sont NOT_MEASURED, pas 0 %", () => {
  const entrypoint = measureChangedLineCoverage({
    changedLines: [{ path: "apps/web/src/app/demo/page.tsx", lines: [1] }],
    lcovContent: "SF:apps/web/src/app/demo/page.tsx\nDA:1,0\nend_of_record",
  });
  assert.equal(entrypoint.status, "NOT_MEASURED");
  assert.equal(entrypoint.reason, "NO_INSTRUMENTABLE_LINES");

  const missingLcov = measureChangedLineCoverage({
    changedLines: [{ path: "apps/web/src/lib/actions/feature.ts", lines: [1, 2] }],
    lcovContent: "SF:apps/web/src/lib/actions/feature.ts\nDA:1,1\nend_of_record",
  });
  assert.equal(missingLcov.status, "NOT_MEASURED");
  assert.equal(missingLcov.reason, "LCOV_INCOMPLETE");

  const missingBase = measureChangedLineCoverage();
  assert.equal(missingBase.status, "NOT_MEASURED");
  assert.equal(missingBase.reason, "BASE_REF_REQUIRED");
});

test("les lignes d'un fichier non qualifié restent mesurées mais sans seuil non critique", () => {
  const result = measureChangedLineCoverage({
    changedLines: [{ path: "apps/web/src/lib/unknown-owner/server.ts", lines: [1, 2] }],
    lcovContent: [
      "SF:apps/web/src/lib/unknown-owner/server.ts",
      "DA:1,1",
      "DA:2,0",
      "end_of_record",
    ].join("\n"),
  });
  assert.equal(result.status, "NOT_MEASURED");
  assert.equal(result.reason, "RISK_CLASSIFICATION_REQUIRED");
  assert.deepEqual(result.lines, { covered: 1, total: 2, pct: 50 });
  assert.equal(result.files[0].domain, COVERAGE_UNCLASSIFIED_RISK_DOMAIN);
  assert.equal(result.files[0].target, null);
});

test("une classification non qualifiée ne peut pas assouplir un domaine ENFORCE", () => {
  const currentSummary = summary();
  const securityFile = "C:\\repo\\apps\\web\\src\\lib\\auth\\auth.ts";
  for (const metricName of COVERAGE_METRICS) setSummaryRowMetric(currentSummary, securityFile, metricName, 100);
  currentSummary["C:\\repo\\apps\\web\\src\\lib\\unknown-owner\\server.ts"] = currentSummary[securityFile];

  const result = evaluateCoveragePolicy(aggregateCoverage(currentSummary), { policy: enforcedPolicy() });
  assert.equal(result.status, "FAIL");
  assert.ok(result.failures.some(({ code, domain }) => code === "ENFORCE_CLASSIFICATION_UNQUALIFIED" && domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN));
});
