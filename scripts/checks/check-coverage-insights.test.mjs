import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildCoverageInsightsReport,
  COVERAGE_WARNING_THRESHOLD,
  DUPLICATION_WARNING_THRESHOLD,
} from "./check-coverage-insights.mjs";

const sha = "a".repeat(40);
const definition = { scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", coverageFinalPath: "apps/web/coverage/coverage-final.json", sourceRoot: "apps/web" };
const mobileDefinition = { scope: "mobile", lcovPath: "apps/mobile/coverage/lcov.info", summaryPath: "apps/mobile/coverage/coverage-summary.json", sourceRoot: "apps/mobile" };

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-insights-"));
  fs.mkdirSync(path.join(root, "apps", "web", "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "web", "coverage"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps", "web", "src", "fixture.ts"), "export function fixture() { return true; }\n");
  return root;
}

function fixture(root, { branchCovered = 1, branchTotal = 2, pct = 80, uncoveredFunctions = 0 } = {}) {
  const summary = {
    total: {
      statements: { total: 10, covered: 8, pct: 80 },
      branches: { total: branchTotal, covered: branchCovered, pct },
      functions: { total: 2, covered: 2, pct: 100 },
      lines: { total: 10, covered: 8, pct: 80 },
    },
    "apps/web/src/fixture.ts": {
      statements: { total: 10, covered: 8, pct: 80 },
      branches: { total: branchTotal, covered: branchCovered, pct },
      functions: { total: 2, covered: 2, pct: 100 },
      lines: { total: 10, covered: 8, pct: 80 },
    },
  };
  fs.writeFileSync(path.join(root, "apps", "web", "coverage", "coverage-summary.json"), JSON.stringify(summary));
  fs.writeFileSync(path.join(root, "apps", "web", "coverage", "lcov.info"), [
    "TN:",
    "SF:src/fixture.ts",
    "DA:1,1",
    "DA:2,0",
    "BRDA:2,0,0,1",
    "BRDA:2,0,1,0",
    "end_of_record",
    "",
  ].join("\n"));
  const statementMap = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [String(index), { start: { line: index + 1, column: 0 }, end: { line: index + 1, column: 5 } }]));
  const coverageFinal = { [path.join(root, "apps", "web", "src", "fixture.ts")]: {
    path: path.join(root, "apps", "web", "src", "fixture.ts"),
    statementMap, s: Object.fromEntries(Array.from({ length: 10 }, (_, index) => [String(index), index < 8 ? 1 : 0])),
    fnMap: { 0: { name: "fixture", loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 30 } }, decl: { start: { line: 1, column: 0 }, end: { line: 1, column: 8 } } }, 1: { name: "unused", loc: { start: { line: 2, column: 0 }, end: { line: 2, column: 10 } } } }, f: { 0: 1, 1: uncoveredFunctions ? 0 : 1 },
    branchMap: { 0: { type: "if", loc: { start: { line: 2, column: 0 }, end: { line: 2, column: 10 } }, locations: Array.from({ length: branchTotal }, (_, index) => ({ start: { line: 2, column: index + 2 }, end: { line: 2, column: index + 3 } })) } }, b: { 0: Array.from({ length: branchTotal }, (_, index) => index < branchCovered ? 1 : 0) },
  } };
  fs.writeFileSync(path.join(root, "apps", "web", "coverage", "coverage-final.json"), JSON.stringify(coverageFinal));
}

