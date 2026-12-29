import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const scriptsDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptsDirectory, "../..");
const expectedScorecardActionSha = "23f22cd43608bae7a1f1fa2603d7314dee9538a5";

function readWorkflow(name) {
  const path = resolve(repositoryRoot, ".github/workflows", name);
  assert.ok(existsSync(path), `${name} must exist`);
  return readFileSync(path, "utf8");
}

function readRepositoryFile(relativePath) {
  const path = resolve(repositoryRoot, relativePath);
  assert.ok(existsSync(path), `${relativePath} must exist`);
  return readFileSync(path, "utf8");
}

function assertCommonWorkflowSecurity(workflow, name) {
  assert.match(workflow, /permissions:\s*\{\}/, `${name} must deny permissions by default`);
  assert.match(workflow, /permissions:\s*\n\s+contents: read/, `${name} must use read-only contents access`);
  assert.match(workflow, /actions\/checkout@[0-9a-f]{40}/, `${name} checkout must be SHA-pinned`);
  assert.match(workflow, /persist-credentials: false/, `${name} checkout must not persist credentials`);
  assert.doesNotMatch(workflow, /secrets\./, `${name} must not use repository secrets`);
  assert.doesNotMatch(workflow, /security-events:\s*write|id-token:\s*write/, `${name} must not request write permissions`);
  assert.doesNotMatch(workflow, /pull_request_target:/, `${name} must not use pull_request_target`);
}

test("security workflow contracts remain restrictive", () => {
const scorecard = readWorkflow("scorecard.yml");
assertCommonWorkflowSecurity(scorecard, "scorecard.yml");
assert.match(scorecard, /cron: ["']30 1 \* \* 6["']/);
assert.match(scorecard, /workflow_dispatch:/);
assert.doesNotMatch(scorecard, /(^|\n)\s*(push|pull_request):/);
assert.match(scorecard, new RegExp(`ossf/scorecard-action@${expectedScorecardActionSha}`));
assert.match(scorecard, /results_format: json/);
assert.match(scorecard, /publish_results: false/);
assert.match(scorecard, /actions\/upload-artifact@[0-9a-f]{40}/);
assert.match(scorecard, /path: scorecard-results\.json/);

const zizmor = readWorkflow("zizmor.yml");
assertCommonWorkflowSecurity(zizmor, "zizmor.yml");
assert.match(zizmor, /push:[\s\S]*paths:\s*\n\s+- \.github\/workflows\/\*\*\n\s+pull_request:/);
assert.match(zizmor, /pull_request:[\s\S]*paths:\s*\n\s+- \.github\/workflows\/\*\*/);
assert.match(zizmor, /workflow_dispatch:/);
assert.match(zizmor, /zizmorcore\/zizmor-action@1b4550e929643b8b26a62303c6bd64814271a4f1/);
assert.match(zizmor, /version: 1\.30\.1/);
assert.match(zizmor, /online-audits: false/);
assert.match(zizmor, /advanced-security: false/);
assert.match(zizmor, /inputs: \.github\/workflows/);
assert.match(zizmor, /- name: Run zizmor[\s\S]*?continue-on-error: true/);
assert.equal(
  (zizmor.match(/continue-on-error:\s*true/g) ?? []).length,
  1,
  "zizmor must be the only non-blocking step",
);

const e2e = readWorkflow("e2e-supabase.yml");
assert.match(e2e, /pull_request\.head\.repo\.full_name != github\.repository/);
assert.match(e2e, /External pull requests cannot execute[\s\S]*?exit 1/);

const sonarqube = readWorkflow("sonarqube-manual.yml");
const sourceRequirement = readRepositoryFile("maintenance/python/requirements-sonarqube-source.txt");
assert.match(sonarqube, /--require-hashes --no-binary=:all: -r maintenance\/python\/requirements-sonarqube-source\.txt/);
assert.match(sonarqube, /--disable-pip-version-check --no-input --no-cache-dir --no-deps --require-hashes/);
assert.match(sonarqube, /--only-binary=:all: -r maintenance\/python\/requirements-dev\.txt/);
assert.match(sourceRequirement, /^fpdf==1\.7\.2 \\\n\s+--hash=sha256:[0-9a-f]{64}$/m);
});

test("CI pins Gitleaks and scans only the candidate commit range with full redaction", () => {
  const ci = readWorkflow("ci.yml");
  const gitleaksConfig = readRepositoryFile(".gitleaks.toml");

  assert.match(ci, /GITLEAKS_VERSION: 8\.30\.1/);
  assert.match(ci, /GITLEAKS_SHA256: 551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb/);
  assert.match(ci, /sha256sum --check --status/);
  assert.match(ci, /log_opts="\$\{BASE_SHA\}\.\.\$\{CANDIDATE_SHA\}"/);
  assert.match(ci, /gitleaks git --config=\.gitleaks\.toml --log-opts="\$log_opts" --redact=100/);
  assert.doesNotMatch(ci, /gitleaks-action/);
  assert.match(gitleaksConfig, /useDefault\s*=\s*true/);
  assert.match(gitleaksConfig, /id\s*=\s*"supabase-personal-access-token"/);
  assert.match(gitleaksConfig, /\\bsbp_\[A-Za-z0-9_\-\]\{20,\}\\b/);
  assert.match(gitleaksConfig, /targetRules\s*=\s*\[\s*"generic-api-key"\s*\]/);
  assert.match(gitleaksConfig, /\^sb_publishable_\[A-Za-z0-9_\-\]\{20,\}\$/);
  assert.doesNotMatch(gitleaksConfig, /disabledRules|paths\s*=/);
});

test("quality SARIF workflow is main-only, least-privilege, and uses its own Code Scanning category", () => {
  const workflow = readWorkflow("quality-sarif.yml");
  assert.match(workflow, /push:\s*\n\s+branches:\s*\[main\]/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /permissions:\s*\{\}/);
  assert.match(workflow, /security-events:\s*write/);
  assert.match(workflow, /github\/codeql-action\/upload-sarif@915412ff23e8b7659517e607487dbeae018f2934/);
  assert.match(workflow, /category: cleanmymap-quality/);
  assert.match(workflow, /node scripts\/ci\/quality-audit-sarif\.mjs/);
  assert.match(workflow, /if: always\(\) && steps\.generate\.outcome == 'success'/);
});
