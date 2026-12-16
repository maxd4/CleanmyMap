import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { assertE2eCampaignAllowed, resolveE2eCampaignPolicy } from "./e2e-campaign-policy.mjs";

const during = "2027-02-01T12:00:00Z";
const read = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

test("all events and targeted dispatches are suspended throughout the inclusive UTC window", () => {
  for (const eventName of ["push", "pull_request", "schedule", "workflow_dispatch", "workflow_run"]) {
    for (const now of ["2026-12-13T00:00:00Z", during, "2027-03-13T23:59:59Z"]) {
      const policy = resolveE2eCampaignPolicy({ eventName, now });
      assert.equal(policy.campaignStatus, "SUSPENDED");
      assert.equal(policy.e2eStatus, "NOT_RUN");
    }
    for (const now of ["2026-12-12T23:59:59Z", "2027-03-14T00:00:00Z"]) {
      assert.equal(resolveE2eCampaignPolicy({ eventName, now }).suspended, false);
    }
  }
});

test("only explicit owner dispatch authorization permits a browser during suspension", () => {
  assert.equal(resolveE2eCampaignPolicy({ eventName: "workflow_dispatch", now: during, ownerAuthorization: "owner request" }).suspended, false);
  assert.equal(resolveE2eCampaignPolicy({ eventName: "schedule", now: during, ownerAuthorization: "owner request" }).suspended, true);
  assert.throws(() => assertE2eCampaignAllowed({}, during), /SUSPENDED \/ NOT_RUN/);
  assert.throws(() => assertE2eCampaignAllowed({ CMM_E2E_OWNER_AUTHORIZATION: " " }, during));
  assert.doesNotThrow(() => assertE2eCampaignAllowed({ CMM_E2E_OWNER_AUTHORIZATION: "owner request" }, during));
  assert.doesNotThrow(() => assertE2eCampaignAllowed({}, "2027-03-14T00:00:00Z"));
});

test("suspension boundaries are evaluated in UTC and invalid dates fail closed", () => {
  assert.equal(resolveE2eCampaignPolicy({ eventName: "push", now: "2026-12-13T00:30:00+01:00" }).suspended, false);
  assert.equal(resolveE2eCampaignPolicy({ eventName: "push", now: "2026-12-13T01:00:00+01:00" }).suspended, true);
  assert.equal(resolveE2eCampaignPolicy({ eventName: "push", now: "2027-03-14T13:59:59+14:00" }).suspended, true);
  assert.equal(resolveE2eCampaignPolicy({ eventName: "push", now: "2027-03-14T14:00:00+14:00" }).suspended, false);
  assert.throws(() => resolveE2eCampaignPolicy({ eventName: "push", now: "not-a-date" }), /valid date/);
});

test("authorization is a non-empty string scoped only to workflow dispatch", () => {
  for (const ownerAuthorization of [undefined, "", " \t ", 1, {}, ["owner request"]]) {
    assert.equal(resolveE2eCampaignPolicy({ eventName: "workflow_dispatch", now: during, ownerAuthorization }).suspended, true);
  }
  for (const eventName of ["push", "pull_request", "schedule", "workflow_run"]) {
    assert.equal(resolveE2eCampaignPolicy({ eventName, now: during, ownerAuthorization: "owner request" }).suspended, true);
  }
  assert.equal(resolveE2eCampaignPolicy({ eventName: "workflow_dispatch", now: during, ownerAuthorization: "owner request" }).suspended, false);
  assert.throws(() => assertE2eCampaignAllowed({ CMM_E2E_OWNER_AUTHORIZATION: 1 }, during), /SUSPENDED \/ NOT_RUN/);
});

test("policy result never reports a suspended campaign as planned or successful", () => {
  const suspended = resolveE2eCampaignPolicy({ eventName: "workflow_dispatch", now: during });
  assert.deepEqual({ suspended: suspended.suspended, campaignStatus: suspended.campaignStatus, e2eStatus: suspended.e2eStatus }, {
    suspended: true, campaignStatus: "SUSPENDED", e2eStatus: "NOT_RUN",
  });
  const resumed = resolveE2eCampaignPolicy({ eventName: "push", now: "2027-03-14T00:00:00Z" });
  assert.deepEqual({ suspended: resumed.suspended, campaignStatus: resumed.campaignStatus, e2eStatus: resumed.e2eStatus }, {
    suspended: false, campaignStatus: "PLANNED", e2eStatus: null,
  });
});

test("workflow verifies the dispatch owner and local browser entry points use the guard", () => {
  const workflow = read(".github/workflows/e2e-supabase.yml");
  assert.match(workflow, /github\.actor == github\.repository_owner && github\.triggering_actor == github\.repository_owner && inputs\.owner_e2e_authorization/);
  for (const config of ["playwright.config.ts", "e2e/playwright.navigation.local.config.ts", "e2e/playwright.visual-pilot.config.ts", "e2e/spogomi-cachan-integration.mjs"]) {
    assert.match(read(config), /assertE2eCampaignAllowed\(/, config);
  }
});

test("browser proofs do not gate publication or Supabase convergence", () => {
  for (const file of [".githooks/pre-push", "scripts/ci/publish-main.mjs", ".github/workflows/supabase-convergence.yml"]) {
    assert.doesNotMatch(read(file), /(?:npm run test:e2e|playwright test|needs:.*e2e)/i, file);
  }
});
