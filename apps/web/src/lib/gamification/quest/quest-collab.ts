import "server-only";
import type { QuestSupabaseClient } from "./quest-store";

type QuestCollabClient = Pick<QuestSupabaseClient, "from" | "rpc">;

type QuestCollabStatus = Readonly<{
  isActive: boolean;
  isPaired: boolean;
  optedInAt: string | null;
  entryProofVerifiedAt: string | null;
}>;

export type QuestAggregatedLeaderboardItem = Readonly<{
  displayHandle: string;
  discoveredCount: number;
  baseTotal: number;
}>;

type QuestCollabMemberRow = {
  is_active: boolean;
  is_paired: boolean;
  opted_in_at: string;
  entry_proof_verified_at: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function firstRow(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value[0] ?? null;
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function parseMemberRow(value: unknown): QuestCollabMemberRow {
  const row = firstRow(value);
  if (
    !isRecord(row)
    || typeof row.is_active !== "boolean"
    || typeof row.is_paired !== "boolean"
    || !isTimestamp(row.opted_in_at)
    || !isTimestamp(row.entry_proof_verified_at)
  ) {
    throw new Error("Quest collaboration response contract is invalid.");
  }
  return {
    is_active: row.is_active,
    is_paired: row.is_paired,
    opted_in_at: row.opted_in_at,
    entry_proof_verified_at: row.entry_proof_verified_at,
  };
}

function projectMember(row: QuestCollabMemberRow): QuestCollabStatus {
  return {
    isActive: row.is_active,
    isPaired: row.is_active && row.is_paired,
    optedInAt: row.opted_in_at,
    entryProofVerifiedAt: row.entry_proof_verified_at,
  };
}

export async function getQuestCollabStatus(
  client: QuestCollabClient,
  userId: string,
): Promise<QuestCollabStatus> {
  const { data, error } = await client
    .from("quest_collab_members")
    .select("is_active, pair_id, opted_in_at, entry_proof_verified_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data === null) {
    return { isActive: false, isPaired: false, optedInAt: null, entryProofVerifiedAt: null };
  }
  if (
    !isRecord(data)
    || typeof data.is_active !== "boolean"
    || (data.pair_id !== null && typeof data.pair_id !== "string")
    || !isTimestamp(data.opted_in_at)
    || !isTimestamp(data.entry_proof_verified_at)
  ) {
    throw new Error("Quest collaboration response contract is invalid.");
  }
  return {
    isActive: data.is_active,
    isPaired: data.is_active && data.pair_id !== null,
    optedInAt: data.opted_in_at,
    entryProofVerifiedAt: data.entry_proof_verified_at,
  };
}

export async function enrollQuestCollabMember(
  client: QuestCollabClient,
  userId: string,
): Promise<QuestCollabStatus> {
  const { data, error } = await client.rpc("quest_collab_enroll_with_proof", { p_user_id: userId });
  if (error) throw error;
  return projectMember(parseMemberRow(data));
}

export async function leaveQuestCollabMember(
  client: QuestCollabClient,
  userId: string,
): Promise<{ alreadyLeft: boolean }> {
  const { data, error } = await client.rpc("quest_collab_leave", { p_user_id: userId });
  if (error) throw error;
  const row = firstRow(data);
  if (!isRecord(row) || typeof row.already_left !== "boolean") {
    throw new Error("Quest collaboration response contract is invalid.");
  }
  return { alreadyLeft: row.already_left };
}

export function projectQuestAggregatedLeaderboard(value: unknown): QuestAggregatedLeaderboardItem[] {
  if (!Array.isArray(value)) throw new Error("Quest leaderboard response contract is invalid.");

  return value.map((entry) => {
    const discoveredCount = isRecord(entry) ? entry.discovered_count : undefined;
    const baseTotal = isRecord(entry) ? entry.base_total : undefined;
    if (
      !isRecord(entry)
      || typeof entry.display_handle !== "string"
      || entry.display_handle.trim().length === 0
      || typeof discoveredCount !== "number"
      || !Number.isSafeInteger(discoveredCount)
      || discoveredCount < 0
      || typeof baseTotal !== "number"
      || !Number.isSafeInteger(baseTotal)
      || baseTotal < 0
    ) {
      throw new Error("Quest leaderboard response contract is invalid.");
    }
    return {
      displayHandle: entry.display_handle.trim(),
      discoveredCount,
      baseTotal,
    };
  });
}

export async function getQuestAggregatedLeaderboard(
  client: QuestCollabClient,
  page: { limit: number; offset: number },
): Promise<QuestAggregatedLeaderboardItem[]> {
  const { data, error } = await client.rpc("quest_get_aggregated_leaderboard", {
    p_limit: page.limit,
    p_offset: page.offset,
  });
  if (error) throw error;
  return projectQuestAggregatedLeaderboard(data);
}
