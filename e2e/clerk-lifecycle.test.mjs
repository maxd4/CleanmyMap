import assert from "node:assert/strict";
import test from "node:test";
import {
  assertClerkDevelopmentEnvironment,
  buildClerkCampaignId,
  buildE2EPublicMetadata,
  buildTemporaryEmail,
  buildTemporaryRunId,
  CLERK_LIFECYCLE,
  resolveClerkExecutionId,
  resolveClerkLifecycle,
} from "./clerk-lifecycle.mjs";

test("buildTemporaryRunId uses the provided timestamp and entropy without weakening the format", () => {
  const runId = buildTemporaryRunId({ now: 0, entropy: "secure-test-entropy" });

  assert.equal(runId, "0-secure-test-entropy");
  assert.match(buildTemporaryEmail(runId), /^cmm-e2e-[0-9a-z-]+\+clerk_test@example\.com$/i);
});

test("buildTemporaryRunId generates distinct UUID-backed temporary identities by default", () => {
  const first = buildTemporaryRunId();
  const second = buildTemporaryRunId();

  assert.notEqual(first, second);
  assert.match(first, /^[0-9a-z]+-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.match(second, /^[0-9a-z]+-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
});

test("temporary Clerk email stays unique and within the supported local-part length", () => {
  const first = buildTemporaryEmail("local-6984-01a514f4-c535-4735-a2d7-5fbfec2bf583-clerk-12345678-1234-4234-8234-123456789012");
  const second = buildTemporaryEmail("local-6984-01a514f4-c535-4735-a2d7-5fbfec2bf584-clerk-12345678-1234-4234-8234-123456789012");
  const [localPart] = first.split("@");

  assert.match(first, /^cmm-e2e-[0-9a-f]{32}\+clerk_test@example\.com$/i);
  assert.notEqual(first, second);
  assert.ok(localPart.length <= 64);
});

test("worker config reuses an existing Playwright execution identity", () => {
  assert.equal(
    resolveClerkExecutionId({ CMM_PLAYWRIGHT_EXECUTION_ID: "local-1234-first-pass" }),
    "local-1234-first-pass",
  );
});

test("Clerk campaign path is stable when Playwright reloads its config", () => {
  assert.equal(buildClerkCampaignId("local-1234-first-pass"), buildClerkCampaignId("local-1234-first-pass"));
  assert.notEqual(buildClerkCampaignId("local-1234-first-pass"), buildClerkCampaignId("local-1234-second-pass"));
});

test("E2E provisioning preserves existing trusted role metadata while stamping the lifecycle", () => {
  assert.deepEqual(
    buildE2EPublicMetadata({ role: "admin", cleanmymapE2E: false }, CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT),
    { role: "admin", cleanmymapE2E: true, cleanmymapLifecycle: "PERSISTENT_DEVELOPMENT" },
  );
});

test("Clerk lifecycle is selected independently from authorization roles", () => {
  assert.equal(resolveClerkLifecycle({ configuredEmail: ["admin", "@example.invalid"].join("") }), CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT);
  assert.equal(resolveClerkLifecycle({ requestedLifecycle: CLERK_LIFECYCLE.TEMPORARY }), CLERK_LIFECYCLE.TEMPORARY);
  assert.throws(() => resolveClerkLifecycle({ configuredEmail: ["existing", "@example.invalid"].join(""), requestedLifecycle: CLERK_LIFECYCLE.TEMPORARY }), /TEMPORARY must not reuse/);
});

test("the official harness accepts only an isolated Clerk Development key pair", () => {
  assert.doesNotThrow(() => assertClerkDevelopmentEnvironment({
    CLERK_SECRET_KEY: "sk_test_development",
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_development",
  }));
  assert.throws(() => assertClerkDevelopmentEnvironment({
    CLERK_SECRET_KEY: "sk_live_production",
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_production",
  }), /Only Clerk Development credentials/);
  assert.throws(() => assertClerkDevelopmentEnvironment({
    CLERK_SECRET_KEY: "sk_test_development",
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_production",
  }), /Only Clerk Development credentials/);
});
