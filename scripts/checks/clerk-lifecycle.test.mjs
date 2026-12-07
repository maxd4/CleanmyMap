import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  assertClerkDevelopmentEnvironment,
  buildClerkCampaignId,
  buildE2EPublicMetadata,
  CLERK_LIFECYCLE,
  createTemporaryMetadata,
  isOwnedTemporaryUser,
  parseManagedUserMetadata,
  resolveClerkRunArtifacts,
  resolveClerkExecutionId,
  resolveClerkLifecycle,
} from "../../e2e/clerk-lifecycle.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const read = (relativePath) => readFileSync(path.join(root, relativePath), "utf8");

test("configured Clerk email selects reusable Development lifecycle", () => {
  assert.equal(resolveClerkLifecycle({}), CLERK_LIFECYCLE.TEMPORARY);
  assert.equal(
    resolveClerkLifecycle({ configuredEmail: "dedicated@example.com" }),
    CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT,
  );
  assert.throws(
    () => resolveClerkLifecycle({ requestedLifecycle: CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT }),
    /requires the existing E2E_CLERK_USER_EMAIL/,
  );
  assert.throws(() => resolveClerkLifecycle({ requestedLifecycle: "PRODUCTION" }), /must be TEMPORARY/);
});

test("only a run-owned temporary Clerk user can be deleted", () => {
  const campaignId = "run-1-clerk-11111111-1111-4111-8111-111111111111";
  const metadata = createTemporaryMetadata({ userId: "user_temporary", runId: "run-1", campaignId });
  const ownedUser = {
    id: "user_temporary",
    emailAddresses: [{ emailAddress: "cmm-e2e-run-1+clerk_test@example.com" }],
    publicMetadata: { cleanmymapE2E: true, cleanmymapOwner: "cleanmymap-playwright", cleanmymapLifecycle: CLERK_LIFECYCLE.TEMPORARY, cleanmymapRunId: "run-1", cleanmymapCampaignId: campaignId },
  };
  assert.equal(isOwnedTemporaryUser(metadata, ownedUser, { expectedRunId: "run-1", expectedCampaignId: campaignId }), true);
  assert.equal(isOwnedTemporaryUser(metadata, ownedUser, { expectedRunId: "stale-run", expectedCampaignId: campaignId }), false);
  assert.equal(
    isOwnedTemporaryUser(metadata, {
      ...ownedUser,
      emailAddresses: [{ emailAddress: "person@example.com" }],
    }, { expectedRunId: "run-1", expectedCampaignId: campaignId }),
    false,
  );
  assert.equal(
    isOwnedTemporaryUser(metadata, {
      ...ownedUser,
      publicMetadata: { cleanmymapE2E: true, cleanmymapLifecycle: CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT },
    }, { expectedRunId: "run-1", expectedCampaignId: campaignId }),
    false,
  );
  assert.equal(parseManagedUserMetadata(JSON.stringify({ userId: "user_temporary" })), null);
});

test("campaign artifact identities remain unique even under one shared Playwright execution id", () => {
  const executionId = resolveClerkExecutionId({ CMM_PLAYWRIGHT_EXECUTION_ID: "gh-100-a1" });
  const campaignA = buildClerkCampaignId(executionId, "11111111-1111-4111-8111-111111111111");
  const campaignB = buildClerkCampaignId(executionId, "22222222-2222-4222-8222-222222222222");
  const filesA = resolveClerkRunArtifacts(campaignA, "/tmp/cmm-e2e");
  const filesB = resolveClerkRunArtifacts(campaignB, "/tmp/cmm-e2e");
  assert.notEqual(campaignA, campaignB);
  assert.notEqual(filesA.authState, filesB.authState);
  assert.notEqual(filesA.runtimeUser, filesB.runtimeUser);
  assert.notEqual(filesA.managedUser, filesB.managedUser);
});

test("official harness refuses Production credentials without logging values", () => {
  assert.throws(
    () => assertClerkDevelopmentEnvironment({ CLERK_SECRET_KEY: "sk_live_invalid", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_invalid" }),
    /Only Clerk Development credentials/,
  );
  assert.doesNotThrow(() => assertClerkDevelopmentEnvironment({
    CLERK_SECRET_KEY: `sk_test_${"x".repeat(24)}`,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${"x".repeat(24)}`,
  }));
});

test("setup and teardown keep persistent accounts outside deletion paths", () => {
  const setup = read("e2e/global.setup.ts");
  const teardown = read("e2e/global.teardown.ts");
  assert.match(setup, /resolveClerkLifecycle/);
  assert.match(setup, /buildE2EPublicMetadata/);
  assert.match(setup, /isOwnedTemporaryUser/);
  assert.match(teardown, /deleteManagedTemporaryCampaignUsers/);
  assert.match(setup, /resolveClerkRunArtifacts/);
  assert.match(teardown, /resolveClerkRunArtifacts/);
  assert.deepEqual(
    buildE2EPublicMetadata({}, CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT),
    {
      cleanmymapE2E: true,
      cleanmymapLifecycle: CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT,
    },
  );
  assert.doesNotMatch(teardown, /users\.deleteUser\(.*E2E_CLERK_USER/);
  const loggedLines = `${setup}\n${teardown}`.split(/\r?\n/).filter((line) => /console\.(?:log|error)\(/i.test(line));
  assert.ok(loggedLines.length > 0);
  assert.doesNotMatch(loggedLines.join("\n"), /process\.env\.(?:CLERK_SECRET_KEY|.*(?:TOKEN|SECRET|API_KEY))|(?:headers|request)\.(?:cookie|authorization)\b/i);
});
