import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  REPORT_DEFINITIONS,
  assertCompleteSonarCoverageManifest,
  createSonarProducerResult,
  finalizeSonarAnalysis,
  prepareSonarFullCoverage,
  prepareSonarPartialCoverage,
  stageSonarCoverageReport,
  validateSonarCoverageReports,
} from "./prepare-sonarqube-coverage.mjs";

function fixtureRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-"));
  fs.mkdirSync(path.join(root, "apps", "web", "coverage"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "web", "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps", "web", "src", "feature.ts"), "export const feature = 1;\n");
  fs.writeFileSync(path.join(root, "apps", "web", "coverage", "coverage-summary.json"), JSON.stringify({
    total: {
      lines: { total: 1, covered: 1 },
      branches: { total: 1, covered: 1 },
      functions: { total: 1, covered: 1 },
    },
    "src/feature.ts": {
      lines: { total: 1, covered: 1 },
      branches: { total: 1, covered: 1 },
      functions: { total: 1, covered: 1 },
    },
  }));
  fs.writeFileSync(path.join(root, "apps", "web", "coverage", "lcov.info"), [
    "TN:",
    "SF:src\\feature.ts",
    "FN:1,feature",
    "FNDA:1,feature",
    "FNF:1",
    "FNH:1",
    "DA:1,1",
    "BRDA:1,0,0,1",
    "BRF:1",
    "BRH:1",
    "LF:1",
    "LH:1",
    "end_of_record",
    "",
  ].join("\n"));
  return root;
}

function ensureProperties(root) {
  const propertiesPath = path.join(root, "sonar-project.properties");
  fs.writeFileSync(propertiesPath, [
    "sonar.projectKey=fixture",
    "sonar.sources=.",
    "sonar.exclusions=apps/web/public/report-reference-templates/source/multi-action.html,apps/web/public/report-reference-templates/source/single-action.html,apps/web/public/report-reference-templates/source/one-page-summary.html,documentation/features/reports/reference-templates/source/multi-action.html,documentation/features/reports/reference-templates/source/single-action.html,documentation/features/reports/reference-templates/source/one-page-summary.html",
    "sonar.javascript.lcov.reportPaths=apps/web/coverage/lcov.info,apps/mobile/coverage/lcov.info,scripts/coverage/lcov.info",
    "sonar.python.coverage.reportPaths=maintenance/python/coverage.xml",
    "",
  ].join("\n"));
}

function writeValidReport(root, scope) {
  ensureProperties(root);
  const definition = REPORT_DEFINITIONS.find((candidate) => candidate.scope === scope);
  if (definition.format === "cobertura") {
    fs.mkdirSync(path.join(root, "maintenance", "python", "src"), { recursive: true });
    fs.writeFileSync(path.join(root, "maintenance", "python", "src", "module.py"), "value = 1\n");
    fs.mkdirSync(path.dirname(path.join(root, definition.coveragePath)), { recursive: true });
    fs.writeFileSync(path.join(root, definition.coveragePath), [
      "<?xml version=\"1.0\" ?>",
      "<coverage><packages><package name=\"src\"><classes>",
      "<class name=\"module\" filename=\"src/module.py\"><lines><line number=\"1\" hits=\"1\"/></lines></class>",
      "</classes></package></packages></coverage>",
    ].join(""));
    return;
  }
  const relativeSource = scope === "node" ? "scripts/fixture/runner.mjs" : `src/${scope}.ts`;
  const sourcePath = path.join(root, ...(definition.sourceRoot === "." ? [] : definition.sourceRoot.split("/")), ...relativeSource.split("/"));
  fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
  fs.writeFileSync(sourcePath, "export const value = 1;\n");
  fs.mkdirSync(path.dirname(path.join(root, definition.lcovPath)), { recursive: true });
  fs.writeFileSync(path.join(root, definition.summaryPath), JSON.stringify({
    total: {
      lines: { total: 1, covered: 1 },
      branches: { total: 0, covered: 0 },
      functions: { total: 1, covered: 1 },
    },
    [relativeSource]: {
      lines: { total: 1, covered: 1 },
      branches: { total: 0, covered: 0 },
      functions: { total: 1, covered: 1 },
    },
  }));
  fs.writeFileSync(path.join(root, definition.lcovPath), [
    "TN:",
    `SF:${relativeSource}`,
    "FN:1,runner",
    "FNDA:1,runner",
    "FNF:1",
    "FNH:1",
    "DA:1,1",
    "LF:1",
    "LH:1",
    "end_of_record",
    "",
  ].join("\n"));
}

