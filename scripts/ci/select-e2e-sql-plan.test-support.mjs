import assert from "node:assert/strict";

import fs from "node:fs";

import path from "node:path";

import { E2E_CAMPAIGN_SUSPENSION, resolveE2eCampaignPolicy } from "./e2e-campaign-policy.mjs";

import {
  ALL_CI_E2E_PROJECTS,
  CI_EXECUTABLE_PROJECTS,
  FULL_COMPATIBILITY_PROJECTS,
  isLocalOnlyE2eSpec,
  matchCiProjectsForFile,
} from "./e2e-project-catalog.mjs";

import {
  computeContentDigest,
  isPureDocumentationFile,
  listActiveCandidateE2eFiles,
  planE2eAndSql as planE2eAndSqlActual,
  resolveCandidateSha,
} from "./select-e2e-sql-plan.mjs";

import { proofFilesForMigration, readLocalMigrations, resolveSqlProofPlan } from "./supabase-migration-preflight.mjs";

import {
  assertUnmappedSpecsExecutedInReport,
  buildPersistentPlaywrightArgs,
  collectExecutedSpecFilesFromReport,
  resolvePersistentGrep,
  resolvePersistentProjects,
  resolvePersistentTestFiles,
} from "../../e2e/run-github-actions-persistent.mjs";

export function planE2eAndSql(options = {}) {
  return planE2eAndSqlActual({ now: "2026-12-12T12:00:00Z", ...options });
}

function listE2eSpecsRecursively(dir, prefix = "e2e") {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...listE2eSpecsRecursively(path.join(dir, entry.name), rel));
    } else if (entry.isFile() && /\.(?:spec|test)\.ts$/.test(entry.name)) {
      results.push(rel);
    }
  }
  return results.sort();
}

function verifyActiveE2eSpecCatalog(root) {
const e2eFiles = listE2eSpecsRecursively(path.join(root, "e2e"));

for (const file of e2eFiles) {
    const matched = matchCiProjectsForFile(file);
    assert.ok(
      matched.length > 0 || isLocalOnlyE2eSpec(file),
      `Unclassified E2E spec on disk: ${file}`,
    );
  }

assert.deepEqual(matchCiProjectsForFile("e2e/learn-sentrainer-authenticated.spec.ts"), ["authenticated campaign"]);

assert.equal(
    CI_EXECUTABLE_PROJECTS.find((project) => project.name === "authenticated campaign")?.requiresAuth,
    true,
    "LEARN-2 must remain in an authenticated CI project",
  );

assert.equal(
    planE2eAndSql({ changedFiles: ["e2e/learn-sentrainer-authenticated.spec.ts"] }).playwright_projects,
    "authenticated campaign",
    "LEARN-2 must be selected when its authenticated spec changes",
  );

assert.deepEqual(matchCiProjectsForFile("e2e/learn-vulgarisation-browser.spec.ts"), ["local public"]);

const mixedPlan = planE2eAndSql({
    changedFiles: ["e2e/action-sharing.spec.ts", "e2e/unmapped-new-scenario.spec.ts"],
  });

assert.deepEqual(mixedPlan.playwright_projects.split(",").sort(), [...ALL_CI_E2E_PROJECTS].sort());

assert.equal(mixedPlan.unmapped_e2e_files, "e2e/unmapped-new-scenario.spec.ts");

const organizationPlan = planE2eAndSql({
    changedFiles: ["e2e/authenticated-enterprise-organization.test.ts"],
  });

assert.equal(organizationPlan.run_persistent_e2e, true);

assert.ok(organizationPlan.playwright_projects.split(",").includes("enterprise organization"));

const fullPlan = planE2eAndSql({ eventName: "workflow_dispatch", validationMode: "FULL" });

for (const required of ["local public", "settings authenticated", "homepage chromium"]) {
    assert.ok(fullPlan.playwright_projects.split(",").includes(required), `FULL missing ${required}`);
  }
}

