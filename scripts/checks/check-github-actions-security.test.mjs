import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import yaml from "js-yaml";

import {
  nextBuildEnvironment,
  nextBuildTypeScriptOptions,
  runNextBuild,
} from "../../apps/web/scripts/build-with-runtime-tsconfig.mjs";
import { auditWorkflowContent } from "./check-github-actions-security.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ciWorkflow = readFileSync(path.join(repositoryRoot, ".github", "workflows", "ci.yml"), "utf8");
const e2eWorkflow = readFileSync(path.join(repositoryRoot, ".github", "workflows", "e2e-supabase.yml"), "utf8");
const sonarqubeWorkflow = readFileSync(path.join(repositoryRoot, ".github", "workflows", "sonarqube-manual.yml"), "utf8");
const packageLock = JSON.parse(readFileSync(path.join(repositoryRoot, "package-lock.json"), "utf8"));
const codeqlWorkflow = readFileSync(path.join(repositoryRoot, ".github", "workflows", "codeql.yml"), "utf8");
const scorecardWorkflow = readFileSync(path.join(repositoryRoot, ".github", "workflows", "scorecard.yml"), "utf8");
const zizmorWorkflow = readFileSync(path.join(repositoryRoot, ".github", "workflows", "zizmor.yml"), "utf8");
const qualitySarifWorkflow = readFileSync(path.join(repositoryRoot, ".github", "workflows", "quality-sarif.yml"), "utf8");
const sqlProofWorkflow = readFileSync(path.join(repositoryRoot, ".github", "workflows", "supabase-sql-proof.yml"), "utf8");
const ciJobs = yaml.load(ciWorkflow).jobs;
const pinnedCiCheckoutSha = ["3d3c42e5aac5ba805825", "da76410c181273ba90b1"].join("");
const pythonValidationJob = ciWorkflow.match(/\n  python-validation:[\s\S]*?(?=\n  [a-z][a-z-]*:|$)/)?.[0] ?? "";
const mobileValidationJob = ciWorkflow.match(/  mobile-validation:[\s\S]*?(?=\n  [a-z-]+:|\s*$)/)?.[0] ?? "";

test("Dependabot covers the workspace lockfile and Python requirement files without security ignores", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const config = yaml.load(readFileSync(path.join(root, ".github/dependabot.yml"), "utf8"));
  const updates = config.updates;
  for (const [ecosystem, directory] of [["npm", "/"], ["github-actions", "/"], ["pip", "/maintenance/python"]]) {
    const update = updates.find((entry) => entry["package-ecosystem"] === ecosystem && entry.directory === directory);
    assert.ok(update, `Missing ${ecosystem} update configuration`);
    assert.equal((update.ignore ?? []).length, 0);
    assert.ok(Object.values(update.groups).some((group) =>
      group["applies-to"] === "security-updates" && group.patterns?.includes("*") && !group["exclude-patterns"]));
  }
  const npm = updates.find((entry) => entry["package-ecosystem"] === "npm");
  const manifests = ["package.json", "apps/web/package.json", "apps/mobile/package.json"]
    .map((file) => JSON.parse(readFileSync(path.join(root, file), "utf8")));
  const names = new Set(manifests.flatMap((manifest) =>
    Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies })));
  const versionGroups = Object.values(npm.groups).filter((group) => group["applies-to"] === "version-updates");
  const matches = (name, pattern) => {
    const escaped = pattern.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp(`^${escaped}$`).test(name);
  };
  for (const name of names) {
    assert.ok(versionGroups.filter((group) =>
      group.patterns.some((pattern) => matches(name, pattern))
      && !group["exclude-patterns"]?.some((pattern) => matches(name, pattern))).length <= 1,
      `Overlapping npm groups for ${name}`);
  }
  assert.ok(names.has("@clerk/expo") && names.has("react-native") && names.has("expo"));
  const requirements = readdirSync(path.join(root, "maintenance/python"))
    .filter((name) => /^requirements.*\.txt$/.test(name));
  assert.ok(requirements.includes("requirements-lock.txt"));
  assert.ok(requirements.includes("requirements-ruff.txt"));
  assert.ok(requirements.includes("requirements-pip-audit.txt"));
});

