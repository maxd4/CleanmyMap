import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import yaml from "js-yaml";

import { assertFullCoverageJobs } from "../ci/full-coverage-gate.mjs";

const root = process.cwd();
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const workflow = () => yaml.load(read(".github/workflows/sonarqube-manual.yml"));
const ciWorkflow = () => yaml.load(read(".github/workflows/ci.yml"));
const step = (steps, name) => steps.find((candidate) => candidate.name === name);

test("CI isolates manual FULL runs and preserves active DEVELOPMENT validation", () => {
  const parsed = ciWorkflow();
  assert.match(parsed.concurrency.group, /github\.event_name == 'workflow_dispatch'/);
  assert.match(parsed.concurrency.group, /inputs\.validation_mode == 'FULL'/);
  assert.match(parsed.concurrency.group, /'FULL'/);
  assert.match(parsed.concurrency.group, /'DEVELOPMENT'/);
  assert.match(parsed.concurrency["cancel-in-progress"], /!\(github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'\)/);
});

test("Vitest keeps JSON summaries and emits LCOV for both workspaces", () => {
  assert.equal(fs.existsSync(path.join(root, "apps/web/vitest.config.ts")), false);
  for (const configPath of ["apps/web/vitest.config.mts", "apps/mobile/vitest.config.ts"]) {
    const config = read(configPath);
    assert.match(config, /json-summary/);
    assert.match(config, /lcovonly/);
  }
});

test("Node and Python generators use the locked coverage tools", () => {
  const packageJson = JSON.parse(read("package.json"));
  assert.equal(packageJson.scripts["test:coverage:node"], "node scripts/ci/run-node-coverage.mjs");
  assert.equal(packageJson.scripts["test:coverage:python"], "node scripts/ci/run-python-coverage.mjs");
  assert.equal(packageJson.devDependencies.c8, "12.0.0");
  const pythonRequirements = read("maintenance/python/requirements-dev.txt");
  const pythonLock = read("maintenance/python/requirements-lock.txt");
  assert.match(pythonRequirements, /^coverage>=7\.17\.5,<8$/m);
  assert.match(pythonLock, /^coverage==7\.18\.0$/m);
});

test("SonarQube receives Web, mobile and Node LCOV plus Python coverage", () => {
  const properties = read("sonar-project.properties");
  assert.match(properties, /^sonar\.javascript\.lcov\.reportPaths=apps\/web\/coverage\/lcov\.info,apps\/mobile\/coverage\/lcov\.info,scripts\/coverage\/lcov\.info$/m);
  assert.match(properties, /^sonar\.python\.coverage\.reportPaths=maintenance\/python\/coverage\.xml$/m);
  assert.doesNotMatch(properties, /\*\*\/test\/\*\*/);
  assert.match(properties, /\*\*\/tests\/\*\*/);
  assert.match(properties, /\*\*\/__tests__\/\*\*/);
});

test("Sonar excludes only the six static reference templates and keeps active source scope", () => {
  const properties = read("sonar-project.properties");
  const exclusionsLine = properties.match(/^sonar\.exclusions=(.*)$/m)?.[1];
  assert.ok(exclusionsLine);
  const exclusions = exclusionsLine.split(",");
  const expectedTemplates = [
    "apps/web/public/report-reference-templates/source/multi-action.html",
    "apps/web/public/report-reference-templates/source/single-action.html",
    "apps/web/public/report-reference-templates/source/one-page-summary.html",
    "documentation/features/reports/reference-templates/source/multi-action.html",
    "documentation/features/reports/reference-templates/source/single-action.html",
    "documentation/features/reports/reference-templates/source/one-page-summary.html",
  ];
  for (const template of expectedTemplates) assert.ok(exclusions.includes(template), `${template} must be excluded`);
  assert.match(properties, /^sonar\.sources=\.$/m);
  assert.match(properties, /^sonar\.tests=\.$/m);
  const matchesSonarGlob = (pattern, filePath) => {
    const expression = pattern
      .replace(/[|\\{}()[\]^$+?.]/g, "\\$&")
      .replaceAll("**", "\u0000")
      .replaceAll("*", "[^/]*")
      .replaceAll("\u0000", ".*");
    return new RegExp(`^${expression}$`).test(filePath);
  };
  for (const activePath of ["apps/web/src/app/page.tsx", "apps/mobile/src/app/index.tsx", "scripts/checks/example.mjs"]) {
    assert.equal(exclusions.some((pattern) => matchesSonarGlob(pattern, activePath)), false, `${activePath} must remain in scope`);
  }
});

test("the workflow reuses exact-SHA CI coverage and gates best-effort imports", () => {
  const parsed = workflow();
  const preparation = parsed.jobs["coverage-preparation"];
  const scopes = preparation.strategy.matrix.include.map((entry) => entry.scope);
  assert.deepEqual(scopes, ["web", "mobile", "node", "python"]);
  assert.equal(preparation.strategy["fail-fast"], false);
  assert.equal(preparation.permissions.contents, "read");
  assert.equal(preparation.permissions.actions, "read");
  const producer = step(preparation.steps, "Generate ${{ matrix.scope }} coverage");
  const reuseLookup = step(preparation.steps, "Find reusable ${{ matrix.scope }} coverage from successful CI");
  const reuseDownload = step(preparation.steps, "Download reusable ${{ matrix.scope }} coverage from CI");
  const producerStart = step(preparation.steps, "Record ${{ matrix.scope }} producer start time");
  const validator = step(preparation.steps, "Validate ${{ matrix.scope }} SonarQube report");
  const stage = step(preparation.steps, "Stage validated ${{ matrix.scope }} report");
  assert.match(reuseLookup.run, /sonarqube-ci-coverage-reuse\.mjs/);
  assert.equal(reuseDownload.uses, "actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333");
  assert.match(reuseDownload.with["run-id"], /find-reusable\.outputs\.run_id/);
  assert.match(producerStart.run, /started_at=/);
  assert.match(producer.if, /reuse-artifact\.outcome != 'success'/);
  assert.equal(producer["continue-on-error"], true);
  assert.match(validator.if, /inputs\.allow_partial_on_test_failure == true/);
  assert.match(validator.if, /steps\.reuse-artifact\.outcome == 'success'/);
  assert.equal(validator["continue-on-error"], true);
  assert.match(stage.if, /steps\.producer\.outcome == 'failure'/);
  assert.match(stage.if, /steps\.validator\.outcome == 'success'/);
  const writeResult = step(preparation.steps, "Write ${{ matrix.scope }} preparation result");
  assert.match(writeResult.env.SONAR_PRODUCER_OUTCOME, /reuse-artifact\.outcome == 'success'/);
  assert.match(writeResult.env.SONAR_PRODUCER_STARTED_AT, /producer-start\.outputs\.started_at/);
  assert.match(writeResult.env.SONAR_REUSED_FROM_RUN_ID, /reuse-artifact\.outcome == 'success'/);
  assert.match(step(preparation.steps, "Upload validated ${{ matrix.scope }} report").if, /steps\.stage\.outcome == 'success'/);
  assert.match(step(preparation.steps, "Preserve producer and validator failures").run, /exit 1/);

  const ci = ciWorkflow();
  const webUpload = step(ci.jobs["web-tests"].steps, "Upload Web coverage evidence (relevant candidate)");
  const nodeUpload = step(ci.jobs["node-coverage"].steps, "Upload Node coverage provenance");
  assert.match(webUpload.with.name, /^web-coverage-evidence-\$\{\{ env\.CANDIDATE_SHA \}\}$/);
  assert.match(nodeUpload.with.name, /^node-coverage-evidence-\$\{\{ env\.CANDIDATE_SHA \}\}$/);
  assert.match(webUpload.if, /coverage_enforcement_suspended == 'false'/);
  assert.match(nodeUpload.if, /coverage_enforcement_suspended == 'false'/);
});

test("manual SonarQube dispatch skips coverage by default and always launches analysis", () => {
  const parsed = workflow();
  const input = parsed.on.workflow_dispatch.inputs.include_coverage;
  const preparation = parsed.jobs["coverage-preparation"];
  const analysis = parsed.jobs.sonarqube;

  assert.deepEqual(input, {
    description: "Include coverage reports in the SonarQube analysis",
    type: "boolean",
    default: false,
    required: false,
  });
  assert.deepEqual(parsed.on.workflow_dispatch.inputs.allow_partial_on_test_failure, {
    description: "Import fresh structurally valid coverage even when tests in a coverage scope fail",
    type: "boolean",
    default: false,
    required: false,
  });
  assert.equal(preparation.if, "${{ inputs.include_coverage == true }}");
  assert.equal(input.default, false);
  assert.match(preparation.if, /inputs\.include_coverage == true/);
  assert.equal(analysis.needs, "coverage-preparation");
  assert.equal(analysis.if, "${{ always() && !cancelled() }}");

  const commands = Object.fromEntries(preparation.strategy.matrix.include.map(({ scope, command }) => [scope, command]));
  assert.match(commands.web, /--measure/);
  assert.match(commands.mobile, /run mobile:coverage -- --measure && node scripts\/checks\/check-coverage\.mjs --scope=mobile/);
  assert.match(commands.node, /test:coverage:node -- --measure/);
  assert.match(commands.python, /test:coverage:python -- --measure/);
});

test("the canonical analysis job scans with partial coverage and finalizes independent statuses", () => {
  const parsed = workflow();
  const analysis = parsed.jobs.sonarqube;
  assert.equal(analysis.needs, "coverage-preparation");
  assert.match(analysis.if, /always\(\)/);
  assert.match(analysis.if, /!cancelled\(\)/);
  assert.equal(analysis.permissions.contents, "read");
  assert.equal(analysis.permissions.actions, "read");
  const preparation = step(analysis.steps, "Prepare canonical SonarQube coverage configuration (complete or partial)");
  const scanner = step(analysis.steps, "SonarQube Cloud scan");
  const finalizer = step(analysis.steps, "Publish independent SonarQube statuses");
  assert.match(preparation.run, /--mode=SONAR_PARTIAL/);
  assert.match(preparation.run, /--allow-partial-on-test-failure=\$\{\{ inputs\.allow_partial_on_test_failure \}\}/);
  assert.doesNotMatch(preparation.run, /--mode=SONAR_FULL/);
  assert.match(preparation.run, /--manifestOut=artifacts\/sonarqube-manifest\.json/);
  assert.match(scanner.if, /steps\.full\.outcome == 'success'/);
  assert.match(scanner.with.args, /-Dproject\.settings=artifacts\/sonar-project\.properties/);
  assert.match(scanner.with.args, /-Dsonar\.scanner\.responseTimeout=180/);
  assert.match(finalizer.run, /--mode=FINALIZE/);
  assert.match(finalizer.env.SONAR_PREPARATION_OUTCOME, /steps\.full\.outcome/);
  assert.match(read(".github/workflows/sonarqube-manual.yml"), /uses: actions\/setup-python@[0-9a-f]{40}/);
  assert.match(read(".github/workflows/sonarqube-manual.yml"), /uses: actions\/upload-artifact@[0-9a-f]{40}/);
  assert.match(read(".github/workflows/sonarqube-manual.yml"), /uses: actions\/download-artifact@[0-9a-f]{40}/);
});

test("FULL CI runs and gates all four coverage domains independently of the diff scope", () => {
  const parsed = ciWorkflow();
  const full = "github.event_name == 'workflow_dispatch' && inputs.validation_mode == 'FULL'";
  assert.match(parsed.jobs["node-coverage"].if, new RegExp(full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(parsed.jobs["python-validation"].if, new RegExp(full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(step(parsed.jobs["python-validation"].steps, "Python coverage report (changed scope)").if, /validation_mode == 'FULL'/);
  assert.match(step(parsed.jobs["python-validation"].steps, "Upload Python coverage provenance").if, /validation_mode == 'FULL'/);

  const gate = parsed.jobs["full-coverage-gate"];
  assert.deepEqual(gate.needs, ["scope", "web-tests", "web-coverage", "mobile-validation", "node-coverage", "python-validation"]);
  assert.match(gate.if, /always\(\)/);
  assert.match(gate.if, /validation_mode == 'FULL'/);
  const download = step(gate.steps, "Download all FULL coverage evidence");
  assert.match(download.if, /coverage_enforcement_suspended == 'false'/);
  assert.match(download.with.pattern, /coverage-evidence/);
  assert.equal(download["continue-on-error"], true);
  assert.match(step(gate.steps, "Validate four-domain FULL coverage gate").run, /full-coverage-gate\.mjs/);
});

test("the consumed FULL gate rejects a successful scanner when a coverage job is not successful", () => {
  const jobs = {
    "web-tests": { result: "success" },
    "web-coverage": { result: "success" },
    "mobile-validation": { result: "success" },
    "node-coverage": { result: "skipped" },
    "python-validation": { result: "success" },
    sonarqube: { result: "success" },
  };
  assert.throws(() => assertFullCoverageJobs(jobs), /node-coverage=skipped/);
});