function writeProducerResults(root, { analyzedSha = "sha-current", runId = "run-1", failedScopes = [], missingScopes = [], producerStartedAt = null } = {}) {
  ensureProperties(root);
  const resultsDir = path.join(root, "artifacts", "sonarqube-results");
  fs.mkdirSync(resultsDir, { recursive: true });
  for (const definition of REPORT_DEFINITIONS) {
    if (missingScopes.includes(definition.scope)) continue;
    const failed = failedScopes.includes(definition.scope);
    const result = createSonarProducerResult({
      scope: definition.scope,
      analyzedSha,
      runId,
      producerOutcome: failed ? "failure" : "success",
      validatorOutcome: failed && !producerStartedAt ? "skipped" : "success",
      producerStartedAt,
    });
    fs.writeFileSync(path.join(resultsDir, `${definition.scope}.json`), `${JSON.stringify(result, null, 2)}\n`);
  }
  return resultsDir;
}

test("normalizes workspace-relative SF paths and verifies LCOV against JSON summary", () => {
  const root = fixtureRoot();
  const result = validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
  });
  assert.equal(result[0].normalized, true);
  assert.match(fs.readFileSync(path.join(root, "apps/web/coverage/lcov.info"), "utf8"), /SF:apps\/web\/src\/feature\.ts/);
});

test("uses one repository-relative identity for Windows JSON keys and Linux LCOV sources", () => {
  const root = fixtureRoot();
  const summaryPath = path.join(root, "apps/web/coverage/coverage-summary.json");
  const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
  const row = summary["src/feature.ts"];
  delete summary["src/feature.ts"];
  summary["C:\\agent\\_work\\checkout\\apps\\web\\src\\feature.ts"] = row;
  fs.writeFileSync(summaryPath, JSON.stringify(summary));
  const lcovPath = path.join(root, "apps/web/coverage/lcov.info");
  const lcov = fs.readFileSync(lcovPath, "utf8")
    .replace("SF:src\\feature.ts", "SF:/tmp/relocated/checkout/apps/web/src/feature.ts");
  fs.writeFileSync(lcovPath, lcov);

  const result = validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
  });
  assert.equal(result[0].files, 1);
  assert.match(fs.readFileSync(lcovPath, "utf8"), /SF:apps\/web\/src\/feature\.ts/);
});

test("rejects JSON and LCOV paths that collide after normalization", () => {
  const jsonRoot = fixtureRoot();
  try {
    const summaryPath = path.join(jsonRoot, "apps/web/coverage/coverage-summary.json");
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    summary["C:\\agent\\_work\\checkout\\apps\\web\\src\\feature.ts"] = summary["src/feature.ts"];
    fs.writeFileSync(summaryPath, JSON.stringify(summary));
    assert.throws(() => validateSonarCoverageReports({
      root: jsonRoot,
      reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
    }), /summary paths collide after normalization/);
  } finally {
    fs.rmSync(jsonRoot, { recursive: true, force: true });
  }

  const lcovRoot = fixtureRoot();
  try {
    const lcovPath = path.join(lcovRoot, "apps/web/coverage/lcov.info");
    fs.appendFileSync(lcovPath, [
      "SF:/tmp/relocated/checkout/apps/web/src/feature.ts",
      "DA:1,1",
      "end_of_record",
      "",
    ].join("\n"));
    assert.throws(() => validateSonarCoverageReports({
      root: lcovRoot,
      reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
    }), /LCOV sources collide after normalization/);
  } finally {
    fs.rmSync(lcovRoot, { recursive: true, force: true });
  }
});

test("fails closed when LCOV points to a missing source", () => {
  const root = fixtureRoot();
  const lcovPath = path.join(root, "apps/web/coverage/lcov.info");
  const original = fs.readFileSync(lcovPath, "utf8");
  fs.writeFileSync(lcovPath, original.replace("src\\feature.ts", "src\\missing.ts"));
  assert.throws(() => validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
  }), /do not resolve|does not resolve/);
});

test("fails closed when an LCOV source resolves to a directory", () => {
  const root = fixtureRoot();
  const sourcePath = path.join(root, "apps/web/src/feature.ts");
  fs.rmSync(sourcePath);
  fs.mkdirSync(sourcePath);

  assert.throws(() => validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
  }), (error) => error instanceof Error && /does not resolve/.test(error.message));
});

test("fails closed when an LCOV report is absent", () => {
  const root = fixtureRoot();
  fs.rmSync(path.join(root, "apps/web/coverage/lcov.info"));
  assert.throws(() => validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
  }), /LCOV report is missing/);
});