test("GitHub Actions security contracts remain enforced", () => {
const pinned = "actions/checkout@93cb6efe18208431cddfb8368fd83d5badbf9bfd";

assert.deepEqual(
  auditWorkflowContent(`permissions: {}\nsteps:\n  - uses: ${pinned}\n    with:\n      persist-credentials: false\n`),
  [],
);

assert.equal(
  auditWorkflowContent("name: missing-permissions\njobs:\n  test:\n    runs-on: ubuntu-latest\n")[0].includes("explicit top-level permissions"),
  true,
);

assert.equal(
  auditWorkflowContent(`permissions: {}\nsteps:\n  - uses: ${pinned}\n    with:\n      fetch-depth: 0\n`)[0].includes("persist-credentials: false"),
  true,
);

assert.equal(
  auditWorkflowContent("permissions: {}\non:\n  pull_request_target:\n    types: [opened]\n").length,
  1,
);

assert.equal(
  auditWorkflowContent("permissions: {}\nsteps:\n  - uses: actions/checkout@v4\n")[0].includes("full commit SHA"),
  true,
);

assert.equal(
  auditWorkflowContent("permissions: write-all\n")[0].includes("broad workflow permissions"),
  true,
);

assert.equal(
  auditWorkflowContent("permissions: {}\nenv:\n  SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}\n")[0].includes("server secret name"),
  true,
);

assert.deepEqual(
  auditWorkflowContent("permissions: {}\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n"),
  [],
);

assert.match(
  auditWorkflowContent("permissions: {}\njobs:\n  test:\n    steps:\n      - run: echo ok\n    - malformed\n")[0],
  /invalid YAML/,
);

assert.match(
  auditWorkflowContent("permissions: {}\non:\n  pull_request:\n\njobs:\n  test:\n    steps:\n      - env:\n          TOKEN: ${{ secrets.TEST_TOKEN }}\n        run: echo test\n")[0],
  /secrets.*external repositories/,
);

assert.doesNotMatch(
  auditWorkflowContent("permissions: {}\non:\n  pull_request:\n\njobs:\n  test:\n    steps:\n      - if: github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name != github.repository\n        run: exit 1\n      - env:\n          TOKEN: ${{ secrets.TEST_TOKEN }}\n        run: echo test\n").join("\n"),
  /external repositories/,
);

assert.equal(
  auditWorkflowContent("permissions: {}\n- uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02\n  with:\n    path: artifacts/playwright\n", ".github/workflows/e2e-supabase.yml").some((issue) => issue.includes("raw Playwright")),
  true,
);

assert.doesNotMatch(e2eWorkflow, /path:\s*artifacts\/playwright\b/);
assert.match(e2eWorkflow, /stage-public-e2e-artifact\.mjs/);
assert.match(e2eWorkflow, /check-public-e2e-artifact\.mjs/);
assert.match(e2eWorkflow, /path:\s*artifacts\/ci\/public-evidence\/\$\{\{ github\.run_id \}\}/);
assert.match(e2eWorkflow, /path:\s*artifacts\/ci\/supabase-start-diagnostic\.txt\b/);
assert.match(e2eWorkflow, /name:\s*supabase-start-diagnostic\b/);
const diagnosticUploadStep = e2eWorkflow.match(/- name: Upload redacted Supabase start diagnostic[\s\S]*?(?=\n      - name:)/)?.[0] ?? "";
assert.doesNotMatch(diagnosticUploadStep, /supabase-start\.log/);
assert.deepEqual(auditWorkflowContent(e2eWorkflow, ".github/workflows/e2e-supabase.yml"), []);
assert.match(e2eWorkflow, /Preflight canonical ephemeral PostgreSQL schema/);
assert.doesNotMatch(e2eWorkflow, /scripts\/ci\/run-supabase-sql-proof\.mjs/);
assert.deepEqual(auditWorkflowContent(sqlProofWorkflow, ".github/workflows/supabase-sql-proof.yml"), []);
assert.match(sqlProofWorkflow, /scripts\/ci\/run-supabase-sql-proof\.mjs/);
assert.match(sqlProofWorkflow, /check-public-e2e-artifact\.mjs/);
assert.doesNotMatch(sqlProofWorkflow, /CMM_E2E_CLERK_DEV_BACKEND_TOKEN|CMM_E2E_CLERK_DEV_PUBLISHABLE_KEY/);
assert.doesNotMatch(e2eWorkflow, /combined_sql="\$\(printf '%s\\n'/);
});

test("CI dependency and Python validation workflows remain protected", () => {
// Installation and CLI execution remain local and lockfile-controlled. These
// assertions protect the S6505/S8543/S8541 contract without disabling scripts
// globally or changing the workflow jobs.
for (const workflow of [ciWorkflow, e2eWorkflow, sonarqubeWorkflow]) {
  assert.doesNotMatch(workflow, /^\s*run:\s*npm ci\s*$/m);
}
assert.match(ciWorkflow, /npm install --global --ignore-scripts gitnexus@1\.6\.12/);
const pinnedRuffInstall = "python -m pip install --only-binary=:all: --require-hashes -r maintenance/python/requirements-ruff.txt";
assert.equal(ciWorkflow.split(pinnedRuffInstall).length - 1, 2);
const pinnedAuditInstall = "--disable-pip-version-check --no-input --only-binary=:all: --require-hashes -r maintenance/python/requirements-pip-audit.txt";
assert.equal(ciWorkflow.split(pinnedAuditInstall).length - 1, 1);
assert.equal((ciWorkflow.replaceAll(pinnedRuffInstall, "").replaceAll(pinnedAuditInstall, "").match(/--only-binary=:all:/g) ?? []).length, 3);
assert.ok(pythonValidationJob.includes(pinnedRuffInstall));
const pythonDependencyCheck = pythonValidationJob.match(/      - name: Check Python dependency consistency\n[\s\S]*?(?=\n      - name:)/)?.[0] ?? "";
assert.match(pythonDependencyCheck, /if: needs\.scope\.outputs\.python_coverage_relevant == 'true' \|\| \(github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'\)/);
assert.match(pythonDependencyCheck, /run: python -m pip check/);
assert.ok(pythonValidationJob.indexOf("Install Python maintenance dependencies") < pythonValidationJob.indexOf("Check Python dependency consistency"));
assert.ok(pythonValidationJob.indexOf("Install pinned Ruff") < pythonValidationJob.indexOf("Check Python dependency consistency"));
assert.ok(pythonValidationJob.indexOf("Check Python dependency consistency") < pythonValidationJob.indexOf("Check all maintenance Python files"));
assert.match(pythonValidationJob, /python -m ruff check maintenance\/python\//);
assert.match(pythonValidationJob, /--config maintenance\/python\/ruff\.toml/);
assert.doesNotMatch(pythonValidationJob, /--select|--extend-select|--per-file-ignores/);
assert.match(pythonValidationJob, /--output-format sarif --output-file artifacts\/ci\/quality-static\/ruff-global\.sarif/);
assert.match(pythonValidationJob, /if: always\(\) && steps\.ruff\.outputs\.produced == 'true'/);
assert.match(pythonValidationJob, /path: artifacts\/ci\/quality-static\/ruff-global\.sarif/);
});

test("Web build and TypeScript CI gates preserve strict settings", () => {
const shadowJob = ciJobs["typescript-shadow"];
assert.deepEqual(shadowJob.permissions, { contents: "read" });
assert.equal(shadowJob["continue-on-error"], true);
assert.equal(shadowJob["timeout-minutes"], 20);
const shadowStep = shadowJob.steps.find((step) => step.name === "Compare TypeScript native shadow");
assert.ok(shadowStep);
assert.equal(shadowStep["continue-on-error"], true);
assert.equal(shadowStep["timeout-minutes"], 15);
assert.equal(shadowStep.env.NATIVE_VERSION, "7.0.0-dev.20260707.2");
assert.match(shadowStep.run, /@typescript\/native-preview@\$NATIVE_VERSION/);
assert.match(shadowStep.run, /--no-package-lock --ignore-scripts/);
assert.match(shadowStep.run, /node "\$next" typegen/);
assert.match(shadowStep.run, /args=\(-p "\$config" --noEmit --pretty false\)/);
assert.match(shadowStep.run, /GITHUB_STEP_SUMMARY/);
for (const [job, name, command] of [["web-static", "TypeScript typecheck", "npm run typecheck"],
  ["mobile-validation", "Mobile typecheck", "npm run mobile:typecheck"]]) {
  const gate = ciJobs[job].steps.find((step) => step.name === name);
  assert.ok(gate);
  assert.equal(gate.run, command);
  assert.equal(gate["continue-on-error"], undefined);
  assert.equal(ciJobs[job]["continue-on-error"], undefined);
}
const webPackage = JSON.parse(readFileSync(path.join(repositoryRoot, "apps/web/package.json"), "utf8"));
const mobilePackage = JSON.parse(readFileSync(path.join(repositoryRoot, "apps/mobile/package.json"), "utf8"));
assert.equal(webPackage.scripts.build, "node scripts/build-with-runtime-tsconfig.mjs && node scripts/ensure-deterministic-routes-manifest.mjs --finalize && npm run check:vercel-build-artifacts && node scripts/upload-sentry-sourcemaps.mjs");
assert.equal(nextBuildEnvironment({}).NEXT_TSCONFIG_PATH, "tsconfig.runtime.json");
assert.equal(nextBuildEnvironment({ NEXT_TSCONFIG_PATH: "custom-tsconfig.json" }).NEXT_TSCONFIG_PATH, "custom-tsconfig.json");
assert.deepEqual(nextBuildTypeScriptOptions({}), { ignoreBuildErrors: false });
assert.deepEqual(nextBuildTypeScriptOptions({ CMM_WEB_TYPECHECK_PREVERIFIED: "1" }), { ignoreBuildErrors: false });
assert.deepEqual(nextBuildTypeScriptOptions({ GITHUB_ACTIONS: "true", CMM_WEB_TYPECHECK_PREVERIFIED: "1" }), { ignoreBuildErrors: true });
const nextConfig = readFileSync(path.join(repositoryRoot, "apps/web/next.config.ts"), "utf8");
assert.match(nextConfig, /\.\.\.nextBuildTypeScriptOptions\(env\)/);
const originalWebTsconfig = readFileSync(path.join(repositoryRoot, "apps/web/tsconfig.json"));
let interruptedBuildCall;
assert.equal(runNextBuild({
  environment: { NEXT_TSCONFIG_PATH: "caller-config.json" },
  arguments: ["--help"],
  spawn: (executable, args, options) => {
    interruptedBuildCall = { executable, args, options };
    return { status: null, signal: "SIGTERM" };
  },
}), 1);
assert.ok(interruptedBuildCall);
assert.equal(interruptedBuildCall.options.env.NEXT_TSCONFIG_PATH, "caller-config.json");
assert.equal(readFileSync(path.join(repositoryRoot, "apps/web/tsconfig.json")).equals(originalWebTsconfig), true);
const shadowTypecheck = ciJobs["typescript-shadow"].steps.find((step) => step.name === "Compare TypeScript native shadow")?.run ?? "";
for (const config of ["tsconfig.runtime.json", "tsconfig.tests-app.json", "tsconfig.tests-components.json", "tsconfig.tests-lib.json", "tsconfig.tests-other.json"]) {
  assert.ok(shadowTypecheck.includes(config), `typescript-shadow must compare ${config}`);
}
assert.equal(webPackage.scripts.typecheck, "next typegen && tsc -p tsconfig.runtime.json --noEmit --pretty false && tsc -p tsconfig.tests-app.json --noEmit --pretty false && tsc -p tsconfig.tests-components.json --noEmit --pretty false && tsc -p tsconfig.tests-lib.json --noEmit --pretty false && tsc -p tsconfig.tests-other.json --noEmit --pretty false");
assert.equal(mobilePackage.scripts.typecheck, "tsc --noEmit");
assert.equal(webPackage.devDependencies.typescript, "6.0.3");
assert.equal(mobilePackage.devDependencies.typescript, "6.0.3");
});

test("Python dependency audits and E2E runner remain strict", () => {
assert.deepEqual(ciJobs["python-validation"].permissions, { contents: "read" });
const pythonAuditStep = ciJobs["python-validation"].steps.find((step) => step.name === "Audit locked Python dependencies");
assert.ok(pythonAuditStep);
assert.equal(pythonAuditStep["timeout-minutes"], 5);
assert.match(pythonAuditStep.if, /needs\.scope\.outputs\.python_coverage_relevant == 'true'/);
assert.match(pythonAuditStep.run, /pip install --disable-pip-version-check --no-input --only-binary=:all: --require-hashes -r maintenance\/python\/requirements-pip-audit\.txt/);
assert.match(pythonAuditStep.run, /-m pip_audit -r maintenance\/python\/requirements-lock\.txt --no-deps --disable-pip --strict/);
assert.match(pythonAuditStep.run, /::error::.*advisory network availability/);
const globalSarifJob = ciJobs["python-sarif-upload"];
assert.deepEqual(globalSarifJob.permissions, { contents: "read", "security-events": "write" });
assert.equal(globalSarifJob.needs, "python-validation");
assert.match(globalSarifJob.if, /needs\.python-validation\.outputs\.ruff_sarif_produced == 'true'/);
assert.match(globalSarifJob.steps[0].uses, /^actions\/download-artifact@[0-9a-f]{40}$/);
assert.equal(globalSarifJob.steps[0].with.name, "python-ruff-sarif-${{ env.CANDIDATE_SHA }}");
assert.match(globalSarifJob.steps[1].run, /"version"\) != "2\.1\.0"/);
const globalUpload = globalSarifJob.steps.find((step) => step.with?.category === "quality-ruff-global");
assert.ok(globalUpload);
assert.equal(globalUpload.uses, "github/codeql-action/upload-sarif@915412ff23e8b7659517e607487dbeae018f2934");
assert.equal(globalUpload.with.sarif_file, "artifacts/ci/quality-static/ruff-global.sarif");
// workflow_dispatch has no event.before. The Python gate must remain independent
// of the changed-file controller, including when FULL requests Python validation.
assert.doesNotMatch(pythonValidationJob, /quality-lint-sarif\.mjs|QUALITY_BASE|github\.event\.before|--ruff-only/);
const changedLintJob = ciWorkflow.match(/\n  quality-static:[\s\S]*?(?=\n  [a-z][a-z-]*:|$)/)?.[0] ?? "";
for (const category of ["quality-eslint-changed", "quality-ruff-changed"]) {
  assert.ok(ciJobs["quality-static"].steps.some((step) => step.with?.category === category && step.uses === globalUpload.uses));
}
assert.match(changedLintJob, /quality-static:\s*\n    if: github\.event_name == 'push' \|\| github\.event_name == 'pull_request'/);
assert.match(changedLintJob, /node scripts\/ci\/quality-lint-sarif\.mjs/);
assert.doesNotMatch(e2eWorkflow, /\bnpx\s+(?:supabase|playwright)\b/);
assert.match(e2eWorkflow, /bash scripts\/ci\/start-supabase-ephemeral\.sh/);
assert.match(e2eWorkflow, /\.\/node_modules\/\.bin\/playwright install/);
assert.match(e2eWorkflow, /npm run test:e2e:persistent:ci/);
const persistentRunner = readFileSync(path.join(repositoryRoot, "e2e", "run-github-actions-persistent.mjs"), "utf8");
assert.match(persistentRunner, /path\.join\(root, "node_modules", "\.bin", "playwright"\)/);
assert.match(persistentRunner, /path\.join\(root, "node_modules", "\.bin", "supabase"\)/);
assert.doesNotMatch(persistentRunner, /\bnpx\s+playwright\b/);
assert.doesNotMatch(persistentRunner, /\bnpx\s+supabase\b/);
assert.equal(packageLock.packages["node_modules/supabase"].version, "2.122.1");
assert.equal(packageLock.packages["node_modules/playwright"].version, "1.65.2");
assert.equal(packageLock.packages["node_modules/@playwright/test"].version, "1.65.2");
});

test("CodeQL, Scorecard and zizmor workflows remain pinned", () => {
const firstPartyCodeqlJob = codeqlWorkflow.match(/  analyze-first-party-javascript:[\s\S]*?(?=\n  [a-z-]+:|\s*$)/)?.[0] ?? "";
const vendoredCodeqlJob = codeqlWorkflow.match(/  analyze-vendored-javascript:[\s\S]*?(?=\n  [a-z-]+:|\s*$)/)?.[0] ?? "";
const nonJavaScriptCodeqlJob = codeqlWorkflow.match(/  analyze:[\s\S]*?(?=\n  [a-z-]+:|\s*$)/)?.[0] ?? "";

assert.match(firstPartyCodeqlJob, /languages:\s*javascript-typescript/);
assert.match(firstPartyCodeqlJob, /queries:\s*security-extended,security-and-quality/);
assert.match(firstPartyCodeqlJob, /paths-ignore:\s*\n\s+- apps\/mobile\/vendor\/\*\*/);
assert.doesNotMatch(firstPartyCodeqlJob, /\n\s+paths:\s*\n/);
assert.match(firstPartyCodeqlJob, /category:\s*"\/language:javascript-typescript\/first-party"/);
assert.match(vendoredCodeqlJob, /languages:\s*javascript-typescript/);
assert.match(vendoredCodeqlJob, /queries:\s*security-extended\s*$/m);
assert.doesNotMatch(vendoredCodeqlJob, /security-and-quality/);
assert.match(vendoredCodeqlJob, /paths:\s*\n\s+- apps\/mobile\/vendor\/\*\*/);
assert.doesNotMatch(vendoredCodeqlJob, /paths-ignore/);
assert.match(vendoredCodeqlJob, /category:\s*"\/language:javascript-typescript\/vendor"/);
assert.match(nonJavaScriptCodeqlJob, /language:\s*\["python",\s*"actions"\]/);
assert.match(nonJavaScriptCodeqlJob, /queries:\s*security-extended,security-and-quality/);
assert.equal((codeqlWorkflow.match(/^\s+paths-ignore:\s*$/gm) ?? []).length, 2);
assert.equal((codeqlWorkflow.match(/^\s+paths:\s*$/gm) ?? []).length, 1);
assert.doesNotMatch(codeqlWorkflow, /^paths-ignore:/m);
assert.doesNotMatch(codeqlWorkflow, /^paths:/m);
assert.match(codeqlWorkflow, /runs-on:\s*"ubuntu-24\.04"/);
assert.deepEqual(auditWorkflowContent(codeqlWorkflow, ".github/workflows/codeql.yml"), []);

// Dependabot updates must keep every CodeQL phase on the same pinned action
// release. The default checkout path is the runner workspace, so no alternate
// checkout_path is needed for these jobs.
const codeqlActionRefs = [...codeqlWorkflow.matchAll(/uses:\s+github\/codeql-action\/(?:init|autobuild|analyze)@([0-9a-f]{40})/g)]
  .map((match) => match[1]);
assert.equal(codeqlActionRefs.length, 8);
assert.deepEqual(new Set(codeqlActionRefs), new Set(["915412ff23e8b7659517e607487dbeae018f2934"]));
assert.doesNotMatch(codeqlWorkflow, /24c54180a607b1449ed407dd24f251e4e9147c8d/);
assert.doesNotMatch(codeqlWorkflow, /checkout_path:/);
assert.match(scorecardWorkflow, /uses:\s+ossf\/scorecard-action@23f22cd43608bae7a1f1fa2603d7314dee9538a5/);
assert.doesNotMatch(scorecardWorkflow, /2d1146689b8cda280b9bc96326124645441f03bc/);
assert.match(zizmorWorkflow, /uses:\s+zizmorcore\/zizmor-action@1b4550e929643b8b26a62303c6bd64814271a4f1/);
assert.doesNotMatch(zizmorWorkflow, /cc914d7f3750a2d13d75c7f184a1060aa0e9d482/);
assert.match(qualitySarifWorkflow, /^concurrency:\s*\n[\s\S]*?cancel-in-progress:\s*false\s*$/m);
for (const workflow of [codeqlWorkflow, scorecardWorkflow, zizmorWorkflow]) {
  assert.match(workflow, /^permissions:\s*\{\}/m);
  assert.match(workflow, /^concurrency:\s*$/m);
  assert.match(workflow, /persist-credentials:\s*false/);
  assert.deepEqual(auditWorkflowContent(workflow), []);
}
assert.match(scorecardWorkflow, /permissions:\n\s+contents: read/);
assert.match(zizmorWorkflow, /permissions:\n\s+contents: read/);
assert.match(codeqlWorkflow, /security-events: write/);
assert.match(codeqlWorkflow, /category:\s*"\/language:javascript-typescript\/first-party"/);
assert.match(codeqlWorkflow, /category:\s*"\/language:javascript-typescript\/vendor"/);
});

test("CI scope and security jobs enforce required dependencies", () => {
assert.match(ciWorkflow, /jobs:\n  scope:/);
const ciConcurrency = ciWorkflow.match(/^concurrency:\n[\s\S]*?(?=^on:)/m)?.[0] ?? "";
assert.match(ciConcurrency, /group:.*validation_mode == 'FULL'.*DEVELOPMENT/);
assert.match(ciConcurrency, /cancel-in-progress:\s*\$\{\{\s*!\(github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'\)\s*\}\}/);
assert.doesNotMatch(ciConcurrency, /cancel-in-progress:\s*true/);
assert.match(ciWorkflow, /dependency_audit_relevant:/);
assert.match(ciWorkflow, /security_tooling_relevant:/);
const secretAuditJob = ciWorkflow.match(/  secret-audit:[\s\S]*?\n\n  dependency-audit:/)?.[0] ?? "";
assert.match(secretAuditJob, /runs-on: ubuntu-latest/);
assert.doesNotMatch(secretAuditJob, /^\s+needs:\s*scope/m);
assert.match(secretAuditJob, /permissions:\n\s+contents: read/);
assert.match(secretAuditJob, new RegExp(`actions/checkout@${pinnedCiCheckoutSha}`));
assert.match(secretAuditJob, /ref: \$\{\{ github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/);
assert.match(secretAuditJob, /persist-credentials: false/);
assert.match(secretAuditJob, /node-version-file: \$\{\{ env\.NODE_VERSION_FILE \}\}/);
assert.match(secretAuditJob, /git rev-parse HEAD/);
assert.match(secretAuditJob, /npm run security:secrets -- --ref=/);
assert.doesNotMatch(secretAuditJob, /npm ci/);
assert.match(secretAuditJob, /node scripts\/ci\/write-security-summary\.mjs --gates=secrets/);
assert.match(secretAuditJob, /path:\s*\|\s*artifacts\/ci\/security-evidence\/secret-audit\/evidence\.json\s+artifacts\/ci\/security-evidence\/documentation-governance\/evidence\.json/);
assert.equal((ciWorkflow.match(/security:secrets/g) ?? []).length, 1);
assert.equal((ciWorkflow.match(/npm run security:dependencies/g) ?? []).length, 1);
const scopeJob = ciWorkflow.match(/  scope:[\s\S]*?\n\n  secret-audit:/)?.[0] ?? "";
assert.match(scopeJob, /VALIDATION_MODE: \$\{\{ inputs\.validation_mode \}\}/);
assert.match(scopeJob, /run: node scripts\/ci\/detect-scope\.mjs/);
const scopeScript = readFileSync(path.join(repositoryRoot, "scripts", "ci", "detect-scope.mjs"), "utf8");
assert.match(scopeScript, /event === "workflow_dispatch"/);
assert.match(scopeScript, /event !== "push" && event !== "pull_request"/);
assert.match(scopeScript, /workflow_dispatch FULL is independent of the diff/);
assert.match(scopeScript, /has no base SHA/);
assert.match(scopeScript, /git diff/);
assert.doesNotMatch(scopeScript, /git rev-list/);
assert.equal((ciWorkflow.match(/npm run check:semgrep/g) ?? []).length, 2);
assert.doesNotMatch(ciWorkflow.match(/  web-governance:[\s\S]*?\n\n  web-static:/)?.[0] ?? "", /security:secrets/);
assert.doesNotMatch(ciWorkflow.match(/  mobile-validation:[\s\S]*?(?=\n  [a-z-]+:|\s*$)/)?.[0] ?? "", /security:secrets/);
// Dependency audits follow the canonical scope selector and always run on schedule.
assert.match(secretAuditJob, /--gates=secrets,documentation-governance/);
assert.match(ciWorkflow, /web_code_relevant:/);
assert.match(ciWorkflow, /mobile_code_relevant:/);
assert.match(ciWorkflow, /web-governance:\n    needs: scope/);
const dependencyAuditJob = ciWorkflow.match(/  dependency-audit:[\s\S]*?\n\n  dependency-review:/)?.[0] ?? "";
assert.match(dependencyAuditJob, /^    needs: scope$/m);
assert.match(dependencyAuditJob, /if: github\.event_name == 'schedule' \|\| needs\.scope\.outputs\.dependency_audit_relevant == 'true'/);
assert.match(dependencyAuditJob, /node --test scripts\/security\/audit-dependencies\.test\.mjs/);
assert.match(dependencyAuditJob, /npm run security:dependencies/);
assert.match(dependencyAuditJob, /permissions:\n      contents: read/);
assert.match(dependencyAuditJob, /persist-credentials: false/);
assert.match(dependencyAuditJob, /node scripts\/ci\/write-security-summary\.mjs --gates=dependencies/);
assert.doesNotMatch(ciWorkflow, /Record dependency scope evidence/);
assert.doesNotMatch(ciWorkflow, /Dependency security summary \(scope skipped\)/);
});

test("CI quality, web and mobile validation jobs retain their security controls", () => {
const webQualityJob = ciWorkflow.match(/  web-quality:[\s\S]*?(?=\n  [a-z-]+:|\s*$)/)?.[0] ?? "";
assert.match(webQualityJob, /- name: Duplication ratchet/);
assert.match(webQualityJob, /run: npm run quality:duplication/);
for (const gate of ["dead-code", "complexity", "duplication", "cycles"]) {
  assert.equal((webQualityJob.match(new RegExp(`npm run quality:${gate}`, "g")) ?? []).length, 1);
}
assert.match(webQualityJob, /- name: Publish web-quality summary[\s\S]*?run: node scripts\/ci\/write-quality-summary\.mjs/);
assert.doesNotMatch(webQualityJob, /COMPLEXITY_CHANGED_FROM:/);
assert.match(webQualityJob, /- name: Complexity and function-length policy\n\s+run: npm run quality:complexity/);
assert.match(webQualityJob, /- name: Upload compact web-quality evidence[\s\S]*?path: artifacts\/ci\/quality-evidence[\s\S]*?retention-days: 3/);
assert.match(webQualityJob, /- name: Install GitNexus[\s\S]*?if: \$\{\{ !cancelled\(\)/);
assert.match(
  webQualityJob,
  /- name: Prepare verified GitNexus native dependencies\n\s+id: prepare_gitnexus_native\n\s+if: \$\{\{ !cancelled\(\) && steps\.install_gitnexus\.outcome == 'success' \}\}\n\s+run: node scripts\/ci\/prepare-gitnexus-native\.mjs --global-root "\$\(npm root --global\)"/,
);
assert.match(webQualityJob, /- name: Initialize GitNexus candidate index\n\s+id: initialize_gitnexus\n\s+if: \$\{\{ !cancelled\(\) && steps\.prepare_gitnexus_native\.outcome == 'success' \}\}/);
assert.doesNotMatch(
  webQualityJob,
  /npm install --global(?! --ignore-scripts) [^\n]*gitnexus@1\.6\.12/,
);
assert.match(webQualityJob, /- name: Cycle ratchet \(architecture import graph\)[\s\S]*?if: \$\{\{ !cancelled\(\)/);
assert.match(webQualityJob, /- name: Cycle ratchet \(architecture import graph\)[\s\S]*?run: npm run quality:cycles/);
assert.match(
  webQualityJob,
  /if: \$\{\{ !cancelled\(\) && steps\.checkout\.outcome == 'success' && steps\.setup_node\.outcome == 'success' && steps\.install_node_dependencies\.outcome == 'success' \}\}/,
);
assert.match(webQualityJob, /- name: Install Node dependencies\n\s+id: install_node_dependencies\n\s+run: npm ci/);
for (const job of [
  "web-static",
  "web-quality",
  "web-tests",
]) {
  assert.match(ciWorkflow, new RegExp(`${job}:\\n    needs: scope`));
}
assert.match(ciWorkflow, /web-build:\n    needs: \[scope, web-static\]/);
assert.match(ciWorkflow, /web-coverage:\n    needs: \[scope, web-tests\]/);
assert.doesNotMatch(ciWorkflow, /web-validation:/);
assert.match(ciWorkflow, /Install Node dependencies/);
assert.match(ciWorkflow, /TypeScript typecheck/);
assert.match(ciWorkflow, /Web lint/);
assert.match(ciWorkflow, /Web targeted security and regression tests/);
assert.match(ciWorkflow, /Web production build/);
assert.match(ciWorkflow.match(/  web-build:[\s\S]*?(?=\n  [a-z-]+:|\s*$)/)?.[0] ?? "", /npm run audit:vercel -- ci/);
assert.match(ciWorkflow, /mobile-validation:\n    needs: scope/);
const mobileValidationJob = ciWorkflow.match(/  mobile-validation:[\s\S]*?(?=\n  [a-z-]+:|\s*$)/)?.[0] ?? "";
assert.match(mobileValidationJob, /if: needs\.scope\.outputs\.mobile_code_relevant == 'true'/);
const webStaticJob = ciWorkflow.match(/  web-static:[\s\S]*?\n\n  web-quality:/)?.[0] ?? "";
const webBuildJob = ciWorkflow.match(/  web-build:[\s\S]*?(?=\n  [a-z][a-z-]*:|$)/)?.[0] ?? "";
assert.deepEqual(ciJobs["web-build"].needs, ["scope", "web-static"]);
assert.match(webStaticJob, /needs\.scope\.outputs\.build_relevant == 'true'/);
assert.equal(
  ciJobs["web-build"].steps.find((step) => step.name === "Web production build")?.env?.CMM_WEB_TYPECHECK_PREVERIFIED,
  "1",
);
assert.match(webBuildJob, /needs:\s*\[scope, web-static\]/);
assert.match(
  webStaticJob,
  /- name: Security tooling contract tests\n\s+if: needs\.scope\.outputs\.security_tooling_relevant == 'true'\n\s+run: node --test scripts\/security\/workflow-security-contract\.test\.mjs scripts\/security\/zap-baseline-contract\.test\.mjs/,
);
assert.doesNotMatch(webStaticJob, /audit-dependencies\.test\.mjs/);
assert.doesNotMatch(webStaticJob, /test:scripts/);
assert.match(webStaticJob, /node scripts\/ci\/write-security-summary\.mjs --gates=semgrep-architectural,semgrep-fixtures/);
assert.match(webStaticJob, /path: artifacts\/ci\/security-evidence/);
assert.doesNotMatch(ciWorkflow, /CodeQL/);
for (const block of ciWorkflow.match(/- name: (?:Upload dependency scope|Upload compact (?:secrets|dependency|GitHub Actions security|Semgrep|mobile Semgrep))[\s\S]*?(?=\n      - name:|\n\n  [a-z-]+:)/g) ?? []) {
  assert.match(block, /path:\s*(?:\|\n\s+)?artifacts\/ci\/security-evidence/);
}
assert.match(ciWorkflow, /dependency-review:\n    needs: scope\n    if: github\.event_name == 'pull_request'/);
const webTestsJob = ciWorkflow.match(/  web-tests:[\s\S]*?\n\n  web-coverage:/)?.[0] ?? "";
assert.match(webTestsJob, /workflow_dispatch' && inputs\.validation_mode == 'FULL'/);
const webCoverageJob = ciWorkflow.match(/  web-coverage:[\s\S]*?\n\n  web-build:/)?.[0] ?? "";
assert.doesNotMatch(webCoverageJob, /needs\.scope\.outputs\.web_code_relevant/);
assert.match(ciWorkflow, /uses: actions\/dependency-review-action@bbc44d14a204704ccc493733616cd1e93a0321ec/);
assert.match(ciWorkflow, /fail-on-severity: high/);
});

test("CI review, checkout and mobile contracts remain explicit", () => {
const dependencyReviewJob = ciWorkflow.match(/  dependency-review:[\s\S]*?\n\n  web-governance:/)?.[0] ?? "";
assert.doesNotMatch(dependencyReviewJob, /secrets\./);
assert.doesNotMatch(dependencyReviewJob, /actions\/checkout@/);
const checkoutSteps = [...ciWorkflow.matchAll(/uses:\s+actions\/checkout@[^\r\n]+/g)].map((match) => {
  const nextStep = ciWorkflow.indexOf("\n      - name:", match.index + match[0].length);
  return ciWorkflow.slice(match.index, nextStep === -1 ? ciWorkflow.length : nextStep);
});
const qualityStaticJob = ciWorkflow.match(/\n  quality-static:[\s\S]*?(?=\n  [a-z][a-z-]*:|$)/)?.[0] ?? "";
assert.match(qualityStaticJob, /uses: actions\/checkout@/);
assert.match(qualityStaticJob, /node-version-file: \$\{\{ env\.NODE_VERSION_FILE \}\}/);
assert.equal(checkoutSteps.length, 15);
for (const checkoutStep of checkoutSteps) {
  assert.match(checkoutStep, /persist-credentials:\s*false/);
}
assert.equal((ciWorkflow.match(/persist-credentials: false/g) ?? []).length, checkoutSteps.length);
assert.equal((ciWorkflow.match(/node-version-file: \$\{\{ env\.NODE_VERSION_FILE \}\}/g) ?? []).length, 15);
assert.match(ciWorkflow.match(/  scope:[\s\S]*?\n\n  secret-audit:/)?.[0] ?? "", /uses: actions\/setup-node@[\s\S]*?node-version-file: \$\{\{ env\.NODE_VERSION_FILE \}\}/);
assert.equal((ciWorkflow.match(/check-node-version-contract\.mjs/g) ?? []).length, 7);
assert.doesNotMatch(ciWorkflow, /check:agent-skills/);
assert.match(ciWorkflow, /scripts\/checks\/check-documentation-governance\.mjs/);
assert.match(ciWorkflow, /scripts\/checks\/check-agent-governance\.mjs/);
assert.match(ciWorkflow, /Mobile security tests/);
assert.match(ciWorkflow, /Mobile Vitest tests/);
assert.match(ciWorkflow, /Mobile Vitest coverage comparison/);
assert.doesNotMatch(mobileValidationJob, /Mobile Vitest tests \(FULL only\)/);
assert.doesNotMatch(mobileValidationJob, /Mobile Vitest coverage comparison \(FULL only\)/);
assert.match(ciWorkflow, /Mobile lint/);
assert.match(ciWorkflow, /Architectural Semgrep \(mobile-only\)/);
assert.match(ciWorkflow, /web_code_relevant != 'true'/);
assert.match(e2eWorkflow, /retention-days:\s*3/);
});

test("pip-audit tooling is exactly pinned with SHA-256 hashes for every dependency", () => {
  const requirements = readFileSync(new URL("../../maintenance/python/requirements-pip-audit.txt", import.meta.url), "utf8")
    .replace(/\\\r?\n\s*/g, " ")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"));
  assert.ok(requirements.some((line) => line.startsWith("pip-audit==2.10.1 ")));
  for (const line of requirements) {
    assert.match(line, /^[a-z0-9][a-z0-9._-]*==[^\s;]+(?:\s+--hash=sha256:[a-f0-9]{64})+$/);
  }
});
