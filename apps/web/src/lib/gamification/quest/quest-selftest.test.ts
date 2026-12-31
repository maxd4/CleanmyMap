import { describe, expect, it, vi } from "vitest";
import {
  applyQuestSelfTestAction,
  authorizeQuestSelfTestOwner,
  questSelfTestActionSchema,
} from "./quest-selftest";
import type { QuestSupabaseClient } from "./quest-store";

function createClient(rpc: QuestSupabaseClient["rpc"]): QuestSupabaseClient {
  const queryResult = { data: null, error: null };
  const filter = () => Object.assign(Promise.resolve(queryResult), {
    eq: () => ({
      maybeSingle: async () => queryResult,
    }),
    order: async () => queryResult,
    maybeSingle: async () => queryResult,
  });

  return {
    rpc,
    from: () => ({
      select: () => ({ eq: () => filter() }),
    }),
  };
}

describe("quest self-test boundary", () => {
  it("fails closed when the owner configuration is absent and rejects other identities", () => {
    expect(authorizeQuestSelfTestOwner("owner-1", undefined)).toEqual({ ok: false, reason: "owner_not_configured" });
    expect(authorizeQuestSelfTestOwner("admin-1", "owner-1")).toEqual({ ok: false, reason: "forbidden" });
    expect(authorizeQuestSelfTestOwner("owner-1", " owner-1 ")).toEqual({ ok: true, userId: "owner-1" });
  });

  it.each([
    { action: "grant_item", itemCode: "item_01" },
    { action: "grant_all" },
    { action: "revoke_item", itemCode: "item_01" },
    { action: "reset_all" },
    { action: "set_keys", keysBalance: 12 },
  ])("accepts the strict $action operation shape", (input) => {
    expect(questSelfTestActionSchema.safeParse(input).success).toBe(true);
    expect(questSelfTestActionSchema.safeParse({ ...input, targetUserId: "other-user" }).success).toBe(false);
    expect(questSelfTestActionSchema.safeParse({ ...input, userId: "other-user" }).success).toBe(false);
  });

  it("enforces bounded integer key balances and required item codes", () => {
    expect(questSelfTestActionSchema.safeParse({ action: "set_keys", keysBalance: -1 }).success).toBe(false);
    expect(questSelfTestActionSchema.safeParse({ action: "set_keys", keysBalance: 1000 }).success).toBe(false);
    expect(questSelfTestActionSchema.safeParse({ action: "set_keys", keysBalance: 1.5 }).success).toBe(false);
    expect(questSelfTestActionSchema.safeParse({ action: "grant_item", itemCode: "bad item" }).success).toBe(false);
  });

  it("uses only the authenticated user id for the RPC and returns the fresh summary", async () => {
    const rpc = vi.fn<QuestSupabaseClient["rpc"]>().mockResolvedValue({ data: { action: "grant_all" }, error: null });
    const client = createClient(rpc);
    const result = await applyQuestSelfTestAction(client, "owner-1", { action: "grant_all" });

    expect(rpc).toHaveBeenCalledWith("quest_admin_selftest_apply", {
      p_user_id: "owner-1",
      p_action: "grant_all",
      p_item_code: null,
      p_keys_balance: null,
    });
    expect(result).toMatchObject({ totalItems: 10, discoveredCount: 0 });
  });

  it("does not return a summary when the atomic RPC rejects the action", async () => {
    const rpc = vi.fn<QuestSupabaseClient["rpc"]>().mockResolvedValue({ data: null, error: { code: "PT409", message: "invalid item" } });
    const client = createClient(rpc);
    await expect(applyQuestSelfTestAction(client, "owner-1", { action: "grant_item", itemCode: "unknown" }))
      .rejects.toMatchObject({ code: "PT409" });
  });
});