test("normalizes Node LCOV paths rooted at the repository", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-node-"));
  fs.mkdirSync(path.join(root, "scripts", "coverage"), { recursive: true });
  fs.mkdirSync(path.join(root, "scripts", "fixture"), { recursive: true });
  fs.writeFileSync(path.join(root, "scripts", "fixture", "runner.mjs"), "export const runner = 1;\n");
  fs.writeFileSync(path.join(root, "scripts", "coverage", "coverage-summary.json"), JSON.stringify({
    total: {
      lines: { total: 1, covered: 1 },
      branches: { total: 0, covered: 0 },
      functions: { total: 1, covered: 1 },
    },
    "scripts/fixture/runner.mjs": {
      lines: { total: 1, covered: 1 },
      branches: { total: 0, covered: 0 },
      functions: { total: 1, covered: 1 },
    },
  }));
  fs.writeFileSync(path.join(root, "scripts", "coverage", "lcov.info"), [
    "TN:",
    "SF:scripts\\fixture\\runner.mjs",
    "FN:1,runner",
    "FNDA:1,runner",
    "FNF:1",
    "FNH:1",
    "DA:1,1",
    "LF:1",
    "LH:1",
    "end_of_record",
    "",
  ].join("\n"));
  const result = validateSonarCoverageReports({
    root,
    reports: [{ scope: "node", lcovPath: "scripts/coverage/lcov.info", summaryPath: "scripts/coverage/coverage-summary.json", sourceRoot: "." }],
  });
  assert.equal(result[0].files, 1);
  assert.match(fs.readFileSync(path.join(root, "scripts/coverage/lcov.info"), "utf8"), /SF:scripts\/fixture\/runner\.mjs/);
});

test("validates Python Cobertura paths and rejects empty measurements", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-python-"));
  fs.mkdirSync(path.join(root, "maintenance", "python", "coverage"), { recursive: true });
  fs.mkdirSync(path.join(root, "maintenance", "python", "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "maintenance", "python", "src", "module.py"), "value = 1\n");
  const coveragePath = path.join(root, "maintenance", "python", "coverage.xml");
  fs.writeFileSync(coveragePath, [
    "<?xml version=\"1.0\" ?>",
    "<coverage line-rate=\"0.5\"><packages><package name=\"src\"><classes>",
    "<class name=\"module\" filename=\"src/module.py\"><methods></methods><lines><line number=\"1\" hits=\"1\"/></lines></class>",
    "</classes></package></packages></coverage>",
  ].join(""));
  const result = validateSonarCoverageReports({
    root,
    reports: [{ scope: "python", format: "cobertura", coveragePath: "maintenance/python/coverage.xml", sourceRoot: "maintenance/python" }],
  });
  assert.equal(result[0].files, 1);
  fs.writeFileSync(coveragePath, "<coverage><packages><package><classes><class filename=\"src/module.py\"><lines/></class></classes></package></packages></coverage>");
  assert.throws(() => validateSonarCoverageReports({
    root,
    reports: [{ scope: "python", format: "cobertura", coveragePath: "maintenance/python/coverage.xml", sourceRoot: "maintenance/python" }],
  }), /no instrumented classes with line measurements/);
});

test("imports four validated reports and produces a complete SonarQube manifest", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-partial-all-"));
  for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
  const resultsDir = writeProducerResults(root);
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  });
  assert.equal(manifest.statuses.sonarCoverage, "COMPLETE");
  assert.equal(manifest.statuses.sonarTests, "PASS");
  assert.equal(manifest.statuses.sonarIntegrity, "PASS");
  assert.equal(manifest.reports.filter((report) => report.imported).length, 4);
  assert.match(fs.readFileSync(path.join(root, "artifacts", "sonar-project.properties"), "utf8"), /sonar\.javascript\.lcov\.reportPaths=.*apps\/web\/coverage\/lcov\.info/);
  assert.match(fs.readFileSync(path.join(root, "artifacts", "sonar-project.properties"), "utf8"), /sonar\.python\.coverage\.reportPaths=maintenance\/python\/coverage\.xml/);
  assert.match(fs.readFileSync(path.join(root, "artifacts", "sonar-project.properties"), "utf8"), /^sonar\.sources=\.$/m);
  assert.match(fs.readFileSync(path.join(root, "artifacts", "sonar-project.properties"), "utf8"), /^sonar\.exclusions=apps\/web\/public\/report-reference-templates\/source\/multi-action\.html,apps\/web\/public\/report-reference-templates\/source\/single-action\.html,apps\/web\/public\/report-reference-templates\/source\/one-page-summary\.html,documentation\/features\/reports\/reference-templates\/source\/multi-action\.html,documentation\/features\/reports\/reference-templates\/source\/single-action\.html,documentation\/features\/reports\/reference-templates\/source\/one-page-summary\.html$/m);
  const fullResultsDir = writeProducerResults(root, { analyzedSha: "a".repeat(40) });
  assert.equal(prepareSonarFullCoverage({
    root,
    producerResultsDir: fullResultsDir,
    analyzedSha: "a".repeat(40),
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts", "sonar-project-full.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest-full.json"),
  }).statuses.sonarCoverage, "COMPLETE");
});

