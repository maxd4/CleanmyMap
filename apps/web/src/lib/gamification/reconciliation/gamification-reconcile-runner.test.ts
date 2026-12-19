import { describe, expect, it } from "vitest";
import type { GamificationReconciliationPlan } from "./gamification-reconciliation-plan";
import {
  anonymizeGamificationReconcileAggregate,
  emptyGamificationReconcileAggregate,
  parseGamificationReconcileArgs,
  runGamificationReconcile,
} from "./gamification-reconcile-runner";

function plan(userId: string, xpDelta = 0): GamificationReconciliationPlan {
  return {
    userId,
    rulesVersionBefore: "v2",
    rulesVersionAfter: "v2",
    rulesRevisionBefore: 2,
    rulesRevisionAfter: 2,
    xpBefore: Math.max(0, 1 - xpDelta),
    xpExpected: Math.max(0, 1),
    xpDelta,
    levelBefore: 1,
    levelAfter: 1,
    eventsToAdd: xpDelta > 0 ? [{ logicalId: `${userId}:add`, sourceTable: "actions", sourceId: "a", eventType: "x", xpAwarded: xpDelta }] : [],
    eventsToUpdate: [],
    eventsToRemove: xpDelta < 0 ? [{ id: 1, logicalId: `${userId}:remove`, sourceTable: "actions", sourceId: "a", eventType: "x", xpAwarded: Math.abs(xpDelta) }] : [],
    badgesAdded: [],
    badgesRemoved: [],
    milestonesAdded: [],
    milestonesRemoved: [],
    currentEventCountBefore: 0,
    legacyEventCountPreserved: 0,
    expected: {} as GamificationReconciliationPlan["expected"],
    currentPersisted: [],
    finalProjection: {
      legacyPreserved: [], currentPreserved: [], currentRebuilt: [], eventsAfter: [], eventsBefore: [],
      xp: { total: Math.max(0, 1), pending: 0, validated: Math.max(0, 1) }, badges: [], milestones: [],
    },
  };
}

function scientificPlan(userId: string): GamificationReconciliationPlan {
  return {
    ...plan(userId),
    scientificImpact: {
      methodVersion: "mohs-impact-v1|mass-v2",
      eventsToAdd: 1,
      eventsToUpdate: 1,
      eventsToRemove: 1,
      eligibleSourceRows: 2,
      sourceFingerprint: "source-fingerprint",
    },
  };
}

function dependencies(overrides: Partial<Parameters<typeof runGamificationReconcile>[1]> = {}) {
  return {
    rulesVersion: "v2",
    previewUser: async (userId: string) => plan(userId),
    applyUser: async (userId: string) => ({ plan: plan(userId, 1) }),
    listUsers: async ({ afterUserId }: { afterUserId: string | null }) =>
      afterUserId ? [] : ["user-1"],
    writeCheckpoint: async () => undefined,
    auditApply: async () => undefined,
    ...overrides,
  };
}

const globalAuthorization = ["--rebuild-v3", "--confirm-global-rebuild", "--approval", "fixture",
  "--backup-run", "123", "--approved-report", "fixture.json", "--report-sha256", "a".repeat(64)];

