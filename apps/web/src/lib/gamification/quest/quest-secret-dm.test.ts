import { describe, expect, it, vi } from "vitest";
import { hashQuestSecret } from "./quest-policy";
import {
  evaluateAndRecordSecretDmReward,
  shouldAttemptSecretDmEvaluation,
  type SecretDmEvaluationContext,
} from "./quest-secret-dm";

vi.mock("server-only", () => ({}));

const SYNTHETIC_PHRASE = "synthetic-dm-phrase";
const SYNTHETIC_SALT = "synthetic-quest-salt";
const SYNTHETIC_HASH = hashQuestSecret(SYNTHETIC_PHRASE, SYNTHETIC_SALT);

function evaluationContext(
  overrides: Partial<SecretDmEvaluationContext> = {},
): SecretDmEvaluationContext {
  return {
    channelType: "dm",
    messageKind: "message",
    isFeedbackReply: false,
    senderId: "synthetic-sender",
    recipientId: "synthetic-owner",
    ownerUserId: "synthetic-owner",
    ...overrides,
  };
}

function createClient(...responses: unknown[]) {
  const rpc = vi.fn();
  for (const response of responses) rpc.mockResolvedValueOnce(response);
  return { rpc };
}

describe("secret DM reward", () => {
  it("only attempts a regular one-way DM addressed to the configured owner", () => {
    expect(shouldAttemptSecretDmEvaluation(evaluationContext())).toBe(true);
    for (const overrides of [
      { channelType: "global" },
      { channelType: "action" },
      { messageKind: "poll" },
      { isFeedbackReply: true },
      { recipientId: "synthetic-other" },
      { senderId: "synthetic-owner" },
      { ownerUserId: undefined },
      { senderId: "" },
    ] satisfies Partial<SecretDmEvaluationContext>[]) {
      expect(shouldAttemptSecretDmEvaluation(evaluationContext(overrides))).toBe(false);
    }
  });

  it("normalizes case and peripheral whitespace before recording once", async () => {
    const client = createClient(
      { data: [{ already_recorded: false }], error: null },
      { data: [{ already_recorded: true }], error: null },
    );
    const params = {
      client,
      context: evaluationContext(),
      content: "  SYNTHETIC-DM-PHRASE  ",
      verificationSalt: SYNTHETIC_SALT,
      expectedHash: SYNTHETIC_HASH,
    };

    await expect(evaluateAndRecordSecretDmReward(params)).resolves.toEqual({ status: "recorded" });
    await expect(evaluateAndRecordSecretDmReward(params)).resolves.toEqual({ status: "already_recorded" });
    expect(client.rpc).toHaveBeenCalledTimes(2);
    expect(client.rpc).toHaveBeenCalledWith("quest_record_dm_bonus_reward", {
      p_user_id: "synthetic-sender",
      p_reward_code: "secret_dm_bonus",
    });
  });

  it("does not persist nonmatching proofs or incomplete configuration", async () => {
    const client = createClient({ data: [{ already_recorded: false }], error: null });
    await expect(evaluateAndRecordSecretDmReward({
      client,
      context: evaluationContext(),
      content: "synthetic-different-phrase",
      verificationSalt: SYNTHETIC_SALT,
      expectedHash: SYNTHETIC_HASH,
    })).resolves.toEqual({ status: "invalid_proof" });

    for (const [verificationSalt, expectedHash] of [
      [undefined, SYNTHETIC_HASH],
      [SYNTHETIC_SALT, undefined],
      [undefined, undefined],
    ]) {
      await expect(evaluateAndRecordSecretDmReward({
        client,
        context: evaluationContext(),
        content: SYNTHETIC_PHRASE,
        verificationSalt,
        expectedHash,
      })).resolves.toEqual({ status: "not_configured" });
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when the owner identity is not configured", async () => {
    const client = createClient();
    await expect(evaluateAndRecordSecretDmReward({
      client,
      context: evaluationContext({ ownerUserId: undefined }),
      content: SYNTHETIC_PHRASE,
      verificationSalt: SYNTHETIC_SALT,
      expectedHash: SYNTHETIC_HASH,
    })).resolves.toEqual({ status: "not_applicable" });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("does not persist when the message is outside the eligible DM boundary", async () => {
    const client = createClient();
    for (const overrides of [
      { channelType: "global" },
      { channelType: "action" },
      { messageKind: "poll" },
      { isFeedbackReply: true },
      { recipientId: "synthetic-other" },
      { senderId: "synthetic-owner" },
    ] satisfies Partial<SecretDmEvaluationContext>[]) {
      await expect(evaluateAndRecordSecretDmReward({
        client,
        context: evaluationContext(overrides),
        content: SYNTHETIC_PHRASE,
        verificationSalt: SYNTHETIC_SALT,
        expectedHash: SYNTHETIC_HASH,
      })).resolves.toEqual({ status: "not_applicable" });
    }
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("surfaces persistence failures for the isolated chat caller to absorb", async () => {
    const client = createClient({ data: null, error: new Error("synthetic failure") });
    await expect(evaluateAndRecordSecretDmReward({
      client,
      context: evaluationContext(),
      content: SYNTHETIC_PHRASE,
      verificationSalt: SYNTHETIC_SALT,
      expectedHash: SYNTHETIC_HASH,
    })).rejects.toThrow("Secret DM reward persistence failed.");
  });
});