function mobileFixture(root) {
  fs.mkdirSync(path.join(root, "apps", "mobile", "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "mobile", "coverage"), { recursive: true });
  const metrics = { total: 1, covered: 1, pct: 100 };
  fs.writeFileSync(path.join(root, "apps", "mobile", "coverage", "coverage-summary.json"), JSON.stringify({
    total: { statements: metrics, branches: metrics, functions: metrics, lines: metrics },
    "apps/mobile/src/fixture.ts": { statements: metrics, branches: metrics, functions: metrics, lines: metrics },
  }));
  fs.writeFileSync(path.join(root, "apps", "mobile", "coverage", "lcov.info"), [
    "TN:",
    "SF:src/fixture.ts",
    "DA:1,1",
    "BRDA:1,0,0,1",
    "end_of_record",
    "",
  ].join("\n"));
}

function report(root, options = {}) {
  fixture(root, options);
  const coverageFinalSha256 = (awaitlessHash(path.join(root, "apps", "web", "coverage", "coverage-final.json")));
  return buildCoverageInsightsReport({
    root,
    auditedSha: sha,
    reports: [definition],
    includeUncoveredElements: options.includeUncoveredElements ?? false,
    validateSonar: () => [{ status: "VALID" }],
    validateEvidence: () => ({ gitHead: sha, coverageFinalSha256 }),
    duplicationReport: {
      results: [
        { scopeName: "runtime", metrics: { percentage: options.duplication ?? 3, duplicatedLines: 3, lines: 100, clones: 1 } },
        { scopeName: "tests", metrics: { percentage: 2, duplicatedLines: 2, lines: 100, clones: 1 } },
        { scopeName: "fixtures/data", metrics: { percentage: 3, duplicatedLines: 3, lines: 100, clones: 1 } },
      ],
    },
  });
}

function awaitlessHash(filePath) { return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex"); }

test("mesure LCOV, conserve les quatre métriques, classe les branches et respecte les seuils exacts", () => {
  const root = tempRoot();
  try {
    const result = report(root, { branchCovered: 1, branchTotal: 2, pct: 50, duplication: 3 });
    const scope = result.scopes[0];
    assert.equal(scope.state, "MEASURED");
    assert.deepEqual(scope.metrics.branches, { covered: 1, total: 2, uncovered: 1, pct: 50, source: "coverage-final.json", state: "MEASURED" });
    assert.equal(scope.files[0].path, "apps/web/src/fixture.ts");
    assert.equal(scope.files[0].metrics.statements.source, "coverage-final.json");
    assert.equal(Object.hasOwn(scope.files[0], "uncoveredLines"), false);
    assert.deepEqual(scope.files[0].uncoveredBranchLines, [2]);
    assert.equal(scope.decisionPoints[1].covered, false);
    assert.ok(result.warnings.some((warning) => warning.code === "COVERAGE_BELOW_TARGET"));
    assert.equal(result.warnings.some((warning) => warning.code === "DUPLICATION_ABOVE_TARGET"), false);
    assert.equal(COVERAGE_WARNING_THRESHOLD, 80);
    assert.equal(DUPLICATION_WARNING_THRESHOLD, 3);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("utilise les compteurs Istanbul attestés et localise statements, fonctions et branches non couverts", () => {
  const root = tempRoot();
  try {
    const result = report(root, { branchCovered: 1, branchTotal: 2, pct: 50, uncoveredFunctions: 1, includeUncoveredElements: true });
    const file = result.scopes[0].files[0];
    assert.deepEqual(file.metrics.statements, { covered: 8, total: 10, uncovered: 2, pct: 80, source: "coverage-final.json", state: "MEASURED" });
    assert.deepEqual(file.uncoveredStatements.map(({ startLine }) => startLine), [9, 10]);
    assert.deepEqual(file.uncoveredDetailedFunctions.map(({ name, startLine }) => ({ name, startLine })), [{ name: "unused", startLine: 2 }]);
    assert.equal(file.uncoveredDetailedBranches.length, 1);
    assert.equal(file.uncoveredDetailedBranches[0].startLine, 2);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("n'expose pas les positions Istanbul quand le fichier brut n'est pas attesté", () => {
  const root = tempRoot();
  try {
    fixture(root);
    const result = buildCoverageInsightsReport({ root, auditedSha: sha, reports: [definition], validateSonar: () => [{ status: "VALID" }], validateEvidence: () => ({ gitHead: sha, coverageFinalSha256: "0".repeat(64) }), includeUncoveredElements: true });
    const file = result.scopes[0].files[0];
    assert.notEqual(file.metrics.statements.source, "coverage-final.json");
    assert.equal(file.uncoveredStatements, null);
    assert.ok(result.scopes[0].diagnostics.some(({ code }) => code === "STALE_COVERAGE_FINAL"));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("rejette les sources coverage-final qui collisionnent après normalisation", () => {
  const root = tempRoot();
  try {
    fixture(root);
    const reportPath = path.join(root, "apps", "web", "coverage", "coverage-final.json");
    const raw = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    raw["src/fixture.ts"] = raw[Object.keys(raw)[0]];
    fs.writeFileSync(reportPath, JSON.stringify(raw));
    const result = buildCoverageInsightsReport({ root, auditedSha: sha, reports: [definition], validateSonar: () => [{ status: "VALID" }], validateEvidence: () => ({ gitHead: sha }) });
    assert.equal(result.scopes[0].state, "MEASUREMENT_FAILED");
    assert.ok(result.scopes[0].diagnostics.some(({ message }) => /coverage-final sources collide/.test(message)));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("80% de couverture et 3% de duplication ne déclenchent aucune alerte", () => {
  const root = tempRoot();
  try {
    const result = report(root, { branchCovered: 2, branchTotal: 2, pct: 100, duplication: 3 });
    assert.equal(result.warnings.length, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("accepte la convention V8 BRDA -1 comme branche non exécutée", () => {
  const root = tempRoot();
  try {
    fixture(root, { branchCovered: 1, branchTotal: 2, pct: 50 });
    const lcovPath = path.join(root, "apps", "web", "coverage", "lcov.info");
    fs.writeFileSync(lcovPath, [
      "TN:",
      "SF:src/fixture.ts",
      "DA:1,1",
      "BRDA:2,0,0,-1",
      "BRDA:2,0,1,1",
      "end_of_record",
      "",
    ].join("\n"));
    const result = buildCoverageInsightsReport({
      root,
      auditedSha: sha,
      reports: [definition],
      validateSonar: () => [{ status: "VALID" }],
      validateEvidence: () => ({ gitHead: sha }),
    });
    assert.equal(result.scopes[0].metrics.branches.covered, 1);
    assert.deepEqual(result.scopes[0].files[0].uncoveredBranchLines, [2]);
    assert.equal(result.scopes[0].decisionPoints.find((point) => point.taken === "-1")?.covered, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("rejette les sources LCOV dupliquées après normalisation canonique", () => {
  const root = tempRoot();
  try {
    fixture(root);
    fs.writeFileSync(path.join(root, "apps", "web", "coverage", "lcov.info"), [
      "TN:", "SF:src/fixture.ts", "DA:1,1", "end_of_record",
      "SF:apps/web/src/fixture.ts", "DA:1,1", "end_of_record", "",
    ].join("\n"));
    const result = buildCoverageInsightsReport({
      root, auditedSha: sha, reports: [definition],
      validateSonar: () => [{ status: "VALID" }],
      validateEvidence: () => ({ gitHead: sha }),
    });
    assert.equal(result.scopes[0].state, "MEASUREMENT_FAILED");
    assert.match(result.scopes[0].diagnostics[0].message, /LCOV sources collide after normalization/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("expose lignes et fonctions LCOV non exercées pour les diagnostics ciblés", () => {
  const root = tempRoot();
  try {
    fixture(root);
    fs.writeFileSync(path.join(root, "apps", "web", "coverage", "lcov.info"), [
      "TN:", "SF:src/fixture.ts", "FN:1,notCalled", "FNDA:0,notCalled", "FNF:1", "FNH:0",
      "DA:1,0", "DA:2,1", "BRDA:1,0,0,0", "BRF:1", "BRH:0", "end_of_record", "",
    ].join("\n"));
    const result = buildCoverageInsightsReport({
      root, auditedSha: sha, reports: [definition],
      includeUncoveredElements: true,
      validateSonar: () => [{ status: "VALID" }],
      validateEvidence: () => ({ gitHead: sha }),
    });
    assert.deepEqual(result.scopes[0].files[0].uncoveredLines, [1]);
    assert.deepEqual(result.scopes[0].files[0].uncoveredFunctions, ["notCalled"]);
    assert.deepEqual(result.scopes[0].files[0].decisionPoints.filter((entry) => !entry.covered).map(({ line }) => line), [1]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("une évidence absente est signalée sans fabriquer un warning de seuil", () => {
  const root = tempRoot();
  try {
    fixture(root, { branchCovered: 0, branchTotal: 2, pct: 0 });
    const result = buildCoverageInsightsReport({ root, auditedSha: sha, reports: [definition], validateSonar: () => [{ status: "VALID" }], validateEvidence: () => { throw new Error("evidence missing"); } });
    assert.equal(result.scopes[0].state, "EVIDENCE_UNVERIFIED");
    assert.equal(result.warnings.some((warning) => warning.code === "COVERAGE_BELOW_TARGET"), false);
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "COVERAGE_EVIDENCE_UNVERIFIED"));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("un rapport absent devient NOT_MEASURED et ne relance aucun producteur", () => {
  const root = tempRoot();
  try {
    let validated = false;
    const result = buildCoverageInsightsReport({ root, auditedSha: sha, reports: [definition], validateSonar: () => { validated = true; return [{ status: "OMITTED", reason: "missing" }]; }, validateEvidence: () => ({ gitHead: sha }) });
    assert.equal(validated, true);
    assert.equal(result.scopes[0].state, "NOT_MEASURED");
    assert.equal(result.scopes[0].metrics.branches.pct, null);
    assert.equal(result.warnings.some((warning) => warning.code === "COVERAGE_BELOW_TARGET"), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("les rapports hors Web utilisent la preuve de publication canonique", () => {
  const root = tempRoot();
  try {
    mobileFixture(root);
    let validated = null;
    const result = buildCoverageInsightsReport({
      root,
      auditedSha: sha,
      reports: [mobileDefinition],
      validateSonar: () => [{ status: "VALID" }],
      validatePublicationProof: (input) => { validated = input; },
    });
    assert.equal(result.scopes[0].state, "MEASURED");
    assert.deepEqual(validated, { repositoryRoot: root, candidateSha: sha, scope: "mobile" });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("une couverture scoped ne réinjecte pas les métriques globales de duplication", () => {
  const root = tempRoot();
  try {
    fixture(root);
    const result = buildCoverageInsightsReport({
      root,
      auditedSha: sha,
      scope: "web",
      reports: [definition],
      validateSonar: () => [{ status: "VALID" }],
      validateEvidence: () => ({ gitHead: sha }),
      duplicationReport: {
        scope: "web",
        attributedResults: [{ scopeName: "runtime", occurrencePairs: 1 }],
        results: [{ scopeName: "runtime", metrics: { percentage: 99 }, applicationComparison: { status: "PASS" } }],
      },
    });
    assert.equal(result.scope, "web");
    assert.equal(result.duplication.scopes[0].state, "MEASURED");
    assert.equal(result.duplication.scopes[0].percentage, null);
    assert.equal(result.duplication.warnings.length, 0);
    assert.deepEqual(result.duplication.transverse, { state: "PRESENT", source: "GLOBAL_DUPLICATION_RATCHET" });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("un rapport de couverture scoped ne mélange pas les producteurs Web et Mobile", () => {
  const root = tempRoot();
  try {
    fixture(root);
    const result = buildCoverageInsightsReport({
      root,
      auditedSha: sha,
      scope: "web",
      reports: [definition, mobileDefinition],
      validateSonar: () => [{ status: "VALID" }],
      validateEvidence: () => ({ gitHead: sha }),
    });
    assert.deepEqual(result.scopes.map((entry) => entry.scope), ["web"]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("differentialCoverage reste NOT_MEASURED sans baseRef et classe les lignes modifiées par famille de risque", () => {
  const root = tempRoot();
  try {
    fixture(root);
    const withoutBase = buildCoverageInsightsReport({
      root,
      auditedSha: sha,
      reports: [definition],
      validateSonar: () => [{ status: "VALID" }],
      validateEvidence: () => ({ gitHead: sha }),
    });
    assert.equal(withoutBase.differentialCoverage.status, "NOT_MEASURED");
    assert.equal(withoutBase.differentialCoverage.reason, "BASE_REF_REQUIRED");

    const withBase = buildCoverageInsightsReport({
      root,
      auditedSha: sha,
      reports: [definition],
      validateSonar: () => [{ status: "VALID" }],
      validateEvidence: () => ({ gitHead: sha }),
      baseRef: "main~1",
      measureChangedLineCoverageFn: () => ({
        status: "OBSERVE",
        files: [{ path: "apps/web/src/lib/auth/session.ts", covered: 2, measured: 4, pct: 50 }],
        lines: { covered: 2, total: 4, pct: 50 },
        provenance: { baseRef: "main~1", currentRef: sha },
      }),
    });
    assert.equal(withBase.differentialCoverage.files[0].riskFamily, "security");
    assert.equal(withBase.differentialCoverage.files[0].uncovered, 2);
    assert.equal(withBase.differentialCoverage.byRiskFamily.security, 2);

    const incompleteLcov = buildCoverageInsightsReport({
      root,
      auditedSha: sha,
      reports: [definition],
      validateSonar: () => [{ status: "VALID" }],
      validateEvidence: () => ({ gitHead: sha }),
      baseRef: "main~1",
      measureChangedLineCoverageFn: () => ({
        status: "NOT_MEASURED",
        reason: "CHANGED_LINES_MISSING_FROM_LCOV",
        files: [{ path: "apps/web/src/lib/auth/session.ts", covered: 0, measured: 0, pct: null }],
        lines: { covered: 0, total: 0, pct: null },
        provenance: { baseRef: "main~1", currentRef: sha },
      }),
    });
    assert.equal(incompleteLcov.differentialCoverage.status, "NOT_MEASURED");
    assert.equal(incompleteLcov.differentialCoverage.reason, "CHANGED_LINES_MISSING_FROM_LCOV");
    assert.equal(incompleteLcov.differentialCoverage.byRiskFamily.security, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
