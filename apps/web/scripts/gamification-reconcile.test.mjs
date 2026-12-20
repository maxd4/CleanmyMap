import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadEnvironment, runGamificationReconcileCli } from "./gamification-reconcile.mjs";
import { anonymizeGamificationReconcileAggregate, parseGamificationReconcileArgs, runGamificationReconcile } from "../src/lib/gamification/reconciliation/gamification-reconcile-runner.ts";

function fixturePlan(userId) {
  return { userId, rulesRevisionBefore: 1, rulesRevisionAfter: 2, xpDelta: 1.5,
    rulesVersionBefore: "old", rulesVersionAfter: "new", xpBefore: 0, xpExpected: 1.5,
    levelBefore: 1, levelAfter: 2,
    finalProjection: { eventsBefore: [], eventsAfter: [] },
    eventsToAdd: [{ sourceId: "private-source" }], eventsToUpdate: [], eventsToRemove: [],
    badgesAdded: ["badge"], badgesRemoved: [], milestonesAdded: [], milestonesRemoved: [],
    v3Projection: { xp: 1.5, level: 2, badges: 1, grades: 1, protectedRows: 2 } };
}

const globalAuthorization = ["--confirm-global-rebuild", "--approval", "fixture", "--backup-run", "123",
  "--approved-report", "report.json", "--report-sha256", "a".repeat(64)];

function dependencies() {
  return {
    loadEnvironment: async () => ({ from: (table) => table === "admin_operations_audit"
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }
      : { select: () => ({ order: () => ({ limit: async () => ({ data: [{ id: "private-account" }, { id: "failed-account" }] }) }) }) } }),
    loadModules: async () => ({
      GAMIFICATION_RULES_V1: { version: "fixture" },
      anonymizeGamificationReconcileAggregate, parseGamificationReconcileArgs, runGamificationReconcile,
      buildGamificationReconciliationReceipt: () => null,
      previewScientificImpactGamification: async () => ({ plan: fixturePlan("fixture") }),
      reconcileScientificImpactGamification: async () => ({ plan: fixturePlan("fixture") }),
      loadGamificationReconciliationSnapshot: async (_client, userId, _rules, options) => {
        assert.equal(typeof options.rebuildV3, "boolean");
        if (userId === "failed-account") throw new Error("private-source-error");
        return { plan: fixturePlan(userId) };
      },
      reconcileUserGamification: async () => { throw new Error("unexpected mutation"); },
      appendAdminOperationAudit: async () => { throw new Error("unexpected audit"); },
    }),
  };
}

test("environment loading validates required settings and respects process overrides", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "gamification-cli-"));
  try {
    const filePath = path.join(directory, "fixture.env");
    await assert.rejects(loadEnvironment({ filePath, env: {} }), /requis/);
    await writeFile(filePath, '# fixture\nNEXT_PUBLIC_SUPABASE_URL="https://example.invalid"\nSUPABASE_SERVICE_ROLE_KEY=fixture-key\nCLERK_SECRET_KEY=fixture-auth\n');
    const env = { SUPABASE_SERVICE_ROLE_KEY: "override" };
    const result = await loadEnvironment({ filePath, env, createSupabaseClient: (url, key, options) => ({ url, key, options }) });
    assert.equal(result.url, "https://example.invalid");
    assert.equal(result.key, "override");
    assert.equal(result.options.auth.persistSession, false);
    assert.equal(env.CLERK_SECRET_KEY, "fixture-auth");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("single account previews and administrative apply use their respective owners", async (context) => {
  const messages = [];
  context.mock.method(console, "log", (message) => messages.push(message));
  const deps = dependencies();
  const loadModules = deps.loadModules;
  deps.loadModules = async () => ({ ...await loadModules(),
    reconcileUserGamification: async (_client, userId, options) => {
      assert.equal(options.rebuildV3, true);
      return { plan: fixturePlan(userId), receipt: null };
    },
    appendAdminOperationAudit: async () => undefined,
  });
  await runGamificationReconcileCli(["--user", "fixture", "--dry-run"], deps);
  assert.equal(JSON.parse(messages.at(-1)).plan.userId, "fixture");
  await runGamificationReconcileCli(["--user", "fixture", "--dry-run", "--scientific-impact"], deps);
  assert.equal(JSON.parse(messages.at(-1)).plan.userId, "fixture");
  await runGamificationReconcileCli(["--user", "fixture", "--apply", "--rebuild-v3"], deps);
  assert.equal(JSON.parse(messages.at(-1)).mode, "apply");
  await runGamificationReconcileCli(["--user", "fixture", "--apply", "--scientific-impact"], deps);
  assert.equal(JSON.parse(messages.at(-1)).mode, "apply");
  await runGamificationReconcileCli(["--help"], deps);
});

test("V3 dry-run writes only aggregate counts even when a source fails", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "gamification-cli-"));
  const messages = [];
  context.mock.method(console, "log", (message) => messages.push(message));
  const previousExitCode = process.exitCode;
  try {
    await runGamificationReconcileCli(["--all", "--dry-run", "--rebuild-v3"], { ...dependencies(), directory });
    const output = JSON.parse(messages[0]);
    assert.equal(output.reconstruction, "V3");
    assert.equal(output.aggregate.accountsAttempted, 2);
    assert.deepEqual(output.aggregate.errorsByCategory, { SOURCE_UNAVAILABLE: 1 });
    assert.equal(process.exitCode, 1);
    const [report] = await readdir(directory);
    const content = await readFile(path.join(directory, report), "utf8");
    assert.doesNotMatch(messages[0] + content, /private-account|failed-account|private-source/);
    assert.deepEqual(JSON.parse(content).accounts, []);
  } finally {
    process.exitCode = previousExitCode;
    await rm(directory, { recursive: true, force: true });
  }
});

