import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runK6Uptime, validateK6Target } from "./run-k6-uptime.mjs";

const scenarioSource = readFileSync(fileURLToPath(new URL("./k6-uptime.js", import.meta.url)), "utf8");

test("k6 target requires explicit local authorization and accepts localhost origins only", () => {
  assert.equal(validateK6Target({ baseUrl: "http://localhost:3000", localRunConfirmed: "1" }), "http://localhost:3000");
  assert.equal(validateK6Target({ baseUrl: "http://127.0.0.1:3100", localRunConfirmed: "1" }), "http://127.0.0.1:3100");
  for (const baseUrl of [
    "https://localhost:3000", "http://example.test", "http://localhost.example.test",
    "http://user@localhost:3000", "http://localhost:3000/api/health", "http://localhost:3000/?target=prod",
  ]) {
    assert.throws(() => validateK6Target({ baseUrl, localRunConfirmed: "1" }), /localhost origin|localhost; remote/u, baseUrl);
  }
  assert.throws(() => validateK6Target({ baseUrl: "http://localhost:3000", localRunConfirmed: "0" }), /explicitly authorize/u);
});

test("invalid target is rejected before the k6 process can start", () => {
  let invoked = false;
  assert.throws(() => runK6Uptime({
    baseUrl: "https://production.example",
    localRunConfirmed: "1",
    spawn: () => { invoked = true; return { status: 0 }; },
  }), /localhost origin/u);
  assert.equal(invoked, false);
});

test("runner invokes only fixed local k6 script arguments without shell", () => {
  let invocation;
  const previous = process.env.HTTP_PROXY;
  process.env.HTTP_PROXY = "http://proxy.example.test:8080";
  let status;
  try {
    status = runK6Uptime({
      baseUrl: "http://localhost:3000",
      localRunConfirmed: "1",
      spawn: (...args) => { invocation = args; return { status: 0 }; },
    });
  } finally {
    if (previous === undefined) delete process.env.HTTP_PROXY;
    else process.env.HTTP_PROXY = previous;
  }
  assert.equal(status, 0);
  assert.equal(invocation[0], "k6");
  assert.equal(invocation[1][0], "run");
  assert.ok(invocation[1].at(-1).endsWith("k6-uptime.js"));
  assert.equal(invocation[2].shell, false);
  assert.equal(invocation[2].env.CMM_K6_BASE_URL, "http://localhost:3000");
  assert.equal(invocation[2].env.HTTP_PROXY, undefined);
});

test("the uptime scenario never follows redirects and has no graceful-stop extension", () => {
  assert.match(scenarioSource, /maxDuration:\s*["']30s["']/u);
  assert.match(scenarioSource, /gracefulStop:\s*["']0s["']/u);
  assert.match(scenarioSource, /http\.get\([\s\S]*?redirects:\s*0/u);
  assert.match(scenarioSource, /"uptime responds 200":\s*\(res\)\s*=>\s*res\.status\s*===\s*200/u);
});