test("canonical SonarQube FULL preparation rejects a partial or failed manifest", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-full-reject-"));
  for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
  const resultsDir = writeProducerResults(root, { analyzedSha: "a".repeat(40), failedScopes: ["web"] });
  assert.throws(() => prepareSonarFullCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "a".repeat(40),
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  }), /requires COMPLETE coverage|requires PASS tests/);
});

test("finalization requires complete coverage and passing tests as well as integrity", () => {
  const base = { analyzedSha: "sha-current", runId: "run-1", reports: [] };
  for (const statuses of [
    { sonarCoverage: "PARTIAL", sonarTests: "PASS", sonarIntegrity: "PASS" },
    { sonarCoverage: "COMPLETE", sonarTests: "FAIL", sonarIntegrity: "PASS" },
    { sonarCoverage: "COMPLETE", sonarTests: "PASS", sonarIntegrity: "FAIL" },
  ]) {
    assert.equal(finalizeSonarAnalysis({ manifest: { ...base, statuses }, scannerOutcome: "success", preparationOutcome: "success" }), 1);
  }
  assert.equal(finalizeSonarAnalysis({
    manifest: { ...base, statuses: { sonarCoverage: "COMPLETE", sonarTests: "PASS", sonarIntegrity: "PASS" } },
    scannerOutcome: "success",
    preparationOutcome: "success",
  }), 0);
  assert.equal(assertCompleteSonarCoverageManifest({
    schemaVersion: 1,
    analyzedSha: "a".repeat(40),
    runId: "run-1",
    statuses: { sonarCoverage: "COMPLETE", sonarTests: "PASS", sonarIntegrity: "PASS" },
    reports: REPORT_DEFINITIONS.map((definition) => ({
      scope: definition.scope,
      path: definition.format === "cobertura" ? definition.coveragePath : definition.lcovPath,
      producerStatus: "PASS",
      validatorStatus: "PASS",
      imported: true,
    })),
  }).runId, "run-1");
});

test("keeps a failed Node producer visible and imports the other three reports", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-partial-node-failure-"));
  for (const scope of ["web", "mobile", "python"]) writeValidReport(root, scope);
  const resultsDir = writeProducerResults(root, { failedScopes: ["node"] });
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  });
  assert.equal(manifest.statuses.sonarCoverage, "PARTIAL");
  assert.equal(manifest.statuses.sonarTests, "FAIL");
  assert.equal(manifest.statuses.sonarIntegrity, "PASS");
  assert.equal(manifest.reports.find((report) => report.scope === "node").imported, false);
  const properties = fs.readFileSync(path.join(root, "artifacts", "sonar-project.properties"), "utf8");
  assert.doesNotMatch(properties, /scripts\/coverage\/lcov\.info/);
  assert.match(properties, /apps\/web\/coverage\/lcov\.info/);
});

test("best-effort imports fresh structurally valid coverage while preserving failed tests", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-best-effort-"));
  const producerStartedAt = Date.now() - 100;
  for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
  const resultsDir = writeProducerResults(root, { failedScopes: ["web"], producerStartedAt });
  const options = {
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    allowPartialOnTestFailure: true,
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  };
  const manifest = prepareSonarPartialCoverage(options);
  const web = manifest.reports.find((report) => report.scope === "web");
  assert.equal(web.imported, true);
  assert.equal(web.producerStatus, "FAIL");
  assert.equal(web.validatorStatus, "PASS");
  assert.equal(web.coverageMode, "BEST_EFFORT_PARTIAL");
  assert.equal(manifest.statuses.sonarTests, "FAIL");
  assert.equal(manifest.statuses.sonarIntegrity, "PASS");
  assert.match(fs.readFileSync(options.propertiesOut, "utf8"), /apps\/web\/coverage\/lcov\.info/);
  assert.equal(finalizeSonarAnalysis({ manifest, scannerOutcome: "success", preparationOutcome: "success" }), 1);

  const strictManifest = prepareSonarPartialCoverage({ ...options, allowPartialOnTestFailure: false });
  assert.equal(strictManifest.reports.find((report) => report.scope === "web").imported, false);
});