test("resume rejects a checkpoint from another reconstruction mode before any apply", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "gamification-cli-"));
  try {
    await writeFile(path.join(directory, "checkpoint.json"), JSON.stringify({ version: 2, mode: "apply-all",
      runId: "fixture", rulesVersion: "fixture", rebuildV3: false, attemptErrors: [], aggregate: {} }));
    const options = { ...dependencies(), directory, verifyAuthorization: async () => undefined };
    await assert.rejects(runGamificationReconcileCli(["--all", "--apply", "--rebuild-v3", "--resume", "checkpoint.json", ...globalAuthorization],
      options), /mode de reconstruction/);
    await assert.rejects(runGamificationReconcileCli(["--all", "--apply", "--rebuild-v3", "--resume", "../outside.json", ...globalAuthorization],
      options), /checkpoint doit rester/);
    await writeFile(path.join(directory, "checkpoint.json"), JSON.stringify({ version: 1, mode: "apply-all" }));
    await assert.rejects(runGamificationReconcileCli(["--all", "--apply", "--rebuild-v3", "--resume", "checkpoint.json", ...globalAuthorization],
      options), /Checkpoint v1 non reprenable/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("administrative batch persists a resumable checkpoint and audit for each applied account", async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "gamification-cli-"));
  context.mock.method(console, "log", () => undefined);
  const audits = [];
  const deps = dependencies();
  deps.loadEnvironment = async () => ({ from: (table) => table === "admin_operations_audit" ? ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({
      data: audits.length ? { actor_user_id: audits[0].actorUserId, operation_type: audits[0].operationType,
        outcome: audits[0].outcome, target_id: audits[0].targetId, details: audits[0].details } : null,
    }) }) }),
  }) : ({ select: () => ({ order: () => ({
    limit: async () => ({ data: [{ id: "fixture-account" }], error: null }),
  }) }) }) });
  const loadModules = deps.loadModules;
  deps.loadModules = async () => ({ ...await loadModules(),
    reconcileUserGamification: async (_client, userId, options) => {
      const plan = fixturePlan(userId);
      await options.beforeApply?.(plan);
      return { plan, receipt: null };
    },
    appendAdminOperationAudit: async (entry) => { audits.push(entry); throw new Error("acknowledgement lost"); },
  });
  try {
    await runGamificationReconcileCli(["--all", "--apply", "--rebuild-v3", "--run-id", "fixture-run", ...globalAuthorization],
      { ...deps, directory, verifyAuthorization: async () => undefined });
    const checkpoint = JSON.parse(await readFile(path.join(directory, "fixture-run.json"), "utf8"));
    assert.equal(checkpoint.status, "completed");
    assert.equal(checkpoint.rebuildV3, true);
    assert.equal(audits.length, 1);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
