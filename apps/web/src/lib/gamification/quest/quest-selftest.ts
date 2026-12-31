import "server-only";
import { z } from "zod";
import { loadQuestSummaryForUser, type QuestSupabaseClient } from "./quest-store";

const questItemCodeSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/);

export const questSelfTestActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("grant_item"), itemCode: questItemCodeSchema }),
  z.strictObject({ action: z.literal("grant_all") }),
  z.strictObject({ action: z.literal("revoke_item"), itemCode: questItemCodeSchema }),
  z.strictObject({ action: z.literal("reset_all") }),
  z.strictObject({ action: z.literal("set_keys"), keysBalance: z.int().min(0).max(999) }),
]);

export type QuestSelfTestAction = z.infer<typeof questSelfTestActionSchema>;

export type QuestSelfTestOwnerAuthorization =
  | Readonly<{ ok: true; userId: string }>
  | Readonly<{ ok: false; reason: "owner_not_configured" | "forbidden" }>;

export function authorizeQuestSelfTestOwner(
  userId: string | null | undefined,
  ownerUserId: string | null | undefined,
): QuestSelfTestOwnerAuthorization {
  const configuredOwnerId = ownerUserId?.trim();
  if (!configuredOwnerId) return { ok: false, reason: "owner_not_configured" };
  if (!userId || userId !== configuredOwnerId) return { ok: false, reason: "forbidden" };
  return { ok: true, userId };
}

export async function applyQuestSelfTestAction(
  client: QuestSupabaseClient,
  userId: string,
  action: QuestSelfTestAction,
) {
  const { error } = await client.rpc("quest_admin_selftest_apply", {
    p_user_id: userId,
    p_action: action.action,
    p_item_code: "itemCode" in action ? action.itemCode : null,
    p_keys_balance: "keysBalance" in action ? action.keysBalance : null,
  });
  if (error) {
    const failure = new Error("Quest self-test action failed.");
    if (error.code) Object.assign(failure, { code: error.code });
    throw failure;
  }

  return loadQuestSummaryForUser(client, userId);
}