test("best-effort rejects stale, missing, empty, and structurally invalid reports", () => {
  const cases = [
    { name: "stale", mutate: () => {}, stale: true },
    { name: "missing", mutate: (root) => fs.rmSync(path.join(root, "apps/web/coverage/lcov.info")) },
    { name: "empty", mutate: (root) => fs.writeFileSync(path.join(root, "apps/web/coverage/lcov.info"), "") },
    { name: "corrupt", mutate: (root) => fs.writeFileSync(path.join(root, "apps/web/coverage/lcov.info"), "not-lcov") },
  ];
  for (const scenario of cases) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `cleanmymap-sonar-best-effort-${scenario.name}-`));
    for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
    const producerStartedAt = scenario.stale ? Date.now() + 10_000 : Date.now() - 100;
    if (!scenario.stale) writeValidReport(root, "web");
    scenario.mutate(root);
    const resultsDir = writeProducerResults(root, { analyzedSha: "sha-current", runId: "run-1", failedScopes: ["web"], producerStartedAt });
    const manifest = prepareSonarPartialCoverage({
      root,
      producerResultsDir: resultsDir,
      analyzedSha: "sha-current",
      runId: "run-1",
      allowPartialOnTestFailure: true,
      propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
      manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
    });
    const web = manifest.reports.find((report) => report.scope === "web");
    assert.equal(web.imported, false, scenario.name);
    assert.equal(manifest.statuses.sonarTests, "FAIL", scenario.name);
    assert.equal(manifest.statuses.sonarIntegrity, "FAIL", scenario.name);
  }
});

test("omits a corrupted LCOV while preserving valid reports and its diagnostic", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-partial-corrupt-"));
  for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
  const webPath = path.join(root, "apps", "web", "coverage", "lcov.info");
  fs.writeFileSync(webPath, fs.readFileSync(webPath, "utf8").replace("src/web.ts", "src/missing.ts"));
  const resultsDir = writeProducerResults(root);
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  });
  const web = manifest.reports.find((report) => report.scope === "web");
  assert.equal(web.imported, false);
  assert.equal(web.validatorStatus, "FAIL");
  assert.equal(web.integrityIssue, true);
  assert.equal(manifest.statuses.sonarIntegrity, "FAIL");
  assert.match(web.reason, /does not resolve/);
  assert.equal(manifest.reports.filter((report) => report.imported).length, 3);
  assert.equal(finalizeSonarAnalysis({ manifest, scannerOutcome: "success", preparationOutcome: "success" }), 1);
});

test("fails integrity when a PASS report is absent at import while the scanner can continue", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-partial-missing-"));
  for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
  const resultsDir = writeProducerResults(root);
  fs.rmSync(path.join(root, "scripts", "coverage", "lcov.info"));
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  });
  const node = manifest.reports.find((report) => report.scope === "node");
  assert.equal(node.imported, false);
  assert.equal(node.validatorStatus, "FAIL");
  assert.equal(node.omission.kind, "INVALID_ARTIFACT");
  assert.equal(manifest.statuses.sonarIntegrity, "FAIL");
  assert.equal(finalizeSonarAnalysis({ manifest, scannerOutcome: "success", preparationOutcome: "success" }), 1);
});

test("allows static analysis with no coverage and omits every coverage property", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-partial-none-"));
  const resultsDir = writeProducerResults(root, { missingScopes: REPORT_DEFINITIONS.map((definition) => definition.scope) });
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  });
  assert.equal(manifest.statuses.sonarCoverage, "UNAVAILABLE");
  assert.equal(manifest.statuses.sonarTests, "NOT_RUN");
  assert.equal(manifest.statuses.sonarIntegrity, "FAIL");
  const properties = fs.readFileSync(path.join(root, "artifacts", "sonar-project.properties"), "utf8");
  assert.doesNotMatch(properties, /sonar\.javascript\.lcov\.reportPaths=/);
  assert.doesNotMatch(properties, /sonar\.python\.coverage\.reportPaths=/);
});