function verifyE2eWorkflowPathCoverage(root) {
const workflow = fs.readFileSync(path.join(root, ".github/workflows/e2e-supabase.yml"), "utf8");

const sqlWorkflow = fs.readFileSync(path.join(root, ".github/workflows/supabase-sql-proof.yml"), "utf8");

const pushSection = workflow.slice(workflow.indexOf("  push:"), workflow.indexOf("  pull_request:"));

const prSection = workflow.slice(workflow.indexOf("  pull_request:"), workflow.indexOf("env:"));

for (const trigger of [
    "e2e/*.spec.ts",
    "e2e/*.test.ts",
    "scripts/ci/e2e-project-catalog.mjs",
    "apps/web/src/lib/spogomi/**",
    "apps/web/src/app/api/spogomi/**",
    "apps/web/src/app/api/gamification/spogomi/**",
    "apps/web/src/components/spogomi/**",
    "apps/web/src/app/(app)/spogomi/**",
    "apps/web/src/app/(app)/dashboard/spogomi/**",
    "apps/web/src/lib/auth/**",
    "apps/web/src/components/auth/**",
    "apps/web/src/app/(auth)/**",
    "apps/web/src/lib/profiles*",
    "apps/web/src/lib/partners/**",
    "apps/web/src/components/sections/rubriques/annuaire/**",
    "apps/web/src/app/learn/comprendre/**",
    "apps/web/src/app/learn/sentrainer/**",
    "apps/web/src/components/learn/**",
    "apps/web/src/lib/learning/**",
    "apps/web/src/data/content/giec-reports*",
    "apps/web/src/data/content/sustainable-goals*",
    "apps/web/src/lib/gamification/progression/impact-proxy-config*",
    "apps/web/src/components/ui/site-preferences-provider*",
    "apps/web/src/app/(app)/actions/map/**",
    "apps/web/src/app/(app)/actions/new/**",
    "apps/web/src/app/(app)/signalement/**",
    "apps/web/src/app/api/admin/codex-usage/**",
    "apps/web/src/app/api/chat/**",
    "apps/web/src/app/api/email/test/**",
    "apps/web/src/app/api/funding/**",
    "apps/web/src/app/api/gamification/**",
    "apps/web/src/app/api/missions/**",
    "apps/web/src/app/api/send/**",
    "apps/web/src/components/actions/action-creation-*",
    "apps/web/src/components/actions/action-creation-legal-panel*",
    "apps/web/src/components/actions/action-declaration/**",
    "apps/web/src/components/actions/action-formalities-*",
    "apps/web/src/components/actions/use-action-creation-*",
    "apps/web/src/components/chat/**",
    "apps/web/src/components/map/**",
    "apps/web/src/components/sections/rubriques/funding-section*",
    "apps/web/src/components/sections/rubriques/gamification/**",
    "apps/web/src/components/sections/rubriques/open-data-*",
    "apps/web/src/components/sections/rubriques/use-funding-public-summary*",
    "apps/web/src/lib/chat/**",
    "apps/web/src/lib/data/map-records*",
    "apps/web/src/lib/funding/**",
    "apps/web/src/lib/http/auth-responses.ts",
    "apps/web/src/lib/maps/**",
    "apps/web/src/styles/maps.css",
    "e2e/browser-validation-consent.mjs",
    "e2e/clerk-environment.mjs",
    "e2e/clerk-lifecycle.mjs",
    "e2e/worker-clerk-identity.mjs",
  ]) {
    assert.ok(pushSection.includes(trigger), `e2e-supabase.yml push.paths missing trigger: ${trigger}`);
    assert.ok(prSection.includes(trigger), `e2e-supabase.yml pull_request.paths missing trigger: ${trigger}`);
  }

assert.equal(sqlWorkflow.includes("scripts/ci/e2e-project-catalog.mjs"), false, "catalog changes must not trigger SQL proof");
}

function verifyCatalogChangeSelection() {
const catalogPlan = planE2eAndSql({
    eventName: "pull_request",
    changedFiles: ["scripts/ci/e2e-project-catalog.mjs"],
    activeE2eFiles: ["e2e/action-sharing.spec.ts", "e2e/smoke-public.spec.ts"],
  });

assert.equal(catalogPlan.e2e_should_run, true);

assert.equal(catalogPlan.run_persistent_e2e, true);

assert.deepEqual(catalogPlan.playwright_test_files.split(",").sort(), [
    "e2e/action-sharing.spec.ts",
    "e2e/smoke-public.spec.ts",
  ]);

assert.deepEqual(catalogPlan.playwright_projects.split(",").sort(), ["action sharing", "local public"]);

assert.equal(catalogPlan.sql_should_run, false);

for (const spogomiFile of [
    "apps/web/src/components/spogomi/spogomi-event-cockpit.tsx",
    "apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx",
    "apps/web/src/app/(app)/dashboard/spogomi/page.tsx",
    "apps/web/src/app/api/gamification/spogomi/collection/route.ts",
  ]) {
    const plan = planE2eAndSql({ changedFiles: [spogomiFile] });
    assert.equal(plan.e2e_should_run, true, `Expected E2E to run for ${spogomiFile}`);
    assert.equal(plan.run_spogomi_integration, true, `Expected SPOGOMI integration for ${spogomiFile}`);
    assert.ok(
      plan.playwright_projects.split(",").includes("spogomi authenticated"),
      `Expected SPOGOMI authenticated project for ${spogomiFile}`,
    );
    assert.equal(plan.playwright_projects.split(",").includes("enterprise organization"), false);
  }

const enterprisePlan = planE2eAndSql({ changedFiles: ["apps/web/src/app/api/organizations/members/route.ts"] });

assert.equal(enterprisePlan.playwright_projects, "enterprise organization");

assert.equal(enterprisePlan.run_spogomi_integration, false);

const enterpriseComponentTestPlan = planE2eAndSql({
    changedFiles: ["apps/web/src/components/pilotage/enterprise-organization-workspace.test.tsx"],
  });

assert.equal(enterpriseComponentTestPlan.e2e_should_run, false);

const publicSpogomiPlan = planE2eAndSql({ changedFiles: ["e2e/spogomi-navigation.spec.ts"] });

assert.equal(publicSpogomiPlan.playwright_projects, "spogomi public");

assert.equal(publicSpogomiPlan.run_spogomi_integration, false);

assert.equal(
    resolveCandidateSha({
      eventName: "pull_request",
      eventSha: "merge-commit-sha",
      prHeadSha: "pr-head-sha",
      githubSha: "merge-commit-sha",
    }),
    "pr-head-sha",
  );

assert.equal(
    resolveCandidateSha({
      eventName: "push",
      eventSha: "push-sha",
      prHeadSha: "",
      githubSha: "push-sha",
    }),
    "push-sha",
  );
}

