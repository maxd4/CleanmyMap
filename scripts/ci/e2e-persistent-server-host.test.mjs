import test from "node:test";
import assert from "node:assert/strict";
import { createPersistentWebEnvironment, PERSISTENT_E2E_APP_ORIGIN } from "../../e2e/run-github-actions-persistent.mjs";

test("persistent E2E uses one localhost origin for app, browser and Next proxy", () => {
  const env = createPersistentWebEnvironment({ NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000", DEV_HOST: "127.0.0.1" });
  assert.equal(PERSISTENT_E2E_APP_ORIGIN, "http://localhost:3000");
  assert.equal(env.NEXT_PUBLIC_APP_URL, PERSISTENT_E2E_APP_ORIGIN);
  assert.equal(env.PLAYWRIGHT_BASE_URL, PERSISTENT_E2E_APP_ORIGIN);
  assert.equal(env.DEV_HOST, "localhost");
  assert.equal(env.DEV_STRICT_PORT, "1");
});