test("prepares static analysis after all four producers fail while FINALIZE remains failed", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-partial-all-failed-"));
  const resultsDir = writeProducerResults(root, { failedScopes: REPORT_DEFINITIONS.map((definition) => definition.scope) });
  const propertiesOut = path.join(root, "artifacts", "sonar-project.properties");
  const manifestOut = path.join(root, "artifacts", "sonarqube-manifest.json");
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut,
    manifestOut,
  });
  const properties = fs.readFileSync(propertiesOut, "utf8");
  const persistedManifest = JSON.parse(fs.readFileSync(manifestOut, "utf8"));

  assert.equal(manifest.statuses.sonarCoverage, "UNAVAILABLE");
  assert.equal(manifest.statuses.sonarTests, "FAIL");
  assert.equal(manifest.statuses.sonarIntegrity, "PASS");
  assert.equal(persistedManifest.statuses.sonarCoverage, "UNAVAILABLE");
  assert.equal(persistedManifest.statuses.sonarTests, "FAIL");
  assert.doesNotMatch(properties, /sonar\.javascript\.lcov\.reportPaths=/);
  assert.doesNotMatch(properties, /sonar\.python\.coverage\.reportPaths=/);
  assert.equal(finalizeSonarAnalysis({ manifest, scannerOutcome: "success", preparationOutcome: "success" }), 1);
});

test("omits a producer result attached to another SHA/run by domain and keeps static analysis available", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-partial-stale-"));
  for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
  const resultsDir = writeProducerResults(root);
  const nodeResultPath = path.join(resultsDir, "node.json");
  const nodeResult = JSON.parse(fs.readFileSync(nodeResultPath, "utf8"));
  nodeResult.producer.status = "FAIL";
  nodeResult.validator.status = "PASS";
  nodeResult.producerStartedAt = Date.now() - 100;
  nodeResult.analyzedSha = "sha-other";
  nodeResult.runId = "run-other";
  fs.writeFileSync(nodeResultPath, `${JSON.stringify(nodeResult, null, 2)}\n`);
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    allowPartialOnTestFailure: true,
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  });
  const node = manifest.reports.find((report) => report.scope === "node");
  assert.equal(node.imported, false);
  assert.equal(node.producerStatus, "FAIL");
  assert.equal(node.omission.kind, "INVALID_PROVENANCE");
  assert.match(node.reason, /not attached to the analyzed SHA\/run/);
  assert.equal(manifest.statuses.sonarCoverage, "PARTIAL");
  assert.equal(manifest.statuses.sonarIntegrity, "FAIL");
  assert.equal(manifest.omittedResults.some((omission) => omission.scope === "node" && omission.kind === "INVALID_PROVENANCE"), true);
  const properties = fs.readFileSync(path.join(root, "artifacts", "sonar-project.properties"), "utf8");
  assert.doesNotMatch(properties, /scripts\/coverage\/lcov\.info/);
  assert.match(properties, /apps\/web\/coverage\/lcov\.info/);
  assert.equal(finalizeSonarAnalysis({ manifest, scannerOutcome: "success", preparationOutcome: "success" }), 1);
});

test("isolates malformed producer results without aborting the partial scanner preparation", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-partial-malformed-"));
  for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
  const resultsDir = writeProducerResults(root);
  fs.writeFileSync(path.join(resultsDir, "web.json"), "{ malformed");
  fs.writeFileSync(path.join(resultsDir, "mobile.json"), JSON.stringify({
    schemaVersion: 1,
    scope: "mobile",
    analyzedSha: "sha-current",
    runId: "run-1",
    producer: {},
    validator: {},
  }));
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts", "sonar-project.properties"),
    manifestOut: path.join(root, "artifacts", "sonarqube-manifest.json"),
  });
  const web = manifest.reports.find((report) => report.scope === "web");
  assert.equal(web.imported, false);
  assert.equal(web.omission.kind, "MALFORMED_RESULT");
  const mobile = manifest.reports.find((report) => report.scope === "mobile");
  assert.equal(mobile.imported, false);
  assert.equal(mobile.omission.kind, "MALFORMED_RESULT");
  assert.equal(manifest.statuses.sonarIntegrity, "FAIL");
  assert.equal(finalizeSonarAnalysis({ manifest, scannerOutcome: "success", preparationOutcome: "success" }), 1);
});

test("final status keeps a successful scan distinct from failed preparation tests", () => {
  const manifest = {
    analyzedSha: "sha-current",
    statuses: { sonarCoverage: "PARTIAL", sonarTests: "FAIL" },
    reports: [],
  };
  assert.equal(finalizeSonarAnalysis({ manifest, scannerOutcome: "success", preparationOutcome: "failure" }), 1);
  assert.equal(finalizeSonarAnalysis({ manifest: { ...manifest, statuses: { ...manifest.statuses, sonarIntegrity: "PASS" } }, scannerOutcome: "success", preparationOutcome: "success" }), 1);
  assert.equal(finalizeSonarAnalysis({ manifest: { ...manifest, statuses: { ...manifest.statuses, sonarIntegrity: "FAIL" } }, scannerOutcome: "success", preparationOutcome: "success" }), 1);
});