function verifyPlaywrightCatalogAlignment(root) {
// Parse Playwright projects and verify every CI-cataloged spec matches its Playwright project testMatch.
  const pwConfigSource = fs.readFileSync(path.join(root, "playwright.config.ts"), "utf8");

const pwProjects = new Map();

const projectBlockRegex = /\{\s*name:\s*"([^"]+)",\s*testMatch:\s*(\/[^\r\n]+\/[gimsuy]*),/g;

for (const match of pwConfigSource.matchAll(projectBlockRegex)) {
    const [, name, literal] = match;
    const lastSlash = literal.lastIndexOf("/");
    const regex = new RegExp(literal.slice(1, lastSlash), literal.slice(lastSlash + 1));
    pwProjects.set(name, regex);
  }

const e2eFiles = listE2eSpecsRecursively(path.join(root, "e2e"));

for (const project of CI_EXECUTABLE_PROJECTS) {
    const pwTestMatch = pwProjects.get(project.name);
    assert.ok(pwTestMatch, `playwright.config.ts missing CI project: ${project.name}`);
    const catalogMatched = e2eFiles.filter((file) => project.specPatterns.some((pattern) => pattern.test(file)));
    const pwMatched = e2eFiles.filter((file) => pwTestMatch.test(file));
    assert.deepEqual(
      pwMatched.sort(),
      catalogMatched.sort(),
      `Playwright project "${project.name}" testMatch diverges from e2e-project-catalog.mjs`,
    );
  }

const expectedCompatibilitySpecs = [
    "e2e/homepage-reveal.spec.ts",
    "e2e/pdf-export-browser-report.test.ts",
    "e2e/public-first-campaign.spec.ts",
    "e2e/public-interactions-campaign-3a.spec.ts",
    "e2e/reports-public.test.ts",
    "e2e/smoke-public.spec.ts",
  ];

for (const name of FULL_COMPATIBILITY_PROJECTS) {
    const testMatch = pwProjects.get(name);
    assert.ok(testMatch, `playwright.config.ts missing literal compatibility project: ${name}`);
    assert.deepEqual(
      e2eFiles.filter((file) => testMatch.test(file)).sort(),
      expectedCompatibilitySpecs,
      `${name} must run the same curated cross-browser suite`,
    );
  }

// Every spec matched by non-CI Playwright projects must still be explicitly accounted for.
  const ciSet = new Set(ALL_CI_E2E_PROJECTS);

for (const [name, pwTestMatch] of pwProjects.entries()) {
    if (ciSet.has(name) || name === "global setup" || name === "global teardown") continue;
    const matchedFiles = e2eFiles.filter((file) => pwTestMatch.test(file));
    for (const file of matchedFiles) {
      assert.ok(
        matchCiProjectsForFile(file).length > 0 || isLocalOnlyE2eSpec(file),
        `Playwright project "${name}" matches ${file} which is omitted from CI catalog and LOCAL_ONLY_E2E_SPECS`,
      );
    }
  }

const runnerSource = fs.readFileSync(path.join(root, "e2e/run-github-actions-persistent.mjs"), "utf8");

assert.ok(runnerSource.includes("UNMAPPED_E2E_FILES"), "persistent runner must enforce UNMAPPED_E2E_FILES coverage");
}

export {
  ALL_CI_E2E_PROJECTS,
  E2E_CAMPAIGN_SUSPENSION,
  FULL_COMPATIBILITY_PROJECTS,
  assert,
  assertUnmappedSpecsExecutedInReport,
  buildPersistentPlaywrightArgs,
  collectExecutedSpecFilesFromReport,
  computeContentDigest,
  fs,
  isLocalOnlyE2eSpec,
  isPureDocumentationFile,
  listActiveCandidateE2eFiles,
  matchCiProjectsForFile,
  path,
  proofFilesForMigration,
  readLocalMigrations,
  resolveE2eCampaignPolicy,
  resolvePersistentGrep,
  resolvePersistentProjects,
  resolvePersistentTestFiles,
  resolveSqlProofPlan,
  verifyActiveE2eSpecCatalog,
  verifyCatalogChangeSelection,
  verifyE2eWorkflowPathCoverage,
  verifyPlaywrightCatalogAlignment,
};
