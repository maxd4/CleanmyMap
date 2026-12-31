import { describe, expect, it, vi } from "vitest";
import { createPrivateDataAccountErasureHandler, type PrivateDataErasureRepository } from "./private-data";

vi.mock("server-only", () => ({}));

const tables = ["app_notifications", "notification_preferences", "notification_information_mutes", "quiz_srs", "quiz_type_progress", "progression_profiles", "progression_events", "personal_ai_monthly_budgets", "personal_ai_scientific_revisions", "personal_ai_link_requests", "personal_ai_action_links"] as const;
type Table = (typeof tables)[number];

function fixture() {
  const rows = new Map<Table, Map<string, number>>(tables.map((table) => [table, new Map([["target", 2], ["other", 1]])]));
  const repository: PrivateDataErasureRepository = {
    resolveRequest: vi.fn(async () => ({ owner: "target", state: "processing" })),
    count: vi.fn(async (table, owner) => rows.get(table)?.get(owner) ?? 0),
    deleteBatch: vi.fn(async (table, owner, limit) => {
      const current = rows.get(table)?.get(owner) ?? 0;
      const removed = Math.min(current, limit);
      rows.get(table)?.set(owner, current - removed);
      return removed;
    }),
  };
  return { repository, rows };
}

describe("private account erasure handler", () => {
  it("returns aggregate counts without exposing account identifiers", async () => {
    const { repository } = fixture();
    const result = await createPrivateDataAccountErasureHandler({ repository }).dryRun("request-id");
    expect(result.eligibleRecords).toBe(22);
    expect(JSON.stringify(result)).not.toContain("target");
    expect(JSON.stringify(result)).not.toContain("other");
  });

  it("keeps production execution disabled even with a repository supplied", async () => {
    const { repository } = fixture();
    const handler = createPrivateDataAccountErasureHandler({ repository });
    await expect(handler.execute("request-id", "key")).rejects.toThrow(/disabled/);
    expect(repository.deleteBatch).not.toHaveBeenCalled();
  });

  it.each(["", "   ", "x".repeat(256)])("rejects an invalid idempotency key before repository access", async (key) => {
    const { repository } = fixture();
    const handler = createPrivateDataAccountErasureHandler({ repository, testExecutionGuard: () => undefined });
    await expect(handler.execute("request-id", key)).rejects.toBeInstanceOf(TypeError);
    expect(repository.resolveRequest).not.toHaveBeenCalled();
    expect(repository.deleteBatch).not.toHaveBeenCalled();
  });

  it("requires a synthetic repository when a test execution guard is injected", async () => {
    const handler = createPrivateDataAccountErasureHandler({ testExecutionGuard: () => undefined });
    await expect(handler.execute("request-id", "key-1")).rejects.toBeInstanceOf(TypeError);
  });

  it.each(["requested", "frozen", "closed"]) (
    "refuses to delete rows while the request is %s",
    async (state) => {
      const { repository } = fixture();
      vi.mocked(repository.resolveRequest).mockResolvedValue({ owner: "target", state });
      const handler = createPrivateDataAccountErasureHandler({ repository, testExecutionGuard: () => undefined });
      await expect(handler.execute("request-id", "key-1")).rejects.toThrow("not in an executable state");
      expect(repository.deleteBatch).not.toHaveBeenCalled();
    },
  );

  it("deletes only target Clerk rows, resumes safely, and leaves the other identity intact", async () => {
    const { repository, rows } = fixture();
    const handler = createPrivateDataAccountErasureHandler({ repository, testExecutionGuard: () => undefined });
    await handler.execute("request-id", "key-1");
    await handler.execute("request-id", "key-1");
    expect(rows.get("progression_events")?.get("target")).toBe(0);
    expect(rows.get("progression_events")?.get("other")).toBe(1);
    expect(rows.get("personal_ai_action_links")?.get("target")).toBe(0);
    expect(rows.get("personal_ai_action_links")?.get("other")).toBe(1);
    expect(await handler.verify("request-id")).toEqual({ complete: false, warnings: [expect.stringContaining("other personal-data families remain unresolved")] });
  });

  it("fails closed and remains retryable after a repository deletion error", async () => {
    const { repository } = fixture();
    vi.mocked(repository.deleteBatch).mockRejectedValueOnce(new Error("synthetic storage failure"));
    const handler = createPrivateDataAccountErasureHandler({ repository, testExecutionGuard: () => undefined });
    await expect(handler.execute("request-id", "key-1")).rejects.toThrow("synthetic storage failure");
    expect((await handler.verify("request-id")).complete).toBe(false);
  });

  it("reports remaining rows after a bounded execute pass", async () => {
    const { repository, rows } = fixture();
    rows.get("quiz_srs")?.set("target", 101);
    const handler = createPrivateDataAccountErasureHandler({ repository, testExecutionGuard: () => undefined });
    await handler.execute("request-id", "key-1");
    await expect(handler.verify("request-id")).resolves.toEqual({
      complete: false,
      warnings: [expect.stringContaining("records remain and require another bounded execution pass")],
    });
    expect(await repository.count("quiz_srs", "target")).toBe(1);
  });
});