test("rejects unknown scopes, empty LCOV and source traversal", () => {
  const root = fixtureRoot();
  assert.throws(() => stageSonarCoverageReport({ root, scope: "unknown", outputRoot: path.join(root, "artifacts") }), /Unknown SonarQube coverage scope/);
  fs.writeFileSync(path.join(root, "apps/web/coverage/lcov.info"), "");
  assert.throws(() => validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
  }), /LCOV report is empty/);
  fs.writeFileSync(path.join(root, "apps/web/coverage/lcov.info"), "SF:../../../../outside.ts\nDA:1,1\nend_of_record\n");
  assert.throws(() => validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
  }), /escapes the checked-out source root|does not resolve/);
});

test("accepts an absolute LCOV source and rejects invalid or incoherent counters", () => {
  const root = fixtureRoot();
  const source = path.join(root, "apps", "web", "src", "feature.ts");
  const lcovPath = path.join(root, "apps", "web", "coverage", "lcov.info");
  const summaryPath = path.join(root, "apps", "web", "coverage", "coverage-summary.json");
  fs.writeFileSync(lcovPath, [
    `SF:${source}`,
    "DA:1,1",
    "LF:1",
    "LH:1",
    "end_of_record",
  ].join("\n"));
  fs.writeFileSync(summaryPath, JSON.stringify({
    total: { lines: { total: 1, covered: 1 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 } },
    "src/feature.ts": { lines: { total: 1, covered: 1 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 } },
  }));
  assert.equal(validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
    write: false,
  })[0].files, 1);

  for (const metric of ["DA:-1,1", "DA:1,-1", "BRDA:1,0,0,-2", "BRDA:1,0,0,1.5", "BRDA:1,0,0,NaN", "BRDA:1,0,0,", "FNDA:-1,fn"]) {
    fs.writeFileSync(lcovPath, `SF:src/feature.ts\n${metric}\nend_of_record\n`);
    assert.throws(() => validateSonarCoverageReports({
      root,
      reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
      write: false,
    }), /Invalid LCOV/);
  }
  fs.writeFileSync(lcovPath, "SF:src/feature.ts\nDA:1,1\nend_of_record\n");
  fs.writeFileSync(summaryPath, JSON.stringify({
    total: { lines: { total: 2, covered: 2 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 } },
    "src/feature.ts": { lines: { total: 1, covered: 1 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 } },
  }));
  assert.throws(() => validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
    write: false,
  }), /totals do not match/);
});

test("applique la sémantique V8 des compteurs BRDA sans assouplir les autres métriques", () => {
  const root = fixtureRoot();
  const lcovPath = path.join(root, "apps/web/coverage/lcov.info");
  const summaryPath = path.join(root, "apps/web/coverage/coverage-summary.json");
  for (const [taken, expectedCovered] of [["-", 0], ["-1", 0], ["0", 0], ["1", 1], ["7", 1]]) {
    fs.writeFileSync(lcovPath, [
      "SF:src/feature.ts",
      "DA:1,1",
      `BRDA:1,0,0,${taken}`,
      "end_of_record",
    ].join("\n"));
    const summary = {
      total: { lines: { total: 1, covered: 1 }, branches: { total: 1, covered: expectedCovered }, functions: { total: 0, covered: 0 } },
      "src/feature.ts": { lines: { total: 1, covered: 1 }, branches: { total: 1, covered: expectedCovered }, functions: { total: 0, covered: 0 } },
    };
    fs.writeFileSync(summaryPath, JSON.stringify(summary));
    const result = validateSonarCoverageReports({
      root,
      reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
      write: false,
    });
    assert.deepEqual(result[0].totals.branches, { total: 1, covered: expectedCovered });
  }
});