describe("gamification reconcile runner", () => {
  it("removes account identifiers and arbitrary error text from anonymized output", () => {
    const aggregate = { ...emptyGamificationReconcileAggregate(),
      errors: [{ userId: "private-user", message: "private-source-detail" },
        { userId: "other-user", message: "V3_PRESERVED_SOURCE_UNAVAILABLE" }] };
    const output = anonymizeGamificationReconcileAggregate(aggregate);
    expect(output).toMatchObject({ errorCount: 2, errorsByCategory: {
      SOURCE_UNAVAILABLE: 1, V3_PRESERVED_SOURCE_UNAVAILABLE: 1,
    } });
    expect(JSON.stringify(output)).not.toMatch(/private-user|other-user|private-source-detail/);
    expect(parseGamificationReconcileArgs(["--all", "--dry-run", "--rebuild-v3", "--anonymize"]).rebuildV3).toBe(true);
    expect(parseGamificationReconcileArgs(["--all", "--dry-run", "--rebuild-v3"]).anonymize).toBe(true);
    expect(() => parseGamificationReconcileArgs(["--all", "--dry-run", "--rebuild-v3", "--scientific-impact"])).toThrow();
    expect(parseGamificationReconcileArgs(["--all", "--apply", "--scientific-impact"])).toMatchObject({
      target: "all", mode: "apply", scientificImpact: true, rebuildV3: false,
    });
  });

  it("aggregates V3 previews without exposing account or source identifiers", async () => {
    const result = await runGamificationReconcile(
      parseGamificationReconcileArgs(["--all", "--dry-run", "--rebuild-v3", "--anonymize"]),
      dependencies({
        listUsers: async () => ["private-account", "private-failure", "second-account"],
        previewUser: async (userId) => {
          if (userId === "private-failure") throw new Error("private source detail");
          return { ...plan(userId, 2), v3Projection: { xp: 2, level: 2, badges: 1, grades: 1, protectedRows: 3 } };
        },
      }),
    );
    const output = anonymizeGamificationReconcileAggregate(result.aggregate);
    expect(output).toMatchObject({ accountsAttempted: 3, accountsInspected: 2, accountsModified: 2,
      v3Expected: { xp: 4, levels: { "2": 2 }, badges: 2, grades: 2, protectedRows: 6 },
      errorsByCategory: { SOURCE_UNAVAILABLE: 1 } });
    expect(JSON.stringify(output)).not.toMatch(/private|second-account/);
  });

  it("rejects ambiguous, incomplete and unsafe command lines", () => {
    for (const argv of [
      [],
      ["--user", "u", "--all", "--dry-run"],
      ["--user", "u", "--dry-run", "--apply"],
      ["--all", "--dry-run", "--resume", "checkpoint.json"],
      ["--all", "--apply", "--batch-size", "0"],
      ["--all", "--apply", "--batch-size", "501"],
      ["--all", "--apply", "--unknown"],
      ["--user", "   ", "--dry-run"],
    ]) {
      expect(() => parseGamificationReconcileArgs(argv)).toThrow();
    }
    expect(() => parseGamificationReconcileArgs(["--all", "--apply"])).toThrow("reconstruction globale");
    expect(parseGamificationReconcileArgs(["--all", "--apply", "--run-id", "stable", ...globalAuthorization])).toMatchObject({
      mode: "apply", target: "all", batchSize: 50, runId: "stable",
    });
    expect(parseGamificationReconcileArgs(["--user", "u", "--apply", "--scientific-impact"])).toMatchObject({
      scientificImpact: true,
    });
  });

  it("keeps dry-run read-only and reports no-data users as zero diff", async () => {
    let applied = 0;
    let checkpoints = 0;
    let audits = 0;
    const result = await runGamificationReconcile(
      parseGamificationReconcileArgs(["--user", "empty-user", "--dry-run"]),
      dependencies({
        applyUser: async () => {
          applied += 1;
          return { plan: plan("empty-user", 1) };
        },
        writeCheckpoint: async () => { checkpoints += 1; },
        auditApply: async () => { audits += 1; },
      }),
    );

    expect(result.aggregate).toMatchObject({ accountsInspected: 1, accountsModified: 0, xpAddedTotal: 0 });
    expect(applied).toBe(0);
    expect(checkpoints).toBe(0);
    expect(audits).toBe(0);
  });

  it("applies the exact diff and is zero-delta on the second apply", async () => {
    let calls = 0;
    let audits = 0;
    const deps = dependencies({
      applyUser: async (userId: string) => {
        calls += 1;
        return { plan: plan(userId, calls === 1 ? 1 : 0) };
      },
      auditApply: async () => { audits += 1; },
    });
    const args = parseGamificationReconcileArgs(["--user", "user-1", "--apply"]);
    const first = await runGamificationReconcile(args, deps);
    const second = await runGamificationReconcile(args, deps);

    expect(first.aggregate.xpAddedTotal).toBe(1);
    expect(second.aggregate.xpAddedTotal).toBe(0);
    expect(second.aggregate.accountsModified).toBe(0);
    expect(calls).toBe(2);
    expect(audits).toBe(2);
  });

  it("preserves the last successful cursor and resumes after an error", async () => {
    const checkpoints: Array<{ lastUserId: string | null; status: string }> = [];
    const applied: string[] = [];
    let failUser2 = true;
    const deps = dependencies({
      listUsers: async ({ afterUserId, limit }: { afterUserId: string | null; limit: number }) => {
        const users = afterUserId === null ? ["user-1", "user-2"] : afterUserId === "user-1" ? ["user-2", "user-3"] : [];
        return users.slice(0, limit);
      },
      applyUser: async (userId: string) => {
        applied.push(userId);
        if (userId === "user-2" && failUser2) {
          failUser2 = false;
          throw new Error("temporary failure");
        }
        return { plan: plan(userId, 0) };
      },
      writeCheckpoint: async (checkpoint: { lastUserId: string | null; status: string }) => {
        checkpoints.push({ lastUserId: checkpoint.lastUserId, status: checkpoint.status });
      },
    });
    const args = parseGamificationReconcileArgs(["--all", "--apply", "--batch-size", "2", ...globalAuthorization]);

    await expect(runGamificationReconcile(args, deps)).rejects.toThrow("user-2");
    expect(checkpoints.at(-1)).toEqual({ lastUserId: "user-1", status: "paused" });
    await runGamificationReconcile(args, deps, {
      runId: "resume-1",
      lastUserId: "user-1",
      aggregate: emptyGamificationReconcileAggregate(),
    });

    expect(applied).toEqual(["user-1", "user-2", "user-2", "user-3"]);
    expect(checkpoints.at(-1)?.status).toBe("completed");
  });

  it("continues a dry-run batch after a user error and ignores blank ids", async () => {
    const checkpoints: string[] = [];
    const previewed: string[] = [];
    let firstPage = true;
    const result = await runGamificationReconcile(
      parseGamificationReconcileArgs(["--all", "--dry-run", "--batch-size", "3"]),
      dependencies({
        listUsers: async () => {
          if (firstPage) {
            firstPage = false;
            return [" ", "user-1", "user-2"];
          }
          return [];
        },
        previewUser: async (userId: string) => {
          previewed.push(userId);
          if (userId === "user-1") throw new Error("preview unavailable");
          return plan(userId, -1);
        },
        writeCheckpoint: async (checkpoint: { status: string }) => { checkpoints.push(checkpoint.status); },
      }),
    );
    expect(previewed).toEqual(["user-1", "user-2"]);
    expect(result.aggregate.accountsInspected).toBe(1);
    expect(result.aggregate.errors).toEqual([{ userId: "user-1", message: "preview unavailable" }]);
    expect(checkpoints).toEqual([]);
  });

  it("advances past a full page of failed previews", async () => {
    const cursors: Array<string | null> = [];
    const result = await runGamificationReconcile(
      parseGamificationReconcileArgs(["--all", "--dry-run", "--rebuild-v3", "--batch-size", "2"]),
      dependencies({
        listUsers: async ({ afterUserId }) => {
          cursors.push(afterUserId);
          if (cursors.length > 2) throw new Error("cursor did not advance");
          return afterUserId === null ? ["first", "second"] : [];
        },
        previewUser: async () => { throw new Error("source unavailable"); },
      }),
    );
    expect(cursors).toEqual([null, "second"]);
    expect(anonymizeGamificationReconcileAggregate(result.aggregate)).toMatchObject({
      accountsAttempted: 2, accountsInspected: 0, errorCount: 2,
    });
  });

  it("counts scientific impact projection changes as modified and replayable", async () => {
    let calls = 0;
    const result = await runGamificationReconcile(
      parseGamificationReconcileArgs(["--user", "user-1", "--apply", "--scientific-impact"]),
      dependencies({
        applyUser: async () => {
          calls += 1;
          return { plan: calls === 1 ? scientificPlan("user-1") : plan("user-1") };
        },
      }),
    );

    expect(result.aggregate).toMatchObject({
      accountsModified: 1,
      eventsAdded: 1,
      eventsUpdated: 1,
      eventsRemoved: 1,
    });
    const replay = await runGamificationReconcile(
      parseGamificationReconcileArgs(["--user", "user-1", "--apply", "--scientific-impact"]),
      dependencies({ applyUser: async () => ({ plan: plan("user-1") }) }),
    );
    expect(replay.aggregate.accountsModified).toBe(0);
    expect(replay.aggregate.eventsAdded).toBe(0);
  });

  it("validates --anonymize strictly for read-only dry-run and rejects removed --economy-boundary", () => {
    expect(parseGamificationReconcileArgs([
      "--all",
      "--dry-run",
      "--anonymize",
    ])).toMatchObject({
      mode: "dry-run",
      target: "all",
      anonymize: true,
    });

    for (const badArgv of [
      ["--all", "--dry-run", "--economy-boundary", "2026-12-01"],
      ["--all", "--apply", "--anonymize"],
    ]) {
      expect(() => parseGamificationReconcileArgs(badArgv)).toThrow();
    }
  });
});
