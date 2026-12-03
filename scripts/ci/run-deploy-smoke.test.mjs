import assert from "node:assert/strict";
import { test } from "node:test";

import { isAllowedSmokeUrl, resolveSmokeUrl, runDeploySmoke } from "./run-deploy-smoke.mjs";

test("DEPLOY smoke accepts protected Vercel deployments and public production domains", () => {
  assert.equal(isAllowedSmokeUrl("https://web-candidate.vercel.app"), true);
  assert.equal(isAllowedSmokeUrl("https://cleanmymap.fr"), true);
  assert.equal(isAllowedSmokeUrl("https://www.cleanmymap.fr"), true);
});

test("DEPLOY smoke rejects absent, insecure, credentialed, and unrelated URLs", () => {
  const credentialedUrl = `https://x:y${String.fromCharCode(64)}web.vercel.app`;
  for (const url of ["", "http://cleanmymap.fr", "https://cleanmymap.fr.evil.example", credentialedUrl, "https://web.vercel.app/?x=1"]) {
    assert.equal(isAllowedSmokeUrl(url), false, url);
  }
  assert.equal(runDeploySmoke({ smokeUrl: "", log: () => {}, error: () => {} }), 1);
});

test("DEPLOY smoke passes its selected URL to the runtime smoke process", () => {
  let invocation;
  const status = runDeploySmoke({
    smokeUrl: "https://web-candidate.vercel.app",
    cwd: "C:/candidate",
    spawn: (...args) => { invocation = args; return { status: 0 }; },
  });
  assert.equal(status, 0);
  assert.equal(invocation[0], process.execPath);
  assert.deepEqual(invocation[1], ["apps/web/scripts/smoke-tests.mjs"]);
  assert.equal(invocation[2].cwd, "C:/candidate");
  assert.equal(invocation[2].env.NEXT_PUBLIC_APP_URL, "https://web-candidate.vercel.app");
});

test("DEPLOY smoke URL can be supplied from CLI or environment", () => {
  assert.equal(resolveSmokeUrl(["--url=https://cleanmymap.fr"], {}), "https://cleanmymap.fr");
  assert.equal(resolveSmokeUrl([], { DEPLOY_SMOKE_URL: "https://web.vercel.app" }), "https://web.vercel.app");
});
