import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { HEAVY_VALIDATION_CAMPAIGN_LOCK_TIMEOUT_MS, isHeavyValidationCommand, withHeavyValidationCampaign } from "./validation-campaign-lock.mjs";

test("heavy campaign wait is bounded to one minute by default", () => {
  assert.equal(HEAVY_VALIDATION_CAMPAIGN_LOCK_TIMEOUT_MS, 60_000);
});

function createFixture() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-validation-campaign-"));
}

function cleanupFixture(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

test("classifies Vitest and Playwright campaigns as heavy while leaving light checks parallel", () => {
  assert.equal(isHeavyValidationCommand("node", ["scripts/ci/run-targeted-web-coverage.mjs", "--base-ref=abc"]), true);
  assert.equal(isHeavyValidationCommand("npm", ["run", "test", "-w", "apps/web", "--", "src/a.test.ts"]), true);
  assert.equal(isHeavyValidationCommand("npm", ["exec", "--", "playwright", "test", "--project=chromium"]), true);
  for (const script of [
    "test:e2e",
    "test:e2e:compat",
    "test:e2e:visual-pilot",
    "test:e2e:navigation:local",
    "test:e2e:persistent:ci",
    "checks:full",
    "checks:changed:e2e",
    "checks:global:e2e",
    "checks:full:e2e",
  ]) {
    assert.equal(isHeavyValidationCommand("npm", ["run", script]), true, `${script} must be serialized`);
  }
  assert.equal(isHeavyValidationCommand("npm", ["run", "checks:global"]), true, "FULL aliases must be serialized");
  assert.equal(isHeavyValidationCommand("npm", ["run", "test:e2e:list"]), false, "Playwright discovery must remain parallel");
  assert.equal(isHeavyValidationCommand("npm", ["run", "lint", "-w", "apps/web"]), false);
  assert.equal(isHeavyValidationCommand("node", ["scripts/checks/file-naming.mjs"]), false);
});

test("queues heavy campaigns, releases normally, and preserves unrelated artifacts", async () => {
  const root = createFixture();
  const lockPath = path.join(root, "artifacts", ".validation-campaign.lock");
  const foreignPath = path.join(root, "artifacts", "foreign-report.json");
  fs.mkdirSync(path.dirname(foreignPath), { recursive: true });
  fs.writeFileSync(foreignPath, "{\"keep\":true}\n");
  const order = [];
  try {
    const first = withHeavyValidationCampaign(root, {
      candidateSha: "first-sha",
      campaign: "vitest-related",
      waitTimeoutMs: 2_000,
      pollIntervalMs: 10,
    }, async () => {
      order.push("first-start");
      await delay(120);
      order.push("first-end");
      return "first-result";
    });

    const second = withHeavyValidationCampaign(root, {
      candidateSha: "second-sha",
      campaign: "playwright",
      waitTimeoutMs: 2_000,
      pollIntervalMs: 10,
    }, async () => {
      order.push("second-start");
      return "second-result";
    });

    assert.deepEqual(await Promise.all([first, second]), ["first-result", "second-result"]);
    assert.deepEqual(order, ["first-start", "first-end", "second-start"]);
    assert.equal(fs.existsSync(lockPath), false);
    assert.equal(fs.readFileSync(foreignPath, "utf8"), "{\"keep\":true}\n");
  } finally { cleanupFixture(root); }
});

test("expires bounded waits on a running campaign without altering the owner's lock", async () => {
  const root = createFixture();
  let releaseFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
  const first = withHeavyValidationCampaign(root, {
    candidateSha: "owner-sha",
    campaign: "vitest-related",
    waitTimeoutMs: 2_000,
    pollIntervalMs: 10,
  }, async () => firstGate);
  try {
    const lockPath = path.join(root, "artifacts", ".validation-campaign.lock");
    const waitForOwner = async () => {
      const deadline = Date.now() + 1_000;
      while (!fs.existsSync(lockPath) && Date.now() < deadline) await delay(5);
      assert.equal(fs.existsSync(lockPath), true);
    };
    await waitForOwner();
    const original = fs.readFileSync(lockPath, "utf8");
    await assert.rejects(withHeavyValidationCampaign(root, {
      candidateSha: "waiter-sha",
      campaign: "playwright",
      waitTimeoutMs: 40,
      pollIntervalMs: 5,
    }, async () => assert.fail("expired waiter must not enter")), /VALIDATION_CAMPAIGN_LOCK_TIMEOUT/);
    assert.equal(fs.readFileSync(lockPath, "utf8"), original);
  } finally {
    releaseFirst("released");
    await first;
    cleanupFixture(root);
  }
});

test("recovers an unchanged orphan campaign lock without deleting foreign artifacts", async () => {
  const root = createFixture();
  try {
    const artifacts = path.join(root, "artifacts");
    fs.mkdirSync(artifacts, { recursive: true });
    const lockPath = path.join(artifacts, ".validation-campaign.lock");
    const foreignPath = path.join(artifacts, "foreign.keep");
    fs.writeFileSync(foreignPath, "leave-me\n");
    fs.writeFileSync(lockPath, `${JSON.stringify({
      schemaVersion: 1,
      token: "orphan-campaign-token",
      pid: 2_000_000_000,
      hostname: os.hostname(),
      candidateSha: "orphan-sha",
      campaign: "orphaned-vitest",
      startedAt: new Date(0).toISOString(),
    })}\n`);
    fs.utimesSync(lockPath, new Date(0), new Date(0));

    assert.equal(await withHeavyValidationCampaign(root, {
      candidateSha: "current-sha",
      campaign: "current-vitest",
      waitTimeoutMs: 1_000,
      pollIntervalMs: 5,
    }, async () => "entered"), "entered");
    assert.equal(fs.existsSync(lockPath), false);
    assert.equal(fs.readFileSync(foreignPath, "utf8"), "leave-me\n");
  } finally { cleanupFixture(root); }
});
