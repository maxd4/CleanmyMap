import "server-only";

import { verifyQuestSecret } from "./quest-policy";

const SECRET_DM_REWARD_CODE = "secret_dm_bonus";

type SecretDmRewardClient = {
  rpc: (
    functionName: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown | null }>;
};

export type SecretDmEvaluationContext = Readonly<{
  channelType: string;
  messageKind: string;
  isFeedbackReply: boolean;
  senderId: string;
  recipientId: string | null;
  ownerUserId: string | undefined;
}>;

type SecretDmRewardResult =
  | Readonly<{ status: "not_applicable" | "not_configured" | "invalid_proof" }>
  | Readonly<{ status: "recorded" | "already_recorded" }>;

export function shouldAttemptSecretDmEvaluation(
  context: SecretDmEvaluationContext,
): boolean {
  const { channelType, messageKind, isFeedbackReply, senderId, recipientId, ownerUserId } = context;
  return channelType === "dm"
    && messageKind === "message"
    && !isFeedbackReply
    && Boolean(senderId)
    && Boolean(recipientId)
    && Boolean(ownerUserId)
    && recipientId === ownerUserId
    && senderId !== recipientId;
}

function readAlreadyRecorded(value: unknown): boolean | null {
  const rows = Array.isArray(value) ? value as unknown[] : null;
  const row: unknown = rows ? rows[0] : value;
  if (!row || typeof row !== "object" || !("already_recorded" in row)) return null;
  const alreadyRecorded = (row as { already_recorded?: unknown }).already_recorded;
  return typeof alreadyRecorded === "boolean" ? alreadyRecorded : null;
}

export async function evaluateAndRecordSecretDmReward(params: {
  client: SecretDmRewardClient;
  context: SecretDmEvaluationContext;
  content: string;
  verificationSalt: string | undefined;
  expectedHash: string | undefined;
}): Promise<SecretDmRewardResult> {
  if (!shouldAttemptSecretDmEvaluation(params.context)) {
    return { status: "not_applicable" };
  }

  const { verificationSalt, expectedHash } = params;
  if (!verificationSalt?.trim() || !expectedHash?.trim()) {
    return { status: "not_configured" };
  }
  if (!verifyQuestSecret(params.content, expectedHash, verificationSalt)) {
    return { status: "invalid_proof" };
  }

  const { data, error } = await params.client.rpc("quest_record_dm_bonus_reward", {
    p_user_id: params.context.senderId,
    p_reward_code: SECRET_DM_REWARD_CODE,
  });
  if (error) throw new Error("Secret DM reward persistence failed.");
  const alreadyRecorded = readAlreadyRecorded(data);
  if (alreadyRecorded === null) {
    throw new Error("Secret DM reward persistence returned no result.");
  }
  return { status: alreadyRecorded ? "already_recorded" : "recorded" };
}
