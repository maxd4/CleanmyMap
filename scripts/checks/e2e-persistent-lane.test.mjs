import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  assertClerkDevelopmentSecrets,
  CLERK_DEV_BACKEND_ENV,
  CLERK_DEV_PUBLISHABLE_ENV,
} from "../../e2e/run-github-actions-persistent.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const read = (relativePath) => readFileSync(path.join(root, relativePath), "utf8");

test("persistent E2E workflow is hosted, ephemeral, and never targets production Supabase", () => {
  const workflow = read(".github/workflows/e2e-supabase.yml");
  const startScript = read("scripts/ci/start-supabase-ephemeral.sh");
  assert.match(workflow, /runs-on:\s+ubuntu-(?:latest|22\.04)/);
  assert.match(workflow, /SUPABASE_INTERNAL_IMAGE_REGISTRY:\s+ghcr\.io/);
  assert.match(workflow, /bash scripts\/ci\/start-supabase-ephemeral\.sh apps\/web/);
  assert.match(startScript, /supabase" start --debug --workdir "\$bootstrap_workdir" --yes/);
  assert.match(workflow, /supabase db reset --local --workdir apps\/web --yes/);
  assert.doesNotMatch(workflow, /--workdir apps\/web\/supabase/);
  const supabaseCliInvocations = workflow
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes("./node_modules/.bin/supabase"));
  assert.ok(supabaseCliInvocations.length > 0, "workflow must invoke the Supabase CLI for the app database reset");
  for (const invocation of supabaseCliInvocations) {
    assert.match(
      invocation,
      /--workdir apps\/web\b/,
      `Supabase CLI invocation must use the apps/web project workdir: ${invocation}`,
    );
  }
  assert.match(workflow, /Preflight canonical ephemeral PostgreSQL schema/);
  assert.match(workflow, /project_id\s*=\s*\\"web\\"/);
  assert.match(workflow, /to_regclass\('public\.actions'\)/);
  assert.match(workflow, /to_regclass\('public\.spogomi_events'\)/);
  assert.match(workflow, /supabase_migrations\.schema_migrations/);
  assert.match(workflow, /6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/);
  assert.match(workflow, /E2E_FIXTURE:group-join:v1/);
  assert.match(workflow, /Synchronize PostgREST schema before application tests/);
  assert.match(workflow, /notify pgrst, ['"]reload schema/);
  assert.equal((workflow.match(/notify pgrst, ['"]reload schema/g) ?? []).length, 1, "PostgREST synchronization must be single-shot");
  assert.doesNotMatch(workflow, /docker restart/);
  assert.doesNotMatch(workflow, /docker kill --signal=USR1/);
  assert.doesNotMatch(workflow, /reload_attempt/);
  assert.doesNotMatch(workflow, /seq 1 5/);
  assert.match(workflow, /supabase stop/);
  assert.match(workflow, /id: start_supabase/);
  assert.match(workflow, /No ephemeral Supabase containers exist; skipping stop/);
  assert.match(workflow, /id: supabase_network/);
  assert.match(workflow, /docker network create --driver bridge/);
  assert.match(workflow, /cleanmymap-supabase-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}/);
  assert.match(workflow, /--network-id="\$\{\{ steps\.supabase_network\.outputs\.network_name \}\}"/);
  assert.match(workflow, /supabase db reset --local --workdir apps\/web --yes --network-id="\$\{\{ steps\.supabase_network\.outputs\.network_name \}\}"/);
  assert.match(workflow, /docker network rm "\$network_name"/);
  assert.match(workflow, /No isolated Supabase Docker network was created; skipping removal/);
  assert.match(workflow, /Isolated Supabase Docker network is already absent; skipping removal/);
  assert.doesNotMatch(workflow, /Require Clerk Development credentials/);
  assert.match(workflow, /Validate Clerk Development credentials before environment setup[\s\S]*?run: node e2e\/run-github-actions-persistent\.mjs require-clerk/);
  assert.match(workflow, /apps\/web\/supabase\/migrations/);
  assert.match(workflow, /apps\/web\/supabase\/seed\.sql/);
  const seed = read("apps/web/supabase/seed.sql");
  assert.match(seed, /set_config\('request\.jwt\.claim\.role',\s*'service_role'/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+(?:push|pull_request):\s*$/m, "suspended persistent E2E runs stay limited to schedule and explicit dispatch");
  const sqlWorkflow = read(".github/workflows/supabase-sql-proof.yml");
  assert.match(sqlWorkflow, /apps\/web\/supabase\/tests\/\*\*/);
  assert.match(sqlWorkflow, /e2e\/\*\.sql/);
  assert.doesNotMatch(workflow, /node scripts\/ci\/run-supabase-sql-proof\.mjs/);
  assert.match(workflow, /select case/);
  assert.match(workflow, /then 'Preflight passed: canonical config, PostgreSQL schema, migrations and seed fixture are present'/);
  assert.match(workflow, /grep -q "Preflight passed:/);
  assert.match(sqlWorkflow, /CMM_SUPABASE_CANDIDATE_SHA:/);
  assert.match(sqlWorkflow, /node scripts\/ci\/run-supabase-sql-proof\.mjs/);
  assert.doesNotMatch(workflow, /mgvmuambbxmmkrjjlryo\.supabase\.co/);
  assert.doesNotMatch(workflow, /https:\/\/[^\s]+\.supabase\.co/);
  assert.doesNotMatch(workflow, /CLERK_SECRET_KEY|SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(workflow, /(?:set -x|printenv|export\s+[^\n]*(?:TOKEN|KEY))/i);

  const preflightPosition = workflow.indexOf("Preflight canonical ephemeral PostgreSQL schema");
  const browserPosition = workflow.indexOf("Install selected Playwright browsers");
  assert.ok(preflightPosition >= 0 && browserPosition > preflightPosition, "browser installation must follow the PostgreSQL preflight");
});

test("SPOGOMI business checks run before the Clerk-dependent Cachan integration", () => {
  const workflow = read(".github/workflows/e2e-supabase.yml");
  const businessIndex = workflow.indexOf("- name: Run SPOGOMI business tests");
  const cachanIndex = workflow.indexOf("- name: Run SPOGOMI Cachan mixed integration on ephemeral Supabase");
  const persistentE2eIndex = workflow.indexOf("- name: Run persistent E2E");
  assert.ok(businessIndex >= 0 && cachanIndex > businessIndex && persistentE2eIndex > cachanIndex);
  assert.match(workflow.slice(persistentE2eIndex), /PLAYWRIGHT_PROJECTS: \$\{\{ needs\.plan\.outputs\.playwright_projects \}\}/);
  assert.match(workflow.slice(persistentE2eIndex), /UNMAPPED_E2E_FILES: \$\{\{ needs\.plan\.outputs\.unmapped_e2e_files \}\}/);
  assert.match(
    workflow.slice(persistentE2eIndex),
    /E2E_CLERK_USER_EMAIL: \$\{\{ inputs\.target_e2e_files == 'e2e\/dashboard-clerk-validation\.test\.ts' && secrets\.E2E_CLERK_USER_EMAIL \|\| '' \}\}/,
    "only the explicitly targeted privileged Clerk campaign may receive the persistent test identity",
  );
  assert.doesNotMatch(workflow, /cmm-e2e-admin\+clerk_test@example\.com/i);
  for (const path of [
    "src/lib/spogomi/preparation/preparation-service.gpx.test.ts",
    "src/lib/spogomi/preparation/preparation-migration.contract.test.ts",
    "src/lib/spogomi/preparation/composition-lock-routes.contract.test.ts",
    "src/lib/spogomi/preparation/preparation-service.preview.test.ts",
  ]) {
    assert.ok(workflow.includes(path), `missing SPOGOMI business test: ${path}`);
  }
});

test("only the independent SQL proof lane stages the SQL attestation", () => {
  const staging = read("scripts/checks/stage-public-e2e-artifact.mjs");
  const validator = read("scripts/checks/check-public-e2e-artifact.mjs");
  const workflow = read(".github/workflows/supabase-sql-proof.yml");
  assert.doesNotMatch(staging, /supabase-sql-evidence|inventorySqlProofs/);
  assert.match(workflow, /supabase-sql-evidence\.json/);
  assert.match(workflow, /id: stage_sql_evidence[\s\S]*?sql_evidence_available=true[\s\S]*?sql_evidence_available=false/);
  assert.match(workflow, /SQL_EVIDENCE_PREPARED: \$\{\{ steps\.stage_sql_evidence\.outputs\.sql_evidence_available \}\}/);
  assert.match(workflow, /SQL_EVIDENCE_PRIVACY_OUTCOME: \$\{\{ steps\.validate_evidence\.outcome \}\}/);
  assert.match(workflow, /id: authorize_sql_evidence_upload[\s\S]*?sql-proof-artifact-upload-gate\.mjs/);
  assert.match(workflow, /if: always\(\) && steps\.authorize_sql_evidence_upload\.outputs\.upload_allowed == 'true'/);
  assert.match(validator, /evidence\\\//);
  assert.match(validator, /\.json/);
});

test("Supabase status readers use the apps/web CLI project workdir", () => {
  const concurrency = read("e2e/spogomi-concurrency.mjs");
  const persistent = read("e2e/run-github-actions-persistent.mjs");
  assert.match(concurrency, /path\.join\(root, "apps", "web"\)/);
  assert.match(concurrency, /\["supabase", "status", "--workdir", supabaseDirectory/);
  assert.doesNotMatch(concurrency, /path\.join\(root, "apps", "web", "supabase"\)/);
  assert.match(persistent, /path\.join\(root, "apps", "web"\)/);
  assert.match(persistent, /path\.join\(root, "node_modules", "\.bin", "supabase"\)/);
  assert.match(persistent, /\["status", "--workdir", supabaseDirectory/);
  assert.doesNotMatch(persistent, /path\.join\(root, "apps", "web", "supabase"\)/);
  assert.doesNotMatch(concurrency, /reload schema/);
  assert.doesNotMatch(concurrency, /waitForSupabaseSchema/);
});

test("local persistent runners do not invoke Docker or the Supabase local lifecycle", () => {
  for (const relativePath of ["e2e/run-local-authenticated.mjs", "e2e/run-campaign-2-local.mjs"]) {
    const source = read(relativePath);
    assert.doesNotMatch(source, /docker/i);
    assert.doesNotMatch(source, /supabase\s+(?:start|status|stop|db\s+reset)/i);
  }
});

test("missing or production Clerk credentials fail closed without logging values", () => {
  assert.throws(() => assertClerkDevelopmentSecrets({}), /Missing required Clerk Development credentials/);
  assert.throws(
    () => assertClerkDevelopmentSecrets({
      [CLERK_DEV_BACKEND_ENV]: "sk_live_invalid",
      [CLERK_DEV_PUBLISHABLE_ENV]: "pk_test_invalid",
    }),
    /Only Clerk Development credentials/,
  );
  assert.doesNotThrow(() => assertClerkDevelopmentSecrets({
    [CLERK_DEV_BACKEND_ENV]: `sk_test_${"x".repeat(24)}`,
    [CLERK_DEV_PUBLISHABLE_ENV]: `pk_test_${"x".repeat(24)}`,
  }));

  const helper = read("e2e/run-github-actions-persistent.mjs");
  assert.match(helper, /async function runPersistentE2E\(\)\s*\{\s*assertE2eCampaignAllowed\(\);\s*assertClerkDevelopmentSecrets\(\);/,
    "the suspension guard must reject a direct runner invocation before Clerk credential validation or setup");
  assert.match(helper, /if \(process\.argv\.includes\("require-clerk"\)\)\s*\{\s*assertClerkDevelopmentSecrets\(\);/,
    "the workflow's credential preflight must remain independent and fail closed");
  assert.doesNotMatch(helper, /console\.(?:log|error)\([^\n]*(?:TOKEN|KEY|credential)/i);
});

test("global teardown retains cleanup of temporary Clerk state", () => {
  const teardown = read("e2e/global.teardown.ts");
  assert.match(teardown, /deleteManagedTemporaryCampaignUsers/);
  assert.match(teardown, /identity\.lifecycle !== "TEMPORARY"/);
  assert.match(teardown, /expectedCampaignId: identity\.campaignId/);
  assert.match(teardown, /unlink\(clerkArtifacts\.runtimeUser\)/);
  assert.match(teardown, /unlink\(clerkArtifacts\.authState\)/);
  assert.doesNotMatch(teardown, /client\.users\.deleteUser/);
});
