import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  counts: new Map<string, number | null>(),
  failed: new Set<string>(),
  querySignals: [] as AbortSignal[],
  secrets: {
    sentry: "sentry-secret-fixture",
    uptime: "uptime-secret-fixture",
    triage: "triage-token-fixture-with-at-least-32-characters",
    cron: "cron-secret-fixture-at-least-16",
  },
  snapshot: { generated_at: "2027-01-01T10:00:00.000Z", quota_bytes: 1000, total_bytes: 400, usage_percent: 40 },
}));

vi.mock("@/lib/env", () => ({
  env: {
    get SENTRY_WEBHOOK_SECRET() { return state.secrets.sentry; },
    get UPTIMEROBOT_WEBHOOK_SECRET() { return state.secrets.uptime; },
    get TRIAGE_AGENT_READ_TOKEN() { return state.secrets.triage; },
    get CRON_SECRET() { return state.secrets.cron; },
  },
}));

function makeSupabase() {
  return {
    from(table: string) {
      const filters = new Map<string, unknown>();
      const query: Record<string, unknown> = {
        select: vi.fn(() => query),
        is: vi.fn((column: string, value: unknown) => { filters.set(column, value); return query; }),
        eq: vi.fn((column: string, value: unknown) => { filters.set(column, value); return query; }),
        lt: vi.fn((column: string, value: unknown) => { filters.set(`${column}<`, value); return query; }),
        gte: vi.fn((column: string, value: unknown) => { filters.set(`${column}>=`, value); return query; }),
        order: vi.fn(() => query),
        limit: vi.fn(() => query),
        abortSignal: vi.fn((signal: AbortSignal) => { state.querySignals.push(signal); return query; }),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
          const status = filters.get("status");
          const key = table === "actions" && filters.has("action_phase") ? "actions:pre_action"
            : table === "actions" ? "actions:region"
            : table === "contact_requests" ? `${table}:${String(status)}`
            : table === "report_generation_pdf_artifacts" ? `${table}:${String(status)}` : table;
          if (state.failed.has(key)) return Promise.reject(new Error("private query failure")).then(resolve, reject);
          const result: { data: unknown; count: number | null; error: unknown | null } = table === "supabase_storage_usage_snapshots"
            ? { data: [state.snapshot], count: null, error: null }
            : { data: null, count: state.counts.get(key) ?? 0, error: null };
          if (state.counts.has(key) && state.counts.get(key) === null) result.count = null;
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return query;
    },
  };
}

const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));

describe("buildOpsHealthDigest", () => {
  beforeEach(() => {
    state.counts = new Map([
      ["actions:region", 2], ["actions:pre_action", 1], ["signalement_media", 3], ["report_generation_pdf_artifacts:failed", 4],
      ["report_generation_pdf_artifacts:rendering", 5], ["contact_requests:queued", 6], ["contact_requests:failed", 7],
    ]);
    state.failed = new Set();
    state.querySignals = [];
    state.snapshot = { generated_at: "2027-01-01T10:00:00.000Z", quota_bytes: 1000, total_bytes: 400, usage_percent: 40 };
    state.secrets = {
      sentry: "sentry-secret-fixture",
      uptime: "uptime-secret-fixture",
      triage: "triage-token-fixture-with-at-least-32-characters",
      cron: "cron-secret-fixture-at-least-16",
    };
    getSupabaseServerClientMock.mockReset().mockReturnValue(makeSupabase());
  });

  it("returns only aggregate operational, integrity, quota and secret posture signals", async () => {
    const { buildOpsHealthDigest } = await import("./ops-health-digest");
    const result = await buildOpsHealthDigest(new Date("2027-01-02T12:00:00.000Z"));
    const serialized = JSON.stringify(result);

    expect(result).toMatchObject({
      schemaVersion: 1,
      generatedAt: "2027-01-02T12:00:00.000Z",
      trustBoundary: "UNTRUSTED_READ_ONLY_AGGREGATES",
      operations: {
        crons: { status: "unknown", reason: "NO_CANONICAL_EXECUTION_LEDGER" },
        storageQuota: { status: "known", usagePercent: 40, remainingBytes: 600 },
      },
      dataIntegrity: {
        actionsWithoutRegion: { status: "known", count: 2 },
        preActionsWithoutEventStart: { status: "known", count: 1 },
        signalementMediaPendingOver24Hours: { status: "known", count: 3 },
        contactRequests: {
          queuedOver48Hours: { status: "known", count: 6 },
          failedOver48Hours: { status: "known", count: 7 },
        },
      },
      securityPosture: {
        SENTRY_WEBHOOK_SECRET: { configured: true, meetsMinLength: true },
        UPTIMEROBOT_WEBHOOK_SECRET: { configured: true, meetsMinLength: true },
        TRIAGE_AGENT_READ_TOKEN: { configured: true, meetsMinLength: true },
        CRON_SECRET: { configured: true, meetsMinLength: true },
      },
    });
    expect(serialized).not.toContain("sentry-secret-fixture");
    expect(serialized).not.toContain("uptime-secret-fixture");
    expect(serialized).not.toContain("triage-token-fixture");
    expect(serialized).not.toContain("cron-secret-fixture");
    expect(serialized).not.toMatch(/createdBy|created_by|storagePath|storage_path|generationId|userId/i);
    expect(state.querySignals).toHaveLength(8);
    expect(state.querySignals.every((signal) => signal instanceof AbortSignal)).toBe(true);
  });

  it("keeps null counts unknown and isolates a failed subquery", async () => {
    state.counts.set("actions:region", null);
    state.failed.add("signalement_media");
    const { buildOpsHealthDigest } = await import("./ops-health-digest");
    const result = await buildOpsHealthDigest(new Date("2027-01-02T12:00:00.000Z"));

    expect(result.dataIntegrity.actionsWithoutRegion).toEqual({ status: "unknown", count: null });
    expect(result.dataIntegrity.signalementMediaPendingOver24Hours).toEqual({ status: "unknown", count: null });
    expect(result.dataIntegrity.preActionsWithoutEventStart).toEqual({ status: "known", count: 1 });
    expect(result.dataIntegrity.contactRequests.queuedOver48Hours).toEqual({ status: "known", count: 6 });
  });

  it("reports missing and short secrets without exposing their values", async () => {
    state.secrets = { sentry: "", uptime: "x", triage: "short", cron: "short" };
    const { buildOpsHealthDigest } = await import("./ops-health-digest");
    const result = await buildOpsHealthDigest();

    expect(result.securityPosture).toEqual({
      SENTRY_WEBHOOK_SECRET: { configured: false, meetsMinLength: false },
      UPTIMEROBOT_WEBHOOK_SECRET: { configured: true, meetsMinLength: true },
      TRIAGE_AGENT_READ_TOKEN: { configured: true, meetsMinLength: false },
      CRON_SECRET: { configured: true, meetsMinLength: false },
    });
  });
});