test("rejects mismatched LCOV sources and malformed Cobertura measurements", () => {
  const root = fixtureRoot();
  fs.writeFileSync(path.join(root, "apps/web/src/other.ts"), "export const other = 1;\n");
  fs.writeFileSync(path.join(root, "apps/web/coverage/coverage-summary.json"), JSON.stringify({
    total: { lines: { total: 1, covered: 1 }, branches: { total: 1, covered: 1 }, functions: { total: 1, covered: 1 } },
    "src/other.ts": { lines: { total: 1, covered: 1 }, branches: { total: 1, covered: 1 }, functions: { total: 1, covered: 1 } },
  }));
  assert.throws(() => validateSonarCoverageReports({
    root,
    reports: [{ scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", sourceRoot: "apps/web" }],
    write: false,
  }), /sources do not match/);

  const definition = { scope: "python", format: "cobertura", coveragePath: "maintenance/python/coverage.xml", sourceRoot: "maintenance/python" };
  fs.mkdirSync(path.join(root, "maintenance/python/src"), { recursive: true });
  fs.writeFileSync(path.join(root, "maintenance/python/src/module.py"), "value = 1\n");
  const coveragePath = path.join(root, definition.coveragePath);
  fs.mkdirSync(path.dirname(coveragePath), { recursive: true });
  for (const xml of [
    "<coverage><class>",
    "<coverage><class filename=\"src/module.py\"><lines><line number=\"x\" hits=\"1\"/></lines></class>",
    "<coverage><class filename=\"src/module.py\"><lines><line number=\"1\" hits=\"-1\"/></lines></class>",
    "<coverage><class filename=\"src/module.py\"><lines><line number=\"1\" hits=\"1\"/>",
  ]) {
    fs.writeFileSync(coveragePath, xml);
    assert.throws(() => validateSonarCoverageReports({ root, reports: [definition], write: false }), /coverage XML/);
  }
});

test("keeps producer provenance and duplicate results fail-closed", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-provenance-"));
  for (const definition of REPORT_DEFINITIONS) writeValidReport(root, definition.scope);
  const resultsDir = writeProducerResults(root, { missingScopes: ["python"] });
  const duplicate = JSON.parse(fs.readFileSync(path.join(resultsDir, "web.json"), "utf8"));
  fs.writeFileSync(path.join(resultsDir, "web-copy.json"), JSON.stringify(duplicate));
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts/sonar-project.properties"),
    manifestOut: path.join(root, "artifacts/sonarqube-manifest.json"),
  });
  assert.equal(manifest.reports.find((report) => report.scope === "web").omission.kind, "DUPLICATE_RESULT");
  assert.equal(manifest.reports.find((report) => report.scope === "python").omission.kind, "MISSING_RESULT");
  assert.equal(manifest.statuses.sonarIntegrity, "FAIL");
});

test("reports producer PASS with validator NOT_RUN and producer FAIL without a false import", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-statuses-"));
  for (const scope of ["web", "mobile", "node", "python"]) writeValidReport(root, scope);
  const resultsDir = writeProducerResults(root);
  const webPath = path.join(resultsDir, "web.json");
  const web = JSON.parse(fs.readFileSync(webPath, "utf8"));
  web.validator.status = "NOT_RUN";
  web.validator.outcome = "skipped";
  fs.writeFileSync(webPath, JSON.stringify(web));
  const nodePath = path.join(resultsDir, "node.json");
  const node = JSON.parse(fs.readFileSync(nodePath, "utf8"));
  node.producer.status = "FAIL";
  node.producer.outcome = "failure";
  node.validator.status = "PASS";
  fs.writeFileSync(nodePath, JSON.stringify(node));
  const manifest = prepareSonarPartialCoverage({
    root,
    producerResultsDir: resultsDir,
    analyzedSha: "sha-current",
    runId: "run-1",
    propertiesOut: path.join(root, "artifacts/sonar-project.properties"),
    manifestOut: path.join(root, "artifacts/sonarqube-manifest.json"),
  });
  assert.equal(manifest.reports.find((report) => report.scope === "web").imported, false);
  assert.equal(manifest.reports.find((report) => report.scope === "node").imported, false);
  assert.equal(manifest.statuses.sonarTests, "FAIL");
  assert.equal(finalizeSonarAnalysis({ manifest, scannerOutcome: "success", preparationOutcome: "success" }), 1);
});

test("refuses staging coverage outside the artifact output root", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sonar-output-"));
  const escapedName = `${path.basename(root)}-outside`;
  const escaped = path.join(path.dirname(root), escapedName);
  fs.mkdirSync(escaped, { recursive: true });
  fs.writeFileSync(path.join(escaped, "lcov.info"), "SF:fixture.ts\nDA:1,1\nend_of_record\n");
  fs.writeFileSync(path.join(escaped, "summary.json"), JSON.stringify({
    total: { lines: { total: 1, covered: 1 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 } },
    "fixture.ts": { lines: { total: 1, covered: 1 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 } },
  }));
  fs.writeFileSync(path.join(root, "fixture.ts"), "export const fixture = 1;\n");
  assert.throws(() => stageSonarCoverageReport({
    root,
    scope: "custom",
    outputRoot: path.join(root, "artifacts", "out"),
    reports: [{ scope: "custom", lcovPath: `../${escapedName}/lcov.info`, summaryPath: `../${escapedName}/summary.json`, sourceRoot: "." }],
  }), /escapes its artifact root/);
});
