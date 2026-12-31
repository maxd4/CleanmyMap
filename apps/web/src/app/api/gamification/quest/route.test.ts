import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  supabase: vi.fn(),
  loadSummary: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
vi.mock("@/lib/gamification/quest/quest-store", () => ({
  loadQuestSummaryForUser: mocks.loadSummary,
}));

import { GET } from "./route";
import type { QuestSupabaseClient } from "@/lib/gamification/quest/quest-store";

describe("GET /api/gamification/quest", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 without creating a privileged Supabase client when unauthenticated", async () => {
    mocks.auth.mockResolvedValue({ ok: false });
    const response = await GET();
    expect(response.status).toBe(401);
    expect(mocks.supabase).not.toHaveBeenCalled();
  });

  it("returns owner-scoped summary with private no-store header", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "user-1" });
    mocks.supabase.mockReturnValue({ fake: true });
    mocks.loadSummary.mockResolvedValue({
      totalItems: 10,
      discoveredCount: 1,
      keysBalance: 2,
      slots: [],
    });

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.supabase).toHaveBeenCalledWith(true);
    expect(mocks.loadSummary).toHaveBeenCalledWith(expect.anything(), "user-1");
    const body = (await response.json()) as { quest: { discoveredCount: number } };
    expect(body.quest.discoveredCount).toBe(1);
  });

  it("executes a filtered PostgREST builder only once after the final filter", async () => {
    mocks.auth.mockResolvedValue({ ok: true, userId: "user-1" });
    const calls: string[] = [];
    let thenCalls = 0;
    const query: {
      eq: (column: string, value: string | boolean) => typeof query;
      maybeSingle: () => typeof query;
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise<unknown>;
    } = {
      eq: (column, value) => {
        calls.push(`eq:${column}:${String(value)}`);
        return query;
      },
      maybeSingle: () => {
        calls.push("maybeSingle");
        return query;
      },
      then: (resolve, reject) => {
        thenCalls += 1;
        expect(calls).toEqual(["eq:user_id:user-1", "eq:is_active:true", "maybeSingle"]);
        return Promise.resolve({ data: { id: "synthetic-row" }, error: null }).then(resolve, reject);
      },
    };
    mocks.supabase.mockReturnValue({
      from: () => ({ select: () => query }),
      rpc: vi.fn(),
    });
    mocks.loadSummary.mockImplementation(async (client: QuestSupabaseClient) => {
      await client.from("quest_user_state").select("*").eq("user_id", "user-1").eq("is_active", true).maybeSingle();
      return { totalItems: 10, discoveredCount: 0, keysBalance: 0, slots: [] };
    });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(thenCalls).toBe(1);
  });
});
